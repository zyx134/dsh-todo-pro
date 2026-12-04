/**
 * Shared rules for what a commit says.
 *
 * A commit message is read far more often than it is written, so both the release
 * script and the `commit-msg` hook use these checks rather than each carrying a
 * copy of the pattern.
 *
 * @module commit
 */

import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

/** Conventional-commit types this project uses. */
export const TYPES = ['feat', 'fix', 'docs', 'refactor', 'perf', 'test', 'build', 'ci', 'chore', 'revert']

/**
 * The rule a subject line must satisfy.
 *
 * `type(scope): summary` — the scope is optional, the summary describes the change
 * rather than naming the files, and the line stays readable in `git log --oneline`.
 */
const SUBJECT = /^(?<type>[a-z]+)(?:\((?<scope>[a-z0-9-]+)\))?(?<breaking>!)?: (?<summary>\S.*)$/u

/**
 * Summaries that describe file churn instead of a change.
 *
 * The rule flags a bare verb ("update", "add") and a verb with a filler object
 * ("update files"), never a verb that carries a real object: "add release tooling"
 * is a summary, "add files" is not.
 */
const BARE_VERB = /^(?:update|updated|change|changed|modify|modified|edit|edited|fix|fixed|add|added|remove|removed|improve|improved|refactor|misc|wip|temp|tmp|test|tests|stuff)$/iu
const FILLER_OBJECT = /^(?:update|updated?|add|added?|change|changed?|fix|fixed?|remove|removed?|improve|improved?)\s+(?:some\s+)?(?:files?|stuff|things?|code|changes?|work|scripts?|docs?|everything)\s*$/iu

/**
 * Validate one commit subject.
 * @param subject - the first line of the message.
 * @returns the problems found, empty when the subject is acceptable.
 */
export function checkSubject(subject) {
  const problems = []
  const text = String(subject ?? '').trim()
  if (text === '') return ['提交信息为空']

  if (text.length > 72) problems.push(`主题行 ${text.length} 字符，超过 72，压缩一下`)

  // The history is written in English: it is read by tooling and by people who may
  // not read Chinese, and the README already carries both languages.
  const cjk = text.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/gu)
  if (cjk !== null) {
    problems.push(`提交信息用英文；检测到中文字符 "${cjk.slice(0, 6).join('')}"`)
  }

  const match = SUBJECT.exec(text)
  if (match === null) {
    return [...problems, `格式应为 type(scope): summary，例如 feat(panel): add week view drag；允许的 type: ${TYPES.join(', ')}`]
  }
  const { type, summary } = match.groups
  if (!TYPES.includes(type)) problems.push(`未知 type "${type}"；允许的：${TYPES.join(', ')}`)
  if (summary.trim().length < 4) problems.push('摘要过短，说清改了什么')
  if (BARE_VERB.test(summary) || FILLER_OBJECT.test(summary)) {
    problems.push(`摘要 "${summary}" 太笼统；说清改变了什么，而不是"更新了某处"`)
  }
  // A summary that only names paths tells a reader nothing on its own.
  if (/^[\w./-]+\.(?:js|mjs|md|json|yml|svg)$/u.test(summary.trim())) {
    problems.push(`摘要 "${summary}" 只写了文件名；描述这个文件的改动`)
  }
  return problems
}

/**
 * Validate a whole commit message.
 * @param message - subject and optional body.
 * @returns the problems found, empty when the message is acceptable.
 */
export function checkMessage(message) {
  const text = String(message ?? '').replace(/\r\n/gu, '\n').trim()
  if (text === '') return ['提交信息为空']
  const [subject, ...rest] = text.split('\n')
  const problems = checkSubject(subject)
  const body = rest.join('\n').trim()
  // A body is optional, but a blank second line is required before one.
  if (body !== '' && rest[0].trim() !== '') problems.push('正文前需要一个空行')
  if (/^(?:Co-authored-by|Signed-off-by):/imu.test(body)) {
    // Trailers are fine; nothing to check.
  }
  return problems
}

/** The heading that opens each language's changelog. */
const CHANGELOG_HEADINGS = { zh: '## 版本历史', en: '## Version history' }

/**
 * Read the README entry for one version.
 *
 * The README carries a changelog per language, so a caller picks the one it needs:
 * the release notes a user reads, and the commit body a developer reads, may not be
 * in the same language.
 * @param root - the package root.
 * @param version - the version to look for.
 * @param language - 'zh' or 'en'.
 * @returns the summary text, or undefined when the README has no entry.
 */
export function changelogEntry(root, version, language = 'zh') {
  const path = join(root, 'README.md')
  if (!existsSync(path)) return undefined
  const readme = readFileSync(path, 'utf8')
  const heading = CHANGELOG_HEADINGS[language]
  if (heading === undefined) return undefined
  const at = readme.indexOf(heading)
  if (at < 0) return undefined
  // The section runs to the next horizontal rule or heading of the same level.
  const rest = readme.slice(at + heading.length)
  const end = rest.search(/\n---|\n## /u)
  const section = end < 0 ? rest : rest.slice(0, end)
  // Rows look like `| **1.2.3** | what changed |`.
  const row = new RegExp(`^\\|\\s*\\*{0,2}${version.replaceAll('.', '\\.')}\\*{0,2}\\s*\\|(.+?)\\|\\s*$`, 'mu')
  const found = row.exec(section)
  if (found === null) return undefined
  const summary = found[1].replace(/\*\*|`/gu, '').trim()
  return summary === '' ? undefined : summary
}

/**
 * Build a release-related message from the changelog.
 *
 * These commits have nothing to explain beyond the release itself, so the body is
 * the entry the human already wrote in the README — one wording, one place. The
 * subject differs per commit so `git log --oneline` stays readable: two commits
 * sharing one subject reads as a duplicate, not as a release.
 * @param version - the released version.
 * @param entry - the changelog summary.
 * @param extra - lines appended after the summary.
 * @param subject - subject line override.
 * @returns the full message.
 */
export function releaseMessage(version, entry, extra = [], subject = `chore(release): v${version}`) {
  const lines = [subject, '']
  if (entry !== undefined) {
    // Wrap the summary so `git log` stays a readable column.
    for (const line of wrap(entry, 70)) lines.push(line)
    lines.push('')
  }
  for (const line of extra) lines.push(line)
  while (lines.at(-1) === '') lines.pop()
  return lines.join('\n')
}

/**
 * Wrap text at a width, on word boundaries where the script allows it.
 * @param text - the text to wrap.
 * @param width - maximum line length.
 * @returns the lines.
 */
function wrap(text, width) {
  const words = text.split(/\s+/u)
  const lines = []
  let line = ''
  for (const word of words) {
    // Chinese text has no spaces; break on length alone in that case.
    if (line !== '' && (line.length + 1 + word.length) > width) {
      lines.push(line)
      line = word
    } else {
      line = line === '' ? word : `${line} ${word}`
    }
  }
  if (line !== '') lines.push(line)
  return lines.flatMap(entry => splitWide(entry, width))
}

/**
 * Split one over-long line by characters, for scripts without spaces.
 * @param text - one line.
 * @param width - maximum length.
 * @returns the pieces.
 */
function splitWide(text, width) {
  if (text.length <= width) return [text]
  const pieces = []
  for (let i = 0; i < text.length; i += width) pieces.push(text.slice(i, i + width))
  return pieces
}
