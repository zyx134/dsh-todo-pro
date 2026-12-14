/**
 * Shared test harness for the plugin's suites.
 *
 * Two things make this plugin awkward to test directly: the client half is a
 * `window.__ModuleLoader__` module that destructures React at load time, and the
 * host half is a Cordis plugin that needs a storage domain, a web server and
 * several services. This module supplies both, so a suite is a list of
 * assertions rather than a pile of scaffolding.
 *
 * The client harness reads the hook order from `client.js` itself. A slot table
 * copied by hand goes stale the moment a `useState` is added, and the failure is
 * a silent `undefined` in the wrong place — exactly the class of bug these suites
 * exist to catch.
 *
 * @module tests/harness
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Absolute path of the client half. */
export const CLIENT = join(ROOT, 'client.js')

/** Absolute path of the host half. */
export const HOST = join(ROOT, 'index.js')

/**
 * Read the panel's `useState` names in the order they are declared.
 *
 * Only the outermost component's hooks live in one slot table; a nested component
 * owns its own state, so the slice starts at the panel's first hook and stops at
 * the first hook that belongs to a child. The panel is recognised by its
 * `data`/`error` pair, which no other component declares.
 * @param source - the client source text.
 * @returns the hook names, in declaration order.
 */
export function hookNames(source) {
  const lines = source.split('\n')
  // The panel is the component that declares both `data` and `error`.
  const start = lines.findIndex(line => /const \[data, setData\] = useState/.test(line))
  if (start < 0) throw new Error('could not find the panel component')
  const names = []
  for (let i = start; i < lines.length; i += 1) {
    const match = /^\s+const \[(\w+), set\w+\] = useState/.exec(lines[i])
    if (match !== null) {
      names.push(match[1])
      continue
    }
    // Hooks that are not `useState` (a locale tick, an effect) still occupy a
    // slot in a stub-based harness, so they are recorded positionally.
    const plain = /^\s+(use[A-Z]\w*)\(\)/.exec(lines[i])
    if (plain !== null) {
      names.push(plain[1])
      continue
    }
    // A closing brace at the panel's own indent ends its hook block.
    if (names.length > 0 && /^      \}$/.test(lines[i])) break
  }
  return names
}

/**
 * Build the slot table for the panel.
 * @param source - the client source text.
 * @returns the slot index by hook name.
 */
export function slotIndex(source) {
  const index = {}
  hookNames(source).forEach((name, at) => { index[name] = at })
  return index
}

/**
 * Turn a map of hook values into the positional table the stub React reads.
 * @param values - hook values by name.
 * @param slots - the slot index from {@link slotIndex}.
 * @param count - the table length.
 * @returns the table.
 */
export function slots(values, slots, count) {
  const table = new Array(count).fill(null)
  for (const [name, value] of Object.entries(values)) {
    const at = slots[name]
    if (at !== undefined) table[at] = value
  }
  return table
}

/**
 * Flatten a rendered tree into nodes and text.
 *
 * A component is rendered by calling it, which is what React itself does for a
 * function component; the difference is that this runs synchronously and reports
 * the tree as plain data.
 *
 * Rendering happens exactly once. A second traversal that re-called components
 * would read past the hook table — every `useState` after the panel's own would
 * return its initial value — so the flat node list is built during the same pass
 * and everything else filters it.
 * @param tree - the returned node.
 * @returns the flat nodes (document order), the text, and the nested tree.
 */
export function flatten(tree) {
  const texts = []

  /**
   * Render one node into a flat child list.
   * @param node - the node to render.
   * @returns its rendered children, in document order.
   */
  const build = node => {
    if (node === null || node === undefined || typeof node === 'boolean') return []
    if (Array.isArray(node)) return node.flatMap(build)
    if (typeof node === 'string' || typeof node === 'number') {
      // A text child stays attached to its parent: a suite asks "the button that
      // says 复制", which needs the text under that button, not in a global list.
      return [{ kind: 'text', text: String(node), children: [] }]
    }
    if (typeof node !== 'object' || !('type' in node)) return []
    if (typeof node.type === 'function') {
      const props = node.children.length === 0
        ? node.props
        : { ...node.props, children: node.children.length === 1 ? node.children[0] : node.children }
      const children = build(node.type(props))
      return [{
        raw: node.type,
        name: node.type.name || 'anon',
        tag: undefined,
        props: node.props ?? {},
        children,
      }]
    }
    const children = build(node.children)
    return [{
      raw: node.type,
      name: node.type,
      tag: node.type,
      props: node.props ?? {},
      children,
    }]
  }

  const top = build(tree)
  const nodes = []
  const collect = node => {
    if (node.kind === 'text') texts.push(node.text)
    else nodes.push(node)
    for (const child of node.children) collect(child)
  }
  for (const node of top) collect(node)
  return { nodes, texts, tree }
}

