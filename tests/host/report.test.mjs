/**
 * Weekly and monthly reports: period boundaries, grouping, the character budget,
 * saving, and reopening.
 *
 * The period rules are the whole contract: a weekly report covers the working week
 * (Monday to Friday) and a monthly report the whole month, and overdue work is
 * scoped to the period so a report never inherits the previous one's backlog.
 *
 * @module tests/host/report.test
 */

import { bootHost, checker } from '../harness.mjs'

const { check, finish } = checker('HOST REPORT')

const { call } = await bootHost()
const stamp = Date.now().toString(36)

/**
 * Local weekday of a `YYYY-MM-DD`, read at noon so a timezone offset cannot shift
 * the answer.
 * @param day - the date.
 * @returns the Chinese weekday name.
 */
const weekdayOf = day => ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][new Date(`${day}T12:00:00`).getDay()]

// ---- Seed ----------------------------------------------------------------

const project = await call('entity.create', { kind: 'projects', name: `报告项目_${stamp}` })
await call('create', {
  draft: { title: `报告已完成_${stamp}`, projectId: project.id, status: 'done', endAt: '2026-12-10T10:00:00.000Z' },
})
await call('create', {
  draft: { title: `报告进行中_${stamp}`, projectId: project.id, status: 'doing', endAt: '2026-12-20T10:00:00.000Z' },
})
// Enough rows that a small cap actually bites; a two-item document fits any
// budget, so the truncation path would never run.
for (let index = 0; index < 8; index += 1) {
  await call('create', {
    draft: { title: `报告填充_${stamp}_${index}_这是一条足够长的待办标题用来撑满预算`, projectId: project.id, status: 'doing' },
  })
}

// ---- Periods -------------------------------------------------------------

console.log('=== 周期边界 ===')
const weekly = await call('report.build', { kind: 'weekly' })
check('周报 kind', weekly.kind === 'weekly', String(weekly.kind))
check('周报有起止日', typeof weekly.range.fromDay === 'string' && typeof weekly.range.toDay === 'string',
  JSON.stringify(weekly.range))
check('周报从周一开始', weekdayOf(weekly.range.fromDay) === '周一',
  `${weekly.range.fromDay} ${weekdayOf(weekly.range.fromDay)}`)
check('周报到周五结束', weekdayOf(weekly.range.toDay) === '周五',
  `${weekly.range.toDay} ${weekdayOf(weekly.range.toDay)}`)
check('周报不含周末', !['周六', '周日'].includes(weekdayOf(weekly.range.toDay)), weekly.range.toDay)

const monthly = await call('report.build', { kind: 'monthly' })
check('月报 kind', monthly.kind === 'monthly', String(monthly.kind))
check('月报从 1 号开始', monthly.range.fromDay.endsWith('-01'), monthly.range.fromDay)
check('月报结束是当月最后一天', (() => {
  const end = new Date(`${monthly.range.toDay}T12:00:00`)
  const next = new Date(end.getFullYear(), end.getMonth() + 1, 1)
  return Math.round((next - end) / 86400000) === 1
})(), monthly.range.toDay)
check('周月范围不同', weekly.range.fromDay !== monthly.range.fromDay,
  `${weekly.range.fromDay} vs ${monthly.range.fromDay}`)

// Any day in one working week produces the same range.
for (const day of ['2026-12-01', '2026-12-04', '2026-12-06']) {
  const built = await call('report.build', { kind: 'weekly', anchor: `${day}T12:00:00.000Z` })
  check(`anchor ${day} 落在同一工作周`,
    built.range.fromDay === '2026-11-30' && built.range.toDay === '2026-12-04',
    `${built.range.fromDay} ~ ${built.range.toDay}`)
}
const nextWeek = await call('report.build', { kind: 'weekly', anchor: '2026-12-07T12:00:00.000Z' })
check('下一周是下一个范围',
  nextWeek.range.fromDay === '2026-12-07' && nextWeek.range.toDay === '2026-12-11',
  `${nextWeek.range.fromDay} ~ ${nextWeek.range.toDay}`)

