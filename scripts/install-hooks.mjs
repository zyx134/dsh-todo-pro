#!/usr/bin/env node
/**
 * Point this clone at `.githooks/`, so the commit-message rule applies.
 *
 * The hooks live in the repository and are enabled with `core.hooksPath`; `.git/hooks`
 * is never written, which keeps the setup reproducible for anyone who clones.
 *
 * Usage: npm run hooks
 *
 * @module install-hooks
 */

import { execSync } from 'node:child_process'
import { chmodSync, readdirSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const HOOKS = join(ROOT, '.githooks')

if (!existsSync(HOOKS)) {
  console.error('✗ 没有 .githooks 目录')
  process.exit(1)
}

// Hook scripts must be executable, and a fresh clone may not preserve the bit.
for (const name of readdirSync(HOOKS)) chmodSync(join(HOOKS, name), 0o755)

execSync('git config core.hooksPath .githooks', { cwd: ROOT, stdio: 'inherit' })
console.log('✓ 已启用 .githooks（core.hooksPath = .githooks）')
for (const name of readdirSync(HOOKS)) console.log(`  · ${name}`)