/**
 * Every node with one tag name.
 *
 * Reads the already-rendered node list: re-rendering here would start reading the
 * hook table from the wrong offset and silently return a partial tree.
 * @param flat - a {@link flatten} result, or a node's `children`.
 * @param tag - the tag to collect.
 * @returns the matching nodes, in document order.
 */
export function findElements(flat, tag) {
  const source = Array.isArray(flat) ? flat : (flat?.nodes ?? [])
  return source.filter(node => node.kind !== 'text' && node.tag === tag)
}

/**
 * The text one node renders, including its descendants.
 *
 * A node's `children` are flat nodes rather than raw strings, so "the button that
 * says 复制" has to collect the text below it rather than stringify the node.
 * @param node - a flat node from {@link flatten}.
 * @returns the concatenated text.
 */
export function textOf(node) {
  const own = []
  const walk = child => {
    if (child === null || child === undefined) return
    if (child.kind === 'text') { own.push(child.text); return }
    for (const grand of child.children ?? []) walk(grand)
  }
  for (const child of node?.children ?? []) walk(child)
  return own.join('')
}

/** A minimal locale service with the plugin's dictionaries. */
function makeLocale(active = 'zh') {
  const dicts = {}
  const listeners = new Set()
  return {
    register(namespace, dictionaries) {
      dicts[namespace] = dictionaries
      return () => { delete dicts[namespace] }
    },
    bind(namespace) {
      return (key, params) => {
        const table = dicts[namespace]?.[active] ?? {}
        const text = table[key] ?? key
        if (params === undefined) return text
        return text.replace(/\{(\w+)\}/g, (_, name) => (params[name] === undefined ? `{${name}}` : String(params[name])))
      }
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}

/**
 * Load the client half with a stub React and a controllable hook table.
 *
 * The stub must be installed before the module is evaluated: it destructures
 * `useState` at load time, so replacing the hook afterwards has no effect.
 * @param options - `values` seeds the hook table; `locale` picks the language.
 * @returns the render function, the registration, and the stub React.
 */
export function bootClient(options = {}) {
  const source = readFileSync(CLIENT, 'utf8')
  const names = hookNames(source)
  const index = {}
  names.forEach((name, at) => { index[name] = at })
  const count = names.length

  /** The hook table, replaced on every render. */
  let table = new Array(count).fill(null)

  const React = {
    createElement(type, props, ...children) {
      const flat = children.length === 0 ? [] : children
      return { type, props: props ?? {}, children: flat }
    },
    useState(initial) {
      const at = React.__slot
      React.__slot += 1
      const current = table[at]
      if (current === null || current === undefined) {
        table[at] = typeof initial === 'function' ? initial() : initial
        return [table[at], value => { table[at] = value }]
      }
      return [current, value => { table[at] = value }]
    },
    useMemo(factory) { return factory() },
    useCallback(fn) { return fn },
    useRef(initial) { return { current: initial } },
    useEffect(fn) {
      // Effects are not replayed: the suites assert on what renders, and a stub
      // that ran them would need a scheduler to be honest about timing.
      void fn
    },
    __slot: 0,
    __values: table,
  }

  const registrations = []
  const ctx = {
    locale: options.locale === undefined ? makeLocale('zh') : options.locale,
    effect: fn => { const dispose = fn(); return typeof dispose === 'function' ? dispose : () => {} },
    inject: (deps, callback) => {
      // The workspace navigation is optional; a suite can opt in.
      if (options.uiWorkspace !== undefined && deps.includes('uiWorkspace')) {
        return callback({ uiWorkspace: options.uiWorkspace })
      }
      return () => {}
    },
    slots: {
      inject: (name, register) => {
        registrations.push({ name, ...register() })
        return () => {}
      },
      register: (definition, component) => ({ options: definition, component }),
    },
    logger: { warn: () => {}, info: () => {}, error: () => {} },
  }

  // Evaluate the module the way the browser loader does.
  let plugin = null
  globalThis.window = {
    __ModuleLoader__: {
      load({ id, factory }) {
        void id
        plugin = factory(specifier => {
          if (specifier === 'react') return React
          throw new Error(`unexpected require: ${specifier}`)
        })
      },
    },
  }
  // eslint-disable-next-line no-new-func
  new Function(source)()

  plugin.apply(ctx)

  const render = (renderValues = {}) => {
    table = new Array(count).fill(null)
    for (const [name, value] of Object.entries({ ...options.values, ...renderValues })) {
      const at = index[name]
      if (at !== undefined) table[at] = value
    }
    React.__values = table
    React.__slot = 0
    const panel = registrations.find(item => item.name === 'main')
    const tree = panel.component({ close: () => {} })
    const flat = flatten(tree)
    flat.tree = tree
    return flat
  }

  /** The registration for one slot name. */
  const registrationFor = name => registrations.find(item => item.name === name)
  return { render, registration: registrations[0], registrations, registrationFor, React, names, index }
}

// ---- Host ----------------------------------------------------------------

/**
 * A storage domain backed by plain maps.
 * @returns the domain and the table map.
 */
export function makeDomain() {
  const tables = new Map()
  const makeTable = () => {
    const m = new Map()
    return {
      entries: () => [...m.entries()],
      get: key => m.get(key),
      keys: () => [...m.keys()],
      put: (key, value) => { m.set(key, value); return Promise.resolve() },
      delete: key => { m.delete(key); return Promise.resolve(true) },
      deleteMany: keys => { for (const key of keys) m.delete(key); return Promise.resolve(keys.length) },
    }
  }
  return {
    tables,
    domain: {
      table: name => {
        if (!tables.has(name)) tables.set(name, makeTable())
        return tables.get(name)
      },
      close: () => Promise.resolve(),
    },
  }
}

/**
 * Load the host half with a controllable set of services.
 *
 * Only the services a suite needs are supplied; the plugin resolves the rest
 * through `ctx.get`, which returns `undefined` for anything absent.
 * @param options - service overrides and logger.
 * @returns the callable action surface and the captured route handler.
 */
export async function bootHost(options = {}) {
  const { tables, domain } = options.domain ?? makeDomain()
  const logs = []
  const logger = {
    info: message => logs.push(['info', message]),
    warn: message => logs.push(['warn', message]),
    error: message => logs.push(['error', message]),
  }
  let handler = null
  const services = {
    schedule: options.schedule,
    workspaceRegistry: options.workspaceRegistry,
    sessionController: options.sessionController,
    llm: options.llm,
    agentDefaultModel: options.agentDefaultModel,
  }
  const ctx = {
    storageDomain: { open: async () => domain },
    tools: { register: tool => { services.tool = tool; return () => {} } },
    webServer: {
      register: route => {
        if (route?.handler !== undefined) handler = route.handler
        return () => {}
      },
    },
    effect: fn => { const dispose = fn(); return typeof dispose === 'function' ? dispose : () => {} },
    inject: (deps, callback) => {
      const picked = {}
      for (const dep of deps) {
        if (deps.includes('schedule') && dep === 'schedule') picked.schedule = services.schedule
      }
      if (Object.keys(picked).length > 0) callback({ ...picked, effect: fn => { const dispose = fn(); return typeof dispose === 'function' ? dispose : () => {} } })
      return () => {}
    },
    get: name => services[name],
    logger,
    on: () => () => {},
    connection: {},
  }

  const module = await import(`${new URL(`file://${join(ROOT, 'index.js')}`).href}?t=${Date.now()}`)
  await module.apply(ctx)

  /**
   * Call one action through the registered HTTP route, so the suite exercises the
   * same path the panel does.
   * @param action - the action name.
   * @param payload - its payload.
   * @returns the action value.
   * @throws when the action reports an error.
   */
  const call = async (action, payload) => {
    const body = JSON.stringify({ action, payload })
    let text = ''
    const req = {
      method: 'POST',
      headers: {},
      [Symbol.asyncIterator]: async function* () { yield Buffer.from(body) },
      on: (event, listener) => {
        if (event === 'data') listener(Buffer.from(body))
        if (event === 'end') listener()
      },
    }
    const res = {
      writeHead: () => {},
      setHeader: () => {},
      write: chunk => { text += chunk },
      end: chunk => { if (chunk !== undefined) text += chunk },
    }
    await handler(req, res)
    const parsed = JSON.parse(text)
    if (!parsed.ok) throw new Error(`${action}: ${JSON.stringify(parsed.error)}`)
    return parsed.value
  }

  return { call, ctx, tables, logs, tool: () => services.tool, handler: () => handler }
}

// ---- Assertions ----------------------------------------------------------

/**
 * A tiny assertion collector: every suite prints one line per check and a final
 * summary the runner reads.
 * @param title - the suite name.
 * @returns the check and finish functions.
 */
export function checker(title) {
  let pass = 0
  const failures = []
  const check = (label, ok, detail) => {
    if (ok) { pass += 1; console.log(`  ✓ ${label}`) }
    else {
      failures.push(label)
      console.log(`  ✗ ${label}${detail === undefined ? '' : ` — ${detail}`}`)
    }
  }
  const finish = () => {
    console.log(`\n${title}: ${pass} checks passed`)
    if (failures.length > 0) {
      console.log(`失败项: ${failures.join(' | ')}`)
      process.exitCode = 1
      return
    }
    console.log(`ALL ${title} TESTS PASSED`)
    console.log(`结果: PASS=${pass} FAIL=0`)
  }
  return { check, finish }
}
