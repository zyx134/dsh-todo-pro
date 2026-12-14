/**
 * The todo lifecycle: create, read, update, status transitions, and the recycle
 * bin. This is the contract every other feature builds on.
 *
 * @module tests/host/crud.test
 */

import { bootHost, checker } from '../harness.mjs'

const { check, finish } = checker('HOST CRUD')

const { call } = await bootHost()
const stamp = Date.now().toString(36)

// ---- Create ---------------------------------------------------------------

console.log('=== 创建 ===')
const created = await call('create', {
  draft: {
    title: `CRUD 验证_${stamp}`,
    priority: 'P1',
    type: 'defect',
    notes: '第一行备注\n第二行备注',
    tags: ['回归', '插件'],
    estimateMinutes: 90,
  },
})
const todo = created.todo
check('返回待办', typeof todo?.id === 'string' && todo.id !== '', String(todo?.id))
check('标题已存', todo.title === `CRUD 验证_${stamp}`, todo.title)
check('默认状态为待办', todo.status === 'todo', String(todo.status))
check('优先级已存', todo.priority === 'P1', String(todo.priority))
check('类型已存', todo.type === 'defect', String(todo.type))
check('备注保留换行', todo.notes.includes('\n'), JSON.stringify(todo.notes))
check('标签已存', JSON.stringify(todo.tags) === '["回归","插件"]', JSON.stringify(todo.tags))
check('预估已存', todo.estimateMinutes === 90, String(todo.estimateMinutes))
check('有创建时间', typeof todo.createdAt === 'string', String(todo.createdAt))
check('默认负责人是自己', typeof todo.assigneeId === 'string' && todo.assigneeId !== '', String(todo.assigneeId))

// A title is required; an empty one must be refused rather than stored blank.
const noTitle = await call('create', { draft: { title: '   ' } }).catch(error => error)
check('空标题被拒绝', noTitle instanceof Error, String(noTitle))

// ---- Read ----------------------------------------------------------------

console.log('=== 读取 ===')
const state = await call('state')
check('state 含刚创建的待办', state.todos.some(item => item.id === todo.id), String(state.todos.length))
check('state 带 build 标记', /^h\d+$/.test(state.build), String(state.build))
check('state 带表清单', Array.isArray(state.tables) && state.tables.includes('todos'), JSON.stringify(state.tables))
check('state 带提醒健康度', typeof state.reminders === 'object' && state.reminders !== null,
  JSON.stringify(state.reminders))

// A full id, a unique prefix, and an ambiguous prefix are three different answers.
const byId = await call('report.get', { id: 'missing' }).catch(error => error)
check('未知 id 报错', byId instanceof Error, String(byId))

// ---- Update --------------------------------------------------------------

console.log('=== 更新 ===')
const updated = await call('update', {
  id: todo.id,
  patch: { title: `CRUD 改_${stamp}`, priority: 'P0', notes: '改过的备注' },
})
check('标题已改', updated.todo.title === `CRUD 改_${stamp}`, updated.todo.title)
check('优先级已改', updated.todo.priority === 'P0', String(updated.todo.priority))
check('备注已改', updated.todo.notes === '改过的备注', updated.todo.notes)
check('更新时间已变', updated.todo.updatedAt !== todo.updatedAt, String(updated.todo.updatedAt))

// `draft` is the editor's spelling of the same payload and must keep working.
const viaDraft = await call('update', { id: todo.id, draft: { priority: 'P3' } })
check('draft 拼写也生效', viaDraft.todo.priority === 'P3', String(viaDraft.todo.priority))

// ---- Status --------------------------------------------------------------

console.log('=== 状态机 ===')
const doing = await call('update', { id: todo.id, patch: { status: 'doing' } })
check('可进入进行中', doing.todo.status === 'doing', String(doing.todo.status))
check('进行中无完成时间', doing.todo.completedAt === null, String(doing.todo.completedAt))

const review = await call('update', { id: todo.id, patch: { status: 'in_review' } })
check('可进入待验收', review.todo.status === 'in_review', String(review.todo.status))

const done = await call('update', { id: todo.id, patch: { status: 'done' } })
check('可标记完成', done.todo.status === 'done', String(done.todo.status))
check('完成时写入完成时间', typeof done.todo.completedAt === 'string', String(done.todo.completedAt))

const reopened = await call('update', { id: todo.id, patch: { status: 'todo' } })
check('可重新打开', reopened.todo.status === 'todo', String(reopened.todo.status))
check('重开时清空完成时间', reopened.todo.completedAt === null, String(reopened.todo.completedAt))

const badStatus = await call('update', { id: todo.id, patch: { status: 'nonsense' } }).catch(error => error)
check('未知状态被拒绝', badStatus instanceof Error, String(badStatus))

// ---- Duplicate -----------------------------------------------------------

console.log('=== 复制 ===')
await call('update', {
  id: todo.id,
  patch: { status: 'done', tags: ['原'], notes: '原备注', estimateMinutes: 30 },
})
const copy = await call('duplicate', { id: todo.id })
check('复制生成新 id', copy.todo.id !== todo.id, copy.todo.id)
check('复制保留标题', copy.todo.title.includes(`CRUD 改_${stamp}`), copy.todo.title)
check('复制重置状态', copy.todo.status === 'todo', String(copy.todo.status))
check('复制重置完成时间', copy.todo.completedAt === null, String(copy.todo.completedAt))
check('复制保留优先级', copy.todo.priority === 'P3', String(copy.todo.priority))
check('复制保留标签', JSON.stringify(copy.todo.tags) === '["原"]', JSON.stringify(copy.todo.tags))
check('复制保留预估', copy.todo.estimateMinutes === 30, String(copy.todo.estimateMinutes))

// ---- Recycle bin ---------------------------------------------------------

console.log('=== 回收站 ===')
await call('remove', { id: copy.todo.id })
const binned = await call('deleted.list', {})
check('删除后进回收站', binned.todos.some(item => item.id === copy.todo.id),
  JSON.stringify(binned.todos.map(item => item.id)))
const liveAfterRemove = await call('state')
check('删除的待办不在活跃列表',
  !liveAfterRemove.todos.some(item => item.id === copy.todo.id && item.deletedAt == null))

const restored = await call('restore', { id: copy.todo.id })
check('可恢复', restored.todo.deletedAt === null, String(restored.todo.deletedAt))

await call('remove', { id: copy.todo.id })
await call('purge', { id: copy.todo.id })
const afterPurge = await call('state')
check('彻底删除后不残留', !afterPurge.todos.some(item => item.id === copy.todo.id))

// ---- History -------------------------------------------------------------

console.log('=== 历史 ===')
const history = await call('history.list', { todoId: todo.id })
check('有历史记录', Array.isArray(history.entries) && history.entries.length > 0,
  String(history.entries?.length))
check('记录了创建', history.entries.some(entry => entry.action === 'create'),
  JSON.stringify(history.entries.map(entry => entry.action)))
check('记录了更新', history.entries.some(entry => entry.action === 'update'),
  JSON.stringify(history.entries.map(entry => entry.action)))

await call('remove', { id: todo.id })
await call('purge', { id: todo.id })

finish()
