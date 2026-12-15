/**
 * The plugin must keep working across DSH upgrades.
 *
 * DSH 0.3.0-rc.2 moved route authentication into the route itself: a `WebRoute`
 * carries an `auth` policy and the web server runs the `webserver/authorize`
 * waterfall before calling the handler. Reading `connection.admit` by hand now
 * walks the Context proxy into `connection.authentication`, which the plugin does
 * not inject — that read throws, and the panel gets a 500 instead of its data.
 *
 * The failure is worth a dedicated suite because it is invisible to the type
 * checker and to every other test: the route registers, the handler runs, and
 * only the response body says why.
 *
 * @module tests/host/host-compat.test
 */

import { readFileSync } from 'node:fs'
import { bootHost, checker, HOST } from '../harness.mjs'

const { check, finish } = checker('HOST COMPAT')

const source = readFileSync(HOST, 'utf8')

// ---- Route policy --------------------------------------------------------

console.log('=== 路由策略 ===')
check('路由声明 auth', /auth: 'anonymous'/.test(source), 'route has no auth policy')
check('auth 是合法策略', /auth: '(?:anonymous|required|deny)'/.test(source), 'unknown policy')

// Reading the connection service by hand is what breaks: the proxy resolves it
// through the injected `connection.authentication` service.
const manualProbe = /connection\.(?:requestRejection|admit)\b/.test(source)
check('仍保留旧宿主回退', manualProbe, 'fallback removed')

// Whatever fallback remains must not be able to fail a request.
const admittedBody = /function admitted\(req\) \{([\s\S]*?)\n  \}/.exec(source)?.[1] ?? ''
check('找到 admitted 函数', admittedBody !== '')
check('admitted 有 try/catch 保护', /try \{/.test(admittedBody) && /catch/.test(admittedBody),
  'unguarded probe can throw')
check('探测失败时放行', /catch \(error\)[\s\S]*?return true/.test(admittedBody),
  'catch does not return true')
check('只警告一次', /trustProbeWarned/.test(source), 'no once-only guard')

// ---- Every action still answers -----------------------------------------

console.log('=== action 可用性 ===')
const { call } = await bootHost()

const actions = [
  ['state', undefined],
  ['workspaces', undefined],
  ['selfOwner', undefined],
  ['sharedSession', undefined],
  ['report.options', undefined],
  ['report.list', undefined],
  ['deleted.list', undefined],
  ['history.all', undefined],
]

for (const [action] of actions) {
  let ok = false
  let detail = ''
  try {
    await call(action)
    ok = true
  } catch (error) {
    detail = String(error?.message ?? error).slice(0, 120)
  }
  check(`${action} 可用`, ok, detail)
}

// A route that answers is not enough: the panel reads these shapes.
const state = await call('state')
check('state 有 todos', Array.isArray(state.todos), typeof state.todos)
check('state 有 build 标记', /^h\d+$/.test(state.build), String(state.build))
check('state 有表清单', Array.isArray(state.tables) && state.tables.length === 9,
  String(state.tables?.length))
check('workspaces 返回列表', Array.isArray((await call('workspaces')).workspaces))
check('report.list 返回列表', Array.isArray((await call('report.list')).reports))

// ---- The error the upgrade produced -------------------------------------

console.log('=== 不得复现的错误 ===')
// If the guard is ever removed, this is the message the panel would show.
const errors = []
for (const [action] of actions) {
  try {
    await call(action)
  } catch (error) {
    errors.push(`${action}: ${String(error?.message ?? error)}`)
  }
}
const injectFaults = errors.filter(message => message.includes('without inject'))
check('无 without-inject 报错', injectFaults.length === 0, injectFaults.join(' | '))

// ---- Unknown actions still refuse cleanly --------------------------------

console.log('=== 未知 action ===')
const unknown = await call('nonsense.action', {}).catch(error => error)
check('未知 action 报错', unknown instanceof Error, String(unknown))
check('错误是 bad-action', String(unknown).includes('bad-action'), String(unknown))

finish()
