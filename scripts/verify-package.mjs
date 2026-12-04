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
