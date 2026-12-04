#!/usr/bin/env node
/**
 * Release this plugin in one step: bump, commit on the work branch, merge into the
 * main branch, tag, and publish to npm.
 *
 * The order matters and is the whole point of the script. The tag is written only
 * after `npm publish` succeeds, so a tag always means "this exact version is on
 * npm". Publishing also rewrites the market index with the real release time, so
 * that correction is committed before the tag is placed.
 *
 * Usage:
 *   node scripts/release.mjs --bump patch            # show the plan, change nothing
 *   node scripts/release.mjs --bump patch --yes      # do it
 *   node scripts/release.mjs --version 0.2.0 --yes
 *   node scripts/release.mjs --bump minor --yes --skip-publish
 *   node scripts/release.mjs --bump patch --yes --no-push
 *
 * Exit codes: 0 released, 1 stopped before publishing, 2 failed after publishing.
 *
 * @module release
 */

import { readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { checkMessage, changelogEntry, releaseMessage } from './lib/commit.mjs'
import { generateMessage } from './lib/detect-message.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Steps already applied, so a failure can say what needs undoing. */
const applied = []

/**
 * Print a headline for one phase.
 * @param text - the phase name.
 */
const phase = text => console.log(`\n▸ ${text}`)

/**
 * Print a completed action.
 * @param text - what happened.
 */
const step = text => console.log(`  ✓ ${text}`)

/**
 * Print a note that is useful but not an action.
 * @param text - the note.
 */
const info = text => console.log(`  · ${text}`)

/**
 * Stop before anything irreversible happened.
 * @param message - the reason.
 */
function abort(message) {
  console.error(`\n✗ ${message}`)
  if (applied.length > 0) {
    console.error('\n已经发生的改动：')
    for (const item of applied) console.error(`  · ${item}`)
    console.error('\n用 git status / git log 检查后用 git reset 回退。')
  }
  process.exit(1)
}

/**
 * Report a failure after npm accepted the package: the tag is now the only thing
 * that records the release, so the instructions are different.
 * @param message - the reason.
 */
function failAfterPublish(message) {
  console.error(`\n✗ ${message}`)
  console.error('\n注意：npm 已经发布了，以下步骤需要手动补齐。')
  for (const item of applied) console.error(`  ✓ ${item}`)
  console.error('\n补救：')
  console.error('  git tag v<版本> && git push origin v<版本>')
  console.error('  git push origin <主分支>')
  process.exit(2)
}

/**
 * Run one command and return its trimmed stdout.
 * @param command - shell command.
 * @param options - `allowFail` returns undefined instead of throwing.
 * @returns stdout, or undefined when allowed to fail.
 */
function run(command, options = {}) {
  try {
    return execSync(command, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  } catch (error) {
    if (options.allowFail === true) return undefined
    const detail = error.stderr?.toString().trim() || error.stdout?.toString().trim() || error.message
    throw new Error(`${command}\n${detail}`)
  }
}

/**
 * Run one command with its output visible, for progress-heavy steps.
 * @param command - shell command.
 */
function runLive(command) {
  execSync(command, { cwd: ROOT, stdio: 'inherit' })
}

/**
 * Commit with a multi-line message.
 *
 * The message travels through a temp file: a body with blank lines, quotes, or CJK
 * punctuation cannot survive `-m` on a shell command line intact.
 * @param message - subject and optional body.
 * @param files - paths to stage first, or 'all'.
 */
function commitWith(message, files = 'all') {
  const path = join(ROOT, '.git', 'RELEASE_COMMIT_MSG')
  writeFileSync(path, `${message}\n`)
  try {
    run(files === 'all' ? 'git add -A' : `git add ${files.map(f => JSON.stringify(f)).join(' ')}`)
    run(`git commit -F ${JSON.stringify(path)}`)
  } finally {
    rmSync(path, { force: true })
  }
}

/**
 * Merge a branch with a multi-line message.
 * @param message - subject and optional body.
 * @param branch - the branch to merge in.
 */
function mergeWith(message, branch) {
  const path = join(ROOT, '.git', 'RELEASE_MERGE_MSG')
  writeFileSync(path, `${message}\n`)
  try {
    run(`git merge ${branch} --no-ff -F ${JSON.stringify(path)}`)
  } finally {
    rmSync(path, { force: true })
  }
}

/**
 * Create an annotated tag from a message file.
 * @param name - the tag name.
 * @param message - subject and optional body.
 */
function annotatedTag(name, message) {
  const path = join(ROOT, '.git', 'RELEASE_TAG_MSG')
  writeFileSync(path, `${message}\n`)
  try {
    run(`git tag -a ${name} -F ${JSON.stringify(path)}`)
  } finally {
    rmSync(path, { force: true })
  }
}

/**
 * Read command-line flags.
 * @param argv - arguments after the script name.
 * @returns the parsed options.
 */
function parseArgs(argv) {
  const options = {
    bump: undefined,
    version: undefined,
    message: undefined,
    workBranch: 'dev',
    mainBranch: 'main',
    yes: false,
    push: true,
    publish: true,
    dryRun: false,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    const value = () => {
      const next = argv[i + 1]
      if (next === undefined || next.startsWith('-')) abort(`${arg} needs a value`)
      i += 1
      return next
    }
    if (arg === '--bump') options.bump = value()
    else if (arg === '--version') options.version = value()
    else if (arg === '--message' || arg === '-m') options.message = value()
    else if (arg === '--branch') options.workBranch = value()
    else if (arg === '--main') options.mainBranch = value()
    else if (arg === '--yes' || arg === '-y') options.yes = true
    else if (arg === '--no-push') options.push = false
    else if (arg === '--skip-publish') options.publish = false
    else if (arg === '--dry-run') options.dryRun = true
    else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/release.mjs [--bump patch|minor|major | --version X.Y.Z] [--message "..."]')
      console.log('                            [--branch dev] [--main main] [--yes] [--no-push] [--skip-publish] [--dry-run]')
      process.exit(0)
    } else abort(`unknown argument ${arg}`)
  }
  if (options.bump === undefined && options.version === undefined) {
    abort('say what to release: --bump patch|minor|major, or --version X.Y.Z')
  }
  if (options.bump !== undefined && options.version !== undefined) {
    abort('--bump and --version are alternatives; pass one')
  }
  if (options.bump !== undefined && !['patch', 'minor', 'major'].includes(options.bump)) {
    abort(`--bump takes patch, minor, or major; got ${options.bump}`)
  }
  return options
}

/**
 * Compute the next version without touching the working tree.
 * @param current - the version now in package.json.
 * @param options - the parsed flags.
 * @returns the version to release.
 */
function nextVersion(current, options) {
  if (options.version !== undefined) {
    if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(options.version)) {
      abort(`not a SemVer version: ${options.version}`)
    }
    return options.version
  }
  const [major, minor, patch] = current.split('-')[0].split('.').map(Number)
  if (options.bump === 'major') return `${major + 1}.0.0`
  if (options.bump === 'minor') return `${major}.${minor + 1}.0`
  return `${major}.${minor}.${patch + 1}`
}

