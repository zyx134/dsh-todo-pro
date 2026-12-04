#!/usr/bin/env node
/**
 * Check what a publish would actually ship.
 *
 * Two failures are cheap to make and expensive to notice: a `meta.detail` file
 * that names a path the tarball does not carry (DSH refuses the detail page
 * instead of falling back to the README), and an index that disagrees with the
 * package version.
 *
 * Usage: node scripts/verify-package.mjs
 * Exit codes: 0 all good, 1 a check failed.
 *
 * @module verify-package
 */

import { readFileSync, existsSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { changelogEntry } from './lib/commit.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const problems = []
const notes = []

/** Record a failed check. */
const fail = message => { problems.push(message) }
/** Record a passing check. */
const ok = message => { notes.push(message) }

const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))

/**
 * Report whether the README explains one version, in every language it ships.
 * @param version - the version to look for.
 * @returns true when each language has a usable entry.
 */
function checkChangelog(version) {
  let ok = true
  for (const language of ['zh', 'en']) {
    const entry = changelogEntry(ROOT, version, language)
    if (entry === undefined) {
      console.error(`  ✗ README.md 的 ${language === 'zh' ? '「## 版本历史」' : '"## Version history"'} 缺少 ${version} 的条目`)
      console.error(`    补一行：| **${version}** | ${language === 'zh' ? '本次改动摘要' : 'what changed'} |`)
      ok = false
      continue
    }
    if (entry.length < 4) {
      console.error(`  ✗ README.md 中 ${version} 的 ${language} 变更记录过短`)
      ok = false
      continue
    }
    console.log(`  ✓ changelog(${language}): ${version} 已记录`)
  }
  return ok
}

/**
 * Compare two versions by their numeric parts.
 * @param a - a version such as `1.2.3`.
 * @param b - the version to compare against.
 * @returns negative, zero, or positive as `a` sorts before, with, or after `b`.
 */
function compareVersions(a, b) {
  const parse = text => String(text).split('-')[0].split('.').map(Number)
  const left = parse(a)
  const right = parse(b)
  for (let i = 0; i < 3; i += 1) {
    const delta = (left[i] ?? 0) - (right[i] ?? 0)
    if (delta !== 0) return delta
  }
  return 0
}

/**
 * Read the versions one changelog table lists, newest first.
 * @param language - 'zh' or 'en'.
 * @returns the versions in table order.
 */
