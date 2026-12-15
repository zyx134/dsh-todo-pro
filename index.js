/**
 * Host half of the `dsh-todo` bundle.
 *
 * Owns the durable todo domain (todos / projects / requesters / assignees /
 * subtasks / relations), the TodoService operations shared by the Web panel and
 * the `todo` agent tool, the fenced JSON route behind that panel, due-date
 * reminder synchronization through `ctx.schedule`, and the smart dispatch that
 * binds a task to a DSH workspace / session / files and hands it to an Agent.
 *
 * @module dsh-todo
 */

import { randomUUID } from 'node:crypto'

/** Cordis plugin name. */
export const name = 'dsh-todo-pro'

/** Services required before this plugin may activate. */
export const inject = ['storageDomain', 'tools', 'webServer']

/** Durable domain name and its single unit (must match the backend's unit-name grammar).
 * This is the on-disk storage key, so it never follows a package rename: changing
 * it would orphan every stored todo. */
const DOMAIN = 'dsh_todo'

/** Route prefix of the panel API. */
const API_PREFIX = '/dsh-todo-pro/api'

/** Todo lifecycle states. `in_review` is reached by the Agent; `done` only by a human. */
const STATUSES = ['todo', 'doing', 'in_review', 'done', 'closed']

/** Priorities, highest first. */
const PRIORITIES = ['P0', 'P1', 'P2', 'P3']

/** Work kinds. `task` is the neutral default. */
const TYPES = ['task', 'defect', 'feature', 'improvement']

/**
 * The owner entry that stands for the user themself. Its stored name is this
 * locale-neutral key, so the panel renders it as 「我」 or "Me" without ever
 * storing a translated string.
 */
const SELF_OWNER_KEY = '__self__'

/** Title prefix of the durable reminder row for a todo. */
const REMINDER_TITLE_PREFIX = '待办到期：'

/** Recurrence frequencies supported by the completion rollover. */
const FREQUENCIES = ['daily', 'weekly', 'monthly']

/** Entity kinds that share one shape and one set of management actions. */
const ENTITY_KINDS = ['projects', 'requesters', 'assignees']

/** Table names, in one place so the spec and the API agree. */
const TABLES = ['todos', 'projects', 'requesters', 'assignees', 'subtasks', 'relations', 'history', 'settings', 'reports']

/** Build tag of the host half, echoed by `state` so a stale module is visible. */
const HOST_BUILD = 'h130'

/** Newest history entries kept per todo. */
const HISTORY_LIMIT = 100

/** Default priority for a new todo. */
const DEFAULT_PRIORITY = 'P2'

/** One shared error shape thrown by service operations. */
class TodoError extends Error {
  constructor(code, message, status = 400) {
    super(message)
    this.code = code
    this.status = status
  }
}

/**
 * Declare a record schema the storage domain accepts: it only calls `parse`,
 * which must throw for an unacceptable record and return the value otherwise.
 * @param check - validator that throws on an invalid record.
 * @returns the schema object.
 */
function schemaOf(check) {
  return {
    parse(value) {
      check(value)
      return value
    },
  }
}

/** Assert a non-empty string field. */
function str(value, field) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`field "${field}" must be a non-empty string`)
  }
}

/** Assert an optional string field. */
function optStr(value, field) {
  if (value !== undefined && value !== null && typeof value !== 'string') {
    throw new Error(`field "${field}" must be a string when present`)
  }
}

/** Assert an ISO-8601 instant or null. */
function optTime(value, field) {
  if (value === undefined || value === null || value === '') return
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
    throw new Error(`field "${field}" must be an ISO-8601 instant when present`)
  }
}

/** Assert an array of strings. */
function strArray(value, field) {
  if (value === undefined || value === null) return
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) {
    throw new Error(`field "${field}" must be a string array when present`)
  }
}

/** Validate one todo record at the durable boundary. */
function checkTodo(value) {
  if (value === null || typeof value !== 'object') throw new Error('todo record must be an object')
  str(value.id, 'id')
  str(value.title, 'title')
  if (!STATUSES.includes(value.status)) throw new Error(`field "status" must be one of ${STATUSES.join(', ')}`)
  if (!PRIORITIES.includes(value.priority)) throw new Error(`field "priority" must be one of ${PRIORITIES.join(', ')}`)
  optStr(value.projectId, 'projectId')
  optStr(value.requesterId, 'requesterId')
  optStr(value.assigneeId, 'assigneeId')
  optStr(value.notes, 'notes')
  optStr(value.summary, 'summary')
  optStr(value.workspaceId, 'workspaceId')
  optStr(value.sessionId, 'sessionId')
  optStr(value.reminderScheduleId, 'reminderScheduleId')
  optStr(value.reminderSessionId, 'reminderSessionId')
  optTime(value.startAt, 'startAt')
  optTime(value.endAt, 'endAt')
  optTime(value.completedAt, 'completedAt')
  optTime(value.remindedAt, 'remindedAt')
  optTime(value.deletedAt, 'deletedAt')
  optTime(value.createdAt, 'createdAt')
  optTime(value.updatedAt, 'updatedAt')
  strArray(value.tags, 'tags')
  strArray(value.fileRefs, 'fileRefs')
  strArray(value.links, 'links')
  if (value.type !== undefined && !TYPES.includes(value.type)) {
    throw new Error(`field "type" must be one of ${TYPES.join(', ')}`)
  }
  if (value.estimateMinutes !== undefined && value.estimateMinutes !== null
    && (!Number.isInteger(value.estimateMinutes) || value.estimateMinutes < 0 || value.estimateMinutes > 60000)) {
    throw new Error('field "estimateMinutes" must be a non-negative integer when present')
  }
  if (value.recurrence !== undefined && value.recurrence !== null) {
    const rule = value.recurrence
    if (typeof rule !== 'object' || !FREQUENCIES.includes(rule.freq)) {
      throw new Error(`field "recurrence.freq" must be one of ${FREQUENCIES.join(', ')}`)
    }
    if (rule.interval !== undefined && (!Number.isInteger(rule.interval) || rule.interval < 1 || rule.interval > 365)) {
      throw new Error('field "recurrence.interval" must be an integer from 1 through 365')
    }
    if (rule.until !== undefined && rule.until !== null && typeof rule.until !== 'string') {
      throw new Error('field "recurrence.until" must be a date string when present')
    }
  }
  if (value.dispatches !== undefined && !Array.isArray(value.dispatches)) {
    throw new Error('field "dispatches" must be an array when present')
  }
}

/** Validate one entity record (project / requester / assignee). */
function checkEntity(value) {
  if (value === null || typeof value !== 'object') throw new Error('entity record must be an object')
  str(value.id, 'id')
  str(value.name, 'name')
  optStr(value.color, 'color')
  if (typeof value.archived !== 'boolean') throw new Error('field "archived" must be a boolean')
  optTime(value.createdAt, 'createdAt')
  // Only a project may pin the DSH workspace it executes in; the field stays
  // optional so an unbound project falls back to the inferred workspace.
  optStr(value.workspaceId, 'workspaceId')
}

/** Validate one subtask record. */
function checkSubtask(value) {
  if (value === null || typeof value !== 'object') throw new Error('subtask record must be an object')
  str(value.id, 'id')
  str(value.todoId, 'todoId')
  str(value.text, 'text')
  if (typeof value.done !== 'boolean') throw new Error('field "done" must be a boolean')
  if (!Number.isInteger(value.order)) throw new Error('field "order" must be an integer')
}

/** Validate one relation record. */
function checkRelation(value) {
  if (value === null || typeof value !== 'object') throw new Error('relation record must be an object')
  str(value.id, 'id')
  str(value.fromTodoId, 'fromTodoId')
  str(value.toTodoId, 'toTodoId')
  if (value.type !== 'blocks' && value.type !== 'related') {
    throw new Error('field "type" must be "blocks" or "related"')
  }
}

/** Validate one history record. */
function checkHistory(value) {
  if (value === null || typeof value !== 'object') throw new Error('history record must be an object')
  str(value.id, 'id')
  str(value.todoId, 'todoId')
  str(value.action, 'action')
  optStr(value.detail, 'detail')
  optTime(value.at, 'at')
}

/**
 * Validate one saved report.
 *
 * The document is stored verbatim so a report read back months later is the exact
 * text that was written, not a re-render that would drift with the todos.
 * @param value - the record to check.
 */
function checkReport(value) {
  if (value === null || typeof value !== 'object') throw new Error('report record must be an object')
  str(value.id, 'id')
  str(value.kind, 'kind')
  if (value.kind !== 'weekly' && value.kind !== 'monthly') {
    throw new Error('field "kind" must be "weekly" or "monthly"')
  }
  str(value.fromDay, 'fromDay')
  str(value.toDay, 'toDay')
  str(value.markdown, 'markdown')
  optStr(value.polished, 'polished')
  optStr(value.polishMode, 'polishMode')
  optStr(value.polishModel, 'polishModel')
  optTime(value.createdAt, 'createdAt')
  optTime(value.updatedAt, 'updatedAt')
}

/**
 * Validate one stored preference.
 * @param value - the record to check.
 */
function checkSetting(value) {
  if (value === null || typeof value !== 'object') throw new Error('setting record must be an object')
  str(value.id, 'id')
  str(value.key, 'key')
  if (typeof value.value !== 'string' && typeof value.value !== 'boolean') {
    throw new Error('setting value must be a string or a boolean')
  }
}

/** The durable todo domain declaration. */
const domainSpec = {
  name: DOMAIN,
  version: 3,
  // Every earlier row is still valid: no record was renamed or reshaped, and
  // version 3 only adds the `reports` table. Without this declaration a v2 store
  // would stop loading and every todo would appear to vanish.
  compatibleVersions: [1, 2],
  layout: 'per-record',
  tables: {
    todos: { valueSchema: schemaOf(checkTodo) },
    projects: { valueSchema: schemaOf(checkEntity) },
    requesters: { valueSchema: schemaOf(checkEntity) },
    assignees: { valueSchema: schemaOf(checkEntity) },
    subtasks: { valueSchema: schemaOf(checkSubtask) },
    relations: { valueSchema: schemaOf(checkRelation) },
    history: { valueSchema: schemaOf(checkHistory) },
    settings: { valueSchema: schemaOf(checkSetting) },
    reports: { valueSchema: schemaOf(checkReport) },
  },
}

/** Read the request body as UTF-8 text, bounded. */
async function readBody(req, limit = 1 << 20) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    const buffer = Buffer.from(chunk)
    total += buffer.length
    if (total > limit) throw new TodoError('too-large', 'request body too large', 413)
    chunks.push(buffer)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/** Write one JSON response. */
function writeJson(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(body)
}

/** Trim a browser-supplied path to its workspace-relative form. */
function normalizeFileRefs(list) {
  if (!Array.isArray(list)) return []
  return [...new Set(list.map(item => String(item).trim()).filter(Boolean))].slice(0, 50)
}

/**
 * Mount the todo domain, its routes, its tool, and its reminder synchronization.
 * @param ctx - plugin context carrying storage, tools, and the web server.
 * @returns when every registration is in place.
 */
