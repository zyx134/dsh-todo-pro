/**
 * The client dictionaries.
 *
 * Chinese is the source language, so `DICT_ZH` is derived from `DICT_EN`'s keys —
 * that derivation is itself the contract that keeps the two in step. What can
 * still go wrong is a duplicate key (legal JavaScript that silently keeps the last
 * value), a placeholder that does not survive translation, or an English entry
 * that still holds Chinese.
 *
 * @module tests/client/i18n.test
 */

import { readFileSync } from 'node:fs'
import { bootClient, checker } from '../harness.mjs'

const { check, finish } = checker('I18N')
const source = readFileSync(new URL('../../client.js', import.meta.url), 'utf8')

/**
 * Read one dictionary literal from the source.
 * @param name - the constant name.
 * @returns the entries as `[key, value]` pairs.
 */
function dictionary(name) {
  const at = source.indexOf(`const ${name} = {`)
  if (at < 0) return []
  const open = source.indexOf('{', at)
  let depth = 0
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1
    else if (source[i] === '}') {
      depth -= 1
      if (depth === 0) {
        // eslint-disable-next-line no-new-func
        return Object.entries(new Function(`return (${source.slice(open, i + 1)})`)())
      }
    }
  }
  return []
}

const en = dictionary('DICT_EN')
const enMap = Object.fromEntries(en)

check('英文词典存在', en.length > 100, String(en.length))

// Chinese is derived, not written: that is the mechanism keeping them aligned.
check('中文由英文键派生', /const DICT_ZH = Object\.fromEntries\(Object\.keys\(DICT_EN\)/.test(source),
  'derivation missing')

// ---- Duplicates ----------------------------------------------------------

// A duplicate key is legal JavaScript and silently keeps the last value, so a
// wrong translation can hide behind a right one.
const keys = en.map(([key]) => key)
const duplicates = [...new Set(keys.filter((key, at) => keys.indexOf(key) !== at))]
check('英文词典无重复键', duplicates.length === 0, duplicates.join(' | '))

// ---- Values --------------------------------------------------------------

const emptyValues = en.filter(([, value]) => typeof value !== 'string' || value.trim() === '')
check('英文无非空字符串', emptyValues.length === 0,
  emptyValues.map(([key]) => key).slice(0, 5).join(' | '))

const cjk = /[\u4e00-\u9fff]/
const stillChinese = en.filter(([, value]) => typeof value === 'string' && cjk.test(value))
check('英文未残留中文', stillChinese.length === 0,
  stillChinese.map(([key, value]) => `${key}=${value}`).slice(0, 3).join(' | '))

// ---- Placeholders --------------------------------------------------------

// A placeholder that does not survive shows up as `{name}` in the panel.
const placeholderFaults = []
for (const [key, value] of en) {
  const wanted = [...key.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort().join(',')
  const got = [...value.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort().join(',')
  if (wanted !== got) placeholderFaults.push(`${key} → ${value}`)
}
check('占位符一一对应', placeholderFaults.length === 0, placeholderFaults.slice(0, 3).join(' | '))

// ---- Coverage ------------------------------------------------------------

// Every literal the panel translates must be in the dictionary; a miss renders
// the Chinese key, which is readable but wrong in an English session.
const translated = [...source.matchAll(/\bT\('([^']+)'/g)].map(match => match[1])
const untranslated = [...new Set(translated)].filter(key => !Object.hasOwn(enMap, key))
check('T() 的字面量都进词典', untranslated.length === 0,
  `${untranslated.length}: ${untranslated.slice(0, 6).join(' | ')}`)

// The report and polish surfaces are the newest, so they are the likeliest gap.
for (const key of ['周报', '月报', '生成报告', 'AI 润色', '润色模式', '已保存的报告', '查看报告', '复制']) {
  check(`含「${key}」`, Object.hasOwn(enMap, key), 'missing')
}

// ---- Runtime -------------------------------------------------------------

console.log('=== 运行时 ===')
const filter = {
  q: '', status: 'open', due: '', type: '',
  projectId: '', requesterId: '', assigneeId: '', priority: '',
}
const data = {
  todos: [], projects: [], requesters: [], assignees: [],
  subtasks: [], relations: [], history: [],
  reminders: { total: 0, active: 0, stopped: 0 },
}

const zhClient = bootClient({ values: { data, filter, view: 'list', anchor: new Date() } })
check('中文界面是中文', zhClient.render().texts.join(' ').includes('未完成'),
  zhClient.render().texts.slice(0, 6).join(' | '))

let registered = null
const locale = {
  register(namespace, dictionaries) { registered = { namespace, dictionaries }; return () => {} },
  bind(namespace) {
    void namespace
    return (key, params) => {
      const text = registered?.dictionaries?.en?.[key] ?? key
      if (params === undefined) return text
      return text.replace(/\{(\w+)\}/g, (_, name) => (params[name] === undefined ? `{${name}}` : String(params[name])))
    }
  },
  subscribe() { return () => {} },
}
const enClient = bootClient({ values: { data, filter, view: 'list', anchor: new Date() }, locale })
const enText = enClient.render().texts.join(' ')
check('英文界面是英文', enText.includes('Open'), enText.slice(0, 160))
check('英文界面无中文残留', !cjk.test(enText), enText.match(cjk)?.input?.slice(0, 80) ?? '')
check('注册时带两种语言',
  registered?.dictionaries?.zh !== undefined && registered?.dictionaries?.en !== undefined,
  JSON.stringify(Object.keys(registered?.dictionaries ?? {})))
check('命名空间是包名', registered?.namespace === 'dsh-todo-pro', String(registered?.namespace))

finish()