// Month lengths, including February.
for (const [day, want] of [['2026-02-10', '2026-02-28'], ['2026-12-04', '2026-12-31'], ['2026-01-31', '2026-01-31']]) {
  const built = await call('report.build', { kind: 'monthly', anchor: `${day}T12:00:00.000Z` })
  check(`月报 ${day} 到月末 ${want}`, built.range.toDay === want, built.range.toDay)
}

// ---- Document ------------------------------------------------------------

console.log('=== 文档结构 ===')
check('有标题', weekly.markdown.startsWith('# '), weekly.markdown.split('\n')[0])
check('标题含范围', weekly.markdown.includes(weekly.range.fromDay), weekly.markdown.split('\n')[0])
check('有统计行', /完成 \d+ 项/.test(weekly.markdown), weekly.markdown.slice(-120))
check('charCount 与正文一致', weekly.charCount === weekly.markdown.length,
  `${weekly.charCount} vs ${weekly.markdown.length}`)
check('stats 有分组数', typeof weekly.stats.groups === 'number', JSON.stringify(weekly.stats))
check('按项目分组', weekly.markdown.includes(`## 报告项目_${stamp}`), weekly.markdown.slice(0, 300))
check('已完成项出现', weekly.markdown.includes(`报告已完成_${stamp}`), weekly.markdown.slice(0, 400))
check('进行中项出现', weekly.markdown.includes(`报告进行中_${stamp}`), weekly.markdown.slice(0, 400))

// ---- Configuration -------------------------------------------------------

console.log('=== 配置 ===')
const custom = await call('report.build', {
  kind: 'weekly',
  options: {
    heading: '研发周报',
    intro: '本周重点如下：',
    outro: '下周继续。',
    extraItems: `补充项目 | 补充内容_${stamp}\n裸行_${stamp}`,
  },
})
check('自定义标题生效', custom.markdown.startsWith('# 研发周报'), custom.markdown.split('\n')[0])
check('开头语生效', custom.markdown.includes('本周重点如下：'), custom.markdown.slice(0, 200))
check('结尾语生效', custom.markdown.includes('下周继续。'), custom.markdown.slice(-160))
check('补充条目出现', custom.markdown.includes(`补充内容_${stamp}`), custom.markdown.slice(-400))
check('补充条目按项目分组', custom.markdown.includes('## 补充项目'), custom.markdown.slice(-400))
check('补充计数正确', custom.stats.extras === 2, String(custom.stats.extras))

// A bare line with no pipe lands in the catch-all group.
check('裸行走其他分组', custom.markdown.includes('## 其他'), custom.markdown.slice(-400))

// ---- Budget --------------------------------------------------------------

console.log('=== 字数上限 ===')
const full = await call('report.build', { kind: 'weekly', options: { maxChars: 20000 } })
check('无限制时未截断', full.truncated === false, String(full.truncated))
for (const cap of [200, 300, 500]) {
  const tight = await call('report.build', { kind: 'weekly', options: { maxChars: cap } })
  check(`上限 ${cap} 未被突破`, tight.charCount <= cap, `${tight.charCount} > ${cap}`)
}
const tight = await call('report.build', { kind: 'weekly', options: { maxChars: 200 } })
check('小上限触发截断', tight.truncated === true,
  `truncated=${tight.truncated} chars=${tight.charCount} full=${full.charCount}`)
check('截断有说明', /已省略/.test(tight.markdown), tight.markdown.slice(-80))

// ---- Save, list, reopen --------------------------------------------------

console.log('=== 保存与回看 ===')
const anchor = '2024-03-06T12:00:00.000Z'
const built = await call('report.build', { kind: 'weekly', anchor })
const id = `weekly-${built.range.fromDay}`
const saved = await call('report.save', { kind: 'weekly', anchor, markdown: built.markdown })
check('保存返回 id', saved.id === id, saved.id)
check('id 路径安全', /^[A-Za-z0-9_-]+$/.test(saved.id), saved.id)
check('保存周期', saved.fromDay === built.range.fromDay, saved.fromDay)
check('全文逐字保存', saved.markdown === built.markdown, String(saved.markdown.length))

