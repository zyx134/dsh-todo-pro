#!/usr/bin/env node
/**
 * Run every suite under `tests/host` and `tests/client`.
 *
 * Each suite prints its own summary; this runner reports one line per suite and a
 * final total, so a regression is visible without reading the log. Suites run in
 * separate processes: a client suite installs a stub React on the global object,
 * and one suite must never inherit another's harness.
 *
 * Usage:
 *   node tests/run.mjs              # everything
 *   node tests/run.mjs host         # the host half only
 *   node tests/run.mjs client       # the client half only
 *   node tests/run.mjs host/report  # suites whose path contains "host/report"
 *
 * @module tests/run
 */

import { readdirSync, existsSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join, relative } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..')

/** Suites that only read the local filesystem need no live host. */
const HOST_SUFFIX = '.test.mjs'

/**
 * List the suite files under one directory.
 * @param directory - an absolute directory, or one that does not exist.
 * @returns the absolute paths, sorted.
 */
function suitesIn(directory) {
  if (!existsSync(directory)) return []
  return readdirSync(directory)
    .filter(name => name.endsWith(HOST_SUFFIX))
    .sort()
    .map(name => join(directory, name))
}

const filter = process.argv[2]
const candidates = [
  ...suitesIn(join(HERE, 'host')),
  ...suitesIn(join(HERE, 'client')),
].filter(path => filter === undefined || relative(HERE, path).includes(filter))

if (candidates.length === 0) {
  console.error(filter === undefined
    ? '✗ no suites found under tests/host or tests/client'
    : `✗ no suite matches "${filter}"`)
  process.exit(1)
}

console.log(`Running ${candidates.length} suite(s)\n`)

let passed = 0
const failed = []

for (const path of candidates) {
  const label = relative(HERE, path).replace(/\.test\.mjs$/, '')
  try {
    const { stdout } = await run(process.execPath, [path], { cwd: ROOT, maxBuffer: 32 * 1024 * 1024 })
    // A suite prints a lot; the runner only needs its summary line.
    const summary = stdout.trim().split('\n').filter(Boolean).at(-1) ?? ''
    console.log(`  ✓ ${label.padEnd(34)} ${summary}`)
    passed += 1
  } catch (error) {
    const output = `${error.stdout ?? ''}${error.stderr ?? ''}`.trim()
    console.log(`  ✗ ${label}`)
    for (const line of output.split('\n').slice(-14)) console.log(`      ${line}`)
    failed.push(label)
  }
}

console.log()
if (failed.length === 0) {
  console.log(`✓ ${passed} suite(s) passed`)
  process.exit(0)
}

console.log(`✗ ${failed.length} of ${candidates.length} suite(s) failed:`)
for (const label of failed) console.log(`    ${label}`)
process.exit(1)