function listedVersions(language) {
  const path = join(ROOT, 'README.md')
  if (!existsSync(path)) return []
  const readme = readFileSync(path, 'utf8')
  const heading = language === 'zh' ? '## 版本历史' : '## Version history'
  const at = readme.indexOf(heading)
  if (at < 0) return []
  const rest = readme.slice(at + heading.length)
  const end = rest.search(/\n---|\n## /u)
  const section = end < 0 ? rest : rest.slice(0, end)
  // Only the version cell counts: a row is `| **1.2.3** | what changed |`.
  return [...section.matchAll(/^\|\s*\*{0,2}(\d+\.\d+\.\d+)\*{0,2}\s*\|/gmu)].map(match => match[1])
}

/**
 * Refuse a changelog that plans more than one release ahead.
 *
 * A release publishes exactly one version, so at most one entry may sit above the
 * package version — the one about to ship — and it must be the newest row. Two
 * such rows is how a version gets written that no `npm publish` will ever carry.
 * @returns true when the plan is consistent with the package version.
 */
function checkChangelogPlan() {
  let ok = true
  for (const language of ['zh', 'en']) {
    const versions = listedVersions(language)
    const label = language === 'zh' ? '版本历史' : 'Version history'
    if (versions.length === 0) {
      console.error(`  ✗ README.md 的「${label}」没有可识别的版本条目`)
      ok = false
      continue
    }
    const ahead = versions.filter(version => compareVersions(version, pkg.version) > 0)
    if (ahead.length === 0) {
      ok = true && ok
      continue
    }
    if (ahead.length > 1) {
      console.error(`  ✗ README.md 的「${label}」有多条未发布版本：${ahead.join(', ')}（当前 ${pkg.version}）`)
      console.error('    一次发布只带一个版本；把多出来的合并进下一条，或删掉。')
      ok = false
      continue
    }
    if (versions[0] !== ahead[0]) {
      console.error(`  ✗ README.md 的「${label}」未发布版本 ${ahead[0]} 不在最上面（首行是 ${versions[0]}）`)
      ok = false
      continue
    }
  }
  if (ok) {
    const planned = listedVersions('zh')[0]
    ok = true
    console.log(compareVersions(planned, pkg.version) > 0
      ? `  ✓ changelog plan: 待发布 ${planned}，当前 ${pkg.version}`
      : `  ✓ changelog plan: 无未发布条目（当前 ${pkg.version}）`)
  }
  return ok
}

// `--changelog <version>` checks one entry and nothing else.
const changelogArg = process.argv.indexOf('--changelog')
if (changelogArg >= 0) {
  const version = process.argv[changelogArg + 1]
  if (version === undefined) { console.error('--changelog needs a version'); process.exit(1) }
  process.exit(checkChangelog(version) ? 0 : 1)
}

// 1) The tarball's file list, without writing it.
let shipped
try {
  const json = execSync('npm pack --dry-run --json', { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  shipped = new Set(JSON.parse(json)[0].files.map(file => file.path))
  ok(`tarball: ${shipped.size} files`)
} catch (error) {
  fail(`npm pack --dry-run failed: ${error.message}`)
  shipped = new Set()
}

// 2) Every locale detail pointer must resolve inside the tarball.
for (const [language, name] of [['zh', 'zh.json'], ['en', 'en.json']]) {
  const path = join(ROOT, 'locale', name)
  if (!existsSync(path)) { fail(`locale/${name} is missing`); continue }
  const detail = JSON.parse(readFileSync(path, 'utf8')).meta?.detail
  if (detail === undefined) {
    ok(`${language}: no meta.detail, DSH falls back to the README`)
    continue
  }
  if (shipped.has(detail)) ok(`${language}: meta.detail ${detail} ships`)
  else fail(`${language}: meta.detail "${detail}" is not in the tarball — the detail page will fail`)
}

// 3) A detail pointer without a README fallback leaves nothing to show.
if (!shipped.has('README.md') && !shipped.has('readme.md')) {
  fail('no README.md in the tarball, so a missing meta.detail has no fallback')
} else {
  ok('README.md ships (detail fallback)')
}

// 4) The bundle patch must name the package.
const patchPath = join(ROOT, 'cordis.patch.yml')
if (!existsSync(patchPath)) fail('cordis.patch.yml is missing')
else {
  const patch = readFileSync(patchPath, 'utf8')
  if (patch.includes(pkg.name)) ok(`cordis.patch.yml names ${pkg.name}`)
  else fail(`cordis.patch.yml does not name ${pkg.name}`)
}

// 5) The market index must agree with the package.
const indexPath = join(ROOT, 'docs', 'index.json')
if (!existsSync(indexPath)) fail('docs/index.json is missing')
else {
  const index = JSON.parse(readFileSync(indexPath, 'utf8'))
  const entry = index.plugins?.find(plugin => plugin.name === pkg.name)
  if (entry === undefined) fail(`docs/index.json has no entry for ${pkg.name}`)
  else if (entry.versions[0].version !== pkg.version) {
    fail(`index version ${entry.versions[0].version} ≠ package ${pkg.version} (run npm run sync-index)`)
  } else ok(`index agrees: ${pkg.name}@${pkg.version}`)
}

// 6) The README must describe this release before it ships: a version nobody can
//    read about is a version nobody can decide to upgrade to.
if (!checkChangelog(pkg.version)) fail('README.md 缺少本次版本的变更记录')
if (!checkChangelogPlan()) fail('README.md 的版本计划与 package.json 不一致')

// 7) Publishable at all.
if (pkg.private === true) fail('"private": true blocks npm publish')
else ok('not private')
for (const field of ['license', 'author', 'repository', 'engines']) {
  if (pkg[field] === undefined) fail(`package.json lacks "${field}"`)
}

for (const note of notes) console.log(`  ✓ ${note}`)
for (const problem of problems) console.error(`  ✗ ${problem}`)
console.log(problems.length === 0 ? '\n✓ package is ready to publish' : `\n✗ ${problems.length} problem(s)`)
process.exit(problems.length === 0 ? 0 : 1)