// ── Checks ──────────────────────────────────────────────────────────────────

const options = parseArgs(process.argv.slice(2))
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
const target = nextVersion(pkg.version, options)
const tag = `v${target}`

phase('检查前置条件')

// The branch must exist, and the main branch must not be the work branch.
if (run(`git rev-parse --verify ${options.workBranch}`, { allowFail: true }) === undefined) {
  abort(`分支 ${options.workBranch} 不存在`)
}
if (run(`git rev-parse --verify ${options.mainBranch}`, { allowFail: true }) === undefined) {
  abort(`分支 ${options.mainBranch} 不存在`)
}
if (options.workBranch === options.mainBranch) {
  abort('--branch 和 --main 不能相同')
}
step(`分支 ${options.workBranch} → ${options.mainBranch}`)

// A rebase, merge, or cherry-pick in progress would be committed by mistake.
const gitDir = run('git rev-parse --git-dir')
for (const marker of ['rebase-merge', 'rebase-apply', 'MERGE_HEAD', 'CHERRY_PICK_HEAD']) {
  if (existsSync(join(ROOT, gitDir, marker))) abort(`有未完成的 git 操作（${marker}），先处理掉`)
}
step('没有进行中的 git 操作')

// A local tag would make `npm version` fail deep in the run.
if (run(`git tag -l ${tag}`) !== '') {
  abort(`标签 ${tag} 已存在；换一个版本，或先删除它（git tag -d ${tag}）`)
}
step(`标签 ${tag} 未被占用`)

