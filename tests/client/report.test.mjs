/**
 * Weekly and monthly reports keep separate documents.
 *
 * One shared `reportDoc` slot made the monthly view render the weekly report — the
 * document looked right and was simply the wrong period. The fix is a per-kind map,
 * and this suite is what keeps a future refactor from collapsing it again.
 *
 * @module tests/client/report.test
 */

import { readFileSync } from 'node:fs'
import { bootClient, checker, findElements, textOf } from '../harness.mjs'

const { check, finish } = checker('REPORT VIEW')
const source = readFileSync(new URL('../../client.js', import.meta.url), 'utf8')

const filter = {
  q: '', status: 'all', due: '', type: '',
  projectId: '', requesterId: '', assigneeId: '', priority: '',
}
const data = {
  todos: [], projects: [], requesters: [], assignees: [],
  subtasks: [], relations: [], history: [],
  reminders: { total: 0, active: 0, stopped: 0 },
}
const polishInfo = {
  available: true,
  route: { provider: 'zto', model: 'm1', source: 'default' },
  defaultRoute: 'zto/m1',
  cached: true,
  modes: [
    { id: 'concise', label: '精简', goal: 'g' },
    { id: 'formal', label: '书面化', goal: 'g' },
  ],
  strengths: [
    { id: 'light', label: '轻度', rule: 'r' },
    { id: 'medium', label: '中度', rule: 'r' },
    { id: 'strong', label: '重度', rule: 'r' },
  ],
  models: [
    { value: 'zto/m1', provider: 'zto', providerName: 'zto', model: 'm1', name: '模型一' },
    { value: 'zto/m2', provider: 'zto', providerName: 'zto', model: 'm2', name: '模型二' },
  ],
}

const weeklyDoc = {
  kind: 'weekly',
  markdown: '# 周报 2026-12-07 ~ 2026-12-11\n\n## zops\n1、本周内容',
  charCount: 40, truncated: false,
  range: { fromDay: '2026-12-07', toDay: '2026-12-11' },
  stats: { completed: 1, doing: 0, overdue: 0, extras: 0, groups: 1, items: 1 },
}
const monthlyDoc = {
  kind: 'monthly',
  markdown: '# 月报 2026-12-01 ~ 2026-12-31\n\n## zops\n1、本月内容',
  charCount: 45, truncated: false,
  range: { fromDay: '2026-12-01', toDay: '2026-12-31' },
  stats: { completed: 5, doing: 1, overdue: 0, extras: 0, groups: 1, items: 6 },
}

const base = {
  data, filter, anchor: new Date(), reportCfg: {}, polishInfo,
  reportDocs: { weekly: weeklyDoc, monthly: monthlyDoc },
  polishedDocs: { weekly: null, monthly: null },
  reportLoading: false, polishing: false, savingReport: false,
  savedReports: [], reportSettingsOpen: false, viewingReport: null,
}

const { render } = bootClient({ values: base })

// ---- Per-kind isolation --------------------------------------------------

console.log('=== 周月各存一份 ===')
check('状态按 kind 分开', /const \[reportDocs, setReportDocs\] = useState/.test(source), 'not a map')
check('润色按 kind 分开', /const \[polishedDocs, setPolishedDocs\] = useState/.test(source), 'not a map')
check('无共享 reportDoc 状态', !/const \[reportDoc, setReportDoc\]/.test(source), 'shared slot present')
check('派生值按当前视图取', /reportKind = view === 'monthly'/.test(source), 'derivation missing')

const both = { ...base, reportDocs: { weekly: weeklyDoc, monthly: monthlyDoc } }
const { render: renderBoth } = bootClient({ values: both })
const weeklyText = renderBoth({ view: 'weekly' }).texts.join('\n')
const monthlyText = renderBoth({ view: 'monthly' }).texts.join('\n')

check('周报显示周报内容', weeklyText.includes('本周内容'), weeklyText.slice(0, 120))
check('周报不显示月报内容', !weeklyText.includes('本月内容'), weeklyText.slice(0, 200))
check('月报显示月报内容', monthlyText.includes('本月内容'), monthlyText.slice(0, 120))
check('月报不显示周报内容', !monthlyText.includes('本周内容'), monthlyText.slice(0, 200))

// Only weekly generated: the monthly view is empty, not a copy.
const onlyWeekly = { ...base, reportDocs: { weekly: weeklyDoc, monthly: null } }
const { render: renderOnlyWeekly } = bootClient({ values: onlyWeekly })
const emptyMonthly = renderOnlyWeekly({ view: 'monthly' }).texts.join('\n')
check('未生成月报时月报为空', !emptyMonthly.includes('本周内容'), emptyMonthly.slice(0, 200))
check('未生成时显示提示', emptyMonthly.includes('点「生成报告」开始'), emptyMonthly.slice(0, 300))

