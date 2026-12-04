/**
 * Write a commit message from what actually changed.
 *
 * Nobody wants to hand-write "chore: update files", and a generic subject is worth
 * less than no subject at all. This reads the working tree and the staged diff and
 * describes them: the areas touched become the scope, the kind of change becomes the
 * type, and the body lists the files and the symbols they gained or lost.
 *
 * The result is deterministic and never claims intent it cannot see: it says what
 * moved, in English, in conventional-commit shape. Pass `--message` to override.
 *
 * @module detect-message
 */

import { execSync } from 'node:child_process'

/** Where a path lives, as a human says it. Order matters: first match wins. */
const AREAS = [
  { scope: 'panel', test: /^client\.js$/u, label: 'panel' },
  { scope: 'host', test: /^index\.js$/u, label: 'host' },
  { scope: 'locale', test: /^locale\//u, label: 'locale' },
  { scope: 'release', test: /^(?:scripts\/|\.githooks\/)/u, label: 'release tooling' },
  { scope: 'docs', test: /^(?:README|docs\/|PUBLISH)/u, label: 'docs' },
  { scope: 'market', test: /^docs\/index\.json$/u, label: 'market index' },
  { scope: 'package', test: /^package\.json$/u, label: 'package' },
  { scope: 'assets', test: /\.svg$/u, label: 'assets' },
]

/** Paths that describe the project rather than its behaviour. */
const NON_CODE = /^(?:README|docs\/|\.githooks\/)/u

/**
 * Whether a path carries behaviour, so its declarations are worth naming.
 * @param path - repository-relative path.
 * @returns true for program source.
 */
function isCode(path) {
  return /\.[cm]?js$/u.test(path) || path.startsWith('.githooks/')
}

/**
 * Run a git command and return its output, or '' when it fails.
 * @param command - the command after `git`.
 * @param root - repository root.
 * @returns stdout.
 */
function git(command, root) {
  try {
    return execSync(`git ${command}`, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return ''
  }
}

/**
 * Run a git command keeping line layout intact.
 *
 * `status --porcelain` puts a two-column status before each path, and the first
 * column is often a space: trimming the whole output would shift the first path.
 * @param command - the command after `git`.
 * @param root - repository root.
 * @returns stdout with trailing newlines removed only.
 */
function gitLines(command, root) {
  try {
    return execSync(`git ${command}`, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .replace(/\n+$/u, '')
  } catch {
    return ''
  }
}

/**
 * Resolve one path to its area.
 * @param path - repository-relative path.
 * @returns the area, or a fallback derived from the directory.
 */
function areaOf(path) {
  for (const area of AREAS) if (area.test.test(path)) return area
  const top = path.split('/')[0]
  return { scope: top === path ? 'repo' : top, label: top }
}

/**
 * Pull the names a diff adds or removes.
 *
 * Function names, exported constants, switch cases, and slot registrations are what
 * a reader looks for first; the raw line count says nothing on its own.
 * @param diff - unified diff text.
 * @returns added and removed symbol names.
 */
function symbolsOf(diff) {
  const added = new Set()
  const removed = new Set()
  const patterns = [
    /^[+-]\s*export (?:async )?function (\w+)/u,
    /^[+-]\s*(?:export )?const (\w+) = /u,
    /^[+-]\s*function (\w+)\s*\(/u,
    /^[+-]\s*case '([\w.]+)':/u,
    /^[+-]\s*(?:export )?const (\w+) = \{/u,
  ]
  for (const line of diff.split('\n')) {
    if (!/^[+-]/u.test(line) || /^(\+\+\+|---)/u.test(line)) continue
    for (const pattern of patterns) {
      const match = pattern.exec(line)
      if (match === null) continue
      const name = match[1]
      // Boilerplate names carry no information about the change.
      if (['undefined', 'null', 'true', 'false'].includes(name)) break
      ;(line.startsWith('+') ? added : removed).add(name)
      break
    }
  }
  // A name in both sets did not really change.
  for (const name of added) if (removed.has(name)) { added.delete(name); removed.delete(name) }
  return { added: [...added], removed: [...removed] }
}

/**
 * Read the pending change.
 * @param root - repository root.
 * @returns files by area, with counts and symbols.
 */
export function detectChanges(root) {
  // Tracked paths, by their two-letter status.
  const status = gitLines('status --porcelain -uall', root)
  const entries = status.split('\n').filter(line => line.trim() !== '').map(line => {
    const code = line.slice(0, 2).trim()
    // Renames arrive as `old -> new`; the new path is what ships.
    const path = line.slice(3).includes(' -> ') ? line.slice(3).split(' -> ')[1] : line.slice(3)
    return { code, path }
  })

  // New files are untracked, so their symbol names come from the file itself.
  const untracked = new Set(entries.filter(entry => entry.code === '??').map(entry => entry.path))
  const diff = git('diff HEAD -- .', root)
  const perFile = new Map()

  for (const entry of entries) {
    if (untracked.has(entry.path) && entry.path.endsWith('/')) continue
    perFile.set(entry.path, { path: entry.path, code: entry.code, added: 0, removed: 0, symbols: { added: [], removed: [] } })
  }

  // Split the diff per file so each gets its own symbols.
  let current
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) {
      // Split on the last ` b/`: a filename may itself contain ` b/`.
      const at = line.lastIndexOf(' b/')
      const path = at < 0 ? '' : line.slice(at + 3)
      current = perFile.get(path) ?? null
      if (current === null && path !== '') {
        current = { path, code: 'M', added: 0, removed: 0, symbols: { added: [], removed: [] } }
        perFile.set(path, current)
      }
      continue
    }
    if (current === undefined || current === null) continue
    if (line.startsWith('+') && !line.startsWith('+++')) current.added += 1
    else if (line.startsWith('-') && !line.startsWith('---')) current.removed += 1
  }

  // Symbols only come from code. Prose and JSON happen to contain words shaped like
  // declarations; quoting them back is noise.
  for (const [path, file] of perFile) {
    if (!isCode(path)) continue
    if (file.symbols.added.length > 0 || file.symbols.removed.length > 0) continue
    if (!file.code.includes('?') && file.added + file.removed > 0) continue
    const chunk = diff.split(`diff --git a/${path} b/${path}`)[1]
    if (chunk !== undefined) {
      file.symbols = symbolsOf(chunk.split('\ndiff --git ')[0])
      continue
    }
    // A new file has no diff; read it.
    const text = readIfExists(root, path)
    if (text !== '') file.symbols = symbolsOf(text.split('\n').map(line => `+${line}`).join('\n'))
  }

  return [...perFile.values()].filter(file => !file.path.endsWith('/'))
}

/**
 * Read a file when git cannot.
 * @param root - repository root.
 * @param path - relative path.
 * @returns the text, or ''.
 */
function readIfExists(root, path) {
  try {
    return execSync(`cat ${JSON.stringify(path)}`, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  } catch {
    return ''
  }
}

/**
 * Classify the change into a conventional-commit type.
 * @param files - the detected files.
 * @returns the type.
 */
export function detectType(files) {
  const code = files.filter(file => !NON_CODE.test(file.path) && !file.path.endsWith('.svg'))
  const created = files.filter(file => file.code.includes('?') || file.code === 'A')
  const deleted = files.filter(file => file.code === 'D')

  if (code.length === 0) return 'docs'
  // Only removals is a cleanup, not a feature.
  if (created.length === 0 && deleted.length === files.length) return 'chore'
  // A new file that ships behaviour is a feature; a new doc is docs.
  if (created.some(file => /^(?:scripts|\.githooks)\//u.test(file.path))) return 'feat'
  if (created.length > 0) return 'feat'
  // Mostly removals with a net shrink is a refactor.
  const added = code.reduce((sum, file) => sum + file.added, 0)
  const removed = code.reduce((sum, file) => sum + file.removed, 0)
  if (removed > added * 1.5 && removed > 10) return 'refactor'
  return 'feat'
}

/**
 * Build the scope list from the areas touched.
 * @param files - the detected files.
 * @returns up to three scope names, most significant first.
 */
function scopesOf(files) {
  const counts = new Map()
  for (const file of files) {
    const area = areaOf(file.path)
    const weight = file.added + file.removed + (file.code.includes('?') ? 50 : 0)
    counts.set(area.scope, (counts.get(area.scope) ?? 0) + weight)
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([scope]) => scope)
}

/**
 * Describe what the change does, in one clause.
 *
 * The subject stays at the level a reader cares about: which part of the project
 * moved and whether it grew. Individual declarations belong in the body — an
 * internal helper name in the subject says nothing about the change.
 * @param type - the conventional-commit type.
 * @param files - the detected files.
 * @returns a short English phrase for the subject.
 */
function phraseOf(type, files) {
  const created = files.filter(file => file.code.includes('?') || file.code === 'A')
  const deleted = files.filter(file => file.code === 'D')
  const code = files.filter(file => isCode(file.path) && !file.path.endsWith('.svg'))

  if (type === 'docs') return created.length > 0 ? 'add documentation' : 'update documentation'
  if (code.length === 0) return created.length > 0 ? 'add project files' : 'update project files'

  // One named declaration in one existing file: name it, it is the change.
  if (created.length === 0 && code.length === 1) {
    const names = code[0].symbols.added
    if (names.length === 1 && names[0].length > 6) {
      const verb = type === 'refactor' ? 'rework' : 'add'
      return `${verb} ${names[0]}`
    }
  }

  // Otherwise describe the areas, in the same order the scope lists them.
  const areas = [...new Set(
    [...files]
      .sort((a, b) => (b.added + b.removed) - (a.added + a.removed))
      .map(file => areaOf(file.path).label),
  )].slice(0, 2)
  if (deleted.length === files.length) return `remove ${formatList(areas)}`
  // "Add" only when the change is mostly new; a handful of edits is an update.
  const verb = type === 'refactor' ? 'rework'
    : created.length * 2 >= files.length ? 'add' : 'update'
  return `${verb} ${formatList(areas)}`
}

/**
 * Join names the way English lists them.
 * @param names - the names.
 * @returns a readable list.
 */
function formatList(names) {
  if (names.length <= 1) return names[0] ?? ''
  if (names.length === 2) return `${names[0]} and ${names[1]}`
  return `${names.slice(0, -1).join(', ')}, and ${names.at(-1)}`
}

/**
 * Build the commit message for the pending change.
 * @param root - repository root.
 * @param options - `type` and `subject` overrides.
 * @returns the message, or undefined when nothing changed.
 */
export function generateMessage(root, options = {}) {
  const files = detectChanges(root)
  if (files.length === 0) return undefined

  const type = options.type ?? detectType(files)
  const scopes = scopesOf(files)
  const phrase = phraseOf(type, files)
  // A scope that the phrase already names would be said twice:
  // `feat(release,docs): add docs and release tooling`. Keep it only when one area
  // is involved, where the phrase cannot otherwise say where the change landed.
  const scope = scopes.length === 1 ? `(${scopes[0]})` : ''
  const subject = options.subject ?? `${type}${scope}: ${phrase}`

  // The body records the evidence the subject compresses.
  const lines = []
  const byArea = new Map()
  for (const file of files) {
    const area = areaOf(file.path)
    if (!byArea.has(area.label)) byArea.set(area.label, [])
    byArea.get(area.label).push(file)
  }
  for (const [label, areaFiles] of [...byArea.entries()].sort((a, b) => b[1].length - a[1].length)) {
    lines.push(`${label}:`)
    for (const file of areaFiles.sort((a, b) => a.path.localeCompare(b.path))) {
      const kind = file.code.includes('?') ? 'new' : file.code === 'D' ? 'removed' : `+${file.added}/-${file.removed}`
      const names = file.symbols.added.length > 0 ? ` — ${file.symbols.added.slice(0, 4).join(', ')}` : ''
      lines.push(`  ${file.path} (${kind})${names}`)
    }
  }

  return `${subject}\n\n${lines.join('\n')}`
}