// The version must be new to npm, or publish fails at the very end.
const published = run(`npm view ${pkg.name}@${target} version`, { allowFail: true })
if (published !== undefined && published !== '') abort(`${pkg.name}@${target} 已经发布过了，换个版本`)
step(`${pkg.name}@${target} 在 npm 上不存在`)

// Publishing needs a logged-in npm user.
const user = run('npm whoami', { allowFail: true })
if (options.publish && (user === undefined || user === '')) abort('npm 未登录：先运行 npm login')
if (options.publish) step(`npm 已登录为 ${user}`)

// The changelog is a precondition, not something the script can write: only a
// human knows what changed. Checking it here means a missing entry costs nothing.
phase('检查变更记录')
let changelogReady = true
try {
  runLive(`node scripts/verify-package.mjs --changelog ${target}`)
} catch {
  changelogReady = false
  const howTo = `README.md 还没有 ${target} 的变更记录：\n\n`
    + `     | **${target}** | 本次改动摘要 |\n\n`
    + `   位置：README.md 的「## 版本历史」表格顶部。`
  // A dry run still shows the plan; only a real run must stop here.
  if (!options.dryRun && options.yes) abort(howTo)
  console.warn(`\n  ! ${howTo}`)
}

// The package must pass its own guards before anything is committed.
phase('自检')
try {
  runLive('node scripts/verify-package.mjs')
} catch {
  abort('自检失败，见上面的问题')
}

// ── Plan ────────────────────────────────────────────────────────────────────

const dirty = run('git status --porcelain') !== ''

// A message is generated from the diff unless the author supplies one. Either way
// it must read as a conventional commit before anything is written.
if (dirty) {
  if (options.message === undefined) {
    options.message = generateMessage(ROOT)
    if (options.message === undefined) abort('工作区有改动，但无法从差异生成提交信息；请用 --message 指定')
  }
  const problems = checkMessage(options.message)
  if (problems.length > 0) {
    abort(`提交信息不合规范：\n${problems.map(item => `     · ${item}`).join('\n')}\n\n`
      + '   用 --message 覆盖自动生成的信息。')
  }
}

phase('计划')
console.log(`  版本      ${pkg.version} → ${target}`)
console.log(`  标签      ${tag}`)
console.log(`  分支      ${options.workBranch} → ${options.mainBranch}`)
console.log(`  发布 npm  ${options.publish ? '是' : '否'}`)
console.log(`  推送远端  ${options.push ? '是' : '否'}`)
console.log(`  工作区    ${dirty ? '有未提交改动（会一并提交）' : '干净'}`)
console.log(`  变更记录  ${changelogReady ? '已写' : '缺失（真跑会被中止）'}`)
if (dirty) console.log(`  工作提交  ${options.message.split('\n')[0]}`)

if (options.dryRun || !options.yes) {
  if (!options.yes) console.log('\n这是预演。加 --yes 才会真正执行。')
  process.exit(0)
}

// ── Release ─────────────────────────────────────────────────────────────────

