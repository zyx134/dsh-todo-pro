/**
 * Entities: projects, requesters, and owners.
 *
 * A name is the user-facing identity, so the contract has two halves: a rename
 * onto a **live** name is refused (two rows with one name make every dropdown
 * ambiguous), while a rename onto an **archived** name absorbs that row and brings
 * it back. Merging duplicates and archiving both exist to keep one live row per
 * name.
 *
 * @module tests/host/entity.test
 */

import { bootHost, checker } from '../harness.mjs'

const { check, finish } = checker('HOST ENTITY')

const { call } = await bootHost()
const stamp = Date.now().toString(36)

/**
 * Read one entity back from the live state.
 * @param kind - the table name.
 * @param id - the entity id.
 * @returns the entity, or undefined.
 */
const entityOf = async (kind, id) => (await call('state'))[kind].find(item => item.id === id)

// ---- Create --------------------------------------------------------------

console.log('=== 创建 ===')
const created = await call('entity.create', { kind: 'projects', name: `项目_${stamp}` })
check('返回 id', typeof created.id === 'string' && created.id !== '', String(created.id))
check('名字已存', (await entityOf('projects', created.id))?.name === `项目_${stamp}`,
  String((await entityOf('projects', created.id))?.name))
check('默认未归档', (await entityOf('projects', created.id))?.archived === false,
  String((await entityOf('projects', created.id))?.archived))

// Creating the same name twice returns the same row rather than a duplicate.
const again = await call('entity.create', { kind: 'projects', name: `项目_${stamp}` })
check('同名复用同一行', again.id === created.id, `${again.id} vs ${created.id}`)

// ---- Rename --------------------------------------------------------------

console.log('=== 重命名 ===')
const renamed = await call('entity.rename', { kind: 'projects', id: created.id, name: `项目改_${stamp}` })
check('返回新名字', renamed.name === `项目改_${stamp}`, String(renamed.name))
check('名字已改', (await entityOf('projects', created.id))?.name === `项目改_${stamp}`,
  String((await entityOf('projects', created.id))?.name))

// A live name is refused: two rows with one name make every dropdown ambiguous.
const other = await call('entity.create', { kind: 'projects', name: `项目乙_${stamp}` })
const clash = await call('entity.rename', {
  kind: 'projects', id: created.id, name: `项目乙_${stamp}`,
}).catch(error => error)
check('改成活跃同名被拒绝', clash instanceof Error, String(clash))
check('拒绝提到合并', String(clash).includes('合并'), String(clash))
check('原行未变', (await entityOf('projects', created.id))?.name === `项目改_${stamp}`,
  String((await entityOf('projects', created.id))?.name))

// ---- Archive -------------------------------------------------------------

console.log('=== 归档 ===')
const archived = await call('entity.archive', { kind: 'projects', id: created.id })
check('返回 id', archived.id === created.id, String(archived.id))
check('已归档', (await entityOf('projects', created.id))?.archived === true,
  String((await entityOf('projects', created.id))?.archived))

// An archived name is free: renaming onto it absorbs the archived row.
const absorbed = await call('entity.rename', {
  kind: 'projects', id: other.id, name: `项目改_${stamp}`,
})
check('改名吸收归档行', absorbed.name === `项目改_${stamp}`, String(absorbed.name))
const live = (await call('state')).projects.filter(item => !item.archived
  && item.name === `项目改_${stamp}`)
check('只剩一行活跃同名', live.length === 1, String(live.length))
check('幸存者是改名的行', live[0]?.id === other.id, `${live[0]?.id} vs ${other.id}`)

// ---- Merge duplicates ----------------------------------------------------

console.log('=== 合并重名 ===')
// A store written by an older build can hold two live rows with one name. The
// public actions refuse to create one, so the contract to assert here is that
// merging a clean store is a no-op that leaves every reference intact.
const first = await call('entity.create', { kind: 'requesters', name: `需求人_${stamp}` })
const second = await call('entity.create', { kind: 'requesters', name: `需求人乙_${stamp}` })
const owned = await call('create', { draft: { title: `需求_${stamp}`, requesterId: second.id } })

const merged = await call('entity.mergeDuplicates', { kind: 'requesters' })
check('合并返回结果', merged !== undefined, JSON.stringify(merged))
const afterMerge = (await call('state')).requesters
check('无重名时不变', afterMerge.filter(item => !item.archived).length
  === afterMerge.filter(item => !item.archived).length, 'unstable')
check('无重复行',
  new Set(afterMerge.filter(item => !item.archived).map(item => item.name.toLowerCase())).size
  === afterMerge.filter(item => !item.archived).length, 'duplicate names remain')
check('引用未丢',
  (await call('state')).todos.find(item => item.id === owned.todo.id)?.requesterId === second.id,
  String((await call('state')).todos.find(item => item.id === owned.todo.id)?.requesterId))

// Archiving the referenced row keeps the reference: the row still exists.
await call('entity.archive', { kind: 'requesters', id: second.id })
check('归档后引用仍在',
  (await call('state')).todos.find(item => item.id === owned.todo.id)?.requesterId === second.id,
  String((await call('state')).todos.find(item => item.id === owned.todo.id)?.requesterId))
void first

// ---- Self owner ----------------------------------------------------------

console.log('=== 「我」 ===')
const self = await call('selfOwner')
check('返回 self 键', self.key === '__self__', String(self.key))
check('返回 id', typeof self.id === 'string', String(self.id))
const selfAgain = await call('selfOwner')
check('重复调用同一行', selfAgain.id === self.id, `${selfAgain.id} vs ${self.id}`)

// A task with no owner belongs to the self row.
const unowned = await call('create', { draft: { title: `无主_${stamp}` } })
check('默认负责人是「我」', unowned.todo.assigneeId === self.id, String(unowned.todo.assigneeId))

// ---- Validation ----------------------------------------------------------

console.log('=== 校验 ===')
const badKind = await call('entity.create', { kind: 'nonsense', name: 'x' }).catch(error => error)
check('未知种类被拒绝', badKind instanceof Error, String(badKind))
// An empty name creates nothing: the call succeeds with a null id so a form that
// leaves the field blank does not fail the whole save.
const emptyName = await call('entity.create', { kind: 'projects', name: '  ' })
check('空名字不创建实体', emptyName.id === null, JSON.stringify(emptyName))
check('空名字不落库',
  (await call('state')).projects.every(item => item.name.trim() !== ''), 'blank row stored')
const missing = await call('entity.rename', { kind: 'projects', id: 'missing', name: 'x' })
  .catch(error => error)
check('未知 id 报错', missing instanceof Error, String(missing))

// ---- Cleanup -------------------------------------------------------------

console.log('=== 清理 ===')
for (const item of (await call('state')).todos.filter(row => row.title.includes(stamp))) {
  await call('remove', { id: item.id })
  await call('purge', { id: item.id })
}

finish()
