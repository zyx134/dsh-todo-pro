#!/usr/bin/env node
/**
 * Keep `docs/index.json` in step with `package.json`.
 *
 * The market index repeats the package version and needs an exact publish time,
 * and both drift the moment a release happens. This script reads the truth from
 * npm when the version is published, and from the clock when it is not, then
 * validates the result with DSH's own index validator.
 *
 * Usage:
 *   node scripts/sync-index.mjs             # sync, using npm's time when known
 *   node scripts/sync-index.mjs --check     # fail if the index is out of step
 *   node scripts/sync-index.mjs --stamp 1796348611
 *   node scripts/sync-index.mjs --stamp 2026-12-04T01:43:31Z
 *
 * Exit codes: 0 success, 1 out of step (--check) or invalid index.
 *
 * @module sync-index
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PACKAGE_PATH = join(ROOT, 'package.json')
const INDEX_PATH = join(ROOT, 'docs/index.json')

/** Where DSH installs its own index validator. */
const VALIDATOR_CANDIDATES = [
  '@deepseek-ai/dsh-plugin-market-index',
  '/usr/local/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-plugin-market-index/lib/index.js',
]

/**
 * Read command-line flags.
 * @param argv - arguments after the script name.
 * @returns the parsed flags.
 */
function parseArgs(argv) {
  const flags = { check: false, stamp: undefined }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--check') flags.check = true
    else if (arg === '--stamp') {
      const value = argv[i + 1]
      if (value === undefined) fail('--stamp needs a value')
      flags.stamp = value
      i += 1
    } else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/sync-index.mjs [--check] [--stamp <epoch|ISO>]')
      process.exit(0)
    } else fail(`unknown argument ${arg}`)
  }
  return flags
}

/**
 * Report a problem and stop.
 * @param message - the reason.
 */
function fail(message) {
  console.error(`✗ ${message}`)
  process.exit(1)
}

/**
 * Ask npm when one version was published.
 *
 * A version published seconds ago is not reported yet — the registry answers
 * `E404` until its metadata settles — so the lookup retries briefly. Without
 * this, a `postpublish` run records an estimate instead of the real time.
 * @param name - package name.
 * @param version - exact version.
 * @param attempts - how many times to ask.
 * @returns the publish instant, or undefined when npm does not know it.
 */
function publishedAt(name, version, attempts = 6) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const raw = execSync(`npm view ${name} time[${JSON.stringify(version)}] --json`, {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim()
      // npm prints a bare JSON string, quotes included.
      const text = raw.startsWith('"') ? JSON.parse(raw) : raw
      const at = new Date(text)
      if (!Number.isNaN(at.getTime())) return at
    } catch {
      // Not visible yet; wait and ask again.
    }
    if (attempt < attempts - 1) execSync('sleep 5')
  }
  return undefined
}

/**
 * Turn a flag value into an instant.
 * @param value - seconds since the epoch, or an ISO timestamp.
 * @returns the instant.
 */
function parseStamp(value) {
  if (/^\d+$/.test(value)) return new Date(Number(value) * 1000)
  const at = new Date(value)
  if (Number.isNaN(at.getTime())) fail(`not a timestamp: ${value}`)
  return at
}

/**
 * Load the index validator from wherever DSH is installed.
 * @returns the validator, or undefined when it is not reachable.
 */
async function loadValidator() {
  for (const candidate of VALIDATOR_CANDIDATES) {
    try {
      const module = await import(candidate)
      if (typeof module.parseMarketIndex === 'function') return module.parseMarketIndex
    } catch {
      // Try the next candidate.
    }
  }
  return undefined
}

const flags = parseArgs(process.argv.slice(2))

if (!existsSync(INDEX_PATH)) fail(`missing ${INDEX_PATH}`)
const pkg = JSON.parse(readFileSync(PACKAGE_PATH, 'utf8'))
const index = JSON.parse(readFileSync(INDEX_PATH, 'utf8'))

const entry = index.plugins?.find(plugin => plugin.name === pkg.name)
if (entry === undefined) fail(`index has no plugin named "${pkg.name}"`)
const current = entry.versions?.[0]
if (current === undefined) fail(`"${pkg.name}" lists no versions`)

// Version: the package is the source of truth.
const version = pkg.version
const previousVersion = current.version
const previousTimestamp = current.publishTimestamp
const versionStale = previousVersion !== version

// Time, in order of authority: an explicit flag, npm's own publish time (so a
// re-run after publishing corrects an estimate), the timestamp already stored for
// this version, then now.
let stamp
if (flags.stamp !== undefined) stamp = parseStamp(flags.stamp)
else {
  stamp = publishedAt(pkg.name, version)
    ?? (versionStale ? new Date() : new Date(current.publishTimestamp * 1000))
}

const epoch = Math.floor(stamp.getTime() / 1000)
const timeStale = previousTimestamp !== epoch

if (flags.check) {
  const problems = []
  if (versionStale) problems.push(`version ${previousVersion} ≠ package ${version}`)
  if (timeStale) problems.push(`publishTimestamp ${previousTimestamp} ≠ ${epoch} (${stamp.toISOString()})`)
  if (problems.length > 0) {
    console.error('✗ index is out of step:')
    for (const problem of problems) console.error(`    ${problem}`)
    process.exit(1)
  }
  console.log(`✓ index in step: ${pkg.name}@${version} @ ${stamp.toISOString()}`)
  process.exit(0)
}

if (!versionStale && !timeStale) {
  console.log(`✓ nothing to do: ${pkg.name}@${version} @ ${stamp.toISOString()}`)
  process.exit(0)
}

entry.versions[0].version = version
entry.versions[0].publishTimestamp = epoch

// Validate exactly the way DSH will, against the URL the file is served from.
const validate = await loadValidator()
if (validate === undefined) {
  console.warn('! validator not found; wrote the index without checking it')
} else {
  const servedAt = 'https://zyx134.github.io/dsh-todo-pro/index.json'
  try {
    validate(structuredClone(index), servedAt)
  } catch (error) {
    fail(`the result would be rejected by DSH: ${error.message}`)
  }
}

writeFileSync(INDEX_PATH, `${JSON.stringify(index, null, 2)}\n`)
console.log(`✓ docs/index.json → ${pkg.name}@${version} @ ${stamp.toISOString()}`)
console.log(`  ${versionStale ? `version ${previousVersion} → ${version}` : 'version unchanged'}`)
console.log(`  ${timeStale ? `publishTimestamp ${previousTimestamp} → ${epoch}` : 'time unchanged'}`)