try {
  phase(`切到 ${options.workBranch}`)
  run(`git checkout ${options.workBranch}`)
  step(`当前分支 ${run('git rev-parse --abbrev-ref HEAD')}`)

  // The author's work lands first, under its own message: the version bump below
  // must not be mixed into it.
  phase('提交工作分支')
  if (options.message !== undefined) {
    commitWith(options.message)
    step(run('git log --oneline -1'))
  } else {
    info('工作区干净，无需提交')
  }

  phase('升级版本')
  run(`npm version ${target} --no-git-tag-version`)
  step(`package.json → ${target}`)

  phase('同步市场索引')
  runLive('node scripts/sync-index.mjs')
  step('docs/index.json 已对齐')

  // The changelog entry is the release note; reuse it as the commit body so the
  // history explains the version instead of restating it.
  const entry = changelogEntry(ROOT, target, 'en')
  phase('提交版本变更')
  commitWith(releaseMessage(target, entry), ['package.json', 'docs/index.json'])
  applied.push(`${options.workBranch} 提交 chore(release): ${tag}`)
  step(run('git log --oneline -1'))

  if (options.push) {
    phase(`推送 ${options.workBranch}`)
    runLive(`git push origin ${options.workBranch}`)
    step(`origin/${options.workBranch} 已更新`)
  } else info('跳过推送')

  phase(`合并到 ${options.mainBranch}`)
  run(`git checkout ${options.mainBranch}`)
  mergeWith(
    releaseMessage(target, entry, [`Brings ${pkg.name}@${target} from ${options.workBranch} into ${options.mainBranch}.`],
      `chore(release): merge ${options.workBranch} into ${options.mainBranch} (v${target})`),
    options.workBranch,
  )
  applied.push(`${options.mainBranch} 合并 ${options.workBranch}`)
  step(run('git log --oneline -1'))

  if (options.publish) {
    phase('发布到 npm')
    runLive('npm publish --access public')
    applied.push(`npm 已发布 ${pkg.name}@${target}`)
    step(`${pkg.name}@${target} 已上架`)

    // postpublish rewrites the index with the real release time; keep it.
    phase('记录真实发布时间')
    if (run('git status --porcelain') !== '') {
      commitWith(`chore(release): align publish time for v${target}\n\n`
        + '`postpublish` rewrites the market index timestamp with the instant npm recorded.')
      applied.push(`${options.mainBranch} 提交发布时间校准`)
      step(run('git log --oneline -1'))
    } else {
      step('索引无需校准')
    }
  }

  phase('打标签')
  const existing = run(`git tag -l ${tag}`)
  if (existing !== '') abort(`标签 ${tag} 已存在`)
  // An annotated tag is a release note, not a bookmark: `git show v1.2.3` should
  // say what shipped without a second lookup.
  annotatedTag(tag, releaseMessage(target, entry, [`来源：${pkg.name}@${target}`], `${pkg.name} ${target}`))
  applied.push(`标签 ${tag}`)
  step(tag)

  if (options.push) {
    phase('推送主分支与标签')
    runLive(`git push origin ${options.mainBranch}`)
    runLive(`git push origin ${tag}`)
    applied.push(`已推送 ${options.mainBranch} 与 ${tag}`)
    step(`${options.mainBranch} + ${tag} 已推送`)

    phase(`回合同步 ${options.workBranch}`)
    run(`git checkout ${options.workBranch}`)
    // main may hold commits the work branch has not seen (a hotfix, the release
    // itself); merge it back so both branches end the run aligned.
    mergeWith(`chore(release): sync ${tag} back to ${options.workBranch}\n\n`
      + `${options.mainBranch} holds this release's commits: version, market index, and publish time.`,
    options.mainBranch)
    runLive(`git push origin ${options.workBranch}`)
    step(`${options.workBranch} 已对齐并推送`)
  } else {
    phase(`回合同步 ${options.workBranch}`)
    run(`git checkout ${options.workBranch}`)
    mergeWith(`chore(release): sync ${tag} back to ${options.workBranch}\n\n`
      + `${options.mainBranch} holds this release's commits: version, market index, and publish time.`,
    options.mainBranch)
    step(`${options.workBranch} 已对齐（未推送）`)
    info('本地已打标签，需要时手动 push')
  }
} catch (error) {
  if (applied.some(item => item.startsWith('npm 已发布'))) failAfterPublish(error.message)
  abort(error.message)
}

phase('完成')
console.log(`  ${pkg.name}@${target}`)
console.log(`  标签 ${tag}`)
if (options.publish) console.log(`  npm: https://www.npmjs.com/package/${pkg.name}/v/${target}`)
console.log(`  市场: https://zyx134.github.io/${pkg.name}/index.json`)
