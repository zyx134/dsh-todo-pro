#!/usr/bin/env node
/**
 * Check commit messages on demand.
 *
 * The hook stops a bad message as it is written; this checks messages that are
 * already in the history, which is how a repository with older sloppy commits gets
 * reviewed before a release.
 *
 * Usage:
 *   npm run check:commit -- "feat(panel): add week view drag"
 *   npm run check:commit -- --range HEAD~5..HEAD
 *   npm run check:commit -- --last 10
 *
 * Exit codes: 0 all acceptable, 1 a message failed.
 *
 * @module check-commit
 */

import { execSync } from 'node:child_process'
import { checkMessage } from './lib/commit.mjs'

/**
 * Read all of argv as a literal message when no flag is given.
 * @param argv - arguments after the script name.
 * @returns the message, or undefined when a flag form is used.
 */
function literalMessage(argv) {
  if (argv.length === 0 || argv[0].startsWith('-')) return undefined
  return argv.join(' ')
}

/**
 * Read recent commit messages.
 * @param revRange - a git revision range or a count.
 * @returns one message per commit.
 */
function messagesOf(revRange) {
  // `%x00` separates records, `%x1f` the subject from the body.
  const raw = execSync(`git log --format=%s%x1f%b%x00 ${revRange}`, { encoding: 'utf8' })
  return raw.split('\0').map(entry => entry.trim()).filter(entry => entry !== '')
    .map(entry => {
      const [subject, body = ''] = entry.split('\x1f')
      return body.trim() === '' ? subject : `${subject}\n\n${body.trim()}`
    })
}

const argv = process.argv.slice(2)

let messages
let label

const literal = literalMessage(argv)
if (literal !== undefined) {
  messages = [literal]
  label = '输入的信息'
} else {
  const rangeAt = argv.indexOf('--range')
  const lastAt = argv.indexOf('--last')
  if (rangeAt >= 0) {
    const range = argv[rangeAt + 1]
    if (range === undefined) { console.error('--range 需要一个范围，如 HEAD~5..HEAD'); process.exit(1) }
    messages = messagesOf(range)
    label = `范围 ${range}`
  } else if (lastAt >= 0) {
    const count = Number(argv[lastAt + 1] ?? 10)
    if (!Number.isInteger(count) || count <= 0) { console.error('--last 需要一个正整数'); process.exit(1) }
    messages = messagesOf(`-${count}`)
    label = `最近 ${count} 条`
  } else {
    console.error('用法：')
    console.error('  npm run check:commit -- "feat(panel): add week view drag"')
    console.error('  npm run check:commit -- --range HEAD~5..HEAD')
    console.error('  npm run check:commit -- --last 10')
    process.exit(1)
  }
}

let failed = 0
console.log(`检查 ${label}，共 ${messages.length} 条\n`)
for (const message of messages) {
  const subject = message.split('\n')[0]
  const problems = checkMessage(message)
  if (problems.length === 0) {
    console.log(`  ✓ ${subject}`)
    continue
  }
  failed += 1
  console.log(`  ✗ ${subject}`)
  for (const problem of problems) console.log(`      · ${problem}`)
}

console.log(failed === 0 ? '\n✓ 全部符合规范' : `\n✗ ${failed} 条需要修改`)
process.exit(failed === 0 ? 0 : 1)