// A polish belongs to its kind too.
const withPolish = {
  ...base,
  reportDocs: { weekly: weeklyDoc, monthly: monthlyDoc },
  polishedDocs: {
    weekly: {
      markdown: '周报润色版', mode: 'concise', strength: 'light',
      provider: 'zto', model: 'm1', routeSource: 'default', charCount: 5, originalCharCount: 40,
    },
    monthly: null,
  },
}
const { render: renderPolish } = bootClient({ values: withPolish })
const polishedWeekly = renderPolish({ view: 'weekly' }).texts.join('\n')
const polishedMonthly = renderPolish({ view: 'monthly' }).texts.join('\n')
check('周报显示自己的润色', polishedWeekly.includes('周报润色版'), polishedWeekly.slice(0, 200))
check('月报不显示周报的润色', !polishedMonthly.includes('周报润色版'), polishedMonthly.slice(0, 300))

// ---- Toolbar -------------------------------------------------------------

console.log('=== 工具栏 ===')
const tree = render({ view: 'weekly' })
const text = tree.texts.join(' ')
check('有生成按钮', text.includes('生成报告'), text.slice(0, 200))
check('有 AI 润色按钮', text.includes('AI 润色'))
check('有保存配置', text.includes('保存配置'))
check('有展开设置', text.includes('展开设置'))
check('无手动保存按钮', !text.includes('保存本期报告'), text.slice(0, 300))

// ---- Settings ------------------------------------------------------------

console.log('=== 设置 ===')
const collapsed = render({ view: 'weekly', reportSettingsOpen: false })
const collapsedText = collapsed.texts.join(' ')
check('折叠时隐藏设置', !collapsedText.includes('开头语'), collapsedText.slice(0, 300))
check('折叠时显示展开', collapsedText.includes('展开设置'))
check('折叠时文档可见', collapsedText.includes('本周内容'), collapsedText.slice(0, 300))

const opened = render({ view: 'weekly', reportSettingsOpen: true })
const openedText = opened.texts.join(' ')
check('展开后显示标题', openedText.includes('标题'), openedText.slice(0, 200))
check('展开后显示字数上限', openedText.includes('字数上限'))
check('展开后显示每项字数', openedText.includes('每项字数'))
check('展开后显示开头语', openedText.includes('开头语'))
check('展开后显示结尾语', openedText.includes('结尾语'))
check('展开后显示补充条目', openedText.includes('补充条目'))
check('展开后显示润色模式', openedText.includes('润色模式'))
check('展开后显示改写幅度', openedText.includes('改写幅度'))
check('展开后显示润色模型', openedText.includes('润色模型'))
check('展开后显示目标字数', openedText.includes('目标字数'))

const inputs = findElements(opened, 'input')
const numbers = inputs.filter(input => input.props.type === 'number')
const boxes = inputs.filter(input => input.props.type === 'checkbox')
const areas = findElements(opened, 'textarea')
check('三个数字输入', numbers.length === 3, String(numbers.length))
check('四个开关', boxes.length === 4, String(boxes.length))
check('四个文本区', areas.length === 4, String(areas.length))
check('数字有范围', numbers.every(input => input.props.min !== undefined && input.props.max !== undefined))
check('开关可切换', boxes.every(input => typeof input.props.onChange === 'function'))
check('文本区可编辑', areas.every(area => typeof area.props.onChange === 'function'))

// ---- Polish controls -----------------------------------------------------

console.log('=== 润色控件 ===')
const noMode = render({ view: 'weekly', reportSettingsOpen: true, reportCfg: {} })
const noModeSelects = findElements(noMode, 'select')
const disabled = noModeSelects.filter(select => select.props.disabled === true)
check('未选模式时下拉禁用', disabled.length >= 2, String(disabled.length))

const withMode = render({ view: 'weekly', reportSettingsOpen: true, reportCfg: { polishMode: 'concise' } })
const modeSelects = findElements(withMode, 'select')
check('选模式后启用', modeSelects.filter(select => select.props.disabled === true).length < disabled.length,
  String(modeSelects.filter(select => select.props.disabled === true).length))
const modelSelect = modeSelects.find(select =>
  findElements(select.children, 'option').some(option => option.props.value === 'zto/m2'))
check('模型下拉存在', modelSelect !== undefined)
const modelOptions = modelSelect === undefined ? [] : findElements(modelSelect.children, 'option').map(option => option.props.value)
check('含默认项', modelOptions.includes(''), JSON.stringify(modelOptions))
check('含全部模型', modelOptions.includes('zto/m1') && modelOptions.includes('zto/m2'), JSON.stringify(modelOptions))

