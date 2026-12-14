/**
 * The `todo` tool's JSON Schema.
 *
 * A schema that is not valid JSON Schema is worse than a missing tool: a strictly
 * validating gateway rejects the entire turn, so the user sees "This turn failed"
 * and no conversation at all. That is how `required: true` inside a property
 * slipped through — it looks reasonable, means nothing, and only bites on strict
 * providers.
 *
 * @module tests/host/schema.test
 */

import { readFileSync } from 'node:fs'
import { bootHost, checker, HOST } from '../harness.mjs'

const { check, finish } = checker('TOOL SCHEMA')

/** Keywords whose value must be an array of strings. */
const STRING_ARRAY = ['required', 'enum', 'allOf', 'anyOf', 'oneOf']
/** Keywords that hold a single nested schema. */
const NESTED = ['items', 'not', 'if', 'then', 'else', 'contains']
/** Keywords that hold a map of nested schemas. */
const NESTED_MAP = ['properties', 'patternProperties', 'definitions', '$defs']
/** The types this project uses. */
const TYPES = new Set(['object', 'array', 'string', 'number', 'integer', 'boolean', 'null'])

/**
 * Validate one schema node and everything under it.
 * @param schema - the node to check.
 * @param path - JSON path for diagnostics.
 * @param problems - collected messages.
 */
function walk(schema, path, problems) {
  if (schema === null || typeof schema !== 'object' || Array.isArray(schema)) {
    problems.push(`${path}: must be a schema object`)
    return
  }
  for (const keyword of STRING_ARRAY) {
    if (!Object.hasOwn(schema, keyword)) continue
    if (!Array.isArray(schema[keyword])) {
      problems.push(`${path}.${keyword}: must be an array, got ${JSON.stringify(schema[keyword])}`)
      continue
    }
    schema[keyword].forEach((item, at) => {
      if (typeof item !== 'string') {
        problems.push(`${path}.${keyword}[${at}]: must be a string, got ${JSON.stringify(item)}`)
      }
    })
  }
  if (Object.hasOwn(schema, 'type')) {
    const declared = Array.isArray(schema.type) ? schema.type : [schema.type]
    for (const type of declared) {
      if (!TYPES.has(type)) problems.push(`${path}.type: unknown type ${JSON.stringify(type)}`)
    }
    if (declared.includes('array') && !Object.hasOwn(schema, 'items')) {
      problems.push(`${path}.items: an array type needs an items schema`)
    }
  }
  if (Object.hasOwn(schema, 'enum') && Array.isArray(schema.enum) && schema.enum.length === 0) {
    problems.push(`${path}.enum: must not be empty`)
  }
  for (const keyword of NESTED_MAP) {
    if (!Object.hasOwn(schema, keyword)) continue
    const value = schema[keyword]
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      problems.push(`${path}.${keyword}: must be an object`)
      continue
    }
    for (const [name, child] of Object.entries(value)) walk(child, `${path}.${keyword}.${name}`, problems)
  }
  for (const keyword of NESTED) {
    if (!Object.hasOwn(schema, keyword)) continue
    if (keyword === 'items' && typeof schema[keyword] === 'boolean') continue
    walk(schema[keyword], `${path}.${keyword}`, problems)
  }
}

/** Read the tool schema from the live plugin, not from a copy of the source. */
const { tool } = await bootHost()
const definition = tool()
check('注册了 todo 工具', definition !== undefined, String(definition))

const schema = definition?.parameters
check('工具有 parameters', schema !== undefined && typeof schema === 'object')

const problems = []
walk(schema, '$.parameters', problems)
check('schema 结构合法', problems.length === 0, problems.join(' | '))

// The property-level trap: `required` belongs on the object, never on a property.
const badRequired = []
for (const [name, child] of Object.entries(schema?.properties ?? {})) {
  if (Object.hasOwn(child ?? {}, 'required')) badRequired.push(`${name}.required=${JSON.stringify(child.required)}`)
}
check('属性内无 required', badRequired.length === 0, badRequired.join(', '))

// An object schema must say what is required and refuse the rest.
check('顶层 type 为 object', schema?.type === 'object', String(schema?.type))
check('required 列出 action', Array.isArray(schema?.required) && schema.required.includes('action'),
  JSON.stringify(schema?.required))
check('additionalProperties 为 false', schema?.additionalProperties === false,
  String(schema?.additionalProperties))
for (const name of schema?.required ?? []) {
  check(`required 的 "${name}" 存在于 properties`, Object.hasOwn(schema?.properties ?? {}, name))
}

// The enum is the model's only way to know which operations exist.
const actions = schema?.properties?.action?.enum
check('action 有枚举', Array.isArray(actions) && actions.length > 0, String(actions?.length))
check('action 含 add', actions?.includes('add'), JSON.stringify(actions?.slice(0, 4)))
check('action 含 done', actions?.includes('done'), JSON.stringify(actions?.slice(0, 4)))
check('action 含 list', actions?.includes('list'), JSON.stringify(actions?.slice(0, 4)))

// Every enum value must be a string, or the model cannot name an operation.
check('枚举全是字符串', (actions ?? []).every(item => typeof item === 'string'), JSON.stringify(actions))

// A description is what the model reads to choose an operation.
check('action 有描述', typeof schema?.properties?.action?.description === 'string',
  String(schema?.properties?.action?.description))

// The source must not reintroduce the property-level keyword.
const source = readFileSync(HOST, 'utf8')
const propertyRequired = [...source.matchAll(/^\s{10}required: true,\s*$/gm)]
check('源码里无 property 级 required', propertyRequired.length === 0,
  `found ${propertyRequired.length}`)

finish()