export async function apply(ctx) {
  const domain = await ctx.storageDomain.open(domainSpec)
  ctx.effect(() => () => { void domain.close() })


  const todos = domain.table('todos')
  const subtasks = domain.table('subtasks')
  const relations = domain.table('relations')
  const history = domain.table('history')
  const settings = domain.table('settings')
  const reports = domain.table('reports')
  const entities = {
    projects: domain.table('projects'),
    requesters: domain.table('requesters'),
    assignees: domain.table('assignees'),
  }


  // The in-flight self-owner creation, so it happens exactly once.
  let selfOwnerPromise = null

  // The schedule service, once it is bound. `ctx.get` may not see a service
  // that only arrives through injection, so the reminder code uses this.
  let scheduleService = undefined

  // The orphan-reminder sweep runs at most once per activation.
  let orphanPruneTried = false


  const now = () => new Date().toISOString()

  /** Find an entity of one kind by display name (case-insensitive). */
  function entityByName(kind, displayName) {
    const wanted = displayName.trim().toLowerCase()
    for (const [, entity] of entities[kind].entries()) {
      if (entity.name.trim().toLowerCase() === wanted) return entity
    }
    return undefined
  }

  /**
   * Make sure the "me" owner entity exists. A fresh profile has no owner rows,
   * so the first task would otherwise have nobody to point at.
   * @returns the self owner id.
   */
  async function ensureSelfOwnerExists() {
    // Concurrent callers would both see "missing" and each create a row, so the
    // work runs once and the others wait for it.
    if (selfOwnerPromise === null) {
      selfOwnerPromise = createSelfOwner().finally(() => { selfOwnerPromise = null })
    }
    return selfOwnerPromise
  }

  /** Create the self owner row, folding any duplicate into it. */
  async function createSelfOwner() {
    // Every row with the self name, not just the first: duplicates must all be
    // found so they can be retired.
    const candidates = [...entities.assignees.entries()]
      .map(([, entity]) => entity)
      .filter(entity => entity.name === SELF_OWNER_KEY || entity.name === '我')
    if (candidates.length > 0) {
      // Exactly one row survives: a live one if there is one, otherwise the
      // first. Every other candidate is retired, so the picker shows one owner.
      const live = candidates.filter(entity => !entity.archived)
      const keeper = live[0] ?? candidates[0]
      for (const duplicate of candidates) {
        if (duplicate.id === keeper.id) continue
        await moveReferencesTo('assignees', duplicate.id, keeper.id)
        await entities.assignees.put(duplicate.id, { ...duplicate, archived: true })
      }
      if (keeper.name !== SELF_OWNER_KEY || keeper.archived) {
        await entities.assignees.put(keeper.id, { ...keeper, name: SELF_OWNER_KEY, archived: false })
      }
      return keeper.id
    }
    const record = { id: randomUUID(), name: SELF_OWNER_KEY, color: '', archived: false, createdAt: now() }
    await entities.assignees.put(record.id, record)
    return record.id
  }

  // The "me" owner exists from the moment the plugin loads, so the panel's
  // dropdown always offers it without waiting for a first edit.
  await ensureSelfOwnerExists()




  // Last `/todos` listing per session, so `/todos 2` can address a row by number
  // instead of a hex id. Declared once here because both the resolver and the
  // command handler read and write it.
  const lastListing = new Map()

  /**
   * Remember (or forget) the numbered listing of one session.
   *
   * Bookkeeping never fails the command: the state change has already been
   * committed by the time this runs, so a throw here would report a false error
   * for an operation that succeeded.
   * @param sessionKey - owning session, or undefined when the caller has none.
   * @param ids - the listed ids, or null to forget.
   */
  function rememberListing(sessionKey, ids) {
    if (sessionKey === undefined) return
    try {
      if (ids === null) lastListing.delete(sessionKey)
      else lastListing.set(sessionKey, ids)
    } catch (error) {
      ctx.logger?.warn?.(`dsh-todo: listing bookkeeping failed: ${String(error)}`)
    }
  }

  /**
   * Project one stored todo onto the wire shape readers may rely on. Rows saved
   * before the pointer normalisation still lack these keys, so normalising at
   * the read boundary keeps old and new records indistinguishable without
   * rewriting the medium.
   * @param todo - stored record.
   * @returns the record with every optional pointer present.
   */
  function shapeOf(todo) {
    return {
      ...todo,
      projectId: todo.projectId ?? null,
      requesterId: todo.requesterId ?? null,
      assigneeId: todo.assigneeId ?? null,
      startAt: todo.startAt ?? null,
      endAt: todo.endAt ?? null,
      completedAt: todo.completedAt ?? null,
      deletedAt: todo.deletedAt ?? null,
      reminderScheduleId: todo.reminderScheduleId ?? null,
      reminderSessionId: todo.reminderSessionId ?? null,
      sessionId: todo.sessionId ?? null,
      workspaceId: todo.workspaceId ?? null,
      tags: todo.tags ?? [],
      fileRefs: todo.fileRefs ?? [],
      links: todo.links ?? [],
      summary: todo.summary ?? '',
      type: TYPES.includes(todo.type) ? todo.type : 'task',
      estimateMinutes: Number.isInteger(todo.estimateMinutes) ? todo.estimateMinutes : null,
      recurrence: todo.recurrence ?? null,
      dispatches: todo.dispatches ?? [],
    }
  }

  /** Read every table as plain arrays. */
  function snapshot() {
    const read = table => [...table.entries()].map(([key, value]) => ({ key, value }))
    // The self owner may still be stored under the literal 「我」 by an older
    // build; present both spellings as one entry so the panel shows one owner.
    const ownerRows = read(entities.assignees).map(entry => entry.value)
    const selfRow = ownerRows.find(entity => entity.name === SELF_OWNER_KEY)
      ?? ownerRows.find(entity => entity.name === '我')
    const selfId = selfRow?.id
    const assignees = selfId === undefined
      ? ownerRows
      : ownerRows.filter(entity => entity.id === selfId || entity.name !== '我')
        .map(entity => (entity.id === selfId ? { ...entity, name: SELF_OWNER_KEY } : entity))
    return {
      todos: read(todos).map(entry => shapeOf(entry.value)),
      subtasks: read(subtasks).map(entry => entry.value),
      relations: read(relations).map(entry => entry.value),
      projects: read(entities.projects).map(entry => entry.value),
      requesters: read(entities.requesters).map(entry => entry.value),
      assignees,
      history: read(history).map(entry => entry.value),
      build: HOST_BUILD,
      tables: TABLES,
      reminders: reminderHealth,
    }
  }

  /**
   * Append one audit entry for a todo and keep the newest HISTORY_LIMIT.
   * @param todoId - the todo the entry belongs to.
   * @param action - what happened, in one word.
   * @param detail - human-readable summary of the change.
   */
  async function recordHistory(todoId, action, detail, meta) {
    const entry = {
      id: randomUUID(),
      todoId,
      action,
      detail: typeof detail === 'string' ? detail.slice(0, 500) : '',
      // Structured form of the same fact: a client renders it localized, while
      // `detail` stays for older readers and for entries saved before this field.
      meta: meta === undefined ? null : meta,
      at: now(),
    }
    await history.put(entry.id, entry)
    const mine = [...history.entries()]
      .map(([key, value]) => ({ key, value }))
      .filter(item => item.value.todoId === todoId)
      .sort((left, right) => String(left.value.at ?? '').localeCompare(String(right.value.at ?? '')))
    for (const stale of mine.slice(0, Math.max(0, mine.length - HISTORY_LIMIT))) {
      await history.delete(stale.key)
    }
  }

  /**
   * Collect the field-level difference between two todo snapshots.
   * @param before - previous record.
   * @param after - next record.
   * @returns the changed fields with display names resolved.
   */
  function diffChanges(before, after) {
    const fields = ['title', 'status', 'priority', 'startAt', 'endAt', 'notes', 'summary', 'tags', 'fileRefs', 'projectId', 'requesterId', 'assigneeId']
    const changes = []
    for (const field of fields) {
      const from = before?.[field]
      const to = after?.[field]
      if (JSON.stringify(from ?? null) === JSON.stringify(to ?? null)) continue
      const nameOf = value => {
        if (value === null || value === undefined || value === '') return null
        const kind = field === 'projectId' ? 'projects' : field === 'requesterId' ? 'requesters' : field === 'assigneeId' ? 'assignees' : null
        if (kind === null) return null
        return entities[kind].get(value)?.name ?? value
      }
      changes.push({
        field,
        from: field.endsWith('Id') ? nameOf(from) : (Array.isArray(from) ? from.length : from),
        to: field.endsWith('Id') ? nameOf(to) : (Array.isArray(to) ? to.length : to),
        list: Array.isArray(from) || Array.isArray(to),
        ref: field.endsWith('Id'),
      })
    }
    return changes
  }

  /** Describe the field-level difference between two todo snapshots. */
  function describeChange(before, after) {
    const labels = {
      title: '标题', notes: '备注', summary: '执行摘要', status: '状态', priority: '优先级',
      startAt: '开始时间', endAt: '截止时间', tags: '标签', fileRefs: '关联文件',
      projectId: '项目', requesterId: '需求人', assigneeId: '负责人',
    }
    const parts = []
    for (const [key, label] of Object.entries(labels)) {
      const from = before?.[key]
      const to = after?.[key]
      if (JSON.stringify(from ?? null) === JSON.stringify(to ?? null)) continue
      const nameOf = id => {
        if (typeof id !== 'string' || id === '') return '空'
        const kind = key === 'projectId' ? 'projects' : key === 'requesterId' ? 'requesters' : key === 'assigneeId' ? 'assignees' : null
        if (kind === null) return String(to ?? '')
        return entities[kind].get(id)?.name ?? id
      }
      if (key === 'projectId' || key === 'requesterId' || key === 'assigneeId') {
        parts.push(`${label} ${nameOf(from)} → ${nameOf(to)}`)
      } else if (key === 'tags' || key === 'fileRefs') {
        parts.push(`${label} ${(from ?? []).length} → ${(to ?? []).length}`)
      } else {
        parts.push(`${label} ${JSON.stringify(from ?? null)} → ${JSON.stringify(to ?? null)}`)
      }
    }
    return parts.join('；')
  }

  /**
   * Resolve one todo.
   *
   * An exact id wins; a unique id prefix is accepted too, because an agent
   * usually keeps the short id it was given. When the id is unknown the error
   * names what is available, so the next attempt can succeed.
   * @param id - the todo id, or a unique prefix of it.
   * @returns the stored todo.
   */
  function requireTodo(id) {
    if (typeof id !== 'string' || id.trim() === '') {
      throw new TodoError('not-found', 'a todo id is required', 404)
    }
    const wanted = id.trim()
    const exact = todos.get(wanted)
    if (exact !== undefined) return exact
    const candidates = [...todos.entries()]
      .map(([, todo]) => todo)
      .filter(todo => todo.id.startsWith(wanted))
    // A soft-deleted todo still exists; say so instead of calling it missing.
    const deleted = candidates.filter(todo => todo.deletedAt != null)
    if (deleted.length > 0 && candidates.filter(todo => todo.deletedAt == null).length === 0) {
      throw new TodoError('not-found', `todo "${wanted}" is in the recycle bin`, 404)
    }
    const matches = candidates.filter(todo => todo.deletedAt == null)
    if (matches.length === 1) return matches[0]
    if (matches.length > 1) {
      throw new TodoError('ambiguous', `${matches.length} todos share the id prefix "${wanted}"`, 409)
    }
    throw new TodoError('not-found', `todo "${wanted}" not found`, 404)
  }

  /** Resolve one entity by kind. */
  function requireEntity(kind, id) {
    const table = entities[kind]
    const stored = typeof id === 'string' ? table.get(id) : undefined
    if (stored === undefined) throw new TodoError('not-found', `${kind} "${String(id)}" not found`, 404)
    return stored
  }

  /** Create one entity, reusing an existing unarchived name. */
  async function ensureEntity(kind, displayName) {
    const name = String(displayName ?? '').trim()
    if (name.length === 0) return undefined
    const matches = [...entities[kind].entries()]
      .map(([, entity]) => entity)
      .filter(entity => entity.name.trim().toLowerCase() === name.trim().toLowerCase())
    if (matches.length > 0) {
      // One live row survives; the rest are retired so the picker stays unique.
      const live = matches.filter(entity => !entity.archived)
      const keeper = live[0] ?? matches[0]
      for (const duplicate of matches) {
        if (duplicate.id === keeper.id) continue
        // Move the references first: a retired row must not keep pointing at
        // tasks that now show a different owner.
        await moveReferencesTo(kind, duplicate.id, keeper.id)
        await entities[kind].put(duplicate.id, { ...duplicate, archived: true })
      }
      if (keeper.archived) {
        const revived = { ...keeper, archived: false }
        await entities[kind].put(keeper.id, revived)
        return revived.id
      }
      return keeper.id
    }
    const record = { id: randomUUID(), name, color: '', archived: false, createdAt: now() }
    await entities[kind].put(record.id, record)
    return record.id
  }

  /**
   * Resolve the owner of a task.
   *
   * The panel picks an existing owner by id and types a name to create a new
   * one, so both spellings arrive here. The id is trusted only when it names a
   * live owner row.
   * @param payloadId - owner id from the request envelope.
   * @param draftId - owner id from the draft.
   * @param name - owner name typed by the user.
   * @returns the owner id, or undefined when nothing was requested.
   */
  async function resolveOwnerId(payloadId, draftId, name) {
    for (const candidate of [payloadId, draftId]) {
      if (typeof candidate !== 'string' || candidate === '') continue
      const owner = entities.assignees.get(candidate)
      if (owner !== undefined) return owner.id
    }
    const wanted = String(name ?? '').trim()
    if (wanted === '') return undefined
    return await ensureSelfOwner(wanted) ?? await ensureEntity('assignees', wanted)
  }

  /**
   * Resolve the owner of a task to the "me" entry when the caller names it.
   * The self entry is a single stored row, so every task that means "me" shares
   * one owner and the per-person reports stay honest.
   * @param displayName - requested owner name, or the self key.
   * @returns the owner id, or undefined when nothing was requested.
   */
  async function ensureSelfOwner(displayName) {
    const name = String(displayName ?? '').trim()
    if (name !== SELF_OWNER_KEY && name !== '我' && name.toLowerCase() !== 'me') return undefined
    // Older rows stored the literal 「我」; they are the same owner, so they are
    // adopted and renamed to the locale-neutral key instead of forking a second
    // entry that would split the per-owner reports.
    const candidates = [SELF_OWNER_KEY, '我'].map(key => entityByName('assignees', key))
    const existing = candidates.find(entity => entity !== undefined)
    if (existing !== undefined) {
      const next = { ...existing, name: SELF_OWNER_KEY, archived: false }
      if (next.name !== existing.name || existing.archived) {
        await entities.assignees.put(existing.id, next)
      }
      return existing.id
    }
    const record = { id: randomUUID(), name: SELF_OWNER_KEY, color: '', archived: false, createdAt: now() }
    await entities.assignees.put(record.id, record)
    return record.id
  }

  /** Normalize a client draft into a storable todo. */
  /**
   * Accept only a complete, supported recurrence rule.
   * @param rule - candidate rule from a client or a stored record.
   * @returns the normalised rule, or null.
   */
  function normalizeRecurrence(rule) {
    if (rule === null || rule === undefined || typeof rule !== 'object') return null
    if (!FREQUENCIES.includes(rule.freq)) return null
    const interval = Number.isInteger(rule.interval) && rule.interval >= 1 ? Math.min(365, rule.interval) : 1
    const until = typeof rule.until === 'string' && rule.until !== '' ? rule.until.slice(0, 10) : null
    return { freq: rule.freq, interval, until }
  }

  async function normalizeDraft(draft, existing) {
    const base = existing ?? {
      id: randomUUID(),
      status: 'todo',
      priority: DEFAULT_PRIORITY,
      createdAt: now(),
      tags: [],
      fileRefs: [],
      dispatches: [],
    }
    // A stored row may predate the name stripping; drop the keys either way.
    const { projectName: _p, requesterName: _r, assigneeName: _a, ...cleanBase } = base
    const { projectName: _p2, requesterName: _r2, assigneeName: _a2, ...cleanDraft } = draft
    const merged = { ...cleanBase, ...cleanDraft }
    const title = String(merged.title ?? '').trim()
    if (title.length === 0) throw new TodoError('invalid', 'title is required')
    if (!STATUSES.includes(merged.status)) throw new TodoError('invalid', `invalid status "${merged.status}"`)
    if (!PRIORITIES.includes(merged.priority)) throw new TodoError('invalid', `invalid priority "${merged.priority}"`)
    if (merged.type !== undefined && merged.type !== null && merged.type !== '' && !TYPES.includes(merged.type)) {
      throw new TodoError('invalid', `invalid type "${String(merged.type)}"`)
    }
    if (merged.estimateMinutes !== undefined && merged.estimateMinutes !== null && merged.estimateMinutes !== ''
      && (!Number.isInteger(Number(merged.estimateMinutes)) || Number(merged.estimateMinutes) < 0
        || Number(merged.estimateMinutes) > 60000)) {
      throw new TodoError('invalid', 'estimateMinutes must be an integer from 0 through 60000')
    }
    if (merged.recurrence !== undefined && merged.recurrence !== null && normalizeRecurrence(merged.recurrence) === null) {
      throw new TodoError('invalid', 'recurrence must carry a supported freq')
    }
    // Entity names are resolved into ids by the caller; they never belong on the
    // stored record.
    const { projectName: _projectName, requesterName: _requesterName, assigneeName: _assigneeName, ...carried } = merged
    const next = {
      ...carried,
      title,
      notes: typeof merged.notes === 'string' ? merged.notes : '',
      // The completion summary lives in its own field, so the notes stay the
      // notes and a summary never overwrites them.
      summary: typeof merged.summary === 'string' ? merged.summary : '',
      tags: Array.isArray(merged.tags) ? merged.tags.map(String).filter(Boolean) : [],
      fileRefs: normalizeFileRefs(merged.fileRefs),
      links: Array.isArray(merged.links) ? merged.links.map(String).map(link => link.trim()).filter(Boolean).slice(0, 20) : [],
      type: merged.type === undefined || merged.type === null || merged.type === '' ? 'task' : merged.type,
      estimateMinutes: merged.estimateMinutes === undefined || merged.estimateMinutes === null || merged.estimateMinutes === ''
        ? null
        : Number(merged.estimateMinutes),
      recurrence: merged.recurrence === undefined ? null : merged.recurrence,
      dispatches: Array.isArray(merged.dispatches) ? merged.dispatches.slice(-20) : [],
      updatedAt: now(),
    }
    if (next.startAt === '') next.startAt = null
    if (next.endAt === '') next.endAt = null
    // Keep the optional pointers present as null so every reader sees one shape.
    next.reminderScheduleId = next.reminderScheduleId ?? null
    next.reminderSessionId = next.reminderSessionId ?? null
    next.sessionId = next.sessionId ?? null
    next.workspaceId = next.workspaceId ?? null
    next.projectId = next.projectId ?? null
    next.requesterId = next.requesterId ?? null
    next.assigneeId = next.assigneeId ?? null
    if (next.status === 'done' && next.completedAt == null) next.completedAt = now()
    if (next.status !== 'done' && next.status !== 'closed') next.completedAt = null
    return next
  }

  /**
   * Synchronize the durable reminder of one todo with `ctx.schedule`.
   * @param todo - the stored todo.
   * @returns the todo, rewritten when its reminder id changed.
   */
  async function syncReminder(todo) {
    const schedule = scheduleService ?? ctx.get('schedule')
    if (schedule === undefined) return todo
    // A settled todo is no longer open work, so it owns no reminder.
    const active = todo.status !== 'done' && todo.status !== 'closed' && todo.status !== 'in_review' && todo.deletedAt == null
    const due = todo.endAt
    const hasFutureDue = active && typeof due === 'string' && Date.parse(due) > Date.now() + 5_000
    const currentId = todo.reminderScheduleId
    // One task owns one reminder: duplicates from an older build are cleared
    // before anything is created or updated.
    try {
      await clearStaleReminders(todo.id, currentId === '' || currentId === undefined ? null : currentId)
    } catch {
      // A failed sweep must not stop the reminder from being written.
    }

    try {
      if (currentId !== undefined && currentId !== null && currentId !== '') {
        const view = await schedule.view({ id: currentId })
        const alive = view !== null && typeof view === 'object' && !('code' in view)
        if (alive && hasFutureDue) {
          await schedule.edit({ id: currentId, action: 'update', patch: { timing: { kind: 'at', at: due } } })
          return todo
        }
        if (alive) await schedule.edit({ id: currentId, action: 'delete' })
        if (!hasFutureDue) {
          const cleared = { ...todo, reminderScheduleId: null }
          await todos.put(cleared.id, cleared)
          return cleared
        }
      }
      if (!hasFutureDue) return todo
      const reminder = {
        // The schedule API carries no metadata, so the todo id travels in the
        // title: that is what makes a reminder findable for revocation.
        title: `待办到期：${todo.title} [${todo.id}]`,
        prompt: [
          `待办「${todo.title}」已到期。`,
          todo.endAt === null ? '' : `截止：${todo.endAt}`,
          todo.notes === '' ? '' : `备注：${todo.notes}`,
          '请提醒用户处理，并可用 todo 工具更新该任务状态。',
        ].filter(Boolean).join('\n'),
        timing: { kind: 'at', at: due },
      }
      // A reminder that was already revoked or replaced leaves a row behind when
      // an older build created it; clear them so one task owns one reminder.
      await removeReminderFor(todo.id)
      // Each todo gets a Session of its own: a reminder sharing one with others
      // makes archiving that conversation stop several automations at once.
      const { target, sessionId: reminderSession } = await reminderTargetFor(todo)
      let entry
      try {
        entry = await schedule.create({ ...reminder, target })
      } catch {
        // A refused Session still gets a reminder, in one of its own making.
        entry = await schedule.create({ ...reminder, target: { kind: 'new_once' } })
      }
      const stamped = {
        ...todo,
        reminderScheduleId: entry.id ?? todo.reminderScheduleId,
        reminderSessionId: reminderSession ?? todo.reminderSessionId ?? null,
      }
      await todos.put(stamped.id, stamped)
      return stamped
    } catch (error) {
      ctx.logger?.warn?.(`dsh-todo: reminder sync failed: ${String(error)}`)
      return todo
    }
  }

  /**
   * Score the workspaces, sessions, and files a task most likely belongs to,
   * from this task's project affinity, the calling session, and history.
   * @param payload - draft fields plus the caller's current session, when known.
   * @returns the suggestion with per-signal reasons.
   */
  /** The marker a summary carries when it was written into the notes. */
  const SUMMARY_MARKER = /【执行摘要】|【完成摘要】/

  /**
   * Read a summary that was written into the notes instead of its own field.
   * @param notes - the notes text.
   * @returns the summary, or an empty string when the notes hold none.
   */
  function extractSummary(notes) {
    const text = typeof notes === 'string' ? notes : ''
    const at = text.search(SUMMARY_MARKER)
    if (at < 0) return ''
    return text.slice(at).trim()
  }

  /**
   * Remove a summary that was written into the notes.
   * @param notes - the notes text.
   * @returns the notes without the summary.
   */
  function stripSummary(notes) {
    const text = typeof notes === 'string' ? notes : ''
    const at = text.search(SUMMARY_MARKER)
    if (at < 0) return text
    return text.slice(0, at).trim()
  }


  /**
   * Score every workspace against a task title.
   *
   * A shared word counts, and so does a shared run of characters, so a title
   * like「zops 登录超时」finds the `zops-operation` workspace even though the
   * strings never match exactly.
   * @param title - the task title.
   * @param workspaces - the workspaces to score.
   * @returns the best match with its score, or undefined when nothing scores.
   */
  /**
   * How strongly one piece of text points at one workspace name.
   *
   * Shared rules, so the title and the project name are judged the same way; only
   * their weight differs.
   * @param name - lower-cased workspace name.
   * @param wanted - lower-cased text to test.
   * @param words - the text broken into words of at least two characters.
   * @returns a score from 0 to 45, 0 when nothing is shared.
   */
  function textScore(name, wanted, words) {
    if (wanted === '' || name === '') return 0
    // A workspace name that appears whole in the text is decisive.
    if (wanted.includes(name)) return 45
    if (name.includes(wanted)) return 40
    const run = longestCommonRun(name, wanted)
    const needed = /[\u3400-\u4dbf\u4e00-\u9fff]/u.test(run) ? 4 : 6
    if (run.length >= needed) return Math.min(38, 10 + run.length * 4)
    const hits = words.filter(word => name.includes(word)).length
    if (hits > 0) return Math.min(35, 10 + hits * 8)
    return 0
  }

  /** Break text into the words a workspace name can contain. */
  function wordsOf(text) {
    return String(text ?? '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(word => word.length >= 2)
  }

  /**
   * Match a task against the workspaces, by title and by project.
   *
   * The title describes the work, so it weighs more; the project name says which
   * system the work belongs to, which is often the better hint when the title is
   * written in a user's own words.
   *
   * One text naming a workspace outright is decisive **for that text**: the weaker
   * run and word rules would otherwise credit a sibling workspace whose name merely
   * starts the same way (`zops-` alone matched both zops workspaces).
   * @param candidates - `{ text, weight, label }` entries to test.
   * @param workspaces - every known workspace.
   * @returns the best workspace with its score and which candidates matched it.
   */
  function matchWorkspace(candidates, workspaces) {
    const names = new Map()
    for (const workspace of workspaces) {
      const name = String(workspace.title ?? '').toLowerCase()
      if (name !== '') names.set(workspace, name)
    }
    const totals = new Map()
    for (const candidate of candidates) {
      const wanted = String(candidate.text ?? '').toLowerCase().trim()
      if (wanted === '') continue
      // A workspace named outright in the text wins it alone.
      const decisive = [...names].filter(([, name]) => wanted.includes(name)).map(([workspace]) => workspace)
      const pool = decisive.length > 0 ? decisive : [...names.keys()]
      // Only a word that names exactly one workspace discriminates; a word shared
      // by several (`zops` for both zops workspaces) says nothing about which.
      const words = wordsOf(candidate.text).filter(word =>
        [...names.values()].filter(name => name.includes(word)).length === 1)
      for (const workspace of pool) {
        const hit = textScore(names.get(workspace), wanted, words)
        if (hit === 0) continue
        const entry = totals.get(workspace) ?? { score: 0, how: [] }
        entry.score += Math.round(hit * candidate.weight)
        entry.how.push(candidate.label)
        totals.set(workspace, entry)
      }
    }
    let best
    for (const [workspace, entry] of totals) {
      if (best === undefined || entry.score > best.score) best = { workspace, score: entry.score, how: entry.how }
    }
    return best
  }

  /**
   * The longest run of characters two strings share.
   * @param a - first string.
   * @param b - second string.
   * @returns the run itself, or '' when nothing is shared.
   */
  function longestCommonRun(a, b) {
    let best = 0
    let at = 0
    for (let i = 0; i < a.length; i += 1) {
      for (let j = 0; j < b.length; j += 1) {
        let run = 0
        while (i + run < a.length && j + run < b.length && a[i + run] === b[j + run]) run += 1
        if (run > best) { best = run; at = i }
      }
    }
    return best === 0 ? '' : a.slice(at, at + best)
  }


  // ---- Reports: weekly / monthly -------------------------------------------

  /** Defaults for a generated report; every one is overridable in the panel. */
  const REPORT_DEFAULTS = {
    // Whole-document budget, in characters. Items are dropped from the end when
    // the summary would exceed it.
    maxChars: 900,
    // One item is one sentence; a long title is cut here rather than wrapping.
    perItemChars: 80,
    includeDoing: true,
    includeOverdue: true,
    includeNotes: false,
    showStatus: true,
    heading: '周报',
    monthlyHeading: '月报',
    intro: '',
    outro: '',
    // Lines of `项目 | 内容`, for work done outside the todo list.
    extraItems: '',
    // ---- AI polish (optional) ----
    // `none` keeps the deterministic document; every other mode asks the model to
    // rewrite it under the constraints in POLISH_MODES.
    polishMode: 'none',
    // How much the model may restructure: wording only, sentences, or paragraphs.
    polishStrength: 'medium',
    // 0 means "follow maxChars"; a positive value is the length the model aims for.
    polishTargetChars: 0,
    // Extra instruction appended to the prompt, for wording this plugin cannot guess.
    polishCustom: '',
    // `provider/model` chosen in the panel; empty means the profile's default model.
    polishModel: '',
  }

  /** What each polish mode asks the model to do, and what it must never do. */
  const POLISH_MODES = {
    none: null,
    concise: {
      label: '精简',
      goal: '把每一条压缩成更短的一句话，只保留做了什么和结果，去掉修饰与重复。',
    },
    formal: {
      label: '书面化',
      goal: '改成正式书面语：去掉口语和语气词，统一动词与句式，读起来像提交给上级的正式汇报。',
    },
    detailed: {
      label: '展开',
      goal: '在每一条里补足背景与结果，让读的人不必追问就能理解做了什么、达到什么效果。',
    },
    bullet: {
      label: '要点化',
      goal: '整理成层级要点：主项讲结论，需要时拆出子项讲细节，去掉流水账式的叙述。',
    },
    narrative: {
      label: '叙述化',
      goal: '改成连贯段落：按项目把相关条目串成一段话，适合口头汇报或粘贴进邮件正文。',
    },
  }

  /** How far the model may restructure the document. */
  const POLISH_STRENGTHS = {
    light: { label: '轻度', rule: '只改措辞，不调整条目顺序，不合并或拆分条目。' },
    medium: { label: '中度', rule: '可以调整句子结构与条目顺序，但每条仍然对应原文的一条。' },
    strong: { label: '重度', rule: '可以合并相关条目、重排段落，只要不丢失任何事实。' },
  }

  /**
   * Merge stored options over the defaults, keeping only known keys with the
   * right shape, so a hand-edited settings row cannot break a report.
   * @param stored - whatever the settings table holds.
   * @returns the effective options.
   */
  function reportOptions(stored) {
    const merged = { ...REPORT_DEFAULTS }
    if (stored === null || typeof stored !== 'object') return merged
    // Keys whose value must be one of a fixed set: an unknown mode would reach the
    // prompt builder as an undefined goal and produce a meaningless instruction.
    const enums = {
      polishMode: POLISH_MODES,
      polishStrength: POLISH_STRENGTHS,
    }
    for (const [key, fallback] of Object.entries(REPORT_DEFAULTS)) {
      const value = stored[key]
      if (value === undefined || value === null) continue
      if (Object.hasOwn(enums, key)) {
        if (typeof value === 'string' && Object.hasOwn(enums[key], value)) merged[key] = value
        continue
      }
      if (typeof fallback === 'number') {
        const number = Number(value)
        // 0 is meaningful for polishTargetChars: "follow maxChars".
        if (Number.isFinite(number) && (number > 0 || (key === 'polishTargetChars' && number === 0))) {
          merged[key] = Math.min(Math.round(number), 20000)
        }
      } else if (typeof fallback === 'boolean') {
        merged[key] = value === true
      } else if (typeof value === 'string') {
        merged[key] = value
      }
    }
    return merged
  }

  /**
   * The first and last instant of a reporting period.
   *
   * A week starts on Monday, the working week this is written for; a month starts
   * on the first. Both end now, because a report is written before the period is
   * over.
   * @param kind - `weekly` or `monthly`.
   * @param anchor - any instant inside the period.
   * @returns the range as ISO strings.
   */
  function reportRange(kind, anchor) {
    const base = anchor instanceof Date ? new Date(anchor.getTime()) : new Date(anchor ?? Date.now())
    const start = new Date(base)
    start.setHours(0, 0, 0, 0)
    const end = new Date(start)
    if (kind === 'monthly') {
      // A month report covers the whole month: the first through the last day,
      // so a report written early still names the period it belongs to.
      start.setDate(1)
      end.setTime(start.getTime())
      end.setMonth(end.getMonth() + 1)
      end.setDate(0)
      end.setHours(23, 59, 59, 999)
    } else {
      // A week report covers the working week: Monday through Friday. Weekend
      // work is not what the report is for, and a Friday-to-Sunday range would
      // put work done next week into this week's report.
      const offset = (start.getDay() + 6) % 7
      start.setDate(start.getDate() - offset)
      end.setTime(start.getTime())
      end.setDate(end.getDate() + 4)
      end.setHours(23, 59, 59, 999)
    }
    const ymd = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
    return { from: start.toISOString(), to: end.toISOString(), fromDay: ymd(start), toDay: ymd(end), start, end }
  }

  /**
   * Cut a string to a budget, ending it with an ellipsis when it was longer.
   * @param text - the text to cut.
   * @param limit - maximum length.
   * @returns the text, possibly shortened.
   */
  function clip(text, limit) {
    const value = String(text ?? '').replace(/\s+/g, ' ').trim()
    return value.length <= limit ? value : `${value.slice(0, Math.max(1, limit - 1))}…`
  }

  /**
   * Parse the hand-written lines that carry work missing from the todo list.
   * @param text - lines of `项目 | 内容` or a bare sentence.
   * @returns items in document order.
   */
  function reportExtras(text) {
    return String(text ?? '')
      .split('\n')
      .map(line => line.trim())
      .filter(line => line !== '' && line.startsWith('#') === false)
      .map(line => {
        // The project is whichever side of a pipe or a full-width colon is present.
        const piped = /^([^|｜]+)[|｜](.+)$/.exec(line)
        if (piped !== null) return { project: piped[1].trim(), text: piped[2].trim() }
        const colon = /^([^:：]{1,24})[:：]\s*(.+)$/.exec(line)
        if (colon !== null) return { project: colon[1].trim(), text: colon[2].trim() }
        return { project: '', text: line }
      })
  }

  /**
   * Build a weekly or monthly report from the todo data.
   * @param payload - `kind`, optional `anchor`, optional `options` overrides.
   * @returns the Markdown, the counts behind it, and the period it covers.
   */
  function buildReport(payload) {
    const kind = payload?.kind === 'monthly' ? 'monthly' : 'weekly'
    const settingsRow = readSettingJson('reportOptions', null)
    const options = reportOptions({ ...(settingsRow ?? {}), ...(payload?.options ?? {}) })
    const range = reportRange(kind, payload?.anchor)
    const fromMs = range.start.getTime()
    const toMs = range.end.getTime()
    const nowMs = Date.now()
    const live = [...todos.entries()].map(([, todo]) => todo).filter(todo => todo.deletedAt == null)
    const projectNameOf = todo => {
      const name = todo.projectId === null ? undefined : entities.projects.get(todo.projectId)?.name
      return typeof name === 'string' && name !== '' ? name : ''
    }
    const reasonOf = todo => {
      if (todo.status === 'done') return '已完成'
      if (todo.status === 'closed') return '已关闭'
      if (todo.status === 'in_review') return '待验收'
      if (todo.status === 'doing') return '进行中'
      if (typeof todo.endAt === 'string' && Date.parse(todo.endAt) < nowMs) return '已逾期'
      return '待办'
    }

    /** One item, with the sentence a reader would write for it. */
    const itemOf = todo => {
      const base = clip(todo.title, options.perItemChars)
      const note = options.includeNotes && typeof todo.notes === 'string' && todo.notes.trim() !== ''
        ? `（${clip(todo.notes.split('\n')[0], 40)}）`
        : ''
      const extra = (todo.summary ?? '').trim() !== '' && payload?.includeSummary === true
        ? `，${clip(todo.summary, 60)}`
        : ''
      return { project: projectNameOf(todo), text: `${base}${note}${extra}`, status: reasonOf(todo) }
    }

    // Finished inside the period: the completion stamp is what dates the work.
    const completed = live
      .filter(todo => todo.status === 'done' || todo.status === 'closed')
      .filter(todo => {
        const stamp = todo.completedAt ?? todo.updatedAt
        const at = Date.parse(stamp)
        return Number.isFinite(at) && at >= fromMs && at <= toMs
      })
      .map(itemOf)
    const doing = options.includeDoing
      ? live.filter(todo => todo.status === 'doing' || todo.status === 'in_review').map(itemOf)
      : []
    // Overdue means "this period's work that slipped": the due date has to fall
    // inside the period, so a monthly report does not inherit last month's backlog.
    const overdue = options.includeOverdue
      ? live
        .filter(todo => todo.status === 'todo')
        .filter(todo => {
          if (typeof todo.endAt !== 'string') return false
          const due = Date.parse(todo.endAt)
          return Number.isFinite(due) && due < nowMs && due >= fromMs && due <= toMs
        })
        .map(itemOf)
      : []

    // Hand-written lines join the same grouping, so one project stays one block.
    const extras = reportExtras(options.extraItems).map(entry => ({ project: entry.project, text: entry.text, status: '' }))
    const all = [...completed, ...doing, ...overdue, ...extras]

    const groups = new Map()
    for (const item of all) {
      const key = item.project === '' ? '其他' : item.project
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(item)
    }
    // Projects with more work come first; the order stays stable otherwise.
    const ordered = [...groups.entries()].sort((a, b) => b[1].length - a[1].length)

    const heading = kind === 'monthly' ? options.monthlyHeading : options.heading
    const titleLine = `# ${heading} ${range.fromDay} ~ ${range.toDay}`
    const footer = `本期完成 ${completed.length} 项，进行中 ${doing.length} 项${overdue.length > 0 ? `，逾期 ${overdue.length} 项` : ''}。`
    const noteLine = `（字数上限 ${options.maxChars}，部分条目已省略）`

    // Every line that is emitted regardless of the body, measured exactly as the
    // document will join it: a blank line between parts costs a newline too.
    const fixed = [
      titleLine,
      options.intro.trim() === '' ? null : options.intro.trim(),
      noteLine,
      options.outro.trim() === '' ? null : options.outro.trim(),
      footer,
    ].filter(line => line !== null)
    // Reserve the note line as well: a truncated document must still fit the cap.
    const fixedCost = fixed.reduce((sum, line) => sum + line.length + 1, 0)
    let budget = options.maxChars - fixedCost

    const lines = [titleLine]
    if (options.intro.trim() !== '') lines.push('', options.intro.trim())

    let truncated = false
    let kept = 0
    for (const [project, items] of ordered) {
      // A group header plus its leading blank line; a group that does not fit is
      // dropped whole rather than emitting a header with no items under it.
      const header = `## ${project}`
      if (budget - (header.length + 2) <= 0) { truncated = true; break }
      budget -= header.length + 2
      const block = []
      let index = 0
      for (const item of items) {
        const suffix = options.showStatus && item.status !== '' ? `，${item.status}` : ''
        const line = `${index + 1}、${item.text}${suffix}`
        if (budget - (line.length + 1) <= 0) { truncated = true; break }
        budget -= line.length + 1
        block.push(line)
        index += 1
        kept += 1
      }
      if (block.length === 0) continue
      lines.push('', header, ...block)
    }
    if (truncated) lines.push('', noteLine)
    if (options.outro.trim() !== '') lines.push('', options.outro.trim())
    lines.push('', footer)

    const markdown = lines.join('\n')
    return {
      kind,
      markdown,
      charCount: markdown.length,
      truncated,
      options,
      range: { from: range.from, to: range.to, fromDay: range.fromDay, toDay: range.toDay },
      stats: {
        completed: completed.length,
        doing: doing.length,
        overdue: overdue.length,
        extras: extras.length,
        groups: ordered.length,
        items: kept,
      },
    }
  }

  // ---- Saved reports ------------------------------------------------------

  /**
   * The storage key that identifies one report: its kind plus the day it starts.
   *
   * The per-record layout uses the key as a file name, so it must stay within
   * `[A-Za-z0-9_-]`; a colon is not path-safe and the store rejects it.
   */
  function reportKey(kind, fromDay) {
    return `${kind}-${fromDay}`
  }

  /**
   * Store a report, replacing the one already saved for the same period.
   * @param payload - `kind`, `markdown`, optional `polished` and its settings.
   * @returns the stored record.
   */
  async function saveReport(payload) {
    const kind = payload?.kind === 'monthly' ? 'monthly' : 'weekly'
    const markdown = typeof payload?.markdown === 'string' ? payload.markdown : ''
    if (markdown.trim() === '') throw new TodoError('invalid', '没有可保存的内容，请先生成报告')
    const built = buildReport({ kind, anchor: payload?.anchor })
    const fromDay = typeof payload?.fromDay === 'string' && payload.fromDay !== ''
      ? payload.fromDay
      : built.range.fromDay
    const toDay = typeof payload?.toDay === 'string' && payload.toDay !== ''
      ? payload.toDay
      : built.range.toDay
    const id = reportKey(kind, fromDay)
    const existing = reports.get(id)
    const record = {
      id,
      kind,
      fromDay,
      toDay,
      markdown,
      polished: typeof payload?.polished === 'string' && payload.polished !== '' ? payload.polished : null,
      polishMode: typeof payload?.polishMode === 'string' ? payload.polishMode : null,
      polishModel: typeof payload?.polishModel === 'string' ? payload.polishModel : null,
      stats: built.stats,
      charCount: markdown.length,
      createdAt: existing?.createdAt ?? now(),
      updatedAt: now(),
    }
    await reports.put(id, record)
    return record
  }

  /**
   * Every saved report, newest period first.
   * @param payload - optional `kind` filter.
   * @returns the records, without their document text.
   */
  function listReports(payload) {
    const kind = payload?.kind === 'weekly' || payload?.kind === 'monthly' ? payload.kind : null
    return [...reports.entries()]
      .map(([, record]) => record)
      .filter(record => kind === null || record.kind === kind)
      .sort((left, right) => right.fromDay.localeCompare(left.fromDay) || right.updatedAt.localeCompare(left.updatedAt))
      .map(record => ({
        id: record.id,
        kind: record.kind,
        fromDay: record.fromDay,
        toDay: record.toDay,
        charCount: record.markdown.length,
        polished: record.polished !== null && record.polished !== undefined,
        polishMode: record.polishMode ?? null,
        polishModel: record.polishModel ?? null,
        stats: record.stats ?? null,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      }))
  }

  // ---- AI polish -----------------------------------------------------------

  /** Longest a polish may take before it is abandoned; a report must stay usable. */
  const POLISH_TIMEOUT_MS = 90_000

  /** How long a route probe may take before the route is treated as unusable. */
  const POLISH_PROBE_MS = 20_000
  /** How long a probe verdict stays valid. */
  const POLISH_CACHE_MS = 6 * 60 * 60 * 1000

  /**
   * Whether one provider/model pair can actually answer.
   *
   * The cheapest possible request: a few tokens, no system prompt. It costs one
   * call per model when the catalogue loads, and saves the user from picking a
   * route that fails on first use.
   * @param llm - the llm service.
   * @param provider - the provider route.
   * @param model - the model id.
   * @returns true when the route answered within the deadline.
   */
  async function probePolishRoute(llm, provider, model) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), POLISH_PROBE_MS)
    try {
      const stream = llm.stream({
        provider,
        model,
        messages: [{ role: 'user', content: [{ type: 'text', text: 'ok' }] }],
        maxTokens: 4,
        signal: controller.signal,
      })
      for await (const chunk of stream) {
        if (chunk?.type !== 'finish') continue
        const kind = chunk.reason?.kind
        return kind !== 'error' && kind !== 'aborted'
      }
      return false
    } catch {
      return false
    } finally {
      clearTimeout(timer)
    }
  }

  /**
   * Which provider and model a polish runs on.
   *
   * The default model is the right answer in almost every case: it is what the
   * user already chose for this profile. Providers are only enumerated to report
   * what exists, and to keep a usable route when no default is configured.
   * @param llm - the llm service.
   * @returns the route, or null when nothing usable is registered.
   */
  async function resolvePolishRoute(llm, chosen) {
    // An explicit `provider/model` from the panel wins: the user picked it.
    if (typeof chosen === 'string' && chosen.includes('/')) {
      const at = chosen.indexOf('/')
      const provider = chosen.slice(0, at)
      const model = chosen.slice(at + 1)
      if (provider !== '' && model !== '') return { provider, model, source: 'chosen' }
    }
    const preferred = ctx.get('agentDefaultModel')
    if (preferred !== undefined && typeof preferred.currentSelection === 'function') {
      const selection = preferred.currentSelection()
      if (typeof selection?.provider === 'string' && selection.provider !== ''
        && typeof selection?.model === 'string' && selection.model !== '') {
        return { provider: selection.provider, model: selection.model, source: 'default' }
      }
    }
    if (typeof llm.listProviders !== 'function') return null
    const providers = llm.listProviders()
    const first = Array.isArray(providers) ? providers[0] : undefined
    if (first === undefined || typeof first.id !== 'string') return null
    if (typeof llm.listModels !== 'function') return null
    const models = await llm.listModels(first.id).catch(() => [])
    const model = Array.isArray(models) ? models[0] : undefined
    if (model === undefined || typeof model.id !== 'string') return null
    return { provider: first.id, model: model.id, source: 'first-registered' }
  }

  /**
   * Every provider/model pair a polish could run on.
   * @param llm - the llm service.
   * @returns the selectable routes, and the default one when there is one.
   */
  async function listPolishModels(llm) {
    if (typeof llm.listProviders !== 'function') return { models: [], defaultRoute: null }
    // Probing every route costs one call each, so the verdict is cached: a route
    // that worked an hour ago almost certainly still works, and the panel must not
    // wait half a minute every time it opens.
    const cached = readSettingJson('polishModelCache', null)
    if (cached !== null && typeof cached.checkedAt === 'number'
      && Date.now() - cached.checkedAt < POLISH_CACHE_MS
      && Array.isArray(cached.routes)) {
      const providers = llm.listProviders()
      const names = new Map((Array.isArray(providers) ? providers : []).map(item => [item.id, item.name]))
      return {
        models: cached.routes.map(route => ({ ...route, providerName: names.get(route.provider) ?? route.provider })),
        defaultRoute: await defaultPolishRoute(),
        cached: true,
      }
    }
    const providers = llm.listProviders()
    const routes = []
    for (const provider of Array.isArray(providers) ? providers : []) {
      if (typeof provider?.id !== 'string' || provider.id === '') continue
      const models = typeof llm.listModels === 'function'
        ? await llm.listModels(provider.id).catch(() => [])
        : []
      for (const model of Array.isArray(models) ? models : []) {
        if (typeof model?.id !== 'string' || model.id === '') continue
        // A catalogue entry is not a working route: a gateway can advertise a model
        // its upstream refuses. Offering it means every polish on it fails, so the
        // route is probed once and dropped when it cannot answer.
        if (!(await probePolishRoute(llm, provider.id, model.id))) continue
        routes.push({
          value: `${provider.id}/${model.id}`,
          provider: provider.id,
          providerName: provider.name ?? provider.id,
          model: model.id,
          name: model.name ?? model.id,
          description: model.description,
        })
      }
    }
    await writeSettingJson('polishModelCache', { checkedAt: Date.now(), routes })
    return { models: routes, defaultRoute: await defaultPolishRoute(), cached: false }
  }

  /**
   * The profile's default model as a `provider/model` string.
   * @returns the route, or null when no default is configured.
   */
  async function defaultPolishRoute() {
    const preferred = ctx.get('agentDefaultModel')
    const selection = preferred !== undefined && typeof preferred.currentSelection === 'function'
      ? preferred.currentSelection()
      : undefined
    return typeof selection?.provider === 'string' && typeof selection?.model === 'string'
      ? `${selection.provider}/${selection.model}`
      : null
  }

  /**
   * Build the system prompt and the user prompt for one polish.
   *
   * The constraints come first and are repeated in the closing line: a model that
   * is asked to "improve" a report will happily invent achievements, and a report
   * that invents work is worse than an unpolished one.
   * @param markdown - the deterministic report.
   * @param options - the effective report options.
   * @returns the prompts.
   */
  function buildPolishPrompt(markdown, options) {
    const mode = POLISH_MODES[options.polishMode]
    const strength = POLISH_STRENGTHS[options.polishStrength]
    const target = options.polishTargetChars > 0 ? options.polishTargetChars : options.maxChars
    const system = [
      '你是一名周报与月报的润色助手。你的唯一任务是在不改变事实的前提下改写给定文本。',
      '',
      '硬性约束（违反任何一条都算失败）：',
      '1. 不得新增、删除或改动任何事实：原文没有的工作、成果、问题一律不得出现。',
      '2. 保留所有数字、日期、项目名、人名、接口名、版本号，原样输出。',
      '3. 保留 Markdown 结构：标题层级、项目分组、列表编号都不要改成别的形式。',
      '4. 只输出润色后的正文，不要写「好的」「以下是」这类开场，也不要解释你改了什么。',
      '5. 不要用代码围栏把整篇正文包起来。',
    ].join('\n')
    const prompt = [
      `润色目标（${mode.label}）：${mode.goal}`,
      `改写幅度（${strength.label}）：${strength.rule}`,
      `目标长度：约 ${target} 字，尽量不要明显超出。`,
      options.polishCustom.trim() === '' ? '' : `额外要求：${options.polishCustom.trim()}`,
      '',
      '以下是待润色的正文：',
      '',
      markdown,
    ].filter(line => line !== '').join('\n')
    return { system, prompt }
  }

  /**
   * Drop the wrapper a model tends to add around a rewritten document.
   *
   * A whole-document code fence and a leading acknowledgement are not part of the
   * report, and a panel that shows them makes every polish look broken.
   * @param text - the model's output.
   * @returns the report text.
   */
  function stripPolishWrapper(text) {
    let value = String(text ?? '').trim()
    // A fence around the entire answer: ```markdown ... ``` or ``` ... ```
    const fenced = /^```[a-zA-Z]*\n([\s\S]*?)\n?```$/.exec(value)
    if (fenced !== null) value = fenced[1].trim()
    // A leading acknowledgement line before the document's own first heading.
    const lines = value.split('\n')
    const firstHeading = lines.findIndex(line => /^#{1,6}\s/.test(line))
    if (firstHeading > 0) {
      const preamble = lines.slice(0, firstHeading).join('\n').trim()
      // Only drop it when it reads as an acknowledgement, not as real content.
      if (preamble.length <= 80 && /^(好的|以下是|这是|已为你|下面)/.test(preamble)) {
        value = lines.slice(firstHeading).join('\n').trim()
      }
    }
    return value
  }

  /**
   * Run one polish and return the rewritten document.
   * @param payload - `markdown`, `options`, optional `signal`.
   * @returns the polished text and the route it ran on.
   */
  async function polishReport(payload) {
    const llm = ctx.get('llm')
    if (llm === undefined || typeof llm.stream !== 'function') {
      throw new TodoError('unavailable', '当前 profile 没有可用的模型服务，无法润色', 503)
    }
    const options = reportOptions({ ...(readSettingJson('reportOptions', null) ?? {}), ...(payload?.options ?? {}) })
    if (options.polishMode === 'none' || POLISH_MODES[options.polishMode] === null) {
      throw new TodoError('invalid', '请先选择一种润色模式')
    }
    const markdown = typeof payload?.markdown === 'string' ? payload.markdown : ''
    if (markdown.trim() === '') throw new TodoError('invalid', '没有可润色的内容，请先生成报告')

    const route = await resolvePolishRoute(llm, options.polishModel)
    if (route === null) {
      throw new TodoError('unavailable', '没有找到可用的模型路由，请先在设置里配置默认模型', 503)
    }

    const { system, prompt } = buildPolishPrompt(markdown, options)
    // A hang must not hold the request open: the plain report stays available.
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), POLISH_TIMEOUT_MS)
    const signal = payload?.signal instanceof AbortSignal ? payload.signal : controller.signal
    let text = ''
    let failure = null
    try {
      const stream = llm.stream({
        provider: route.provider,
        model: route.model,
        system,
        messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
        signal,
      })
      for await (const chunk of stream) {
        if (chunk === null || typeof chunk !== 'object') continue
        if (chunk.type === 'text-delta' && typeof chunk.text === 'string') text += chunk.text
        else if (chunk.type === 'finish') {
          const reason = chunk.reason
          if (reason?.kind === 'error' || reason?.kind === 'aborted') {
            failure = reason.failure?.message ?? `模型调用${reason.kind === 'aborted' ? '被中止' : '失败'}`
          }
        }
      }
    } catch (error) {
      failure = controller.signal.aborted ? `润色超时（超过 ${Math.round(POLISH_TIMEOUT_MS / 1000)} 秒）` : String(error?.message ?? error)
    } finally {
      clearTimeout(timer)
    }
    if (failure !== null) throw new TodoError('unavailable', `润色失败：${failure}`, 503)

    const polished = stripPolishWrapper(text)
    if (polished === '') throw new TodoError('unavailable', '模型没有返回内容，请重试', 503)
    return {
      markdown: polished,
      original: markdown,
      mode: options.polishMode,
      strength: options.polishStrength,
      provider: route.provider,
      model: route.model,
      routeSource: route.source,
      charCount: polished.length,
      originalCharCount: markdown.length,
    }
  }

  async function suggest(payload) {
    const draft = payload?.draft ?? {}
    const currentCwd = typeof payload?.cwd === 'string' ? payload.cwd : undefined
    const currentSessionId = typeof payload?.sessionId === 'string' ? payload.sessionId : undefined
    const all = [...todos.entries()].map(([, todo]) => todo)
    const registry = ctx.get('workspaceRegistry')
    const reasons = []
    let workspaceId
    let workspaceName
    let score = 0

    const sameProject = draft.projectId === undefined || draft.projectId === null
      ? []
      : all.filter(todo => todo.projectId === draft.projectId && typeof todo.workspaceId === 'string' && todo.workspaceId !== '')

    // Only an explicit configuration preselects a workspace: the project's bound
    // workspace, or the workspace this task was dispatched to before. Everything
    // else stays on "default directory" so a dispatch never silently lands in a
    // directory the user did not choose.
    if (registry !== undefined) {
      const workspaces = registry.list()
      const project = draft.projectId === undefined ? undefined : entities.projects.get(draft.projectId)
      const bound = project?.workspaceId
      if (typeof bound === 'string' && bound !== '') {
        const hit = workspaces.find(item => item.id === bound)
        if (hit !== undefined) {
          workspaceId = hit.id
          workspaceName = hit.title
          score += 50
          reasons.push('项目已绑定工作区')
        }
      }
      if (workspaceId === undefined && typeof draft.workspaceId === 'string' && draft.workspaceId !== '') {
        const hit = workspaces.find(item => item.id === draft.workspaceId)
        if (hit !== undefined) {
          workspaceId = hit.id
          workspaceName = hit.title
          score += 40
          reasons.push('上次派发使用的工作区')
        }
      }
      // With no bound workspace, the task's own wording decides: its title, and the
      // project it belongs to. A project name often names the system the work sits
      // in, which the title may describe in a user's own words.
      if (workspaceId === undefined) {
        const projectName = project?.name ?? (typeof draft.projectName === 'string' ? draft.projectName : '')
        const match = matchWorkspace([
          { text: draft.title, weight: 1, label: 'title' },
          { text: projectName, weight: 0.8, label: 'project' },
        ], workspaces)
        if (match !== undefined) {
          workspaceId = match.workspace.id
          workspaceName = match.workspace.title
          score += match.score
          const parts = []
          if (match.how.includes('title')) parts.push('标题')
          if (match.how.includes('project') && projectName !== '') parts.push(`项目「${projectName}」`)
          reasons.push(`${parts.join('和')}匹配工作区「${match.workspace.title}」`)
        }
      }
      if (workspaceId === undefined) reasons.push('未配置工作区，使用默认目录')
    }

    const files = new Map()
    for (const todo of sameProject) {
      for (const file of todo.fileRefs ?? []) files.set(file, (files.get(file) ?? 0) + 1)
    }
    const suggestedFiles = [...files.entries()]
      .sort((left, right) => right[1] - left[1])
      .slice(0, 3)
      .map(([path, count]) => ({ path, count }))
    if (suggestedFiles.length > 0) reasons.push('同项目历史文件')

    const confidence = score >= 50 ? 'high' : score >= 30 ? 'medium' : 'low'

    // Offer every workspace so the panel can override the guess, and list the
    // most recent sessions so "reuse a session" is actually reachable.
    const workspaceChoices = registry === undefined ? [] : registry.list().map(workspace => ({
      id: workspace.id,
      title: workspace.title,
      path: workspace.path,
    }))
    let recentSessions = []
    const controller = ctx.get('sessionController')
    const includeArchived = payload?.includeArchived === true
    // Archived ids live on the workspace registry, not on a list row.
    const archivedIds = new Set(registry?.archivedSessionIds ?? [])
    if (controller !== undefined && typeof controller.list === 'function') {
      try {
        const listed = await controller.list({}, new AbortController().signal)
        recentSessions = (listed?.items ?? [])
          .filter(item => item.blank !== true && item.origin !== 'subagent')
          .map(item => ({
            sessionId: String(item.sessionId),
            cwd: typeof item.cwd === 'string' ? item.cwd : null,
            running: item.running === true,
            updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : null,
            archived: archivedIds.has(String(item.sessionId)),
            // A list row may already carry the title on a cold cache hit.
            title: typeof item.projections?.values?.title === 'string' ? item.projections.values.title : null,
          }))
          .filter(item => includeArchived || item.archived !== true)
          .sort((left, right) => (right.updatedAt ?? 0) - (left.updatedAt ?? 0))
          .slice(0, 60)
      } catch (error) {
        ctx.logger?.warn?.(`dsh-todo: could not list sessions: ${String(error)}`)
      }
    }

    // The `title` projection is deliberately outside the list summary key set, so
    // a row normally arrives without it. Read each remaining title in parallel;
    // a failure degrades that one entry to its directory label rather than
    // dropping the whole picker.
    if (controller !== undefined && typeof controller.projections === 'function') {
      const pending = recentSessions.filter(session =>
        !(typeof session.title === 'string' && session.title !== ''))
      const concurrency = 6
      let cursor = 0
      /** Read one title, degrading to the directory label on any failure. */
      const readTitle = async session => {
        try {
          const view = await controller.projections({ sessionId: session.sessionId }, new AbortController().signal)
          const values = view !== null && view !== undefined && 'values' in view ? view.values : undefined
          const title = values?.title
          if (typeof title === 'string' && title.trim() !== '') session.title = title.trim()
        } catch {
          // No title for this row; the label falls back to its directory.
        }
      }
      await Promise.all(Array.from({ length: concurrency }, async () => {
        while (cursor < pending.length) {
          const session = pending[cursor]
          cursor += 1
          await readTitle(session)
        }
      }))
    }

    // Make sure the shared Session exists, so the picker can offer it.
    if (sharedSessionId === null) {
      await ensureSharedSession(typeof currentCwd === 'string' ? currentCwd : undefined)
    }
    // Prefer a recent session already sitting in the resolved workspace; fall
    // back to the caller's own session, then to the most recent one.
    const sessionChoices = recentSessions.map(session => {
      const owner = workspaceChoices.find(item => item.path === session.cwd)
      const segments = session.cwd === null ? [] : session.cwd.split('/').filter(Boolean)
      const tail = segments.length >= 2 ? segments.slice(-2).join('/') : segments[segments.length - 1] ?? ''
      const directory = owner === undefined ? (tail === '' ? session.sessionId.slice(0, 8) : tail) : owner.title
      return {
        ...session,
        directory,
        // The picker shows the session's own title; the directory is context.
        label: typeof session.title === 'string' && session.title !== '' ? session.title : directory,
      }
    })
    // The shared todo Session is the default: one conversation carries the whole
    // backlog. A session of the chosen workspace wins only when the shared one is
    // not among the choices.
    const shared = sessionChoices.find(session => session.sessionId === sharedSessionId)
    const preferred = shared
      ?? sessionChoices.find(session => session.cwd !== null && workspaceChoices.find(w => w.id === workspaceId)?.path === session.cwd)
      ?? sessionChoices.find(session => session.sessionId === currentSessionId)
      ?? sessionChoices[0]

    return {
      workspaceId: workspaceId ?? null,
      workspaceName: workspaceName ?? null,
      sessionId: currentSessionId ?? preferred?.sessionId ?? null,
      preferredSessionId: preferred?.sessionId ?? null,
      workspaces: workspaceChoices,
      sessions: sessionChoices,
      files: suggestedFiles,
      confidence,
      reasons,
      cwd: currentCwd ?? null,
    }
  }

  /** Compose the model prompt handed to a dispatched session. */
  function buildPrompt(todo, draft = {}) {
    const project = todo.projectId === undefined || todo.projectId === null ? undefined : entities.projects.get(todo.projectId)
    const requester = todo.requesterId === undefined || todo.requesterId === null ? undefined : entities.requesters.get(todo.requesterId)
    const assignee = todo.assigneeId === undefined || todo.assigneeId === null ? undefined : entities.assignees.get(todo.assigneeId)
    // The self owner is stored under a locale-neutral key; a prompt must show the
    // name, never the key.
    const displayName = entity => (entity === undefined ? undefined
      : entity.name === SELF_OWNER_KEY ? '我' : entity.name)
    const files = normalizeFileRefs(draft.fileRefs ?? todo.fileRefs)
    // A dispatch always means "run this task now"; filing a task is the panel's
    // own job and never involves an agent.
    const lines = [
      `开始执行任务：${todo.title}`,
      [
        project === undefined ? null : `项目 ${displayName(project)}`,
        requester === undefined ? null : `需求人 ${displayName(requester)}`,
        assignee === undefined ? null : `负责人 ${displayName(assignee)}`,
      ].filter(Boolean).join(' / '),
      todo.endAt ? `截止：${todo.endAt}` : null,
      todo.notes ? `备注：${todo.notes}` : null,
      files.length > 0 ? `关联文件：${files.map(path => `@${path}`).join(' ')}` : null,
      `这是一次执行任务，不一定能一次做完；做到哪算哪，把进展和结果都记下来。`,
      `完成后：调用 todo 工具的 done 动作，传入 id=${todo.id} 和 summary 参数（执行摘要必须走 summary 参数，不要写进 notes/备注）；`,
      `最后提醒用户：在对话里输入 \`/todos\` 会列出待办，再回复序号即可完成（或直接输入 \`/todos done\`）。`,
    ].filter(line => typeof line === 'string' && line.length > 0)
    const children = [...subtasks.entries()]
      .map(([, subtask]) => subtask)
      .filter(subtask => subtask.todoId === todo.id)
      .sort((left, right) => left.order - right.order)
    if (children.length > 0) {
      lines.splice(2, 0, `子任务：${children.map((item, index) => `${index + 1}. ${item.text}`).join('  ')}`)
    }
    return lines.join('\n')
  }

  /**
   * Hand one todo to an Agent session: reuse the bound session, or create a new
   * one in the resolved workspace, then prompt it.
   * @param payload - todo id plus optional workspace / session / files / prompt.
   * @returns the session that now owns the work.
   */
  async function dispatch(payload) {
    const controller = ctx.get('sessionController')
    if (controller === undefined) throw new TodoError('unavailable', 'session controller is unavailable in this profile', 503)
    const todo = requireTodo(payload?.id)
    const reuse = payload?.mode === 'session' && typeof payload?.sessionId === 'string' && payload.sessionId !== ''
    let sessionId = reuse ? payload.sessionId : undefined
    let sessionWorkspaceId = payload?.workspaceId ?? undefined
    if (sessionId === undefined) {
      // A named workspace must exist, whatever Session runs there.
      if (typeof payload?.workspaceId === 'string' && payload.workspaceId !== '') {
        const registry = ctx.get('workspaceRegistry')
        const known = registry === undefined ? undefined : registry.list().find(item => item.id === payload.workspaceId)
        if (known === undefined) {
          throw new TodoError('invalid', `workspace "${payload.workspaceId}" not found`)
        }
      }
      // "New session" means new: the work gets a conversation of its own, created in
      // the chosen workspace. Reusing the shared todo Session here made the choice a
      // lie and dropped the workspace entirely.
      const created = await controller.create({
        ...(typeof payload?.workspaceId === 'string' && payload.workspaceId !== '' ? { workspaceId: payload.workspaceId } : {}),
        ...(typeof payload?.cwd === 'string' && payload.cwd !== '' ? { cwd: payload.cwd } : {}),
        ...(typeof payload?.agentPreset === 'string' && payload.agentPreset !== '' ? { agentPreset: payload.agentPreset } : {}),
      })
      sessionId = created?.sessionId
      if (typeof sessionId !== 'string' || sessionId === '') {
        throw new TodoError('unavailable', 'the session controller did not return a session id', 503)
      }
      if (typeof created.agentPreset === 'string') payload.agentPreset = created.agentPreset
      sessionWorkspaceId = created?.workspaceId ?? payload?.workspaceId
    }
    const text = typeof payload?.prompt === 'string' && payload.prompt.trim() !== ''
      ? payload.prompt.trim()
      : buildPrompt(todo, payload ?? {})
    // `prompt` requires a live cancellation signal; this call owns its own, since
    // the dispatch completes as soon as the Agent admits the message.
    const signal = new AbortController().signal
    await controller.prompt({
      requestId: randomUUID(),
      sessionId,
      mode: 'queue',
      content: [{ type: 'text', text }],
    }, signal)
    const next = {
      ...todo,
      ...(sessionWorkspaceId ? { workspaceId: sessionWorkspaceId } : {}),
      sessionId,
      // Starting work always means in progress, whatever the task was before.
      status: 'doing',
      fileRefs: normalizeFileRefs([...(todo.fileRefs ?? []), ...(payload?.fileRefs ?? [])]),
      dispatches: [
        ...(todo.dispatches ?? []),
        { id: randomUUID(), sessionId, prompt: text, at: now() },
      ].slice(-20),
      updatedAt: now(),
    }
    // The work may not finish, so the task keeps a reminder while it runs; the
    // reminder is revoked when the task settles.
    const started = await syncReminder(next)
    await todos.put(started.id, started)
    await recordHistory(next.id, 'dispatch', `派发到会话 ${sessionId}`, { kind: 'dispatch', sessionId })
    return { sessionId, prompt: text, todo: next }
  }

  /**
   * Advance one date by a recurrence step, honouring month lengths.
   * @param iso - current instant.
   * @param rule - normalised recurrence rule.
   * @returns the next instant, or null when the rule has ended.
   */
  function nextOccurrence(iso, rule) {
    if (rule === null || iso === null) return null
    const current = new Date(iso)
    if (Number.isNaN(current.getTime())) return null
    const step = Number.isInteger(rule.interval) ? rule.interval : 1
    if (rule.freq === 'daily') current.setDate(current.getDate() + step)
    else if (rule.freq === 'weekly') current.setDate(current.getDate() + step * 7)
    else {
      const wantedDay = current.getDate()
      current.setDate(1)
      current.setMonth(current.getMonth() + step)
      const lastDay = new Date(current.getFullYear(), current.getMonth() + 1, 0).getDate()
      current.setDate(Math.min(wantedDay, lastDay))
    }
    if (typeof rule.until === 'string' && rule.until !== '') {
      const limit = new Date(`${rule.until}T23:59:59.999Z`)
      if (!Number.isNaN(limit.getTime()) && current.getTime() > limit.getTime()) return null
    }
    return current.toISOString()
  }

  /**
   * Spawn the next occurrence of a recurring todo that just completed.
   *
   * The finished row keeps its own history; the successor carries the same
   * definition forward with fresh dates so the series never loses a period.
   * @param todo - the row that just reached `done`.
   * @returns the created successor, or null when the series has ended.
   */
  async function rollRecurrence(todo) {
    const rule = normalizeRecurrence(todo.recurrence)
    if (rule === null) return null
    const nextEnd = nextOccurrence(todo.endAt ?? todo.completedAt ?? now(), rule)
    if (nextEnd === null) return null
    const shift = (iso) => {
      if (typeof iso !== 'string') return null
      return nextOccurrence(iso, rule)
    }
    const successor = await normalizeDraft({
      ...todo,
      id: randomUUID(),
      status: 'todo',
      completedAt: null,
      deletedAt: null,
      createdAt: now(),
      updatedAt: now(),
      startAt: shift(todo.startAt),
      endAt: nextEnd,
      reminderScheduleId: null,
      reminderSessionId: null,
      sessionId: todo.sessionId ?? null,
      dispatches: [],
    })
    // Subtasks restart uncompleted for the new period.
    const stored = await syncReminder(successor)
    await todos.put(stored.id, stored)
    const children = [...subtasks.entries()].map(([, item]) => item).filter(item => item.todoId === todo.id)
    for (const [index, child] of children.entries()) {
      const copy = { id: randomUUID(), todoId: stored.id, text: child.text, done: false, order: index }
      await subtasks.put(copy.id, copy)
    }
    await recordHistory(stored.id, 'create', `循环任务续期「${stored.title}」`, {
      kind: 'create', title: stored.title, recurrence: true,
    })
    return stored
  }

  /**
   * Remove one todo permanently together with its subtasks, its relations, and
   * its history. Only the recycle bin's explicit purge reaches this.
   * @param id - todo to erase.
   */
  async function purgeTodo(id) {
    for (const [key, subtask] of subtasks.entries()) {
      if (subtask.todoId === id) await subtasks.delete(key)
    }
    for (const [key, relation] of relations.entries()) {
      if (relation.fromTodoId === id || relation.toTodoId === id) await relations.delete(key)
    }
    for (const [key, entry] of history.entries()) {
      if (entry.todoId === id) await history.delete(key)
    }
    // The reminder outlives the todo otherwise, and the schedule store slowly
    // fills with rows for todos that no longer exist.
    await removeReminderFor(id)
    await todos.delete(id)
  }

  /**
   * Remove reminder rows whose todo is gone.
   *
   * A todo can disappear without its reminder being revoked — an import that
   * replaces the table, or an older build without the cleanup. Those rows would
   * keep firing, so they are cleared when the plugin loads.
   */
  async function pruneOrphanReminders(schedule) {
    if (schedule === undefined) return
    try {
      // The catalog returns every row as an array; list() is paged.
      const listed = typeof schedule.catalog === 'function'
        ? await schedule.catalog()
        : (await schedule.list({ limit: 1000 })).items
      const rows = Array.isArray(listed) ? listed : (listed?.items ?? [])
      // A reminder is stale when its todo is gone, or when the todo has settled
      // and no longer needs reminding.
      const live = new Set([...todos.entries()]
        .map(([, todo]) => todo)
        .filter(todo => todo.deletedAt == null && todo.status !== 'done' && todo.status !== 'closed' && todo.status !== 'in_review')
        .map(todo => todo.title))
      for (const row of rows) {
        const title = String(row?.title ?? '')
        if (!title.startsWith(REMINDER_TITLE_PREFIX)) continue
        // The title ends with the todo id in brackets.
        const todoTitle = title.slice(REMINDER_TITLE_PREFIX.length).replace(/\s*\[[0-9a-f-]{36}\]\s*$/i, '').trim()
        if (live.has(todoTitle)) continue
        const taskId = String(row?.id ?? row?.taskId ?? '')
        if (taskId === '') continue
        try {
          await schedule.edit({ id: taskId, action: 'delete' })
        } catch (error) {
          ctx.logger?.warn?.(`dsh-todo: could not remove reminder ${taskId}: ${String(error)}`)
        }
      }
    } catch (error) {
      ctx.logger?.warn?.(`dsh-todo: could not prune orphan reminders: ${String(error)}`)
    }
  }

  /**
   * Whether a Session can still receive a delivery.
   *
   * Archiving a Session stops every Task aimed at it, so a reminder must not stay
   * pointed at one that is gone.
   * @param sessionId - the Session to check.
   * @returns true when the Session is usable as a target.
   */
  function sessionUsable(sessionId) {
    if (typeof sessionId !== 'string' || sessionId === '') return false
    const registry = ctx.get('workspaceRegistry')
    const archived = registry?.archivedSessionIds
    if (archived !== undefined && typeof archived.has === 'function' && archived.has(sessionId)) return false
    return true
  }

  /**
   * The Session one todo's automation lives in, creating it when needed.
   *
   * Each todo owns its own Session: a reminder that shares a Session with others
   * makes archiving that one conversation silently stop several automations. One
   * automation per Session keeps the blast radius at one.
   * @param todo - the todo whose reminder is being written.
   * @returns the Session id, or null when no Session can be created.
   */
  async function ensureReminderSession(todo) {
    const controller = ctx.get('sessionController')
    if (controller === undefined || typeof controller.create !== 'function') return null
    // Reuse the remembered Session while it can still receive a delivery.
    if (sessionUsable(todo.reminderSessionId)) return todo.reminderSessionId
    try {
      const created = await controller.create({
        ...(typeof todo.workspaceId === 'string' && todo.workspaceId !== '' ? { workspaceId: todo.workspaceId } : {}),
        ...(typeof todo.cwd === 'string' && todo.cwd !== '' ? { cwd: todo.cwd } : {}),
      })
      const sessionId = created?.sessionId
      if (typeof sessionId !== 'string' || sessionId === '') return null
      return sessionId
    } catch (error) {
      ctx.logger?.warn?.(`dsh-todo: could not create a reminder session: ${String(error)}`)
      return null
    }
  }

  /**
   * The target for one todo's reminder.
   * @param todo - the todo being scheduled.
   * @returns the target request, and the Session to remember on the todo.
   */
  async function reminderTargetFor(todo) {
    const sessionId = await ensureReminderSession(todo)
    if (sessionId !== null) return { target: { kind: 'session', sessionId }, sessionId }
    // No Session could be created: the reminder still fires, in a Session of its own
    // making, rather than being lost.
    return { target: { kind: 'new_once' }, sessionId: null }
  }

  /**
   * Read every reminder row, indexed by the todo it belongs to.
   * @param schedule - the schedule service.
   * @returns the rows, and those still active.
   */
  async function listReminderRows(schedule) {
    const listed = typeof schedule.catalog === 'function'
      ? await schedule.catalog()
      : (await schedule.list({ limit: 1000 })).items
    const rows = Array.isArray(listed) ? listed : (listed?.items ?? [])
    const byTodo = new Map()
    for (const row of rows) {
      const title = String(row?.title ?? '')
      if (!title.startsWith(REMINDER_TITLE_PREFIX)) continue
      const match = /\[([0-9a-f-]{36})\]\s*$/i.exec(title)
      if (match === null) continue
      // Keep the first row per todo; duplicates are another pass's business.
      if (!byTodo.has(match[1])) byTodo.set(match[1], row)
    }
    return { rows, byTodo }
  }

  /** Health of the reminder set, as the panel reports it. */
  let reminderHealth = { total: 0, active: 0, stopped: 0, checkedAt: 0 }
  /** When the last repair started, so `state` does not sweep on every refresh. */
  let lastRepairAt = 0
  /** An in-flight repair, so concurrent reads share one pass. */
  let repairInFlight = null
  const REPAIR_INTERVAL_MS = 30_000

  /**
   * Bring the reminder set back in line with the todos.
   *
   * A reminder is stored against a Session, and archiving that Session stops the
   * reminder. Without this pass, one archived conversation silently ends every
   * due reminder the plugin created — which is exactly what a user notices as
   * "all my automations were turned off".
   *
   * Repair means: create what is missing, re-arm what was stopped, and re-point what
   * aims at a Session that is gone.
   * @param schedule - the schedule service.
   * @param options - `force` ignores the interval.
   * @returns counts of what the pass found and fixed.
   */
  async function repairReminders(schedule, options = {}) {
    if (schedule === undefined) return { checked: 0, repaired: 0, skipped: true }
    const startedAt = Date.now()
    if (!options.force && startedAt - lastRepairAt < REPAIR_INTERVAL_MS) {
      return { checked: 0, repaired: 0, skipped: true }
    }
    if (repairInFlight !== null && !options.force) return repairInFlight
    lastRepairAt = startedAt

    repairInFlight = (async () => {
      let repaired = 0
      // Open work with a future due date is exactly the set that must hold a
      // reminder; anything else is not this pass's concern.
      const open = [...todos.entries()]
        .map(([, todo]) => todo)
        .filter(todo => todo.deletedAt == null
          && todo.status !== 'done' && todo.status !== 'closed' && todo.status !== 'in_review')
        .filter(todo => typeof todo.endAt === 'string' && Date.parse(todo.endAt) > Date.now() + 5_000)
      try {
        const { byTodo } = await listReminderRows(schedule)

        let active = 0
        let stopped = 0
        let migrated = 0
        for (const todo of open) {
          const due = todo.endAt
          const hasFutureDue = typeof due === 'string' && Date.parse(due) > Date.now() + 5_000
          const row = byTodo.get(todo.id)
          if (!hasFutureDue) continue
          if (row === undefined) {
            // No reminder at all: let the normal sync create one.
            try {
              await syncReminder(todo)
              repaired += 1
            } catch (error) {
              ctx.logger?.warn?.(`dsh-todo: could not create reminder for ${todo.id}: ${String(error)}`)
            }
            continue
          }
          const targetSessionId = row?.target?.kind === 'session' ? row.target.sessionId : undefined
          const targetDead = targetSessionId !== undefined && !sessionUsable(targetSessionId)
          // A todo from an older build shares its Session with others; giving it one
          // of its own is a migration, not a repair, so it does not read as an alarm.
          const sharedByOldBuild = !sessionUsable(todo.reminderSessionId)
          const alive = row?.status === 'active' && !targetDead && !sharedByOldBuild
          if (alive) {
            active += 1
            continue
          }
          const wasStopped = row?.status !== 'active' || targetDead
          if (wasStopped) stopped += 1
          // Re-point at a Session of its own and resume the timer. Editing in place
          // keeps the row, its history, and its title.
          try {
            const { target, sessionId } = await reminderTargetFor(todo)
            await schedule.edit({
              id: String(row.id ?? row.taskId ?? ''),
              action: 'update',
              patch: { timing: { kind: 'at', at: due }, target, active: true },
            })
            if (sessionId !== null && sessionId !== todo.reminderSessionId) {
              await todos.put(todo.id, { ...todo, reminderSessionId: sessionId })
            }
            repaired += 1
            if (!wasStopped) migrated += 1
          } catch (error) {
            ctx.logger?.warn?.(`dsh-todo: could not re-arm reminder ${String(row.id)}: ${String(error)}`)
          }
        }
        reminderHealth = { total: active + stopped, active, stopped, checkedAt: Date.now() }
        if (migrated > 0) {
          ctx.logger?.info?.(`dsh-todo: gave ${migrated} reminder(s) a Session of their own`)
        }
      } finally {
        repairInFlight = null
      }
      return { checked: open.length, repaired }
    })()

    return repairInFlight
  }

  /**
   * Remove reminder rows for one todo, keeping at most one.
   * @param id - the todo id.
   * @param keepId - the reminder to keep, or null to keep none.
   * @returns the number of rows removed.
   */
  async function clearStaleReminders(id, keepId) {
    const schedule = scheduleService ?? ctx.get('schedule')
    if (schedule === undefined) return 0
    const todo = todos.get(id)
    const title = todo?.title
    if (title === undefined) return 0
    let rows
    try {
      const listed = typeof schedule.catalog === 'function'
        ? await schedule.catalog()
        : (await schedule.list({ limit: 1000 })).items
      rows = Array.isArray(listed) ? listed : (listed?.items ?? [])
    } catch {
      return 0
    }
    let removed = 0
    for (const row of rows) {
      const taskId = String(row?.id ?? row?.taskId ?? '')
      if (taskId === '' || taskId === keepId) continue
      if (!String(row?.title ?? '').startsWith(`待办到期：${title}`)) continue
      try {
        await schedule.edit({ id: taskId, action: 'delete' })
        removed += 1
      } catch {
        // A row the Host refuses simply stays; the sweep tries again later.
      }
    }
    return removed
  }

  /**
   * Revoke every reminder that belongs to one todo.
   *
   * A task can own more than one reminder row: an earlier build created rows
   * without a todo id, and a restore can leave one behind. All of them must go
   * when the task is finished or deleted, or they would keep firing.
   * @param id - the todo id.
   * @returns the number of reminders removed.
   */
  async function removeReminderFor(id) {
    const schedule = scheduleService ?? ctx.get('schedule')
    if (schedule === undefined) return 0
    const todo = todos.get(id)
    const title = todo?.title
    const ids = new Set()
    if (typeof todo?.reminderScheduleId === 'string' && todo.reminderScheduleId !== '') {
      ids.add(todo.reminderScheduleId)
    }
    // Sweep the store for rows that belong to this task.
    try {
      const listed = typeof schedule.catalog === 'function'
        ? await schedule.catalog()
        : (await schedule.list({ limit: 1000 })).items
      const rows = Array.isArray(listed) ? listed : (listed?.items ?? [])
      for (const row of rows) {
        const taskId = String(row?.id ?? row?.taskId ?? '')
        if (taskId === '') continue
        const metaId = String(row?.meta?.todoId ?? row?.payload?.todoId ?? '')
        const rowTitle = String(row?.title ?? '')
        const matchesMeta = metaId !== '' && metaId === id
        const matchesTitle = title !== undefined && rowTitle.startsWith(`待办到期：${title}`)
        if (matchesMeta || matchesTitle) ids.add(taskId)
      }
    } catch (error) {
      ctx.logger?.warn?.(`dsh-todo: could not read the reminder store: ${String(error)}`)
    }
    let removed = 0
    for (const taskId of ids) {
      try {
        await schedule.edit({ id: taskId, action: 'delete' })
        removed += 1
      } catch (error) {
        ctx.logger?.warn?.(`dsh-todo: could not remove reminder ${taskId}: ${String(error)}`)
      }
    }
    return removed
  }

  /**
   * Point every task that referenced one entity at another.
   * @param kind - the entity kind.
   * @param fromId - the entity being retired.
   * @param toId - the entity that survives.
   */
  async function moveReferencesTo(kind, fromId, toId) {
    const field = kind === 'projects' ? 'projectId' : kind === 'requesters' ? 'requesterId' : 'assigneeId'
    for (const [key, todo] of todos.entries()) {
      if (todo[field] !== fromId) continue
      await todos.put(key, { ...todo, [field]: toId, updatedAt: now() })
    }
  }

  // The Session that receives every todo reminder and dispatch. One chat holds
  // the whole backlog, so the user watches every task in one place.
  let sharedSessionId = null

  /**
   * The Session every reminder and dispatch goes to.
   *
   * The id is stored, so a reload keeps the same conversation. A Session the
   * user deleted is replaced by a fresh one.
   * @param cwd - the directory the Session should own.
   * @returns the Session id, or null when no controller is available.
   */
  async function ensureSharedSession(cwd) {
    const controller = ctx.get('sessionController')
    if (controller === undefined || typeof controller.create !== 'function') return null
    if (sharedSessionId !== null) return sharedSessionId
    const stored = readSetting('sharedSessionId', null)
    if (typeof stored === 'string' && stored !== '') {
      if (await sessionExists(controller, stored)) {
        sharedSessionId = stored
        return stored
      }
    }
    try {
      // The Host names the Session; a fixed id would be rejected as malformed.
      const created = await controller.create({
        ...(typeof cwd === 'string' && cwd !== '' ? { cwd } : {}),
      })
      const sessionId = created?.sessionId
      if (typeof sessionId !== 'string' || sessionId === '') return null
      // A fresh Session is not listed yet, so its id is taken as given; only a
      // stored id is checked against the Host.
      sharedSessionId = sessionId
      await writeSetting('sharedSessionId', sessionId)
      ctx.logger?.info?.(`dsh-todo: shared todo session ${sessionId}`)
      return sharedSessionId
    } catch (error) {
      ctx.logger?.warn?.(`dsh-todo: could not create the shared session: ${String(error)}`)
      return null
    }
  }

  /**
   * Whether one Session still exists.
   * @param controller - the session controller.
   * @param sessionId - the Session to look for.
   * @returns true when the Session is still listed.
   */
  async function sessionExists(controller, sessionId) {
    // An archived Session cannot receive a delivery, so it is not usable.
    const registry = ctx.get('workspaceRegistry')
    const archived = new Set(registry?.archivedSessionIds ?? [])
    if (archived.has(sessionId)) return false
    // A projection of the Session proves it exists without paging the list.
    if (typeof controller.projections === 'function') {
      try {
        const view = await controller.projections({ sessionId }, new AbortController().signal)
        if (view !== null && view !== undefined && !('code' in view)) return true
      } catch {
        return false
      }
    }
    if (typeof controller.list !== 'function') return false
    try {
      const listed = await controller.list({}, new AbortController().signal)
      return (listed?.items ?? []).some(item => String(item.sessionId) === sessionId)
    } catch {
      return false
    }
  }

  /**
   * Read one stored preference.
   * @param key - the preference name.
   * @param fallback - value used when the preference was never set.
   * @returns the stored value, or the fallback.
   */
  function readSetting(key, fallback) {
    const row = settings.get(key)
    if (row === undefined) return fallback
    return row.value ?? fallback
  }

  /** Read a setting that stores a JSON document. */
  function readSettingJson(key, fallback) {
    const raw = readSetting(key, null)
    if (typeof raw !== 'string' || raw === '') return fallback
    try {
      const parsed = JSON.parse(raw)
      return parsed === null || typeof parsed !== 'object' ? fallback : parsed
    } catch {
      return fallback
    }
  }

  /** Store a setting that is a JSON document. */
  async function writeSettingJson(key, value) {
    await writeSetting(key, JSON.stringify(value ?? {}))
  }

  /**
   * Store one preference.
   * @param key - the preference name.
   * @param value - the value to keep.
   */
  async function writeSetting(key, value) {
    await settings.put(key, { id: key, key, value, updatedAt: now() })
  }

  /** Human label of one entity kind, shared by errors and the panel. */
  const ENTITY_LABEL = { projects: '项目', requesters: '需求人', assignees: '负责人' }

  /** Display labels used by the Markdown export. */
  const STATUS_LABEL_TEXT = { todo: '待办', doing: '进行中', in_review: '待验收', done: '已完成', closed: '已关闭' }
  const TYPE_LABEL = { task: '任务', defect: '缺陷', feature: '新功能', improvement: '改进' }

  /** Read one table of an incoming backup as an array. */
  function backupTable(backup, name) {
    const value = backup?.[name]
    return Array.isArray(value) ? value : []
  }

  /**
   * Validate one backup and describe the work an import would do.
   * @param backup - parsed backup document.
   * @returns per-table counts and any blocking problem.
   */
  function previewImport(backup) {
    if (backup === null || typeof backup !== 'object') {
      throw new TodoError('invalid', '备份内容不是有效对象')
    }
    if (backup.format !== undefined && backup.format !== 'dsh-todo/backup') {
      throw new TodoError('invalid', `不认识的备份格式：${String(backup.format)}`)
    }
    const plan = { create: 0, update: 0, skip: 0, problems: [] }
    const check = (table, rows, validate, existing) => {
      for (const row of rows) {
        try {
          const record = table === 'todos' ? shapeOf(row) : row
          validate(record)
          if (typeof record.id !== 'string' || record.id === '') {
            plan.skip += 1
            continue
          }
          if (existing.has(record.id)) plan.update += 1
          else plan.create += 1
        } catch (error) {
          plan.skip += 1
          if (plan.problems.length < 5) {
            plan.problems.push(`${table}: ${error instanceof Error ? error.message : String(error)}`)
          }
        }
      }
    }
    const existingIds = {
      todos: todos, projects: entities.projects, requesters: entities.requesters,
      assignees: entities.assignees, subtasks, relations,
    }
    const validators = {
      todos: checkTodo, projects: checkEntity, requesters: checkEntity,
      assignees: checkEntity, subtasks: checkSubtask, relations: checkRelation,
    }
    for (const name of Object.keys(validators)) {
      const rows = backupTable(backup, name)
      const ids = new Set([...existingIds[name].entries()].map(([key]) => key))
      check(name, rows, validators[name], ids)
    }
    return plan
  }

  /**
   * Merge a backup into the store. A row whose id already exists is overwritten;
   * everything else is created. Unknown shapes are skipped row by row so one bad
   * record cannot abort the whole import.
   * @param backup - parsed backup document.
   * @returns how many rows landed per table.
   */
  async function applyImport(backup) {
    if (backup === null || typeof backup !== 'object') {
      throw new TodoError('invalid', '备份内容不是有效对象')
    }
    const written = { todos: 0, projects: 0, requesters: 0, assignees: 0, subtasks: 0, relations: 0 }
    const skipped = []
    /** Write one table, validating each row independently. */
    const writeTable = async (name, table, validator, transform) => {
      for (const row of backupTable(backup, name)) {
        try {
          const record = transform === undefined ? row : transform(row)
          validator(record)
          if (typeof record.id !== 'string' || record.id === '') throw new Error('missing id')
          await table.put(record.id, record)
          written[name] += 1
        } catch (error) {
          if (skipped.length < 10) skipped.push(`${name}: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
    }
    await writeTable('projects', entities.projects, checkEntity)
    await writeTable('requesters', entities.requesters, checkEntity)
    await writeTable('assignees', entities.assignees, checkEntity)
    await writeTable('todos', todos, checkTodo, shapeOf)
    await writeTable('subtasks', subtasks, checkSubtask)
    await writeTable('relations', relations, checkRelation)
    // Reminders follow the imported due dates rather than the backup's stale ids.
    for (const [, todo] of [...todos.entries()]) {
      if (todo.deletedAt != null) continue
      const refreshed = await syncReminder({ ...todo, reminderScheduleId: null })
      if (refreshed.reminderScheduleId !== todo.reminderScheduleId) {
        await todos.put(refreshed.id, refreshed)
      }
    }
    ctx.logger?.info?.(`dsh-todo: imported ${JSON.stringify(written)}`)
    return { written, skipped }
  }

  /** Apply one API action and return its value. */
  async function runAction(action, payload) {
    switch (action) {
      case 'state': {
        // The schedule service may have arrived after activation.
        const schedule = scheduleService ?? ctx.get('schedule')
        if (schedule !== undefined && !orphanPruneTried) {
          orphanPruneTried = true
          scheduleService = schedule
          await pruneOrphanReminders(schedule)
        }
        // Reading the panel is the moment a stopped reminder becomes visible, so
        // the health is refreshed here and a repair runs without blocking the read.
        if (schedule !== undefined) {
          const { byTodo } = await listReminderRows(schedule).catch(() => ({ byTodo: new Map() }))
          let active = 0
          let stopped = 0
          for (const [, todo] of todos.entries()) {
            if (todo.deletedAt != null) continue
            if (todo.status === 'done' || todo.status === 'closed' || todo.status === 'in_review') continue
            if (typeof todo.endAt !== 'string' || Date.parse(todo.endAt) <= Date.now() + 5_000) continue
            const row = byTodo.get(todo.id)
            const dead = row?.target?.kind === 'session' && !sessionUsable(row.target.sessionId)
            // A reminder created before per-todo Sessions is being migrated, not
            // broken: it does not belong in the warning.
            const sharedByOldBuild = !sessionUsable(todo.reminderSessionId)
            if (row !== undefined && row.status === 'active' && !dead) active += 1
            else if (row?.status === 'active' && dead === false && sharedByOldBuild) active += 1
            else stopped += 1
          }
          reminderHealth = { total: active + stopped, active, stopped, checkedAt: Date.now() }
          if (stopped > 0) void repairReminders(schedule).catch(() => {})
        }
        return snapshot()
      }

      /** Re-arm reminders that a stopped or archived Session left behind. */
      case 'reminders.repair': {
        const schedule = scheduleService ?? ctx.get('schedule')
        if (schedule === undefined) return { checked: 0, repaired: 0, health: reminderHealth }
        const result = await repairReminders(schedule, { force: true })
        return { ...result, health: reminderHealth }
      }

      /** The locale-neutral key of the "me" owner entry, created on demand. */
      /** The shared Session that carries every reminder and dispatch. */
      case 'sharedSession': {
        const id = await ensureSharedSession(undefined)
        return { sessionId: id, title: '待办助手' }
      }

      case 'selfOwner': {
        const id = await ensureSelfOwnerExists()
        return { key: SELF_OWNER_KEY, id }
      }

      case 'create': {
        const draft = payload?.draft ?? {}
        const record = await normalizeDraft(draft)
        // The editor puts the entity names inside the draft; a direct API call
        // puts them beside it. Both spellings are accepted.
        const projectName = payload?.projectName ?? draft.projectName ?? ''
        const requesterName = payload?.requesterName ?? draft.requesterName ?? ''
        const assigneeName = payload?.assigneeName ?? draft.assigneeName ?? ''
        record.projectId = await ensureEntity('projects', projectName) ?? record.projectId ?? null
        record.requesterId = await ensureEntity('requesters', requesterName) ?? record.requesterId ?? null
        // The self owner must exist before a task can point at it.
        const selfId = await ensureSelfOwnerExists()
        // A picked owner arrives as an id; free text arrives as a name. A task
        // with no owner at all belongs to me.
        record.assigneeId = await resolveOwnerId(payload?.assigneeId, draft.assigneeId, assigneeName)
          ?? selfId
        const stored = await syncReminder(record)
        await todos.put(stored.id, stored)
        await recordHistory(stored.id, 'create', `创建「${stored.title}」`, { kind: 'create', title: stored.title })
        return { todo: shapeOf(stored) }
      }

      case 'update': {
        const existing = requireTodo(payload?.id)
        const updateDraft = payload?.patch ?? payload?.draft ?? {}
        // Accept both spellings: `patch` is the wire name, `draft` is what the
        // editor form builds. Reading only one silently discarded every field
        // except the free-text entity names.
        // A summary written into the notes is moved to its own field, so the
        // notes keep only the request.
        const settledDraft = { ...updateDraft }
        if (typeof settledDraft.summary !== 'string' || settledDraft.summary === '') {
          const salvaged = extractSummary(settledDraft.notes ?? existing.notes)
          if (salvaged !== '') {
            settledDraft.summary = salvaged
            settledDraft.notes = stripSummary(settledDraft.notes ?? existing.notes)
          }
        }
        const merged = await normalizeDraft(settledDraft, existing)
        const projectName = payload?.projectName ?? updateDraft.projectName ?? ''
        const requesterName = payload?.requesterName ?? updateDraft.requesterName ?? ''
        const assigneeName = payload?.assigneeName ?? updateDraft.assigneeName ?? ''
        merged.projectId = await ensureEntity('projects', projectName) ?? merged.projectId ?? null
        merged.requesterId = await ensureEntity('requesters', requesterName) ?? merged.requesterId ?? null
        merged.assigneeId = await resolveOwnerId(payload?.assigneeId, updateDraft.assigneeId, assigneeName)
          ?? merged.assigneeId ?? null
        const stored = await syncReminder(merged)
        // A settled task must leave no reminder behind: every row that belongs
        // to it is revoked, not just the one the record points at. Waiting for
        // acceptance counts as settled, because the work is already done.
        const finished = stored.status === 'done' || stored.status === 'closed' || stored.status === 'in_review'
        if (finished) {
          await removeReminderFor(stored.id)
          stored.reminderScheduleId = null
        }
        await todos.put(stored.id, stored)
        // A recurring row that just completed spawns its next period.
        const wasDone = existing.status === 'done'
        if (!wasDone && stored.status === 'done' && stored.recurrence !== null) {
          await rollRecurrence(stored)
        }
        const diff = describeChange(existing, stored)
        await recordHistory(
          stored.id,
          'update',
          diff === '' ? '保存（无字段变化）' : diff,
          { kind: 'update', changes: diffChanges(existing, stored) },
        )
        return { todo: shapeOf(stored) }
      }

      case 'remove': {
        const existing = requireTodo(payload?.id)
        // syncReminder returns the row with its reminder id cleared; keeping the
        // original object left a pointer to a schedule task that no longer
        // existed, so a restored row advertised a reminder that was gone.
        // A deleted task must leave no reminder behind either.
        await removeReminderFor(existing.id)
        if (payload?.hard === true) {
          await purgeTodo(existing.id)
        } else {
          await todos.put(existing.id, {
            ...existing,
            reminderScheduleId: null,
            deletedAt: now(),
            updatedAt: now(),
          })
          await recordHistory(existing.id, 'delete', `移入回收站「${existing.title}」`, { kind: 'delete', title: existing.title })
        }
        return { id: existing.id }
      }

      case 'restore': {
        const existing = requireTodo(payload?.id)
        const restored = { ...existing, deletedAt: null, updatedAt: now() }
        await todos.put(restored.id, restored)
        await recordHistory(restored.id, 'restore', `从回收站恢复「${restored.title}」`, { kind: 'restore', title: restored.title })
        return { todo: restored }
      }

      /**
       * Copy one todo into a fresh, uncompleted row. Subtasks come along reset to
       * pending; dispatch bookkeeping and reminders do not, because the copy has
       * not been worked on yet.
       */
      case 'duplicate': {
        const source = requireTodo(payload?.id)
        const copy = await normalizeDraft({
          ...source,
          id: randomUUID(),
          status: 'todo',
          completedAt: null,
          deletedAt: null,
          createdAt: now(),
          updatedAt: now(),
          reminderScheduleId: null,
          sessionId: null,
          dispatches: [],
          // Recurrence is a property of the series, not of one occurrence.
          recurrence: null,
          title: String(payload?.title ?? '').trim() !== ''
            ? String(payload.title).trim()
            : `${source.title} (副本)`,
        })
        const stored = await syncReminder(copy)
        await todos.put(stored.id, stored)
        const children = [...subtasks.entries()]
          .map(([, item]) => item)
          .filter(item => item.todoId === source.id)
          .sort((left, right) => left.order - right.order)
        for (const [index, child] of children.entries()) {
          const next = { id: randomUUID(), todoId: stored.id, text: child.text, done: false, order: index }
          await subtasks.put(next.id, next)
        }
        await recordHistory(stored.id, 'create', `复制自「${source.title}」`, {
          kind: 'create', title: stored.title, duplicatedFrom: source.id,
        })
        return { todo: stored, copiedSubtasks: children.length }
      }

      /** Empty the recycle bin: permanently remove every soft-deleted todo. */
      case 'purgeAll': {
        const doomed = [...todos.entries()]
          .map(([, todo]) => todo)
          .filter(todo => todo.deletedAt != null)
        for (const todo of doomed) await purgeTodo(todo.id)
        return { removed: doomed.length }
      }

      case 'bulk': {
        const ids = Array.isArray(payload?.ids) ? payload.ids : []
        const patch = payload?.patch ?? {}
        for (const id of ids) {
          const existing = todos.get(id)
          if (existing === undefined) continue
          const merged = await normalizeDraft(patch, existing)
          // A bulk edit must keep the reminder in step with the row, and a
          // bulk completion must revoke it.
          const stored = await syncReminder(merged)
          const finished = stored.status === 'done' || stored.status === 'closed' || stored.status === 'in_review'
          if (finished) {
            await removeReminderFor(stored.id)
            stored.reminderScheduleId = null
          }
          await todos.put(stored.id, stored)
        }
        return { updated: ids.length }
      }

      case 'entity.create': {
        const id = await ensureEntity(payload?.kind, payload?.name)
        return { id: id ?? null }
      }

      case 'entity.rename': {
        const existing = requireEntity(payload?.kind, payload?.id)
        const name = String(payload?.name ?? '').trim()
        if (name.length === 0) throw new TodoError('invalid', 'name is required')
        // Two live rows sharing a name would make every dropdown ambiguous, so a
        // rename onto an existing name is refused and points at the merge action.
        const clash = entityByName(payload.kind, name)
        if (clash !== undefined && clash.id !== existing.id && !clash.archived) {
          throw new TodoError('duplicate-name', `已有同名${ENTITY_LABEL[payload.kind] ?? payload.kind}「${name}」，请先合并`)
        }
        await entities[payload.kind].put(existing.id, { ...existing, name })
        return { id: existing.id, name }
      }

      /**
       * Update one entity in place. Only a project accepts `workspaceId`; an
       * empty string clears the binding so the project falls back to inference.
       */
      case 'entity.update': {
        const kind = payload?.kind
        const existing = requireEntity(kind, payload?.id)
        const next = { ...existing }
        if (typeof payload?.name === 'string') {
          const name = payload.name.trim()
          if (name.length === 0) throw new TodoError('invalid', 'name is required')
          const clash = entityByName(kind, name)
          if (clash !== undefined && clash.id !== existing.id && !clash.archived) {
            throw new TodoError('duplicate-name', `已有同名${ENTITY_LABEL[kind] ?? kind}「${name}」，请先合并`)
          }
          // The name already exists on an archived row: that row is the one the
          // user means, so its references move here and it goes away instead of
          // leaving a second row with the same name.
          const all = [...entities[kind].entries()]
            .map(([, entity]) => entity)
            .filter(entity => entity.id !== existing.id
              && entity.name.trim().toLowerCase() === name.toLowerCase())
          let absorbedArchived = false
          for (const stale of all) {
            if (stale.archived) absorbedArchived = true
            await moveReferencesTo(kind, stale.id, existing.id)
            await entities[kind].delete(stale.id)
          }
          next.name = name
          // Taking over an archived name brings it back to life.
          if (absorbedArchived) next.archived = false
        }
        const boundRequest = payload?.workspaceId ?? payload?.patch?.workspaceId
        if (boundRequest !== undefined) {
          if (kind !== 'projects') throw new TodoError('invalid', 'only a project can bind a workspace')
          const workspaceId = String(boundRequest ?? '').trim()
          if (workspaceId === '') {
            delete next.workspaceId
          } else {
            const registry = ctx.get('workspaceRegistry')
            if (registry !== undefined && registry.get(workspaceId) === undefined) {
              throw new TodoError('invalid', `workspace "${workspaceId}" not found`)
            }
            next.workspaceId = workspaceId
          }
        }
        if (typeof payload?.archived === 'boolean') next.archived = payload.archived
        await entities[kind].put(next.id, next)
        return { entity: next }
      }

      /**
       * Collapse every same-name group of one kind into a single row, moving the
       * references of the losers onto the survivor. Grouping is case-insensitive
       * and considers active rows only, so archived leftovers never block a live
       * name.
       */
      case 'entity.mergeDuplicates': {
        const kind = payload?.kind
        if (ENTITY_LABEL[kind] === undefined) throw new TodoError('invalid', 'unknown entity kind')
        const field = kind === 'projects' ? 'projectId' : kind === 'requesters' ? 'requesterId' : 'assigneeId'
        // Archived leftovers are included: a stray archived duplicate is exactly
        // what clutters the picker, and merging it costs nothing.
        const all = [...entities[kind].entries()].map(([, entity]) => entity)
        const groups = new Map()
        for (const entity of all) {
          const key = entity.name.trim().toLowerCase()
          if (!groups.has(key)) groups.set(key, [])
          groups.get(key).push(entity)
        }
        const merged = []
        for (const [, group] of groups) {
          if (group.length < 2) continue
          // Survivor: a live row first, then the most referenced, then the oldest.
          const ranked = group
            .map(entity => ({
              entity,
              uses: [...todos.entries()].filter(([, todo]) => todo[field] === entity.id).length,
            }))
            .sort((left, right) => Number(left.entity.archived) - Number(right.entity.archived)
              || right.uses - left.uses
              || String(left.entity.createdAt ?? '').localeCompare(String(right.entity.createdAt ?? '')))
          const survivor = ranked[0].entity
          for (const loser of ranked.slice(1)) {
            // The references move first, then the row goes away: archiving it
            // again would leave the duplicate in the list, which is exactly what
            // the merge is meant to clear.
            await moveReferencesTo(kind, loser.entity.id, survivor.id)
            await entities[kind].delete(loser.entity.id)
            merged.push({ kept: survivor.id, retired: loser.entity.id, name: survivor.name })
          }
          // A group made only of archived rows is history, so the survivor is
          // retired too unless something still points at it.
          const survivorUses = [...todos.entries()].filter(([, todo]) => todo[field] === survivor.id).length
          if (survivor.archived && survivorUses === 0) {
            await entities[kind].delete(survivor.id)
            merged[merged.length - 1] = { ...merged[merged.length - 1], kept: null }
          }
        }
        return { merged, groups: merged.length }
      }

      /**
       * Remove one entity for good. A row that live todos still reference is
       * refused: merging first keeps the references meaningful.
       */
      case 'entity.delete': {
        const kind = payload?.kind
        if (ENTITY_LABEL[kind] === undefined) throw new TodoError('invalid', 'unknown entity kind')
        const existing = requireEntity(kind, payload?.id)
        const field = kind === 'projects' ? 'projectId' : kind === 'requesters' ? 'requesterId' : 'assigneeId'
        const users = [...todos.entries()]
          .map(([, todo]) => todo)
          .filter(todo => todo[field] === existing.id)
        if (users.length > 0) {
          throw new TodoError('in-use', `还有 ${users.length} 条待办引用「${existing.name}」，请先合并或改派`)
        }
        await entities[kind].delete(existing.id)
        return { id: existing.id }
      }

      /** Every DSH workspace a project may bind, for the project settings panel. */
      case 'workspaces': {
        const registry = ctx.get('workspaceRegistry')
        if (registry === undefined) return { workspaces: [] }
        return {
          workspaces: registry.list().map(workspace => ({
            id: workspace.id,
            title: workspace.title,
            path: workspace.path,
          })),
        }
      }

      case 'entity.merge': {
        const kind = payload?.kind
        const from = requireEntity(kind, payload?.fromId)
        const to = requireEntity(kind, payload?.toId)
        const field = kind === 'projects' ? 'projectId' : kind === 'requesters' ? 'requesterId' : 'assigneeId'
        for (const [key, todo] of todos.entries()) {
          if (todo[field] === from.id) await todos.put(key, { ...todo, [field]: to.id, updatedAt: now() })
        }
        await entities[kind].put(from.id, { ...from, archived: true })
        return { merged: from.id, into: to.id }
      }

      case 'entity.archive': {
        const existing = requireEntity(payload?.kind, payload?.id)
        await entities[payload.kind].put(existing.id, { ...existing, archived: payload?.archived !== false })
        return { id: existing.id }
      }

      case 'subtask.list': {
        const list = [...subtasks.entries()]
          .map(([, subtask]) => subtask)
          .filter(subtask => subtask.todoId === payload?.todoId)
          .sort((left, right) => left.order - right.order)
        return { subtasks: list }
      }

      case 'subtask.replace': {
        const todoId = String(payload?.todoId ?? '')
        requireTodo(todoId)
        const items = Array.isArray(payload?.items) ? payload.items : []
        const previous = [...subtasks.entries()].map(([, subtask]) => subtask).filter(subtask => subtask.todoId === todoId)
        for (const subtask of previous) await subtasks.delete(subtask.id)
        const written = []
        for (const [index, item] of items.entries()) {
          const record = {
            id: typeof item?.id === 'string' && item.id !== '' ? item.id : randomUUID(),
            todoId,
            text: String(item?.text ?? '').trim(),
            done: item?.done === true,
            order: index,
          }
          if (record.text.length === 0) continue
          await subtasks.put(record.id, record)
          written.push(record)
        }
        return { subtasks: written }
      }

      case 'relation.add': {
        const from = requireTodo(payload?.fromTodoId)
        const to = requireTodo(payload?.toTodoId)
        if (from.id === to.id) throw new TodoError('invalid', 'a task cannot depend on itself')
        const type = payload?.type === 'related' ? 'related' : 'blocks'
        const all = [...relations.entries()].map(([, relation]) => relation)
        if (all.some(relation => relation.fromTodoId === from.id && relation.toTodoId === to.id && relation.type === type)) {
          return { id: null }
        }
        if (type === 'blocks') {
          const edges = all.filter(relation => relation.type === 'blocks')
          const reachable = (start, goal) => {
            const stack = [start]
            const seen = new Set()
            while (stack.length > 0) {
              const current = stack.pop()
              if (current === goal) return true
              if (seen.has(current)) continue
              seen.add(current)
              for (const edge of edges) if (edge.fromTodoId === current) stack.push(edge.toTodoId)
            }
            return false
          }
          if (reachable(to.id, from.id)) throw new TodoError('invalid', 'this dependency would create a cycle')
        }
        const record = { id: randomUUID(), fromTodoId: from.id, toTodoId: to.id, type }
        await relations.put(record.id, record)
        return { id: record.id }
      }

      case 'relation.remove': {
        if (typeof payload?.id === 'string' && relations.get(payload.id) !== undefined) await relations.delete(payload.id)
        return { id: payload?.id ?? null }
      }

      /** Recycle bin: soft-deleted todos, newest deletion first. */
      case 'deleted.list': {
        return {
          todos: [...todos.entries()]
            .map(([, todo]) => todo)
            .filter(todo => todo.deletedAt != null)
            .sort((left, right) => String(right.deletedAt).localeCompare(String(left.deletedAt))),
        }
      }

      /** Permanent removal from the recycle bin. */
      case 'purge': {
        const existing = requireTodo(payload?.id)
        await purgeTodo(existing.id)
        return { id: existing.id }
      }

      /** Audit trail of one todo, newest first. */
      case 'history.list': {
        return {
          entries: [...history.entries()]
            .map(([, entry]) => entry)
            .filter(entry => entry.todoId === payload?.todoId)
            .sort((left, right) => String(right.at).localeCompare(String(left.at))),
        }
      }

      /** The whole audit trail, newest first, for the change log view. */
      case 'history.all': {
        return {
          entries: [...history.entries()]
            .map(([, entry]) => entry)
            .sort((left, right) => String(right.at).localeCompare(String(left.at)))
            .slice(0, 200),
        }
      }

      /** Full, lossless backup of every table. */
      case 'export.json': {
        const snap = snapshot()
        return {
          format: 'dsh-todo/backup',
          version: 1,
          exportedAt: now(),
          counts: {
            todos: snap.todos.length,
            projects: snap.projects.length,
            requesters: snap.requesters.length,
            assignees: snap.assignees.length,
            subtasks: snap.subtasks.length,
            relations: snap.relations.length,
          },
          todos: snap.todos,
          projects: snap.projects,
          requesters: snap.requesters,
          assignees: snap.assignees,
          subtasks: snap.subtasks,
          relations: snap.relations,
        }
      }

      /** Human-readable export: one checkbox line per todo, metadata indented. */
      case 'export.markdown': {
        const snap = snapshot()
        const nameOf = (kind, id) => (id === null ? null : entities[kind].get(id)?.name ?? null)
        const lineOf = todo => {
          const box = todo.status === 'done' ? '[x]' : '[ ]'
          const meta = []
          if (todo.type !== 'task') meta.push(TYPE_LABEL[todo.type] ?? todo.type)
          meta.push(todo.priority)
          meta.push(STATUS_LABEL_TEXT[todo.status] ?? todo.status)
          const project = nameOf('projects', todo.projectId)
          if (project !== null) meta.push(project)
          const assignee = nameOf('assignees', todo.assigneeId)
          if (assignee !== null) meta.push(`@${assignee}`)
          const requester = nameOf('requesters', todo.requesterId)
          if (requester !== null) meta.push(`需求 ${requester}`)
          if (todo.startAt !== null || todo.endAt !== null) {
            meta.push(`${(todo.startAt ?? '?').slice(0, 10)} → ${(todo.endAt ?? '?').slice(0, 10)}`)
          }
          const body = [`- ${box} ${todo.title}`, `      ${meta.join(' · ')}`]
          if (todo.notes !== '') body.push(`      备注: ${todo.notes.replace(/\n/g, ' ')}`)
          if ((todo.summary ?? '') !== '') body.push(`      执行摘要: ${todo.summary.replace(/\n/g, ' ')}`)
          if (todo.tags.length > 0) body.push(`      标签: ${todo.tags.join(', ')}`)
          if (todo.estimateMinutes !== null) body.push(`      预估: ${todo.estimateMinutes} 分钟`)
          if (todo.recurrence !== null) body.push(`      循环: ${todo.recurrence.freq} / ${todo.recurrence.interval}`)
          return body.join('\n')
        }
        const openRows = snap.todos.filter(todo => todo.deletedAt == null && todo.status !== 'done' && todo.status !== 'closed')
        const doneRows = snap.todos.filter(todo => todo.deletedAt == null && todo.status === 'done')
        const parts = [
          `# 待办事项导出 · ${new Date().toISOString().slice(0, 10)}`,
          '',
          `共 ${openRows.length} 条未完成 · ${doneRows.length} 条已完成`,
          '',
          '## 未完成',
          ...openRows.map(lineOf),
          '',
          '## 已完成',
          ...doneRows.map(lineOf),
        ]
        return { markdown: parts.join('\n') }
      }

      /**
       * Dry-run an import: report what would be created, updated, or skipped
       * without touching the medium.
       */
      case 'import.preview':
        return previewImport(payload?.backup)

      /** Merge a backup; ids that already exist are updated, new ones created. */
      case 'import.apply':
        return applyImport(payload?.backup)

      case 'suggest':
        return suggest(payload)

      /** Build a weekly or monthly report; `save` also stores the options. */
      case 'report.build': {
        const built = buildReport(payload)
        if (payload?.save === true) {
          await writeSettingJson('reportOptions', built.options)
        }
        return built
      }

      /** Read the stored report options, merged over the defaults. */
      case 'report.options':
        return { options: reportOptions(readSettingJson('reportOptions', null)) }

      /** Store the current report for its period, replacing an earlier one. */
      case 'report.save':
        return saveReport(payload)

      /** Every saved report, newest period first, without the document text. */
      case 'report.list':
        return { reports: listReports(payload) }

      /** One saved report in full, including its polished version. */
      case 'report.get': {
        const id = String(payload?.id ?? '')
        const record = reports.get(id)
        if (record === undefined) throw new TodoError('not-found', `没有找到报告 ${id}`, 404)
        return record
      }

      /** Forget one saved report. */
      case 'report.delete': {
        const id = String(payload?.id ?? '')
        if (reports.get(id) === undefined) throw new TodoError('not-found', `没有找到报告 ${id}`, 404)
        await reports.delete(id)
        return { id }
      }

      /** Rewrite a generated report with the model; the plain text is unchanged. */
      case 'report.polish':
        return polishReport(payload)

      /** Which polish modes and strengths exist, and whether a model is reachable. */
      case 'report.polishInfo': {
        const llm = ctx.get('llm')
        const usable = llm !== undefined && typeof llm.stream === 'function'
        const route = usable ? await resolvePolishRoute(llm, null).catch(() => null) : null
        const catalog = usable ? await listPolishModels(llm).catch(() => ({ models: [], defaultRoute: null })) : { models: [], defaultRoute: null }
        return {
          available: route !== null,
          route,
          models: catalog.models,
          defaultRoute: catalog.defaultRoute,
          // True when the model list came from the cache rather than a fresh probe.
          cached: catalog.cached === true,
          modes: Object.entries(POLISH_MODES)
            .filter(([, spec]) => spec !== null)
            .map(([id, spec]) => ({ id, label: spec.label, goal: spec.goal })),
          strengths: Object.entries(POLISH_STRENGTHS)
            .map(([id, spec]) => ({ id, label: spec.label, rule: spec.rule })),
        }
      }

      case 'dispatch':
        return dispatch(payload)


      case 'dispatch.preview': {
        const todo = requireTodo(payload?.id)
        return { prompt: buildPrompt(todo, payload ?? {}) }
      }

      default:
        throw new TodoError('bad-action', `unknown action "${String(action)}"`)
    }
  }

  // ---- HTTP route behind the Web panel ------------------------------------

  /** Set once the manual trust probe has been reported as unusable. */
  let trustProbeWarned = false

  /**
   * Admit one browser request through Connection's trust gate.
   *
   * DSH 0.3 moved this decision into the route itself: a `WebRoute` carries an
   * `auth` policy and the web server runs the `webserver/authorize` waterfall
   * before calling the handler. Probing `connection.admit` by hand now walks the
   * Context proxy into `connection.authentication`, which the plugin does not
   * inject — that read throws and the panel sees a 500 instead of its data.
   *
   * The route therefore declares its policy (see the registration below) and this
   * probe is only a fallback for an older host, where `auth` is ignored. It never
   * fails a request: a host that has already authorized the call must not be
   * second-guessed by a check we cannot run.
   * @param req - the incoming request.
   * @returns false only when the host explicitly rejects the request.
   */
  function admitted(req) {
    let connection
    try {
      connection = ctx.get('connection')
    } catch {
      // Reading the service itself is the thing that throws on a newer host.
      return true
    }
    if (connection === undefined) return true
    try {
      const rejection = connection.requestRejection
      if (typeof rejection === 'function') return rejection.call(connection, req) === undefined
      const admit = connection.admit
      if (typeof admit === 'function') {
        const verdict = admit.call(connection, req)
        return !(verdict !== null && typeof verdict === 'object' && 'rejection' in verdict)
      }
      return true
    } catch (error) {
      // The host already ran its own gate before dispatching here.
      if (!trustProbeWarned) {
        trustProbeWarned = true
        ctx.logger?.info?.(
          `dsh-todo: the manual trust probe is unavailable on this host, relying on the route policy: ${String(error)}`,
        )
      }
      return true
    }
  }

  const handler = async (req, res) => {
    try {
      if (!admitted(req)) {
        writeJson(res, 403, { ok: false, error: { code: 'forbidden', message: 'forbidden' } })
        return
      }
      if (req.method === 'GET') {
        writeJson(res, 200, { ok: true, value: { plugin: name, version: 1 } })
        return
      }
      if (req.method !== 'POST') {
        writeJson(res, 405, { ok: false, error: { code: 'method', message: 'POST required' } })
        return
      }
      const raw = await readBody(req)
      const body = raw.trim() === '' ? {} : JSON.parse(raw)
      const value = await runAction(body?.action, body?.payload)
      writeJson(res, 200, { ok: true, value })
    } catch (error) {
      const status = error instanceof TodoError ? error.status : 500
      const code = error instanceof TodoError ? error.code : 'internal'
      writeJson(res, status, { ok: false, error: { code, message: error instanceof Error ? error.message : String(error) } })
    }
  }

  // `anonymous` still runs the trusted Host/Origin check; it only says the panel
  // does not need a bearer token. A same-origin `fetch` from the panel carries no
  // Authorization header, so `required` would turn every call into a 401.
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: API_PREFIX,
    auth: 'anonymous',
    handler,
  }))

  // ---- Agent tool ---------------------------------------------------------

  const tool = {
    name: 'todo',
    description: [
      'Read and change the shared todo list (the same data the Todo panel shows).',
      'Use `add` to record a task before doing substantive work, `list` to see open work,',
      '`update` to change fields, `done` to complete, and `move` to advance status.',
      'A task reaches `in_review` when you finish it; only a human confirms `done`.',
      'When you finish, tell the user that `/todos` lists open items and a reply of its number completes one.',
    ].join(' '),
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['action'],
      properties: {
        action: {
          type: 'string',
          enum: ['add', 'list', 'get', 'update', 'done', 'move', 'remove', 'dispatch'],
          description: 'Operation to perform.',
        },
        id: { type: 'string', description: 'Task id, required by get/update/done/move/remove/dispatch.' },
        title: { type: 'string', description: 'Task goal; required by add.' },
        project: { type: 'string', description: 'Project name; created when new.' },
        requester: { type: 'string', description: 'Requester name; created when new.' },
        assignee: { type: 'string', description: 'Owner name; created when new.' },
        status: {
          type: 'string',
          enum: STATUSES,
          description: 'Target status for update/move.',
        },
        priority: { type: 'string', enum: PRIORITIES, description: 'Priority; defaults to P2.' },
        startAt: { type: 'string', description: 'Start instant, ISO-8601.' },
        endAt: { type: 'string', description: 'Due instant, ISO-8601; drives the reminder.' },
        notes: { type: 'string', description: 'Free-form notes.' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Tags.' },
        files: { type: 'array', items: { type: 'string' }, description: 'Workspace-relative file paths this task concerns.' },
        summary: { type: 'string', description: 'Completion summary, written to the todo summary field.' },
        filter: {
          type: 'string',
          enum: ['open', 'today', 'overdue', 'done', 'all'],
          description: 'List filter; defaults to open.',
        },
        limit: { type: 'integer', description: 'Maximum rows to return; defaults to 50.' },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: String(value?.text ?? 'ok') }],
    },
    async execute(args, exec) {
      const action = args?.action
      const agent = exec?.agent
      const cwd = agent?.session?.header?.cwd
      const sessionId = agent?.id
      if (action === 'list') {
        const filter = args?.filter ?? 'open'
        const limit = Number.isInteger(args?.limit) ? args.limit : 50
        const today = new Date().toISOString().slice(0, 10)
        const rows = [...todos.entries()]
          .map(([, todo]) => todo)
          .filter(todo => todo.deletedAt == null)
          .filter(todo => {
            if (filter === 'all') return true
            if (filter === 'done') return todo.status === 'done'
            if (todo.status === 'done' || todo.status === 'closed') return false
            if (filter === 'overdue') return typeof todo.endAt === 'string' && todo.endAt.slice(0, 10) < today
            if (filter === 'today') return typeof todo.endAt === 'string' && todo.endAt.slice(0, 10) === today
            return true
          })
          .sort((left, right) => String(left.endAt ?? '9999').localeCompare(String(right.endAt ?? '9999')))
          .slice(0, limit)
          .map(todo => ({
            id: todo.id,
            title: todo.title,
            status: todo.status,
            priority: todo.priority,
            due: todo.endAt ?? null,
          }))
        // The text is what an agent reads, so it must carry the ids it needs
        // to act on a todo afterwards.
        const text = rows.length === 0
          ? 'No matching todos.'
          : rows.map(todo => `${todo.id}  ${todo.status}  ${todo.title}`).join('\n')
        return { text, todos: rows }
      }
      if (action === 'add') {
        const record = await normalizeDraft({
          title: args?.title,
          status: 'todo',
          priority: args?.priority ?? DEFAULT_PRIORITY,
          startAt: args?.startAt ?? null,
          endAt: args?.endAt ?? null,
          notes: args?.notes ?? '',
          summary: args?.summary ?? '',
          tags: args?.tags ?? [],
          fileRefs: args?.files ?? [],
          workspaceId: typeof args?.workspaceId === 'string' ? args.workspaceId : null,
          sessionId: sessionId ?? null,
        })
        record.projectId = await ensureEntity('projects', args?.project ?? '') ?? null
        record.requesterId = await ensureEntity('requesters', args?.requester ?? '') ?? null
        record.assigneeId = await ensureSelfOwner(args?.assignee ?? '')
          ?? await ensureEntity('assignees', args?.assignee ?? '')
          ?? null
        if (cwd !== undefined && registryOf().length > 0) {
          const binding = await suggest({ draft: { projectId: record.projectId }, cwd, sessionId })
          if (binding.workspaceId !== null) record.workspaceId = binding.workspaceId
        }
        const stored = await syncReminder(record)
        await todos.put(stored.id, stored)
        return { text: `Created todo ${stored.id}: ${stored.title}`, id: stored.id }
      }
      if (action === 'get') {
        const todo = requireTodo(args?.id)
        return { text: JSON.stringify(todo), todo }
      }
      if (action === 'update') {
        const existing = requireTodo(args?.id)
        const patch = {}
        for (const key of ['title', 'notes', 'summary', 'priority', 'startAt', 'endAt', 'status']) {
          if (args?.[key] !== undefined) patch[key] = args[key]
        }
        if (Array.isArray(args?.tags)) patch.tags = args.tags
        if (Array.isArray(args?.files)) patch.fileRefs = args.files
        const merged = await normalizeDraft(patch, existing)
        if (typeof args?.project === 'string') merged.projectId = await ensureEntity('projects', args.project) ?? null
        if (typeof args?.requester === 'string') merged.requesterId = await ensureEntity('requesters', args.requester) ?? null
        if (typeof args?.assignee === 'string') {
          merged.assigneeId = await ensureSelfOwner(args.assignee)
            ?? await ensureEntity('assignees', args.assignee)
            ?? null
        }
        const stored = await syncReminder(merged)
        await todos.put(stored.id, stored)
        return { text: `Updated todo ${stored.id}.`, todo: stored }
      }
      if (action === 'done' || action === 'move') {
        const existing = requireTodo(args?.id)
        const target = action === 'done' ? 'in_review' : (args?.status ?? 'doing')
        if (!STATUSES.includes(target)) throw new TodoError('invalid', `invalid status "${target}"`)
        // A summary sent as `notes` is moved to its own field: the notes hold
        // the request, the summary holds what was done.
        const suppliedSummary = typeof args?.summary === 'string' && args.summary !== '' ? args.summary : ''
        const notesText = typeof args?.notes === 'string' ? args.notes : existing.notes
        const salvaged = suppliedSummary !== '' ? suppliedSummary : extractSummary(notesText)
        const cleanedNotes = suppliedSummary !== '' || salvaged === ''
          ? notesText
          : stripSummary(notesText)
        const merged = await normalizeDraft({
          status: target,
          ...(salvaged === '' ? {} : { summary: salvaged }),
          ...(cleanedNotes === notesText ? {} : { notes: cleanedNotes }),
        }, existing)
        const stored = await syncReminder(merged)
        // The work is finished once the todo waits for acceptance, so it is no
        // longer open work and must not remind anyone. A closed todo counts too.
        const settled = stored.status === 'done' || stored.status === 'closed' || stored.status === 'in_review'
        if (settled) {
          await removeReminderFor(stored.id)
          stored.reminderScheduleId = null
        }
        await todos.put(stored.id, stored)
        const hint = target === 'in_review' ? 'Waiting for human acceptance.' : ''
        return { text: `Todo ${stored.id} is now ${target}. ${hint}`.trim(), todo: stored }
      }
      if (action === 'remove') {
        const existing = requireTodo(args?.id)
        const cleared = await syncReminder({ ...existing, status: 'closed' })
        await todos.put(existing.id, {
          ...existing,
          reminderScheduleId: cleared.reminderScheduleId ?? null,
          deletedAt: now(),
          updatedAt: now(),
        })
        return { text: `Removed todo ${existing.id}.` }
      }
      if (action === 'dispatch') {
        const todo = requireTodo(args?.id)
        const result = await dispatch({ id: todo.id, cwd, sessionId, fileRefs: args?.files ?? [] })
        return { text: `Dispatched to session ${result.sessionId}.`, sessionId: result.sessionId }
      }
      throw new TodoError('bad-action', `unknown action "${String(action)}"`)
    },
  }

  /** Registry list helper used by tool-side auto binding. */
  function registryOf() {
    const registry = ctx.get('workspaceRegistry')
    return registry === undefined ? [] : registry.list()
  }

  // ---- Chat command: /todos -------------------------------------------------

  /**
   * Resolve one todo from user text typed after `/todos`. Accepts a full id, a
   * unique id prefix of four or more characters, or an exact title.
   * @param text - raw token from the command line.
   * @returns the matching todo, or the reason it could not be resolved.
   */
  function resolveFromText(text, sessionId) {
    const wanted = String(text ?? '').trim()
    if (wanted === '') return { error: 'missing-target' }
    // A bare small integer addresses the last listing shown in this session.
    if (/^\d{1,3}$/.test(wanted) && sessionId !== undefined) {
      const listing = lastListing.get(String(sessionId))
      if (listing !== undefined) {
        const index = Number(wanted) - 1
        if (index >= 0 && index < listing.length) {
          const hit = todos.get(listing[index])
          if (hit !== undefined) return { todo: hit }
        }
      }
    }
    const live = [...todos.entries()]
      .map(([, todo]) => todo)
      .filter(todo => todo.deletedAt == null)
    const byId = live.find(todo => todo.id === wanted)
    if (byId !== undefined) return { todo: byId }
    if (wanted.length >= 4) {
      const prefixed = live.filter(todo => todo.id.startsWith(wanted))
      if (prefixed.length === 1) return { todo: prefixed[0] }
      if (prefixed.length > 1) return { error: 'ambiguous' }
    }
    const byTitle = live.filter(todo => todo.title.trim() === wanted)
    if (byTitle.length === 1) return { todo: byTitle[0] }
    if (byTitle.length > 1) return { error: 'ambiguous' }
    const fuzzy = live.filter(todo => todo.title.includes(wanted))
    if (fuzzy.length === 1) return { todo: fuzzy[0] }
    return { error: 'not-found' }
  }

  /** Short display line for one todo inside a command reply. */
  function commandLine(todo, index) {
    const day = typeof todo.endAt === 'string' ? ` · ${todo.endAt.slice(0, 10)}` : ''
    return `${index === undefined ? '' : `${index}. `}${todo.title} [${todo.status}]${day} · \`${todo.id.slice(0, 8)}\``
  }

  /**
   * Move one todo to a target status from the chat command.
   * @param todo - resolved todo.
   * @param status - destination status.
   * @returns the user-facing confirmation text.
   */
  async function commandSetStatus(todo, status) {
    const merged = await normalizeDraft({ status }, todo)
    const stored = await syncReminder(merged)
    // A settled task must leave no reminder behind, exactly like the panel's
    // own update path: every reminder of this task is revoked, not just the one
    // the row points at.
    const finished = stored.status === 'done' || stored.status === 'closed' || stored.status === 'in_review'
    if (finished) {
      await removeReminderFor(stored.id)
      stored.reminderScheduleId = null
    }
    await todos.put(stored.id, stored)
    await recordHistory(stored.id, 'update', `状态 ${todo.status} → ${status}（聊天命令）`)
    return `已把「${todo.title}」设为 ${status}`
  }

  const command = {
    name: 'todos',
    description: '完成 / 开始 / 验收 / 新增待办事项（Complete, start, review, or add a todo item）',
    input: { hint: '直接回车＝列出并完成 · 或输入序号、标题、id' },
    async handler(invocation) {
      const raw = String(invocation?.rawInput ?? '').trim()
      const sessionKey = invocation?.agent?.id === undefined ? undefined : String(invocation.agent.id)
      try {
        const tokens = raw.split(/\s+/).filter(Boolean)
        const head = tokens[0]
        const rest = tokens.slice(1).join(' ')
        const verb = head === undefined ? '' : head.toLowerCase()

        /** Show the open list and remember it for numbered replies. */
        const listOpen = () => {
          const open = [...todos.entries()]
            .map(([, todo]) => todo)
            .filter(todo => todo.deletedAt == null && todo.status !== 'done' && todo.status !== 'closed')
            .sort((left, right) => String(left.endAt ?? '9999').localeCompare(String(right.endAt ?? '9999')))
          rememberListing(sessionKey, open.map(todo => todo.id))
          if (open.length === 0) return { kind: 'success', text: '没有未完成的待办事项。' }
          return {
            kind: 'success',
            text: [
              `未完成 ${open.length} 条（回复序号即可，如 \`/todos done 1\`）：`,
              ...open.map((todo, index) => commandLine(todo, index + 1)),
            ].join('\n'),
          }
        }

        // Bare `/todos`, or a listing verb.
        if (verb === '' || verb === 'list' || verb === 'ls' || verb === '列表' || verb === '查看') {
          return listOpen()
        }

        const completeVerbs = ['done', 'ok', 'd', '完成', '好了', 'ok了']
        if (completeVerbs.includes(verb)) {
          // No target: finish the single item awaiting review, else list.
          if (rest === '') {
            const reviewing = [...todos.entries()]
              .map(([, todo]) => todo)
              .filter(todo => todo.deletedAt == null && todo.status === 'in_review')
            if (reviewing.length === 1) {
              rememberListing(sessionKey, null)
              return { kind: 'success', text: await commandSetStatus(reviewing[0], 'done') }
            }
            if (reviewing.length === 0) {
              return { kind: 'error', text: '没有待验收的任务。\n\n' + listOpen().text }
            }
            rememberListing(sessionKey, reviewing.map(todo => todo.id))
            return {
              kind: 'error',
              text: ['待验收有多条，回复序号即可：', ...reviewing.map((todo, index) => commandLine(todo, index + 1))].join('\n'),
            }
          }
          const resolved = resolveFromText(rest, sessionKey)
          if (resolved.error !== undefined) return { kind: 'error', text: describeMiss(resolved.error, rest) }
          return { kind: 'success', text: await commandSetStatus(resolved.todo, 'done') }
        }

        if (verb === 'start' || verb === '开始' || verb === 'doing') {
          const resolved = resolveFromText(rest, sessionKey)
          if (resolved.error !== undefined) return { kind: 'error', text: describeMiss(resolved.error, rest) }
          return { kind: 'success', text: await commandSetStatus(resolved.todo, 'doing') }
        }

        if (verb === 'review' || verb === '验收') {
          const resolved = resolveFromText(rest, sessionKey)
          if (resolved.error !== undefined) return { kind: 'error', text: describeMiss(resolved.error, rest) }
          return { kind: 'success', text: await commandSetStatus(resolved.todo, 'in_review') }
        }

        if (verb === 'add' || verb === '新增') {
          if (rest === '') return { kind: 'error', text: '用法：`/todos add <任务目标>`' }
          const record = await normalizeDraft({ title: rest, status: 'todo', priority: DEFAULT_PRIORITY })
          const stored = await syncReminder(record)
          await todos.put(stored.id, stored)
          await recordHistory(stored.id, 'create', `创建「${stored.title}」（聊天命令）`, { kind: 'create', title: stored.title, viaCommand: true })
          return { kind: 'success', text: `已创建「${stored.title}」· \`${stored.title}\`` }
        }

        // Anything else is treated as a target: an id, an index, or a title.
        // A bare index or title resolves to "complete this".
        const direct = resolveFromText(raw, sessionKey)
        if (direct.error === undefined) {
          rememberListing(sessionKey, null)
          return { kind: 'success', text: await commandSetStatus(direct.todo, 'done') }
        }
        return {
          kind: 'error',
          text: [
            '用法：',
            '`/todos` 列出（之后可用序号）',
            '`/todos 1` 完成第 1 条',
            '`/todos done` 完成唯一待验收项',
            '`/todos add <标题>` 新增',
          ].join('\n'),
        }
      } catch (error) {
        return { kind: 'error', text: `待办命令失败：${error instanceof Error ? error.message : String(error)}` }
      }
    },
  }

  /**
   * Explain a resolution failure in the user's words.
   * @param code - failure code.
   * @param target - the text that failed to resolve.
   * @returns the reply text.
   */
  function describeMiss(code, target) {
    if (code === 'missing-target') return '请给出任务 id 或标题，例如 `/todos done 3c8444f3`。'
    if (code === 'ambiguous') return `「${target}」匹配到多条任务，请用更长的 id 前缀或完整标题。`
    return `没找到「${target}」。用 \`/todos list\` 查看当前任务。`
  }

  // `commands` may load after this plugin, so wait for it instead of probing
  // once: a plugin that owns a slash command must not silently lose it to load
  // order.
  ctx.inject(['commands'], commandCtx => commandCtx.effect(
    () => commandCtx.commands.register(command),
    'dsh-todo-pro.todo-command',
  ))

  // The schedule service may arrive by injection or simply be resolvable. A
  // reminder of a todo that no longer exists would fire forever, so the store
  // is swept as soon as the service is reachable.
  const bindSchedule = schedule => {
    if (schedule === undefined || schedule === null) return
    scheduleService = schedule
    if (orphanPruneTried) return
    orphanPruneTried = true
    void pruneOrphanReminders(schedule).catch(error => {
      ctx.logger?.warn?.(`dsh-todo: reminder sweep failed: ${String(error)}`)
    })
    // A reload is also a chance to re-arm reminders that a stopped Session left
    // behind, so a restart alone repairs them.
    void repairReminders(schedule, { force: true }).catch(error => {
      ctx.logger?.warn?.(`dsh-todo: reminder repair failed: ${String(error)}`)
    })
  }
  ctx.inject(['schedule'], scheduleCtx => {
    bindSchedule(scheduleCtx.schedule)
    return () => {}
  })
  // The service may already be bound, and injection may not fire for a service
  // this plugin does not own.
  bindSchedule(ctx.get('schedule'))

  ctx.effect(() => ctx.tools.register(tool))

  ctx.logger?.info?.(`dsh-todo: mounted ${TABLES.length} tables over domain "${DOMAIN}"`)
}