// An unreachable model service says so instead of offering a dead control.
const noService = render({
  view: 'weekly', reportSettingsOpen: true,
  polishInfo: { available: false, modes: [], strengths: [], models: [], defaultRoute: null },
})
check('无模型服务时说明', noService.texts.join(' ').includes('没有可用的模型服务'),
  noService.texts.join(' ').slice(0, 300))

// ---- Document rendering --------------------------------------------------

console.log('=== 文档渲染 ===')
const docText = render({ view: 'weekly' }).texts.join('\n')
check('渲染标题', docText.includes('周报 2026-12-07'), docText.slice(0, 160))
check('渲染分组', docText.includes('zops'))
check('渲染条目', docText.includes('本周内容'))
check('不残留 Markdown 标记', !docText.includes('## '), docText.slice(0, 200))
check('显示日期范围', docText.includes('2026-12-07'), docText.slice(0, 200))
check('显示字数', docText.includes('40'), docText.slice(0, 200))
check('显示统计', docText.includes('完成 1'), docText.slice(0, 400))
const copyBtn = tree.nodes.find(node => node.tag === 'button' && textOf(node) === '复制')
check('有复制按钮', copyBtn !== undefined)
check('复制可点击', typeof copyBtn?.props?.onClick === 'function')

// ---- Saved reports -------------------------------------------------------

console.log('=== 已保存 ===')
const saved = [
  {
    id: 'weekly-2026-12-07', kind: 'weekly', fromDay: '2026-12-07', toDay: '2026-12-11',
    charCount: 40, polished: true, polishMode: 'concise', polishModel: 'zto/m1',
    stats: null, createdAt: '2026-12-07T00:00:00.000Z', updatedAt: '2026-12-07T00:00:00.000Z',
  },
  {
    id: 'monthly-2026-12-01', kind: 'monthly', fromDay: '2026-12-01', toDay: '2026-12-31',
    charCount: 120, polished: false, polishMode: null, polishModel: null,
    stats: null, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
  },
]
const withSaved = render({ view: 'weekly', savedReports: saved })
const savedText = withSaved.texts.join(' ')
check('有已保存标记', savedText.includes('已保存'), savedText.slice(0, 300))
check('周报 chip', savedText.includes('周报 2026-12-07'), savedText.slice(0, 400))
check('月报 chip', savedText.includes('月报 2026-12-01'), savedText.slice(0, 400))
const chips = withSaved.nodes.filter(node => node.tag === 'button'
  && /(周报|月报) \d{4}-\d{2}-\d{2}/.test(textOf(node)))
check('chip 可点击', chips.length === 2 && chips.every(chip => typeof chip.props?.onClick === 'function'),
  String(chips.length))

const noSaved = render({ view: 'weekly', savedReports: [] })
check('无保存时无 strip', !noSaved.texts.join(' ').includes('已保存'), noSaved.texts.join(' ').slice(0, 200))

// ---- Report viewer -------------------------------------------------------

console.log('=== 查看弹窗 ===')
const record = {
  id: 'weekly-2026-12-07', kind: 'weekly', fromDay: '2026-12-07', toDay: '2026-12-11',
  markdown: '# 周报\n\n## zops\n1、原文内容',
  polished: '# 周报\n\n## zops\n1、润色内容',
  polishMode: 'concise', polishModel: 'zto/m1', charCount: 30, stats: null,
  createdAt: '2026-12-07T00:00:00.000Z', updatedAt: '2026-12-07T00:00:00.000Z',
}
const viewer = render({ view: 'weekly', viewingReport: record })
const viewerText = viewer.texts.join('\n')
check('弹窗标题', viewerText.includes('查看报告'))
check('弹窗显示周期', viewerText.includes('2026-12-07'), viewerText.slice(0, 200))
check('默认显示润色版', viewerText.includes('润色内容'), viewerText.slice(0, 300))
check('有原文/润色切换', viewerText.includes('原文') && viewerText.includes('润色版'))
const viewerCopy = viewer.nodes.find(node => node.tag === 'button' && textOf(node) === '复制')
check('弹窗有复制', viewerCopy !== undefined && typeof viewerCopy.props?.onClick === 'function')
const viewerDelete = viewer.nodes.find(node => node.tag === 'button' && textOf(node) === '删除')
check('弹窗有删除', viewerDelete !== undefined && typeof viewerDelete.props?.onClick === 'function')

const plain = render({
  view: 'weekly',
  viewingReport: { ...record, polished: null, polishMode: null, polishModel: null },
})
const plainText = plain.texts.join('\n')
check('无润色时显示原文', plainText.includes('原文内容'), plainText.slice(0, 300))
check('无润色时无切换', !plainText.includes('润色版'), plainText.slice(0, 300))

finish()
