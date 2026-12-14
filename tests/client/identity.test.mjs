/**
 * Slot identity: the sidebar entry id must equal the main-panel key.
 *
 * The sidebar dispatches by id, so a mismatch leaves a nav row that opens nothing
 * — no error, no log, just a button that does nothing. That is exactly how a
 * rename once shipped broken.
 *
 * @module tests/client/identity.test
 */

import { readFileSync } from 'node:fs'
import { bootClient, checker } from '../harness.mjs'

const { check, finish } = checker('SLOT IDENTITY')
const source = readFileSync(new URL('../../client.js', import.meta.url), 'utf8')

/**
 * The registration fields of one slot, read from the line that names it.
 *
 * Anchoring on `name: '<slot>'` instead of the `register({` call keeps the window
 * inside one registration even when two are adjacent.
 * @param slotName - the slot to read.
 * @returns the registration text.
 */
function registrationOf(slotName) {
  const at = source.indexOf(`name: '${slotName}'`)
  if (at < 0) return ''
  return source.slice(at, at + 220)
}

const mainReg = registrationOf('main')
const sidebarReg = registrationOf('sidebar.panellist')
const settingsReg = registrationOf('settings.section')

const mainKey = /key: '([^']+)'/.exec(mainReg)?.[1]
const sidebarId = /id: '([^']+)'/.exec(sidebarReg)?.[1]
const settingsId = /id: '([^']+)'/.exec(settingsReg)?.[1]

check('主面板有 key', typeof mainKey === 'string' && mainKey !== '', String(mainKey))
check('侧栏有 id', typeof sidebarId === 'string' && sidebarId !== '', String(sidebarId))
check('侧栏 id 与主面板 key 一致', sidebarId === mainKey, `${sidebarId} vs ${mainKey}`)
check('设置页 id 与侧栏一致', settingsId === sidebarId, `${settingsId} vs ${sidebarId}`)

// The route prefix travels with the same name, so nothing addresses a stale path.
const host = readFileSync(new URL('../../index.js', import.meta.url), 'utf8')
const prefix = /const API_PREFIX = '([^']+)'/.exec(host)?.[1]
const fetchPath = /await fetch\('([^']+)'/.exec(source)?.[1]
check('宿主声明了路由', typeof prefix === 'string' && prefix !== '', String(prefix))
check('客户端路由与宿主一致', fetchPath === prefix, `${fetchPath} vs ${prefix}`)
check('路由含插件名', typeof prefix === 'string' && prefix.includes(mainKey), `${prefix} vs ${mainKey}`)

// The locale namespace follows the package name.
const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
const namespace = /const LOCALE_NS = '([^']+)'/.exec(source)?.[1]
check('locale 命名空间与包名一致', namespace === pkg.name, `${namespace} vs ${pkg.name}`)

// The storage domain is deliberately decoupled: a rename must never touch data.
const domain = /const DOMAIN = '([^']+)'/.exec(host)?.[1]
check('存储域与包名解耦', domain !== pkg.name && domain === 'dsh_todo', `${domain} vs ${pkg.name}`)

// ---- Registration actually happens ---------------------------------------

console.log('=== 注册行为 ===')
const { registrations, registrationFor } = bootClient({ values: {} })
check('注册了三个槽位', registrations.length === 3,
  JSON.stringify(registrations.map(item => item.name)))
check('注册了主面板', registrationFor('main') !== undefined)
check('注册了侧栏', registrationFor('sidebar.panellist') !== undefined)
check('注册了设置页', registrationFor('settings.section') !== undefined)
check('每个槽位都有组件',
  registrations.every(item => typeof item.component === 'function'),
  JSON.stringify(registrations.map(item => typeof item.component)))

// A locale service that throws on use must not take the registrations down with
// it: the panel degrades to the Chinese source text.
const throwingLocale = {
  get register() { throw new Error('no locale') },
  bind() { throw new Error('no locale') },
  subscribe() { throw new Error('no locale') },
}
const { registrations: degraded } = bootClient({ values: {}, locale: throwingLocale })
check('locale 抛错时仍注册三个槽位', degraded.length === 3, String(degraded.length))

// ---- No stale identity ---------------------------------------------------

console.log('=== 无旧标识 ===')
check('源码无旧 key', !/key: 'dsh-todo'/.test(source), 'stale key present')
check('源码无旧路由', !/\/dsh-todo\/api/.test(source), 'stale route present')
const staleNames = [...host.matchAll(/'(dsh-todo)'/g)]
check('宿主无旧包名', staleNames.length === 0, `found ${staleNames.length}`)

finish()
