/**
 * Structural validation of the JSON Schema handed to a model.
 *
 * A schema that is not valid JSON Schema is worse than a missing tool: some
 * gateways reject the entire turn, so the user sees "This turn failed" and no
 * conversation at all. That is how `required: true` inside a property slipped
 * through — it looks reasonable, means nothing, and only bites on providers that
 * validate strictly.
 *
 * Usage: node scripts/check-schema.mjs
 * Exit codes: 0 valid, 1 the schema would be rejected.
 *
 * @module check-schema
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Keywords whose value must be an array of strings. */
const STRING_ARRAY_KEYWORDS = ['required', 'enum', 'allOf', 'anyOf', 'oneOf', 'dependentRequired']

/** Keywords that hold a single nested schema. */
const SCHEMA_KEYWORDS = ['items', 'additionalProperties', 'not', 'if', 'then', 'else', 'contains']

/** Keywords that hold a map of nested schemas. */
const SCHEMA_MAP_KEYWORDS = ['properties', 'patternProperties', 'definitions', '$defs']

/** The JSON Schema types this project uses. */
const TYPES = new Set(['object', 'array', 'string', 'number', 'integer', 'boolean', 'null'])

/**
 * Validate one schema node and everything under it.
 * @param schema - the node to check.
 * @param path - JSON path for diagnostics.
 * @param problems - collected messages.
 */
function checkNode(schema, path, problems) {
  if (schema === null || typeof schema !== 'object' || Array.isArray(schema)) {
    problems.push(`${path}: must be a schema object`)
    return
  }

  // `required` is an array of property names; `true` is a common typo that every
  // lenient reader ignores and every strict one rejects.
  for (const keyword of STRING_ARRAY_KEYWORDS) {
    if (!Object.hasOwn(schema, keyword)) continue
    const value = schema[keyword]
    if (!Array.isArray(value)) {
      problems.push(`${path}.${keyword}: must be an array, got ${JSON.stringify(value)}`)
      continue
    }
    for (const [at, item] of value.entries()) {
      if (typeof item !== 'string') {
        problems.push(`${path}.${keyword}[${at}]: must be a string, got ${JSON.stringify(item)}`)
      }
    }
  }

  if (Object.hasOwn(schema, 'type')) {
    const declared = Array.isArray(schema.type) ? schema.type : [schema.type]
    for (const type of declared) {
      if (!TYPES.has(type)) problems.push(`${path}.type: unknown type ${JSON.stringify(type)}`)
    }
    // An array schema without `items` accepts anything; that is legal but almost
    // always a mistake, and the model cannot tell what to send.
    if (declared.includes('array') && !Object.hasOwn(schema, 'items')) {
      problems.push(`${path}.items: an array type needs an items schema`)
    }
  }

  if (Object.hasOwn(schema, 'enum') && Array.isArray(schema.enum) && schema.enum.length === 0) {
    problems.push(`${path}.enum: must not be empty`)
  }

  // A property map whose keys are not schemas is a typo, not a schema.
  for (const keyword of SCHEMA_MAP_KEYWORDS) {
    if (!Object.hasOwn(schema, keyword)) continue
    const value = schema[keyword]
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      problems.push(`${path}.${keyword}: must be an object`)
      continue
    }
    for (const [name, child] of Object.entries(value)) {
      checkNode(child, `${path}.${keyword}.${name}`, problems)
    }
  }

  for (const keyword of SCHEMA_KEYWORDS) {
    if (!Object.hasOwn(schema, keyword)) continue
    const value = schema[keyword]
    // `additionalProperties` is either a schema or a boolean.
    if (keyword === 'additionalProperties' && typeof value === 'boolean') continue
    checkNode(value, `${path}.${keyword}`, problems)
  }
}

/**
 * Read the tool schema straight from the plugin source.
 *
 * Importing the module would need a full Cordis context, so the object literal is
 * sliced out and evaluated instead: it is pure data by construction.
 * @param source - the plugin source.
 * @returns the tool schema, or undefined when it cannot be located.
 */
function extractToolSchema(source) {
  const start = source.indexOf('    parameters: {')
  if (start < 0) return undefined
  // Take the balanced braces of the `parameters` value.
  const open = source.indexOf('{', start)
  let depth = 0
  for (let i = open; i < source.length; i += 1) {
    const char = source[i]
    if (char === '{') depth += 1
    else if (char === '}') {
      depth -= 1
      if (depth === 0) {
        const literal = source.slice(open, i + 1)
        // The literal references a few constants; they are resolved here.
        const STATUSES = extractStringArray(source, 'const STATUSES')
        const PRIORITIES = extractStringArray(source, 'const PRIORITIES')
        // eslint-disable-next-line no-new-func
        return new Function(`const STATUSES=${JSON.stringify(STATUSES)};const PRIORITIES=${JSON.stringify(PRIORITIES)};return (${literal})`)()
      }
    }
  }
  return undefined
}

/**
 * Read one string array constant from the source.
 * @param source - the plugin source.
 * @param marker - a marker such as `const STATUSES`.
 * @returns the array, or an empty one.
 */
function extractStringArray(source, marker) {
  const at = source.indexOf(marker)
  if (at < 0) return []
  const open = source.indexOf('[', at)
  const close = source.indexOf(']', open)
  if (open < 0 || close < 0) return []
  // eslint-disable-next-line no-new-func
  return new Function(`return (${source.slice(open, close + 1)})`)()
}

const source = readFileSync(join(ROOT, 'index.js'), 'utf8')
const schema = extractToolSchema(source)
if (schema === undefined) {
  console.error('  ✗ could not locate the tool parameters schema')
  process.exit(1)
}

const problems = []
checkNode(schema, '$.parameters', problems)

// The object must declare what a caller may send, and reject the rest.
if (schema.type !== 'object') problems.push('$.parameters.type: must be "object"')
if (!Array.isArray(schema.required) || !schema.required.includes('action')) {
  problems.push('$.parameters.required: must list "action"')
}
if (schema.additionalProperties !== false) {
  problems.push('$.parameters.additionalProperties: must be false so a typo is refused rather than ignored')
}
for (const name of schema.required ?? []) {
  if (!Object.hasOwn(schema.properties ?? {}, name)) {
    problems.push(`$.parameters.required: names "${name}", which is not in properties`)
  }
}

if (problems.length === 0) {
  const count = Object.keys(schema.properties ?? {}).length
  console.log(`  ✓ tool schema is valid JSON Schema (${count} properties, action required)`)
  console.log('✓ schema check passed')
  process.exit(0)
}

for (const problem of problems) console.error(`  ✗ ${problem}`)
console.error(`\n✗ ${problems.length} schema problem(s)`)
process.exit(1)
