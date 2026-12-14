/**
 * The panel's structure: toolbar, stat cards, filter selects, row actions, and the
 * empty-state boundary.
 *
 * These are the contracts a user sees first, so a broken one is a broken panel
 * rather than a broken feature.
 *
 * @module tests/client/panel.test
 */

import { bootClient, checker, findElements } from '../harness.mjs'

const { check, finish } = checker('PANEL')

/** One todo with every field the panel reads. */
const todo = (over = {}) => ({
  id: 'aaaaaaaa-1111-2222-3333-444444444444',
  title: '任务标题',
  status: 'todo',
  priority: 'P2',
  type: 'task',
  projectId: null,
  requesterId: null,
  assigneeId: null,
  startAt: null,
  endAt: null,
  notes: '',
  summary: '',
  tags: [],
  fileRefs: [],
  dispatches: [],
  completedAt: null,
  deletedAt: null,
  ...over,
})

/** A dataset with one open task. */
const data = {
  todos: [todo()],
  projects: [], requesters: [], assignees: [],
  subtasks: [], relations: [], history: [],
  reminders: { total: 0, active: 0, stopped: 0 },
}

const filter = {
  q: '', status: 'open', due: '', type: '',
  projectId: '', requesterId: '', assigneeId: '', priority: '',
}

const { render } = bootClient({ values: { data, filter, view: 'list', anchor: new Date() } })

// ---- Toolbar -------------------------------------------------------------

console.log('=== 工具栏 ===')
const tree = render()
const texts = tree.texts.join(' ')
check('渲染出标题', texts.includes('任务标题'), texts.slice(0, 120))
check('有视图标签', texts.includes('列表') && texts.includes('看板'), texts.slice(0, 200))
check('有周报标签', texts.includes('周报'), texts.slice(0, 200))
check('有月报标签', texts.includes('月报'), texts.slice(0, 200))
check('有构建标记', /\bb\d+\b/.test(texts), texts.slice(-160))

// ---- Stat cards ----------------------------------------------------------

console.log('=== 统计卡 ===')
const stats = tree.nodes.filter(node => node.name === 'Stat')
check('统计卡数量', stats.length >= 7, String(stats.length))
const labels = stats.map(stat => stat.props.label)
check('含未完成', labels.includes('未完成'), labels.join(' | '))
check('含进行中', labels.includes('进行中'))
check('含待验收', labels.includes('待验收'))
check('含已完成', labels.includes('已完成'))
check('含已逾期', labels.includes('已逾期'))
check('含未排期', labels.includes('未排期'), labels.join(' | '))
check('含全部', labels.includes('全部'))
check('卡片可点击', stats.every(stat => typeof stat.props.onSelect === 'function'))
check('卡片带计数', stats.every(stat => typeof stat.props.value === 'number'),
  JSON.stringify(stats.map(stat => [stat.props.label, stat.props.value])))

// ---- Filters -------------------------------------------------------------

console.log('=== 筛选 ===')
const selects = findElements(tree, 'select')
check('有筛选下拉', selects.length >= 5, String(selects.length))
const allOptions = selects.flatMap(select => findElements(select.children, 'option').map(option => option.props.value))
check('状态筛选含 open', allOptions.includes('open'), JSON.stringify(allOptions.slice(0, 6)))
check('状态筛选含 all', allOptions.includes('all'))
check('截止筛选含未排期', selects.some(select =>
  findElements(select.children, 'option').some(option => option.props.value === 'unscheduled')))
check('截止筛选含已逾期', selects.some(select =>
  findElements(select.children, 'option').some(option => option.props.value === 'overdue')))
check('截止筛选含今日', selects.some(select =>
  findElements(select.children, 'option').some(option => option.props.value === 'today')))
check('下拉可切换', selects.every(select => typeof select.props.onChange === 'function'))

// ---- Row actions ---------------------------------------------------------

console.log('=== 行操作 ===')
const rowButtons = tree.nodes.filter(node =>
  node.tag === 'button' && typeof node.props?.title === 'string')
const titles = rowButtons.map(button => button.props.title)
check('有开始/继续', titles.some(title => title.includes('派发')), titles.join(' | '))
check('有编辑', titles.some(title => title.includes('编辑')))
check('有复制', titles.some(title => title.includes('复制')))
check('有历史', titles.some(title => title.includes('历史')))
check('有删除', titles.some(title => title.includes('删除')))
check('每个操作可点击', rowButtons.every(button => typeof button.props.onClick === 'function'))

// ---- Status chip ---------------------------------------------------------

console.log('=== 状态切换 ===')
const chips = tree.nodes.filter(node => node.name === 'StatusChip')
check('行上有状态 chip', chips.length >= 1, String(chips.length))
check('chip 可切换', chips.every(chip => typeof chip.props.onChange === 'function'))

// ---- Empty state ---------------------------------------------------------

console.log('=== 空态 ===')
const empty = bootClient({
  values: {
    data: { ...data, todos: [] },
    filter: { ...filter, status: 'all' },
    view: 'list',
    anchor: new Date(),
  },
})
const emptyTree = empty.render()
const notice = '没有符合条件的待办事项，点右上「＋ 新增待办事项」开始。'
const noticeCount = emptyTree.texts.filter(text => text === notice).length
check('列表空态恰好一条', noticeCount === 1, String(noticeCount))

// Every view says "nothing here" exactly once.
for (const view of ['list', 'board', 'week', 'month', 'person', 'project', 'gantt']) {
  const treeFor = empty.render({ view, anchor: new Date() })
  const NOTICES = new Set([notice, '没有可统计的负责人', '没有可统计的项目', '没有设置起止时间的待办事项'])
  const count = treeFor.texts.filter(text => NOTICES.has(text)).length
  check(`${view} 空态恰好一条`, count === 1, String(count))
}

// With data present no view shows the notice.
const withData = bootClient({ values: { data, filter: { ...filter, status: 'all' }, view: 'list', anchor: new Date() } })
for (const view of ['list', 'board', 'person']) {
  const treeFor = withData.render({ view, anchor: new Date() })
  check(`${view} 有数据时无空态`,
    !treeFor.texts.some(text => text === notice), treeFor.texts.slice(0, 3).join(' | '))
}

finish()