const got = await call('report.get', { id })
check('读回一致', got.markdown === built.markdown, String(got.markdown.length))
const missing = await call('report.get', { id: 'weekly-1999-01-01' }).catch(error => error)
check('不存在的报告报错', missing instanceof Error, String(missing))

const monthlyBuilt = await call('report.build', { kind: 'monthly', anchor })
await call('report.save', { kind: 'monthly', anchor, markdown: monthlyBuilt.markdown })
const list = (await call('report.list', {})).reports
check('列表含周报', list.some(item => item.id === id), JSON.stringify(list.map(item => item.id)))
check('列表不含正文', list.every(item => item.markdown === undefined),
  JSON.stringify(Object.keys(list[0] ?? {})))
check('列表按周期倒序', list.every((item, at) => at === 0 || list[at - 1].fromDay >= item.fromDay),
  JSON.stringify(list.map(item => item.fromDay)))
const weeklyOnly = (await call('report.list', { kind: 'weekly' })).reports
check('按类型筛选', weeklyOnly.every(item => item.kind === 'weekly'),
  JSON.stringify(weeklyOnly.map(item => item.kind)))

// A second save for the same period overwrites rather than piling up.
const again = await call('report.save', { kind: 'weekly', anchor, markdown: `${built.markdown}\n（第二版）` })
const afterSave = (await call('report.list', {})).reports.filter(item => item.id === id)
check('同周期不堆叠', afterSave.length === 1, String(afterSave.length))
check('内容已更新', (await call('report.get', { id })).markdown.includes('（第二版）'))
check('创建时间保留', again.createdAt === saved.createdAt, `${again.createdAt} vs ${saved.createdAt}`)
check('更新时间已变', again.updatedAt !== saved.updatedAt, again.updatedAt)

// ---- Polish catalogue ----------------------------------------------------

console.log('=== 润色目录 ===')
const info = await call('report.polishInfo')
check('报告了可用性', typeof info.available === 'boolean', String(info.available))
check('有模式列表', Array.isArray(info.modes), String(info.modes?.length))
check('模式含精简', info.modes.some(mode => mode.id === 'concise'),
  JSON.stringify(info.modes?.map(mode => mode.id)))
check('模式含 id/label/goal',
  info.modes.every(mode => mode.id && mode.label && mode.goal), JSON.stringify(info.modes?.[0]))
check('有幅度列表', info.strengths.length === 3, String(info.strengths?.length))
check('有模型列表', Array.isArray(info.models), String(info.models?.length))

const defaults = (await call('report.options')).options
check('默认不润色', defaults.polishMode === 'none', String(defaults.polishMode))
check('默认幅度 medium', defaults.polishStrength === 'medium', String(defaults.polishStrength))
check('默认模型为空', defaults.polishModel === '', String(defaults.polishModel))
check('默认目标字数 0', defaults.polishTargetChars === 0, String(defaults.polishTargetChars))

// Unknown enum values fall back rather than reaching the prompt builder.
const bogus = await call('report.build', {
  kind: 'weekly',
  options: { polishMode: 'nonsense', polishStrength: 'wild', polishTargetChars: -5 },
})
check('未知模式回落', bogus.options.polishMode === 'none', String(bogus.options.polishMode))
check('未知幅度回落', bogus.options.polishStrength === 'medium', String(bogus.options.polishStrength))
check('负字数回落', bogus.options.polishTargetChars === 0, String(bogus.options.polishTargetChars))

const noMode = await call('report.polish', { markdown: built.markdown, options: { polishMode: 'none' } })
  .catch(error => error)
check('none 模式被拒绝', noMode instanceof Error, String(noMode))
const emptyBody = await call('report.polish', { markdown: '   ', options: { polishMode: 'concise' } })
  .catch(error => error)
check('空内容被拒绝', emptyBody instanceof Error, String(emptyBody))

// ---- Cleanup -------------------------------------------------------------

console.log('=== 清理 ===')
for (const item of (await call('report.list', {})).reports) {
  if (item.id === id || item.id === `monthly-${monthlyBuilt.range.fromDay}`) {
    await call('report.delete', { id: item.id })
  }
}
const after = (await call('report.list', {})).reports.filter(item => item.id === id)
check('清理后不残留', after.length === 0, String(after.length))

finish()
