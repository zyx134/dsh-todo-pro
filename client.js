/**
 * Client half of the `dsh-todo-pro` bundle.
 *
 * Renders the Todo settings page: a filterable task list grouped by urgency,
 * inline status changes, an edit/create drawer, and the one-click dispatch
 * panel that shows the automatically resolved workspace / session / files
 * before handing the task to an Agent.
 *
 * Data comes from the plugin's own fenced route (`/dsh-todo-pro/api`), so this
 * module needs no Harness Client package import.
 */
window.__ModuleLoader__.load({
  id: 'dsh-todo-pro',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useMemo, useRef, useState } = React

    const STATUS_LABEL = { todo: '待办', doing: '进行中', in_review: '待验收', done: '已完成', closed: '已关闭' }

    /** Locale-neutral key of the owner entry that means the user themself. */
    const SELF_OWNER_KEY = '__self__'

    /** Locale namespace owned by this plugin's dictionaries. */
    const LOCALE_NS = 'dsh-todo-pro'

    /**
     * English rendering of every user-visible Chinese string. Chinese is the
     * source language, so a miss falls back to the key and the panel stays
     * readable instead of showing blanks.
     */
    const DICT_EN = {
      '待办': 'To do', '进行中': 'In progress', '待验收': 'In review', '已完成': 'Done', '已关闭': 'Closed',
      '未完成': 'Open', '已逾期': 'Overdue', '今日到期': 'Due today', '全部': 'All',
      '指定项目': 'project', '指定需求人': 'requester', '指定负责人': 'owner',
      '搜索「{q}」': 'search "{q}"',
      '选择时间': 'Pick a time', '今天 9:00': 'Today 9:00', '明天 9:00': 'Tomorrow 9:00',
      '下周一': 'Next Mon', '清除': 'Clear', '{y} 年 {m} 月': '{y}-{m}',
      '一': 'M', '二': 'T', '三': 'W', '四': 'T', '五': 'F', '六': 'S', '日': 'S',
      '时': 'Hour', '分': 'Min', '未选择': 'Not set', '取消': 'Cancel', '确定': 'OK',
      '改变状态': 'Change status',
      '工作区：{name}': 'Workspace: {name}', '会话：{id}': 'Session: {id}',
      '任务已进入「进行中」。在左侧会话列表打开该会话即可查看执行进度；AI 完成后任务会自动转为「待验收」。':
        'The task is now in progress. Open the session from the sidebar to watch it; when the agent finishes, the task moves to review automatically.',
      '正在分析工作区 / 会话 / 文件…': 'Resolving workspace / session / files…',
      '准备中…': 'Preparing…',
      '高置信': 'High confidence', '推荐': 'Suggested', '待确认': 'Needs confirmation',
      '工作区': 'Workspace', '（未匹配到，将在默认目录执行）': '(no workspace matched, using the default directory)',
      '依据：{reasons}': 'Based on: {reasons}',
      '执行会话': 'Target session', '新建会话': 'New session',
      '提示词（可编辑）': 'Prompt (editable)',
      '执行摘要': 'Completion summary', 'AI 完成任务后写入的摘要': 'Written by the agent after the work',
      '有摘要': 'Has summary',
      '需求内容（可编辑）': 'Requirement (editable)',
      '验收通过，任务完成': 'Accept and complete', '通过': 'Accept',
      '派发给 AI 执行': 'Dispatch to the agent', '继续': 'Resume', '开始': 'Start',
      '退回继续处理': 'Send back for more work', '退回': 'Send back',
      '编辑该待办事项': 'Edit this item', '编辑': 'Edit',
      '查看变更历史': 'View change history', '历史': 'History',
      '删除（可在回收站恢复）': 'Delete (restorable)', '删除': 'Delete',
      '创建': 'Created', '修改': 'Edited', '恢复': 'Restored', '派发': 'Dispatched', '永久删除': 'Purged',
      '加载中…': 'Loading…',
      '回收站是空的。删除待办事项时会先移到这里，可随时恢复。':
        'The recycle bin is empty. Deleted items land here first and can always be restored.',
      '共 {n} 条。恢复后回到原状态；永久删除不可撤销。':
        '{n} item(s). Restore returns an item to its previous state; purging is permanent.',
      '删除于 {when} · 原状态 {status}': 'Deleted {when} · was {status}',
      '永久删除，不可撤销': 'Purge permanently',
      '还没有变更记录。': 'No changes recorded yet.',
      '项目是需求归类，「默认工作区」只决定派发给 AI 时在哪个目录执行。两者独立：一个项目可跨多个工作区，一个工作区也可承载多个项目。不绑定则自动推断。':
        'A project groups requirements; its default workspace only decides which directory the agent runs in. They stay independent: one project can span workspaces, one workspace can host several projects. Leave it unbound to infer automatically.',
      '当前环境没有可用的 DSH 工作区，暂时无法绑定。':
        'No DSH workspace is available in this environment, so binding is unavailable.',
      '还没有项目。新建待办事项时在「所属项目」里输入名字即可创建。':
        'No projects yet. Typing a name into Project while creating an item creates one.',
      '重命名项目': 'Rename project', '→ 工作区': '→ workspace',
      '派发到 AI 时使用的默认工作区': 'Default workspace for dispatch',
      '不绑定（自动推断）': 'Unbound (infer automatically)',
      '恢复项目': 'Restore project', '归档项目（历史任务保留）': 'Archive project (history stays)',
      '归档': 'Archive',
      '撤销': 'Undo', '知道了': 'Dismiss',
      '搜索标题 / 备注 / 标签': 'Search title / notes / tags',
      '全部项目': 'All projects', '全部需求人': 'All requesters', '全部负责人': 'All owners', '全部优先级': 'All priorities',
      '＋ 新增待办事项': '+ New item',
      '管理项目名称与默认工作区': 'Manage project names and default workspaces', '项目设置': 'Project settings',
      '聊天命令': 'Chat commands', '在对话里输入 /todos 完成 验收 新增': 'Use /todos in the chat to complete, review, or add items',
      '聊天命令已复制到剪贴板': 'Chat commands copied to the clipboard',
      '已复制到剪贴板': 'Copied to the clipboard', '复制失败，请手动选择': 'Copy failed; select the text manually',
      '默认目录（不指定工作区）': 'Default directory (no workspace)',
      '空': 'empty', '（聊天命令）': ' (via chat)',
      '任务': 'Task', '缺陷': 'Defect', '新功能': 'Feature', '改进': 'Improvement',
      '每天': 'Daily', '每周': 'Weekly', '每月': 'Monthly',
      '类型': 'Kind', '全部类型': 'All kinds', '预估工时（分钟）': 'Estimate (minutes)',
      '留空表示不预估': 'leave empty for none', '循环': 'Repeat',
      '循环间隔': 'Interval', '循环截止日期': 'Repeat until', '不循环': 'Does not repeat',
      '备份': 'Backup', '备份与导入': 'Backup and import', '导出': 'Export', '导入': 'Import',
      '导出 JSON 备份': 'Export JSON', '导出 Markdown': 'Export Markdown',
      '已导出 JSON 备份': 'JSON backup exported', '已导出 Markdown': 'Markdown exported',
      '选择备份文件…': 'Choose a backup file…',
      '选择此前导出的 JSON 备份。相同 id 的记录会被覆盖，新记录会被创建。':
        'Pick a previously exported JSON backup. Rows with the same id are overwritten; new rows are created.',
      '将新建 {create} 条 · 覆盖 {update} 条 · 跳过 {skip} 条':
        'Will create {create} · overwrite {update} · skip {skip}',
      '确认导入': 'Import', '导入完成：{n} 条记录': 'Imported {n} records',
      '导出备份或从备份导入': 'Export a backup or import one',
      '列表': 'List', '看板': 'Board', '周': 'Week', '月': 'Month', '按人': 'By person',
      '按项目': 'By project', '甘特': 'Gantt', '报表': 'Reports',
      '今天': 'Today', '{a} 起': 'from {a}',
      '拖到这里': 'Drop here', '选择日期查看当日安排': 'Pick a day to see its items',
      '当天没有安排': 'Nothing scheduled', '负责人': 'Owner', '项目': 'Project',
      '负载（待办 / 进行中 / 完成）': 'Load (to do / doing / done)',
      '待办/进行/完成': 'to do / doing / done', '逾期': 'Overdue', '逾期率': 'Overdue rate',
      '状态分布': 'Status split', '项目完成率': 'Project completion',
      '负责人负载': 'Owner workload', '负责人完成': 'Owner completion',
      '创建 vs 完成趋势（近 14 天）': 'Created vs completed (14 days)',
      '优先级分布': 'Priority split', '逾期统计': 'Overdue summary',
      '到期热力（近 28 天）': 'Due heatmap (28 days)',
      '深色 = 到期任务更多': 'darker = more due', '新建': 'Created', '完成': 'Completed',
      '类型分布': 'Kind split', '预估 vs 实际': 'Estimate vs actual',
      '实际 / 预估': 'actual / estimate', '分钟（预估 / 实际）': 'minutes (estimate / actual)',
      '按时完成率（{n} 条）': 'on time ({n})', '没有任务': 'No tasks',
      '无项目': 'No project', '未指派': 'Unassigned',
      '没有符合条件的待办事项': 'No items match', '没有设置起止时间的待办事项': 'No items have dates',
      '没有可统计的负责人': 'No owners to chart', '没有可统计的项目': 'No projects to chart',
      '还没有项目数据': 'No project data', '还没有负责人数据': 'No owner data',
      '没有未完成任务': 'No open tasks',
      '创建「{title}」': 'Created "{title}"', '从回收站恢复「{title}」': 'Restored "{title}"',
      '移入回收站「{title}」': 'Moved "{title}" to the recycle bin',
      '派发到会话 {id}': 'Dispatched to session {id}',
      '保存（无字段变化）': 'Saved (no field changes)',
      '{field} {from} → {to}': '{field} {from} → {to}',
      '开始时间': 'Start', '截止时间': 'Due', '关联文件': 'Files', '优先级': 'Priority',
      '复用已有会话': 'Reuse a session',
      '（运行中）': ' (running)',
      '或输入新负责人名字': 'or type a new owner name',
      '我': 'Me', '需求 {name}': 'from {name}', '负责 {name}': 'owner {name}',
      '复制': 'Copy', '复制为一条新待办': 'Duplicate as a new item',
      '已复制「{title}」': 'Duplicated "{title}"',
      '已复制「{title}」及 {n} 个子任务': 'Duplicated "{title}" with {n} subtask(s)',
      '清空回收站': 'Empty recycle bin',
      '永久删除回收站里的全部内容': 'Permanently delete everything in the recycle bin',
      '确认永久删除这 {n} 条？': 'Permanently delete these {n}?',
      '清空': 'Empty', '已清空回收站（{n} 条）': 'Recycle bin emptied ({n} items)',
      '搜索会话标题 / 目录 / id': 'Search sessions by title / folder / id',
      '含归档': 'With archived', '包含已归档会话': 'Include archived sessions',
      '已归档': 'Archived', '没有匹配的会话': 'No matching session',
      '未配置工作区，使用默认目录': 'No workspace configured, using the default directory',
      '上次派发使用的工作区': 'Workspace used last time',
      '已派发到「{title}」，正在打开会话': 'Dispatched "{title}", opening the session',
      '打开会话': 'Open session',
      '共 {n} 个项目 · 显示 {m} 个': '{n} projects · showing {m}',
      '合并 {n} 组重名': 'Merge {n} duplicate group(s)',
      '合并中…': 'Merging…', '已合并 {n} 组重名项目': 'Merged {n} duplicate project group(s)',
      '把同名项目合并为一个，引用一并转移': 'Merge same-named projects and move their references',
      '显示已归档（{n}）': 'Show archived ({n})', '隐藏已归档': 'Hide archived',
      '永久删除（无待办引用时可用）': 'Delete permanently (only when unreferenced)',
      '回收站：恢复或永久删除已删除的待办事项': 'Recycle bin: restore or purge deleted items',
      '回收站 {n}': 'Recycle bin {n}',
      '筛选中：{what}': 'Filtered: {what}',
      '清除筛选': 'Clear filter', '客户端构建标记（用于确认是否加载了最新版本）': 'Client build tag',
      '重新打开（回到待办）': 'Reopen', '标记为已完成': 'Mark as done',
      '子任务 {done}/{total}': 'subtasks {done}/{total}',
      '未排期': 'Unscheduled', '已逾期 · {day}': 'Overdue · {day}', '今日到期 · {day}': 'Due today · {day}',
      '没有符合条件的待办事项，点右上「＋ 新增待办事项」开始。':
        'No items match this view. Use "+ New item" in the top right to add one.',
      '新增待办事项': 'New item', '编辑待办事项': 'Edit item',
      '任务目标 *': 'Goal *', '一句话描述要完成的事': 'One line describing the outcome',
      '所属项目': 'Project', '选择或输入新项目': 'Pick or type a new project',
      '需求人': 'Requester', '选择或输入新需求人': 'Pick or type a new requester',
      '选择或输入新负责人': 'Pick or type a new owner',
      '未设置': 'Not set',
      '截止时间（到期提醒）': 'Due (drives the reminder)',
      '标签（逗号分隔）': 'Tags (comma separated)', '发布, 文档': 'release, docs', '备注': 'Notes',
      '保存': 'Save', '保存修改': 'Save changes', '回收站': 'Recycle bin',
      '关闭': 'Close',
      '变更历史：{title}': 'History: {title}', '开始执行：{title}': 'Start: {title}',
      '开始执行': 'Start',
      '未排期（无截止）': 'Unscheduled (no due date)',
      '{n} 条到期提醒已被停止（通常是承载它的会话被归档了），到期不会通知。':
        '{n} reminder(s) were stopped — usually because the session carrying them was archived — so nothing will fire when they come due.',
      '重新启用': 'Re-enable', '修复中…': 'Repairing…',
      '待办详情': 'Todo details', '查看完整摘要 ›': 'Read the full summary ›',
      '打开完整摘要': 'Open the full summary',
      '创建时间': 'Created', '派发记录': 'Dispatches', '预估工时': 'Estimate',
      '还没有摘要': 'No summary yet',
      '{n} 分钟': '{n} min',
      '周报': 'Weekly report', '月报': 'Monthly report',
      '字数上限': 'Max length', '每项字数': 'Chars per item',
      '含进行中': 'Include in-progress', '含逾期': 'Include overdue',
      '含备注': 'Include notes', '显示状态': 'Show status',
      '开头语': 'Intro', '结尾语': 'Outro', '补充条目': 'Extra items',
      '每行一条：项目 | 内容，用于待办里没有的工作': 'One per line: project | text, for work not in the list',
      '生成报告': 'Generate', '生成中…': 'Generating…', '保存配置': 'Save settings',
      '设置好文案后点「生成报告」。': 'Tune the wording, then press "Generate".',
      '字': 'chars',
      'AI 润色': 'AI polish', '润色模式': 'Polish mode', '不润色': 'No polish',
      '精简': 'Concise', '书面化': 'Formal', '展开': 'Detailed',
      '要点化': 'Bullet points', '叙述化': 'Narrative',
      '改写幅度': 'Rewrite strength', '轻度': 'Light', '中度': 'Medium', '重度': 'Strong',
      '润色模型': 'Polish model', '默认模型': 'Default model',
      '目标字数（0 = 跟随上限）': 'Target length (0 = follow max)',
      '额外要求': 'Extra instruction',
      '例如：每条不超过 30 字，突出结果': 'e.g. keep each item under 30 characters, lead with the outcome',
      '润色中…': 'Polishing…', '润色结果': 'Polished', '放弃': 'Discard',
      '请先生成报告': 'Generate a report first',
      '当前 profile 没有可用的模型服务': 'No model service is available in this profile',
      '润色失败，已保留原文': 'Polish failed; the original is kept',
      '保存本期报告': 'Save this report', '保存中…': 'Saving…', '报告已保存': 'Report saved',
      '查看报告': 'View report', '润色版': 'Polished', '原文': 'Original',
      '展开设置': 'Show settings', '收起设置': 'Hide settings',
      '报告已生成，但自动保存失败': 'Generated, but auto-save failed',
      '点「生成报告」开始。': 'Press "Generate" to start.',
      '已保存': 'Saved', '已在设置里选一种润色模式': 'Choose a polish mode in the settings',
      '含润色': 'with polish',
      '已保存的报告': 'Saved reports', '还没有保存过报告': 'No report saved yet',
      '打开这份报告': 'Open this report', '删除这份报告': 'Delete this report',
      '完成 {n}': 'Done {n}', '进行中 {n}': 'In progress {n}',
      '逾期 {n}': 'Overdue {n}', '补充 {n}': 'Extra {n}',
      '已恢复 {n} 条到期提醒': 'Restored {n} reminder(s)',
      '全部截止': 'Any due date', '按截止时间筛选': 'Filter by due date',
      '未设置截止': 'No due date', '占未完成': 'of open work',
      '这些待办没有到期提醒，补上截止时间后会自动创建自动化任务。':
        'These have no reminder; setting a due date creates the automation.',
      '未排期统计': 'Unscheduled summary',
      '该待办已配置到期提醒，执行前会自动同步。': 'This task has a reminder; it is synced before the run.',
      '该待办未设置截止时间，因此没有自动化提醒。': 'This task has no due date, so there is no reminder.',
      '派发中…': 'Dispatching…', '已派发': 'Dispatched',
      '待办事项': 'Todo items',
      '默认目录': 'default directory',
      '标题': 'Title', '状态': 'Status', '标签': 'Tags',
      // Dispatch and history notices that reached the panel without an entry.
      '任务已进入「进行中」。打开该会话即可查看执行进度；AI 完成后任务会自动转为「待验收」。':
        'The task is now in progress. Open the session to follow along; it moves to review when the agent finishes.',
      '运行中': 'Running',
      '先在设置里选一种润色模式': 'Choose a polish mode in the settings first',
      '执行摘要已更新': 'Run summary updated',
      '已逾期 · ': 'Overdue · ',
      '今日到期 · ': 'Due today · ',
      '{build} · 负责人 {n}': '{build} · {n} owner(s)',
    }

    /**
     * Chinese dictionary. Chinese is the source language, so each entry maps the
     * key to itself — but it must be registered explicitly: the locale service
     * always appends the `en` fallback to its chain, so a namespace without a
     * `zh` entry would resolve Chinese lookups to English.
     */
    const DICT_ZH = Object.fromEntries(Object.keys(DICT_EN).map(key => [key, key]))

    /**
     * Session navigation, bound when the Client exposes `uiWorkspace`. Declared as
     * an optional injection rather than a hard `inject` entry: a profile without
     * that service must keep the panel, only losing the jump.
     */
    let openSession = null

    /** Resolved translator; identity until a locale service is bound. */
    let translate = text => text

    /** Listeners that re-render on a locale change. */
    const localeListeners = new Set()

    /**
     * Close one popover when the user clicks outside it or presses Escape.
     * Every floating surface in this panel uses this hook so the interaction is
     * identical everywhere: a click on the page always dismisses, and a click
     * inside keeps it open.
     * @param open - whether the surface is currently shown.
     * @param ref - element wrapping the trigger and the floating content.
     * @param onClose - dismiss callback.
     */
    function useDismiss(open, ref, onClose) {
      useEffect(() => {
        if (!open) return undefined
        const onPointer = event => {
          const node = ref.current
          if (node === null || node === undefined) return
          if (typeof node.contains === 'function' && node.contains(event.target)) return
          onClose()
        }
        const onKey = event => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          onClose()
        }
        document.addEventListener('mousedown', onPointer, true)
        document.addEventListener('keydown', onKey, true)
        return () => {
          document.removeEventListener('mousedown', onPointer, true)
          document.removeEventListener('keydown', onKey, true)
        }
      }, [open, ref, onClose])
    }

    /**
     * Translate one source string, interpolating `{name}` placeholders.
     * @param text - Chinese source string, also the dictionary key.
     * @param params - placeholder values.
     * @returns the text in the active locale.
     */
    function T(text, params) {
      const template = translate(text)
      if (params === undefined) return template
      return String(template).replace(/\{(\w+)\}/g, (match, key) => (key in params ? String(params[key]) : match))
    }

    /** Re-render the panel when the active locale changes. */
    function useLocaleTick() {
      const [tick, setTick] = useState(0)
      useEffect(() => {
        const listener = () => setTick(value => value + 1)
        localeListeners.add(listener)
        return () => { localeListeners.delete(listener) }
      }, [])
      return tick
    }

    /**
     * Build tag of the client bundle. It is rendered in the panel so a stale
     * browser module is visible at a glance instead of being guessed at.
     */
    const BUILD = 'b80'
    const STATUS_TONE = {
      todo: 'idle',
      doing: 'warn',
      in_review: 'brand',
      done: 'success',
      closed: 'idle',
    }
    const PRIORITY_LABEL = { P0: 'P0', P1: 'P1', P2: 'P2', P3: 'P3' }

    /** POST one action to the plugin route and unwrap its envelope. */
    async function api(action, payload) {
      const response = await fetch('/dsh-todo-pro/api', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action, payload }),
      })
      const body = await response.json().catch(() => ({ ok: false, error: { message: 'invalid response' } }))
      if (!body.ok) throw new Error(body.error?.message ?? 'request failed')
      return body.value
    }

    const css = {
      root: {
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        color: 'var(--dsw-alias-label-primary)',
        fontSize: 13,
      },
      bar: { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
      input: {
        height: 30,
        padding: '0 10px',
        borderRadius: 8,
        border: '1px solid var(--dsw-alias-border-l1)',
        background: 'var(--dsw-alias-bg-layer-1)',
        color: 'var(--dsw-alias-label-primary)',
        fontSize: 13,
        outline: 'none',
        boxSizing: 'border-box',
      },
      primary: {
        height: 32,
        padding: '0 14px',
        borderRadius: 8,
        border: '1px solid transparent',
        background: 'var(--dsw-alias-brand-primary)',
        color: '#fff',
        fontSize: 13,
        fontWeight: 600,
        cursor: 'pointer',
      },
      // Secondary buttons carry no border anywhere: a border on every control is
      // what made the toolbar and dialogs look noisy. Weight and colour convey
      // hierarchy, and hover supplies the affordance.
      ghost: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        height: 28,
        padding: '0 10px',
        borderRadius: 7,
        border: '1px solid transparent',
        background: 'transparent',
        color: 'var(--dsw-alias-label-primary)',
        fontSize: 12,
        lineHeight: 1,
        cursor: 'pointer',
        whiteSpace: 'nowrap',
      },
      // The softer variant used inside toolbars and rows.
      ghostMuted: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        height: 28,
        padding: '0 9px',
        borderRadius: 7,
        border: '1px solid transparent',
        background: 'transparent',
        color: 'var(--dsw-alias-label-secondary)',
        fontSize: 12,
        lineHeight: 1,
        cursor: 'pointer',
        whiteSpace: 'nowrap',
      },
      stats: { display: 'flex', gap: 8, flexWrap: 'wrap' },
      stat: {
        flex: '1 1 92px',
        padding: '7px 11px',
        borderRadius: 10,
        border: '1px solid var(--dsw-alias-border-l1)',
        background: 'var(--dsw-alias-bg-layer-1)',
        textAlign: 'left',
        cursor: 'pointer',
        outline: 'none',
      },
      statActive: { background: 'var(--dsw-alias-bg-layer-2)' },
      statLabel: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', display: 'flex', alignItems: 'center', gap: 4 },
      statValue: { fontSize: 19, fontWeight: 700, marginTop: 2, color: 'var(--dsw-alias-label-primary)' },
      statDot: {
        width: 5,
        height: 5,
        borderRadius: 3,
        background: 'var(--dsw-alias-brand-primary)',
        display: 'inline-block',
      },
      rowOpen: { cursor: 'pointer' },
      row: {
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '5px 10px',
        borderRadius: 7,
        border: '1px solid var(--dsw-alias-border-l1)',
        background: 'var(--dsw-alias-bg-layer-1)',
        marginBottom: 3,
      },
      rowMain: { flex: 1, minWidth: 0 },
      rowTitle: { fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      rowMeta: { fontSize: 10.5, color: 'var(--dsw-alias-label-secondary)', marginTop: 1, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' },
      check: { width: 16, height: 16, borderRadius: 4, border: '1px solid var(--dsw-alias-border-l2)', cursor: 'pointer', flex: '0 0 auto' },
      chip: {
        display: 'inline-flex',
        alignItems: 'center',
        height: 18,
        padding: '0 7px',
        borderRadius: 9,
        fontSize: 10,
        border: '1px solid var(--dsw-alias-border-l1)',
        color: 'var(--dsw-alias-label-secondary)',
      },
      overlay: {
        position: 'fixed',
        inset: 0,
        background: 'rgba(15,23,42,0.32)',
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        paddingTop: '8vh',
        paddingBottom: '8vh',
        overflowY: 'auto',
        zIndex: 60,
      },
      dialog: {
        width: 'min(760px, 94vw)',
        // The dialog itself must not scroll or clip: an open date picker hangs
        // outside its box, and the overlay above owns scrolling for the dialog
        // as a whole. Clipping here is what once forced the popover inline.
        overflow: 'visible',
        borderRadius: 14,
        border: '1px solid var(--dsw-alias-border-l1)',
        background: 'var(--dsw-alias-bg-overlay)',
        boxShadow: '0 18px 48px rgba(15,23,42,0.22)',
        padding: 18,
      },
      form: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 },
      field: { display: 'flex', flexDirection: 'column', gap: 4 },
      label: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' },
      full: { gridColumn: '1 / -1' },
    }

    /** One labelled form field. */
    function Field(props) {
      return h('label', { style: { ...css.field, ...(props.full ? css.full : {}) } },
        h('span', { style: css.label }, props.label),
        props.children)
    }

    /**
     * One filter card. The card layout is the readable, compact-tile form the
     * panel shipped with; selection is marked by a dot and a tinted surface so
     * the border never changes colour and cannot read as a stuck focus ring.
     * @param props - label, count, accent colour, and the selection handler.
     * @returns the card button.
     */
    function Stat(props) {
      const interactive = typeof props.onSelect === 'function'
      const selected = props.active === true
      return h('button', {
        type: 'button',
        style: { ...css.stat, ...(selected ? css.statActive : {}) },
        'aria-pressed': interactive ? selected : undefined,
        disabled: !interactive,
        onClick: interactive ? () => props.onSelect(props.card) : undefined,
      },
        h('div', { style: css.statLabel },
          selected && h('span', { style: { ...css.statDot, ...(props.color === undefined ? {} : { background: props.color }) } }),
          // The accent colour is part of the card's identity: selecting a card
          // used to reset it to the default label colour, so the same tab
          // changed colour the moment it became active.
          h('span', { style: props.color === undefined ? undefined : { color: props.color } }, T(props.label))),
        h('div', { style: { ...css.statValue, ...(props.color === undefined ? {} : { color: props.color }) } }, props.value))
    }

    /** Convert an ISO instant into a `datetime-local` value in local time. */
    function toLocalInput(iso) {
      if (typeof iso !== 'string' || iso === '') return ''
      const date = new Date(iso)
      if (Number.isNaN(date.getTime())) return ''
      const pad = value => String(value).padStart(2, '0')
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
    }

    /** Convert a `datetime-local` value back into an ISO instant. */
    function fromLocalInput(value) {
      if (typeof value !== 'string' || value === '') return null
      const date = new Date(value)
      return Number.isNaN(date.getTime()) ? null : date.toISOString()
    }

    /** Zero-pad one date field. */
    function pad2(value) {
      return String(value).padStart(2, '0')
    }

    /** Split a `datetime-local` value into its calendar parts. */
    function localParts(value) {
      const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(value ?? ''))
      if (match === null) return null
      return {
        y: Number(match[1]),
        m: Number(match[2]),
        d: Number(match[3]),
        hh: Number(match[4]),
        mm: Number(match[5]),
      }
    }

    /** Join calendar parts back into a `datetime-local` value. */
    function localValue(parts) {
      return `${parts.y}-${pad2(parts.m)}-${pad2(parts.d)}T${pad2(parts.hh)}:${pad2(parts.mm)}`
    }

    /** Human-readable form of a picked value. */
    function localText(value) {
      const parts = localParts(value)
      if (parts === null) return ''
      return `${parts.y}-${pad2(parts.m)}-${pad2(parts.d)} ${pad2(parts.hh)}:${pad2(parts.mm)}`
    }

    /** Today's calendar parts, optionally shifted by whole days. */
    function todayParts(offsetDays = 0) {
      const date = new Date()
      date.setDate(date.getDate() + offsetDays)
      return { y: date.getFullYear(), m: date.getMonth() + 1, d: date.getDate(), hh: 9, mm: 0 }
    }

    /** Day count of one month. */
    function daysInMonth(year, month) {
      return new Date(year, month, 0).getDate()
    }

    /** Monday-first index of the first day of one month (0 = Monday). */
    function leadingBlanks(year, month) {
      return (new Date(year, month - 1, 1).getDay() + 6) % 7
    }

    /** Styles of the custom date-time picker and the status menu. */
    const ui = {
      pickerWrap: { position: 'relative', display: 'flex', flexDirection: 'column' },
      pickerButton: {
        ...css.input,
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        cursor: 'pointer',
        textAlign: 'left',
      },
      pickerPlaceholder: { color: 'var(--dsw-alias-label-secondary)' },
      popover: {
        position: 'absolute',
        top: 'calc(100% + 4px)',
        left: 0,
        zIndex: 95,
        width: 262,
        boxSizing: 'border-box',
        padding: 8,
        borderRadius: 10,
        border: '1px solid var(--dsw-alias-border-l1)',
        background: 'var(--dsw-alias-bg-overlay)',
        boxShadow: '0 16px 40px rgba(15,23,42,0.20)',
      },
      quickRow: { display: 'flex', FlexWrap: 'nowrap', gap: 4, marginBottom: 8, overflowX: 'auto' },
      stepLabel: {
        fontSize: 9.5,
        letterSpacing: '0.04em',
        color: 'var(--dsw-alias-label-secondary)',
        marginBottom: 3,
        textTransform: 'uppercase',
      },
      pickerBody: { display: 'flex', gap: 8, alignItems: 'flex-start' },
      calendarPane: { flex: '1 1 auto', minWidth: 0 },
      timePane: { flex: '0 0 76px', display: 'flex', gap: 3 },
      timeRow: { display: 'flex', gap: 6, marginTop: 2 },
      timeColumn: {
        flex: '1 1 0',
        display: 'flex',
        flexDirection: 'column',
        gap: 2,
        maxHeight: 148,
        overflowY: 'auto',
        paddingRight: 2,
        border: '1px solid var(--dsw-alias-border-l1)',
        borderRadius: 7,
        padding: 3,
        boxSizing: 'border-box',
      },
      timeCell: {
        flex: '0 0 auto',
        height: 22,
        borderRadius: 5,
        border: '1px solid transparent',
        background: 'transparent',
        color: 'var(--dsw-alias-label-primary)',
        fontSize: 11.5,
        lineHeight: 1,
        cursor: 'pointer',
        padding: 0,
      },
      timeCellOn: {
        background: 'var(--dsw-alias-brand-primary)',
        borderColor: 'var(--dsw-alias-brand-primary)',
        color: '#ffffff',
        fontWeight: 600,
      },
      quickItem: {
        flex: '0 0 auto',
        height: 21,
        padding: '0 7px',
        borderRadius: 10,
        border: '1px solid var(--dsw-alias-border-l1)',
        background: 'transparent',
        color: 'var(--dsw-alias-label-primary)',
        fontSize: 10.5,
        lineHeight: 1,
        cursor: 'pointer',
        whiteSpace: 'nowrap',
      },
      monthRow: {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 5,
      },
      navButton: {
        width: 21,
        height: 21,
        borderRadius: 6,
        border: '1px solid var(--dsw-alias-border-l1)',
        background: 'transparent',
        color: 'var(--dsw-alias-label-primary)',
        fontSize: 12,
        lineHeight: 1,
        cursor: 'pointer',
        padding: 0,
      },
      monthLabel: { fontSize: 12, fontWeight: 600 },
      weekRow: {
        display: 'grid',
        gridTemplateColumns: 'repeat(7, 1fr)',
        gap: 1,
        marginBottom: 2,
      },
      weekCell: {
        fontSize: 10,
        textAlign: 'center',
        color: 'var(--dsw-alias-label-secondary)',
        padding: '2px 0',
      },
      dayGrid: { display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 1 },
      dayCell: {
        height: 23,
        borderRadius: 5,
        border: '1px solid transparent',
        background: 'transparent',
        color: 'var(--dsw-alias-label-primary)',
        fontSize: 11.5,
        cursor: 'pointer',
        padding: 0,
      },
      dayToday: { borderColor: 'var(--dsw-alias-border-l2)' },
      daySelected: {
        background: 'var(--dsw-alias-brand-primary)',
        borderColor: 'var(--dsw-alias-brand-primary)',
        color: '#fff',
        fontWeight: 600,
      },
      pickerFooter: {
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        marginTop: 8,
        paddingTop: 8,
        borderTop: '1px solid var(--dsw-alias-border-l1)',
      },
      pickerFooterRow: { display: 'flex', justifyContent: 'flex-end', gap: 6 },
      menu: {
        position: 'absolute',
        top: 'calc(100% + 4px)',
        right: 0,
        zIndex: 90,
        minWidth: 132,
        padding: 4,
        borderRadius: 10,
        border: '1px solid var(--dsw-alias-border-l1)',
        background: 'var(--dsw-alias-bg-overlay)',
        boxShadow: '0 12px 30px rgba(15,23,42,0.18)',
      },
      menuItem: {
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        width: '100%',
        height: 26,
        padding: '0 8px',
        borderRadius: 6,
        border: 'none',
        background: 'transparent',
        color: 'var(--dsw-alias-label-primary)',
        fontSize: 12,
        cursor: 'pointer',
        textAlign: 'left',
      },
      statusChipButton: {
        ...css.chip,
        cursor: 'pointer',
        background: 'transparent',
        gap: 4,
      },
      // Row actions: one solid primary, quiet secondaries, and an overflow menu.
      actionPrimary: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        height: 28,
        padding: '0 11px',
        borderRadius: 7,
        border: '1px solid transparent',
        background: 'var(--dsw-alias-brand-primary)',
        color: '#ffffff',
        fontSize: 12,
        fontWeight: 600,
        lineHeight: 1,
        cursor: 'pointer',
        whiteSpace: 'nowrap',
      },
      actionAccept: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        height: 28,
        padding: '0 11px',
        borderRadius: 7,
        border: '1px solid transparent',
        background: 'var(--dsw-alias-state-success-primary)',
        color: '#ffffff',
        fontSize: 12,
        fontWeight: 600,
        lineHeight: 1,
        cursor: 'pointer',
        whiteSpace: 'nowrap',
      },
      actionSubtle: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        height: 28,
        padding: '0 10px',
        borderRadius: 7,
        border: '1px solid var(--dsw-alias-border-l1)',
        background: 'transparent',
        color: 'var(--dsw-alias-label-primary)',
        fontSize: 12,
        lineHeight: 1,
        cursor: 'pointer',
        whiteSpace: 'nowrap',
      },
      actionQuiet: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        height: 28,
        padding: '0 8px',
        borderRadius: 7,
        border: '1px solid transparent',
        background: 'transparent',
        color: 'var(--dsw-alias-label-secondary)',
        fontSize: 12,
        lineHeight: 1,
        cursor: 'pointer',
        whiteSpace: 'nowrap',
      },
    }

    /** Status ordering and labels used by both the menu and the transitions. */
    const STATUS_ORDER = ['todo', 'doing', 'in_review', 'done', 'closed']

    /**
     * Spell out the active view filter in words.
     * @param filter - current filter state.
     * @returns a short human description.
     */
    function filterLabel(filter) {
      const parts = []
      if (filter.due === 'overdue') parts.push(T('已逾期'))
      if (filter.due === 'unscheduled') parts.push(T('未排期'))
      else if (filter.due === 'today') parts.push(T('今日到期'))
      else if (filter.status === 'all') parts.push(T('全部'))
      else if (filter.status === 'open') parts.push(T('未完成'))
      else parts.push(STATUS_LABEL[filter.status] ?? filter.status)
      if (filter.projectId !== '') parts.push(T('指定项目'))
      if (filter.requesterId !== '') parts.push(T('指定需求人'))
      if (filter.assigneeId !== '') parts.push(T('指定负责人'))
      if (filter.priority !== '') parts.push(filter.priority)
      if (filter.type !== undefined && filter.type !== '') parts.push(T(TYPE_LABEL[filter.type] ?? filter.type))
      if (filter.q.trim() !== '') parts.push(T('搜索「{q}」', { q: filter.q.trim() }))
      return parts.join(' · ')
    }

    /** Accent colour of one status. */
    function statusColor(status) {
      if (status === 'doing') return 'var(--dsw-alias-state-warn-primary)'
      if (status === 'in_review') return 'var(--dsw-alias-brand-primary)'
      if (status === 'done') return 'var(--dsw-alias-state-success-primary)'
      if (status === 'closed') return 'var(--dsw-alias-label-secondary)'
      return 'var(--dsw-alias-label-secondary)'
    }

    /**
     * Self-drawn date and time picker. Native `datetime-local` cannot follow the
     * host theme and differs per browser, so the calendar grid and the time
     * columns are plain elements painted with theme tokens.
     * @param props - current local value, change handler, and placeholder.
     * @returns the picker field with its popover.
     */
    function DateTimePicker(props) {
      const [open, setOpen] = useState(false)
      const [draft, setDraft] = useState(() => localParts(props.value))
      const [view, setView] = useState(() => {
        const base = localParts(props.value) ?? todayParts()
        return { y: base.y, m: base.m }
      })
      const ref = useRef(null)
      useDismiss(open, ref, () => setOpen(false))

      const openPicker = () => {
        const next = localParts(props.value)
        const base = next ?? todayParts()
        setDraft(next)
        setView({ y: base.y, m: base.m })
        setOpen(true)
      }

      const commit = value => {
        props.onChange(value)
        setOpen(false)
      }

      const shiftMonth = delta => {
        const month = view.m - 1 + delta
        setView({ y: view.y + Math.floor(month / 12), m: ((month % 12) + 12) % 12 + 1 })
      }

      const pickDay = day => {
        const current = draft ?? { ...todayParts(), ...view, d: day, hh: 9, mm: 0 }
        setDraft({ ...current, y: view.y, m: view.m, d: day })
      }

      const pickTime = (hh, mm) => {
        const current = draft ?? { ...todayParts() }
        setDraft({ ...current, hh, mm })
      }

      const quick = offsetDays => {
        const parts = todayParts(offsetDays)
        setDraft(parts)
        setView({ y: parts.y, m: parts.m })
      }

      const quickNextMonday = () => {
        const parts = todayParts()
        const weekday = (new Date().getDay() + 6) % 7
        const delta = weekday === 0 ? 7 : 7 - weekday
        const next = todayParts(delta)
        setDraft(next)
        setView({ y: next.y, m: next.m })
      }

      const today = todayParts()
      const selectedDay = draft !== null && draft.y === view.y && draft.m === view.m ? draft.d : null
      const cells = []
      const blanks = leadingBlanks(view.y, view.m)
      for (let index = 0; index < blanks; index += 1) cells.push(h('span', { key: `blank-${index}` }))
      for (let day = 1; day <= daysInMonth(view.y, view.m); day += 1) {
        const isToday = view.y === today.y && view.m === today.m && day === today.d
        cells.push(h('button', {
          key: `day-${day}`,
          type: 'button',
          title: `${view.y}-${pad2(view.m)}-${pad2(day)}`,
          style: {
            ...ui.dayCell,
            ...(isToday ? ui.dayToday : {}),
            ...(selectedDay === day ? ui.daySelected : {}),
          },
          onClick: () => pickDay(day),
        }, String(day)))
      }

      const text = localText(props.value)

      return h('div', { ref, style: ui.pickerWrap },
        h('div', {
          style: ui.pickerButton,
          role: 'button',
          tabIndex: 0,
          onClick: open ? () => setOpen(false) : openPicker,
        },
          h('span', { style: text === '' ? ui.pickerPlaceholder : undefined }, text === '' ? (props.placeholder ?? T('选择时间')) : text),
          h('span', { style: { opacity: 0.55, fontSize: 11 } }, '▾')),
        open && h('div', { style: ui.popover },
          h('div', { style: ui.quickRow },
            h('button', { type: 'button', style: ui.quickItem, onClick: () => quick(0) }, T('今天 9:00')),
            h('button', { type: 'button', style: ui.quickItem, onClick: () => quick(1) }, T('明天 9:00')),
            h('button', { type: 'button', style: ui.quickItem, onClick: quickNextMonday }, T('下周一')),
            h('button', { type: 'button', style: ui.quickItem, onClick: () => commit('') }, T('清除'))),

          // Date on the left, time on the right: the calendar keeps its full
          // grid and the two time columns sit beside it instead of below, so the
          // popover stays short enough to fit inside the dialog.
          h('div', { style: ui.pickerBody },
            h('div', { style: ui.calendarPane },
              h('div', { style: ui.monthRow },
                h('button', { type: 'button', style: ui.navButton, onClick: () => shiftMonth(-1) }, '‹'),
                h('span', { style: ui.monthLabel }, T('{y} 年 {m} 月', { y: view.y, m: view.m })),
                h('button', { type: 'button', style: ui.navButton, onClick: () => shiftMonth(1) }, '›')),
              h('div', { style: ui.weekRow },
                ...[T('一'), T('二'), T('三'), T('四'), T('五'), T('六'), T('日')].map(label => h('span', { key: label, style: ui.weekCell }, label))),
              h('div', { style: ui.dayGrid }, ...cells)),
            h('div', { style: ui.timePane },
              h('div', { style: ui.timeColumn, title: T('时') },
                ...Array.from({ length: 24 }, (_, hour) => h('button', {
                  key: `h-${hour}`,
                  type: 'button',
                  style: { ...ui.timeCell, ...(draft !== null && draft.hh === hour ? ui.timeCellOn : {}) },
                  onClick: () => pickTime(hour, draft?.mm ?? 0),
                }, pad2(hour)))),
              h('div', { style: ui.timeColumn, title: T('分') },
                ...Array.from({ length: 12 }, (_, index) => index * 5).map(minute => h('button', {
                  key: `m-${minute}`,
                  type: 'button',
                  style: { ...ui.timeCell, ...(draft !== null && draft.mm === minute ? ui.timeCellOn : {}) },
                  onClick: () => pickTime(draft?.hh ?? 9, minute),
                }, pad2(minute)))))),

          // Step 3 — confirm.
          h('div', { style: ui.pickerFooter },
            h('div', {
              style: {
                fontSize: 11,
                textAlign: 'center',
                color: draft === null ? 'var(--dsw-alias-label-secondary)' : 'var(--dsw-alias-label-primary)',
              },
            }, draft === null ? T('未选择') : localText(localValue(draft))),
            h('div', { style: ui.pickerFooterRow },
              h('button', { type: 'button', style: ui.quickItem, onClick: () => setOpen(false) }, T('取消')),
              h('button', {
                type: 'button',
                style: { ...css.primary, height: 24, padding: '0 14px', fontSize: 11.5 },
                onClick: () => commit(draft === null ? '' : localValue(draft)),
              }, T('确定'))))))
    }

    /**
     * Clickable status chip. The row cannot express the whole lifecycle through
     * one checkbox, so every status stays one click away and states the
     * transition it performs.
     * @param props - current status and the change handler.
     * @returns the chip with its menu.
     */
    /**
     * The display name of an owner or requester. The self entry stores a
     * locale-neutral key, so it renders as 「我」 in Chinese and "Me" in English.
     * @param entity - one owner or requester record.
     * @returns the name to show.
     */
    function entityName(entity) {
      if (entity === undefined || entity === null) return ''
      if (entity.name === SELF_OWNER_KEY) return T('我')
      return entity.name
    }

    /**
     * Whether a todo carries a due date.
     * @param todo - one todo record.
     * @returns true when `endAt` names an instant.
     */
    function hasDueDate(todo) {
      return typeof todo?.endAt === 'string' && todo.endAt !== ''
    }

    /**
     * Size a textarea to its content, so a long prompt is fully readable
     * instead of scrolling inside a fixed box.
     * @param node - the textarea element.
     */
    function growPrompt(node) {
      if (node === null || node === undefined) return
      node.style.height = 'auto'
      node.style.height = `${node.scrollHeight}px`
    }


    function StatusChip(props) {
      const [open, setOpen] = useState(false)
      const ref = useRef(null)
      useDismiss(open, ref, () => setOpen(false))
      return h('span', { ref, style: { position: 'relative', display: 'inline-flex' } },
        h('button', {
          type: 'button',
          style: { ...ui.statusChipButton, color: statusColor(props.status) },
          title: T('改变状态'),
          onClick: () => setOpen(!open),
        }, T(STATUS_LABEL[props.status] ?? props.status), h('span', { style: { opacity: 0.6 } }, '▾')),
        open && h('div', { style: ui.menu },
          ...STATUS_ORDER.map(status => h('button', {
            key: status,
            type: 'button',
            style: { ...ui.menuItem, color: statusColor(status) },
            onClick: () => {
              setOpen(false)
              if (status !== props.status) props.onChange(status)
            },
          }, T(STATUS_LABEL[status] ?? status)))))
    }

    /** Render one entity activity chip. */
    function Chip(props) {
      return h('span', { style: { ...css.chip, ...(props.style ?? {}) } }, props.children)
    }

    /** One modal shell with a title row and a confirm/cancel footer. */
    function Modal(props) {
      // Escape closes and Enter confirms, while focus moves into the dialog once so
      // the keys reach it without a click.
      const dialogRef = useRef(null)
      // Latest props without re-subscribing: a dependency on `props` would tear
      // down and rebuild the listener on every keystroke.
      const latest = useRef(props)
      latest.current = props

      // Mount only. Re-running this on every render steals focus back to the
      // dialog, so a text field accepts exactly one character before losing it.
      useEffect(() => {
        const node = dialogRef.current
        if (node !== null && typeof node.focus === 'function') node.focus()
      }, [])

      useEffect(() => {
        const onKeyDown = event => {
          const current = latest.current
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            current.onClose()
            return
          }
          if (event.key !== 'Enter') return
          if (current.busy === true) return
          // A dialog with a custom footer has no single primary action to run.
          if (current.footer !== undefined) return
          const tag = event.target?.tagName
          if (tag === 'TEXTAREA') return
          if (tag === 'BUTTON' || tag === 'A') return
          if (event.target?.isContentEditable === true) return
          event.preventDefault()
          current.onConfirm()
        }
        document.addEventListener('keydown', onKeyDown, true)
        return () => { document.removeEventListener('keydown', onKeyDown, true) }
      }, [])
      return h('div', {
        style: css.overlay,
        onMouseDown: event => { if (event.target === event.currentTarget) props.onClose() },
      },
        h('div', {
          ref: dialogRef,
          tabIndex: -1,
          role: 'dialog',
          'aria-modal': true,
          'aria-label': props.title,
          style: { ...css.dialog, outline: 'none' },
        },
          props.titleNode !== undefined
            ? props.titleNode
            : h('div', { style: { fontSize: 15, fontWeight: 600, marginBottom: 12 } }, props.title),
          props.body,
          props.footer !== undefined
            ? props.footer
            : h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 } },
              h('button', { style: css.ghost, className: 'dsh-todo-quiet', onClick: props.onClose }, props.cancelText ?? T('取消')),
              h('button', {
                style: css.primary,
                disabled: props.busy === true,
                onClick: props.onConfirm,
              }, props.confirmText ?? T('确定')))))
    }

    /** The post-dispatch confirmation body. */
    function DispatchedBody(props) {
      return h('div', { style: { fontSize: 12, lineHeight: 1.9, color: 'var(--dsw-alias-label-secondary)' } },
        h('div', null, T('工作区：{name}', { name: props.result.workspace })),
        h('div', { style: { wordBreak: 'break-all' } }, T('会话：{id}', { id: props.result.sessionId })),
        h('div', { style: { marginTop: 8 } },
          T('任务已进入「进行中」。打开该会话即可查看执行进度；AI 完成后任务会自动转为「待验收」。')),
        h('button', {
          type: 'button',
          className: 'dsh-todo-solid',
          style: { ...css.primary, height: 28, marginTop: 10, padding: '0 14px' },
          onClick: () => props.onOpen(),
        }, T('打开会话')))
    }

    /** The dispatch preparation body: resolved target, mode, files, and prompt. */
    function DispatchForm(props) {
      const { state, setState } = props
      const promptRef = useRef(null)
      const suggestion = state.suggestion
      // The prompt arrives after the panel opens, so the box is sized once the
      // text is in place.
      useEffect(() => { growPrompt(promptRef.current) }, [state.prompt])
      // The prompt is rebuilt for the chosen action, so the box is briefly empty.
      const promptPending = state.promptLoading === true
      if (suggestion === null) {
        return h('div', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } },
          state.loading ? T('正在分析工作区 / 会话 / 文件…') : T('准备中…'))
      }
      const confidenceLabel = suggestion.confidence === 'high'
        ? T('高置信')
        : suggestion.confidence === 'medium' ? T('推荐') : T('待确认')
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
        h('div', null,
          h('div', { style: css.label }, T('工作区')),
          h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', marginTop: 4, flexWrap: 'wrap' } },
            h('select', {
              style: { ...css.input, flex: '1 1 180px', minWidth: 0 },
              value: state.workspaceId ?? '',
              onChange: event => setState({ ...state, workspaceId: event.target.value === '' ? null : event.target.value }),
            },
              h('option', { value: '' }, T('默认目录（不指定工作区）')),
              ...(suggestion.workspaces ?? []).map(item => h('option', {
                key: item.id,
                value: item.id,
              }, item.title))),
            h(Chip, {
              style: {
                color: suggestion.confidence === 'high'
                  ? 'var(--dsw-alias-state-success-primary)'
                  : 'var(--dsw-alias-label-secondary)',
              },
            }, confidenceLabel)),
          suggestion.reasons.length > 0 && h('div', {
            style: { fontSize: 10, color: 'var(--dsw-alias-label-secondary)', marginTop: 3 },
          }, T('依据：{reasons}', { reasons: suggestion.reasons.join(' · ') }))),

        h('div', null,
          h('div', { style: css.label }, T('执行会话')),
          h(Segmented, null,
            h(ModeButton, {
              active: state.mode === 'new',
              label: T('新建会话'),
              disabled: false,
              onClick: () => setState({ ...state, mode: 'new' }),
            }),
            h(ModeButton, {
              active: state.mode === 'session',
              label: T('复用已有会话'),
              disabled: (suggestion.sessions ?? []).length === 0,
              onClick: () => setState({
                ...state,
                mode: 'session',
                sessionId: state.sessionId ?? suggestion.preferredSessionId ?? suggestion.sessions?.[0]?.sessionId ?? null,
              }),
            })),
          state.mode === 'session' && h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 } },
            h('div', { style: { display: 'flex', gap: 8, alignItems: 'center' } },
              h('input', {
                style: { ...css.input, flex: 1, minWidth: 0 },
                placeholder: T('搜索会话标题 / 目录 / id'),
                value: state.sessionQuery ?? '',
                onChange: event => setState({ ...state, sessionQuery: event.target.value }),
              }),
              h('label', {
                style: { display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'var(--dsw-alias-label-secondary)', whiteSpace: 'nowrap', cursor: 'pointer' },
                title: T('包含已归档会话'),
              },
                h('input', {
                  type: 'checkbox',
                  checked: state.includeArchived === true,
                  onChange: event => props.onToggleArchived(event.target.checked),
                }),
                T('含归档'))),
            h('div', {
              style: {
                display: 'flex',
                flexDirection: 'column',
                gap: 2,
                maxHeight: 172,
                overflowY: 'auto',
                padding: 4,
                borderRadius: 8,
                border: '1px solid var(--dsw-alias-border-l1)',
                background: 'var(--dsw-alias-bg-layer-1)',
              },
            },
              state.sessionsLoading === true && h('div', {
                style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', padding: 4 },
              }, T('加载中…')),
              state.sessionsLoading !== true && matchingSessions(state, suggestion).length === 0 && h('div', {
                style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', padding: 4 },
              }, T('没有匹配的会话')),
              ...matchingSessions(state, suggestion).map(item => {
                const picked = (state.sessionId ?? suggestion.preferredSessionId) === item.sessionId
                return h('button', {
                  key: item.sessionId,
                  type: 'button',
                  className: 'dsh-todo-quiet',
                  'aria-pressed': picked,
                  onClick: () => setState({ ...state, sessionId: item.sessionId }),
                  style: {
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    width: '100%',
                    padding: '5px 7px',
                    borderRadius: 6,
                    border: 'none',
                    background: picked ? 'var(--dsw-alias-bg-base)' : 'transparent',
                    color: 'var(--dsw-alias-label-primary)',
                    fontSize: 11.5,
                    textAlign: 'left',
                    cursor: 'pointer',
                    outline: 'none',
                  },
                },
                  h('span', {
                    style: {
                      width: 6,
                      height: 6,
                      borderRadius: 3,
                      flex: '0 0 auto',
                      background: picked ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-border-l2)',
                    },
                  }),
                  h('span', {
                    style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                    title: sessionOptionText(item),
                  }, sessionOptionText(item)),
                  item.running === true && h(Chip, { style: { flex: '0 0 auto', color: 'var(--dsw-alias-state-success-primary)' } }, T('运行中')),
                  item.archived === true && h(Chip, { style: { flex: '0 0 auto' } }, T('已归档')))
              })))),


        h('div', null,
          h('div', { style: css.label }, T('提示词（可编辑）')),
          promptPending && h('div', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } }, T('加载中…')),
          h('textarea', {
            ref: promptRef,
            style: {
              ...css.input,
              width: '100%',
              minHeight: 96,
              padding: 8,
              marginTop: 4,
              resize: 'vertical',
              overflow: 'hidden',
              fontFamily: 'inherit',
              lineHeight: 1.6,
            },
            value: state.prompt,
            disabled: state.promptLoading === true,
            onChange: event => {
              setState({ ...state, prompt: event.target.value })
              // The box follows its content, so a long prompt stays readable.
              growPrompt(promptRef.current)
            },
          })),
        h('div', {
          style: {
            fontSize: 11,
            color: 'var(--dsw-alias-label-secondary)',
            lineHeight: 1.8,
            padding: '8px 10px',
            borderRadius: 8,
            background: 'var(--dsw-alias-bg-layer-2)',
          },
        },
          // The task's own automation is worth stating before it is run: a task
          // without a due date never got one.
          h('div', null, hasDueDate(state.todo)
            ? T('该待办已配置到期提醒，执行前会自动同步。')
            : T('该待办未设置截止时间，因此没有自动化提醒。'))))
    }

    /** One selectable mode button of the dispatch form. */
    /** The track that groups ModeButtons into one segmented control. */
    function Segmented(props) {
      // A quiet track: no border, a soft fill, and the choice is carried by the
      // selected pill rather than by a box around every option.
      return h('div', {
        className: 'dsh-todo-segmented',
        style: {
          display: 'inline-flex',
          alignItems: 'center',
          gap: 2,
          padding: 2,
          borderRadius: 9,
          background: 'var(--dsw-alias-bg-layer-2)',
          width: '100%',
        },
      }, props.children)
    }

    function ModeButton(props) {
      // The selected option gets a raised pill and the brand colour; the others
      // stay flat and quiet, so the eye lands on the current choice.
      const active = props.active === true
      return h('button', {
        type: 'button',
        className: `dsh-todo-segment dsh-todo-mode${active ? ' is-active' : ''}`,
        'aria-pressed': active,
        style: {
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          flex: 1,
          minWidth: 0,
          height: 26,
          padding: '0 10px',
          border: 'none',
          borderRadius: 7,
          background: active ? 'var(--dsw-alias-bg-base)' : 'transparent',
          color: active
            ? 'var(--dsw-alias-label-primary)'
            : 'var(--dsw-alias-label-secondary)',
          fontSize: 12,
          fontWeight: active ? 600 : 400,
          lineHeight: 1,
          cursor: props.disabled === true ? 'not-allowed' : 'pointer',
          opacity: props.disabled === true ? 0.45 : 1,
          boxShadow: active ? '0 1px 2px rgba(0, 0, 0, 0.06)' : 'none',
          transition: 'background 120ms ease, color 120ms ease',
          outline: 'none',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        },
        onClick: props.onClick,
        disabled: props.disabled === true,
        title: props.title,
      }, props.label)
    }


    /** Small stroked play glyph for the dispatch action. */
    function IconPlay() {
      return h('svg', { viewBox: '0 0 14 14', width: 12, height: 12, 'aria-hidden': true, style: { display: 'block' } },
        h('path', { d: 'M3.6 2.3 L11.2 7 L3.6 11.7 Z', fill: 'currentColor' }))
    }

    function IconPencil() {
      return h('svg', { viewBox: '0 0 14 14', width: 12, height: 12, 'aria-hidden': true, fill: 'none', style: { display: 'block' } },
        h('path', {
          d: 'M9.1 2.3 L11.7 4.9 L5.2 11.4 L2.2 11.8 L2.6 8.8 Z',
          stroke: 'currentColor',
          strokeWidth: 1.4,
          strokeLinejoin: 'round',
        }))
    }


    /** Two overlapping sheets for the copy action. */
    /** Small stroked check glyph for acceptance. */
    function IconCheck() {
      return h('svg', { viewBox: '0 0 14 14', width: 12, height: 12, 'aria-hidden': true, fill: 'none', style: { display: 'block' } },
        h('path', {
          d: 'M2.6 7.4 L5.6 10.4 L11.4 4.2',
          stroke: 'currentColor',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }))
    }

    function IconCopy() {
      return h('svg', { viewBox: '0 0 14 14', width: 12, height: 12, 'aria-hidden': true, fill: 'none', style: { display: 'block' } },
        h('rect', { x: 4.6, y: 4.6, width: 7.4, height: 7.4, rx: 1.6, stroke: 'currentColor', strokeWidth: 1.3 }),
        h('path', {
          d: 'M9.4 3.4 V3 A1.6 1.6 0 0 0 7.8 1.4 H3 A1.6 1.6 0 0 0 1.4 3 V7.8 A1.6 1.6 0 0 0 3 9.4 H3.4',
          stroke: 'currentColor',
          strokeWidth: 1.3,
          strokeLinecap: 'round',
        }))
    }

    /** Clock glyph for the history entry. */
    function IconClock() {
      return h('svg', { viewBox: '0 0 14 14', width: 12, height: 12, 'aria-hidden': true, fill: 'none', style: { display: 'block' } },
        h('circle', { cx: 7, cy: 7, r: 5.1, stroke: 'currentColor', strokeWidth: 1.4 }),
        h('path', { d: 'M7 4.1 V7.2 L9.2 8.5', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }))
    }

    /** Bin glyph for the delete entry. */
    /** Small undo arrow for sending work back. */
    function IconUndo() {
      return h('svg', { viewBox: '0 0 14 14', width: 12, height: 12, 'aria-hidden': true, fill: 'none', style: { display: 'block' } },
        h('path', {
          d: 'M5.2 3.4 L2.4 6.2 L5.2 9',
          stroke: 'currentColor',
          strokeWidth: 1.5,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
        h('path', {
          d: 'M2.6 6.2 H8.2 A3.2 3.2 0 0 1 8.2 12.6 H6.4',
          stroke: 'currentColor',
          strokeWidth: 1.5,
          strokeLinecap: 'round',
        }))
    }

    function IconTrash() {
      return h('svg', { viewBox: '0 0 14 14', width: 12, height: 12, 'aria-hidden': true, fill: 'none', style: { display: 'block' } },
        h('path', { d: 'M2.6 4.2 H11.4', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }),
        h('path', { d: 'M5.4 4.2 V2.8 H8.6 V4.2', stroke: 'currentColor', strokeWidth: 1.4, strokeLinejoin: 'round' }),
        h('path', { d: 'M3.8 4.2 L4.4 11.4 H9.6 L10.2 4.2', stroke: 'currentColor', strokeWidth: 1.4, strokeLinejoin: 'round' }))
    }

    /**
     * Row actions. Every operation stays one click away — edit and history are
     * high-frequency — so nothing hides behind a menu. Hierarchy comes from
     * weight instead of layout: one solid primary action, one outlined partner,
     * and borderless quiet buttons that only gain a surface on hover.
     * @param props - the todo and the handlers it can reach.
     * @returns the action cluster.
     */
    function RowActions(props) {
      const { todo, onDispatch, onAccept, onReject, onEdit, onHistory, onRemove, onDuplicate } = props
      const reviewing = todo.status === 'in_review'
      return h('div', { style: { display: 'flex', alignItems: 'center', gap: 4, flex: '0 0 auto' } },
        reviewing
          ? h('button', {
              className: 'dsh-todo-solid',
              style: ui.actionAccept,
              title: T('验收通过，任务完成'),
              onClick: () => onAccept(todo),
            }, h(IconCheck), T('通过'))
          : h('button', {
              className: 'dsh-todo-solid',
              style: ui.actionPrimary,
              title: T('派发给 AI 执行'),
              onClick: () => onDispatch(todo),
            }, h(IconPlay), todo.status === 'doing' ? T('继续') : T('开始')),
        reviewing && h('button', {
          style: ui.actionSubtle,
          title: T('退回继续处理'),
          onClick: () => onReject(todo),
        }, h(IconUndo), T('退回')),
        h('button', {
          className: 'dsh-todo-quiet',
          style: ui.actionQuiet,
          title: T('编辑该待办事项'),
          onClick: () => onEdit(todo),
        }, h(IconPencil), T('编辑')),
        h('button', {
          className: 'dsh-todo-quiet',
          style: ui.actionQuiet,
          title: T('复制为一条新待办'),
          onClick: () => { void onDuplicate(todo) },
        }, h(IconCopy), T('复制')),
        h('button', {
          className: 'dsh-todo-quiet',
          style: ui.actionQuiet,
          title: T('查看变更历史'),
          onClick: () => { void onHistory(todo) },
        }, h(IconClock), T('历史')),
        h('button', {
          className: 'dsh-todo-quiet dsh-todo-quiet-danger',
          style: ui.actionQuiet,
          title: T('删除（可在回收站恢复）'),
          onClick: () => { void onRemove(todo) },
        }, h(IconTrash), T('删除')))
    }

    /** One labelled value in the detail panel's metadata grid. */
    function DetailField(props) {
      if (props.value === null || props.value === undefined || props.value === '') return null
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 } },
        h('span', { style: { fontSize: 10.5, color: 'var(--dsw-alias-label-secondary)' } }, props.label),
        h('span', {
          style: {
            fontSize: 12.5,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            color: props.tone ?? 'var(--dsw-alias-label-primary)',
          },
          title: typeof props.value === 'string' ? props.value : undefined,
        }, props.children ?? props.value))
    }

    /** One titled section of the detail panel. */
    function DetailSection(props) {
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
        h('div', {
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 10.5,
            fontWeight: 600,
            letterSpacing: '0.04em',
            color: 'var(--dsw-alias-label-secondary)',
            textTransform: 'uppercase',
          },
        }, props.title),
        props.children)
    }

    /**
     * The full record of one todo, read-only.
     *
     * The list shows a compressed row; this is where the whole requirement lives —
     * dates, people, notes, subtasks, dispatch history — plus the entry points for
     * every other action, so nothing needs a second lookup.
     */
    function DetailBody(props) {
      const { todo, project, requester, assignee, children, dispatches, onOpenSummary, onEdit, onHistory, onToggleChild } = props
      const day = typeof todo.endAt === 'string' ? todo.endAt.slice(0, 10) : ''
      const start = typeof todo.startAt === 'string' ? todo.startAt.slice(0, 10) : ''
      const overdue = day !== '' && day < ymd(new Date()) && todo.status !== 'done' && todo.status !== 'closed'
      const hasSummary = (todo.summary ?? '') !== ''
      const doneChildren = children.filter(item => item.done).length
      const recurrence = todo.recurrence
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 14, maxHeight: '64vh', overflowY: 'auto', paddingRight: 2 } },
        // Hero: the title carries the most weight, the state sits beside it.
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 7 } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h(StatusChip, { status: todo.status, onChange: props.onStatus }),
            h(Chip, {
              style: {
                color: todo.priority === 'P0' ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-label-secondary)',
                fontWeight: 600,
              },
            }, todo.priority),
            h(Chip, null, T(TYPE_LABEL[todo.type ?? 'task'] ?? todo.type)),
            day === '' && h(Chip, { style: { color: 'var(--dsw-alias-label-secondary)' } }, T('未排期')),
            overdue && h(Chip, { style: { color: 'var(--dsw-alias-state-error-primary)' } }, T('已逾期'))),
          h('div', {
            style: {
              fontSize: 16,
              fontWeight: 600,
              lineHeight: 1.45,
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            },
          }, todo.title)),

        h('div', {
          style: {
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
            gap: 12,
            padding: '12px 14px',
            borderRadius: 10,
            background: 'var(--dsw-alias-bg-layer-2)',
          },
        },
          h(DetailField, { label: T('所属项目'), value: project?.name ?? T('无项目') }),
          h(DetailField, { label: T('需求人'), value: requester === undefined ? '' : entityName(requester) }),
          h(DetailField, { label: T('负责人'), value: assignee === undefined ? T('未指派') : entityName(assignee) }),
          h(DetailField, { label: T('开始时间'), value: start }),
          h(DetailField, {
            label: T('截止时间'),
            value: day,
            tone: overdue ? 'var(--dsw-alias-state-error-primary)' : undefined,
          }),
          h(DetailField, { label: T('预估工时'), value: todo.estimateMinutes === null || todo.estimateMinutes === undefined ? '' : T('{n} 分钟', { n: todo.estimateMinutes }) }),
          recurrence !== null && recurrence !== undefined && h(DetailField, {
            label: T('循环'),
            value: `${T(FREQ_LABEL[recurrence.freq] ?? recurrence.freq)} / ${recurrence.interval}`,
          }),
          h(DetailField, {
            label: T('创建时间'),
            value: typeof todo.createdAt === 'string' ? todo.createdAt.slice(0, 16).replace('T', ' ') : '',
          })),

        // The summary gets its own card, and its own dialog: it is the AI's output,
        // read on its own rather than skimmed next to the request.
        hasSummary && h(DetailSection, { title: T('执行摘要') },
          h('button', {
            type: 'button',
            className: 'dsh-todo-summary-card',
            style: {
              display: 'block',
              width: '100%',
              textAlign: 'left',
              padding: '11px 13px',
              borderRadius: 10,
              border: '1px solid var(--dsw-alias-border-l1)',
              borderLeft: '3px solid var(--dsw-alias-state-success-primary)',
              background: 'var(--dsw-alias-bg-layer-1)',
              color: 'var(--dsw-alias-label-primary)',
              fontSize: 12.5,
              lineHeight: 1.65,
              cursor: 'pointer',
              wordBreak: 'break-word',
            },
            title: T('打开完整摘要'),
            onClick: () => onOpenSummary(todo),
          },
            // A fixed height gives the gist and keeps the dialog from growing with
            // the summary; the whole document is one click away.
            h('div', {
              style: {
                maxHeight: 116,
                overflow: 'hidden',
                maskImage: 'linear-gradient(to bottom, #000 72%, transparent 100%)',
                WebkitMaskImage: 'linear-gradient(to bottom, #000 72%, transparent 100%)',
              },
            }, h(RichText, { text: todo.summary, keyPrefix: 'card' })),
            h('span', {
              style: {
                display: 'block',
                marginTop: 8,
                fontSize: 11,
                color: 'var(--dsw-alias-brand-primary)',
                fontWeight: 600,
              },
            }, T('查看完整摘要 ›')))),

        (todo.notes ?? '') !== '' && h(DetailSection, { title: T('备注') },
          h('div', {
            style: {
              padding: '10px 12px',
              borderRadius: 9,
              background: 'var(--dsw-alias-bg-layer-2)',
              fontSize: 12.5,
              lineHeight: 1.7,
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            },
          }, todo.notes)),

        children.length > 0 && h(DetailSection, {
          title: T('子任务 {done}/{total}', { done: doneChildren, total: children.length }),
        },
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: 2 } },
            ...children.map(child => h('label', {
              key: child.id,
              style: { display: 'flex', alignItems: 'center', gap: 8, padding: '3px 2px', fontSize: 12.5, cursor: 'pointer' },
            },
              h('input', {
                type: 'checkbox',
                checked: child.done === true,
                style: { margin: 0, cursor: 'pointer' },
                onChange: () => onToggleChild(child),
              }),
              h('span', {
                style: child.done ? { textDecoration: 'line-through', opacity: 0.6 } : {},
              }, child.title))))),

        (todo.fileRefs ?? []).length > 0 && h(DetailSection, { title: T('关联文件') },
          h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 5 } },
            ...todo.fileRefs.map(file => h(Chip, { key: file, style: { fontFamily: 'ui-monospace, monospace' } }, file)))),

        (todo.tags ?? []).length > 0 && h(DetailSection, { title: T('标签') },
          h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 5 } },
            ...todo.tags.map(tag => h(Chip, { key: tag }, `#${tag}`)))),

        dispatches.length > 0 && h(DetailSection, { title: T('派发记录') },
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
            ...dispatches.slice(-3).reverse().map(entry => h('div', {
              key: entry.id,
              style: {
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '6px 10px',
                borderRadius: 8,
                background: 'var(--dsw-alias-bg-layer-2)',
                fontSize: 11.5,
                color: 'var(--dsw-alias-label-secondary)',
              },
            },
              h(IconPlay),
              h('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
                String(entry.sessionId)),
              h('span', null, typeof entry.at === 'string' ? entry.at.slice(5, 16).replace('T', ' ') : ''))))))
    }

    /** The detail dialog: the full record plus every action on it. */
    function DetailModal(props) {
      const todo = props.todo
      return h(Modal, {
        title: T('待办详情'),
        onClose: props.onClose,
        onConfirm: props.onClose,
        titleNode: h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 } },
          h('span', { style: { fontSize: 13, fontWeight: 600, flex: 1 } }, T('待办详情')),
          h('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } }, todo.id.slice(0, 8))),
        body: h(DetailBody, {
          todo,
          project: props.project,
          requester: props.requester,
          assignee: props.assignee,
          children: props.children,
          dispatches: todo.dispatches ?? [],
          onStatus: props.onStatus,
          onOpenSummary: props.onOpenSummary,
          onToggleChild: props.onToggleChild,
          onEdit: props.onEdit,
          onHistory: props.onHistory,
        }),
        footer: h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginTop: 16, flexWrap: 'wrap' } },
          h('button', {
            className: 'dsh-todo-solid',
            style: ui.actionPrimary,
            onClick: () => props.onDispatch(todo),
          }, h(IconPlay), todo.status === 'doing' ? T('继续') : T('开始执行')),
          h('button', {
            className: 'dsh-todo-quiet',
            style: ui.actionQuiet,
            onClick: () => props.onEdit(todo),
          }, h(IconPencil), T('编辑')),
          h('button', {
            className: 'dsh-todo-quiet',
            style: ui.actionQuiet,
            onClick: () => props.onHistory(todo),
          }, h(IconClock), T('历史')),
          h('span', { style: { flex: 1 } }),
          h('button', {
            style: { ...css.ghost, height: 30 },
            className: 'dsh-todo-quiet',
            onClick: props.onClose,
          }, T('关闭'))),
      })
    }

    /** The summary dialog: the AI's output, read on its own. */
    function SummaryModal(props) {
      return h(Modal, {
        title: T('执行摘要'),
        onClose: props.onClose,
        onConfirm: props.onClose,
        titleNode: h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 } },
          h('span', { style: { fontSize: 13, fontWeight: 600, flex: 1 } }, T('执行摘要')),
          h('span', {
            style: {
              fontSize: 11,
              color: 'var(--dsw-alias-label-secondary)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              maxWidth: 340,
            },
          }, props.title)),
        body: h(SummaryBody, { summary: props.summary }),
        footer: h('div', { style: { display: 'flex', justifyContent: 'flex-end', marginTop: 16 } },
          h('button', {
            style: { ...css.ghost, height: 30 },
            className: 'dsh-todo-quiet',
            onClick: props.onClose,
          }, T('关闭'))),
      })
    }

    /** The whole execution summary, rendered from its Markdown. */
    function SummaryBody(props) {
      return h('div', {
        style: {
          maxHeight: '58vh',
          overflowY: 'auto',
          padding: '13px 15px',
          borderRadius: 10,
          borderLeft: '3px solid var(--dsw-alias-state-success-primary)',
          background: 'var(--dsw-alias-bg-layer-2)',
          fontSize: 13,
          wordBreak: 'break-word',
        },
      }, h(RichText, { text: props.summary, keyPrefix: 'sum' }))
    }

    /**
     * Component-local stylesheet: hover feedback needs `:hover`, which inline
     * styles cannot express. Rendering it as an element means unmounting the
     * panel removes the rules with it.
     * @returns the style element.
     */
    function RowActionStyles() {
      return h('style', null, [
        '.dsh-todo-quiet:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }',
        '.dsh-todo-quiet-danger:hover { color: var(--dsw-alias-state-error-primary); }',
        '.dsh-todo-quiet:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }',
        '.dsh-todo-segment:not(:disabled):hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1); }',
        '.dsh-todo-segment.is-active:not(:disabled):hover { background: var(--dsw-alias-bg-base); }',
        '.dsh-todo-segment:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }',
        '.dsh-todo-solid:hover { filter: brightness(1.07); }',
        '.dsh-todo-solid:active { filter: brightness(0.96); }',
      ].join('\n'))
    }

    // ---- Rich text -------------------------------------------------------
    //
    // The execution summary is written by an agent, so it arrives as Markdown:
    // headings, lists, fenced code, inline emphasis. Showing it as preformatted
    // text preserved the newlines but threw away the structure, which is why a
    // long summary read as a wall of line breaks. This renders it, without
    // adding a dependency and without ever building HTML from the text.

    /** Inline-code look, shared by every rich block. */
    const RICH = {
      code: {
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: '0.92em',
        padding: '1px 5px',
        borderRadius: 5,
        background: 'var(--dsw-alias-bg-layer-2)',
      },
      block: {
        padding: '9px 12px',
        borderRadius: 8,
        background: 'var(--dsw-alias-bg-layer-2)',
        overflowX: 'auto',
        margin: 0,
      },
    }

    /**
     * Render inline Markdown as nodes.
     *
     * Handles code spans, bold, italic, strikethrough and links. Anything else is
     * text, so a summary can never inject markup: no HTML is ever parsed.
     * @param text - one line of Markdown.
     * @param keyPrefix - stable key prefix for the produced nodes.
     * @returns the inline nodes.
     */
    function richInline(text, keyPrefix = 'i') {
      const out = []
      let buffer = ''
      let index = 0
      let n = 0
      const flush = () => {
        if (buffer !== '') { out.push(buffer); buffer = '' }
      }
      const push = node => { flush(); n += 1; out.push(node) }
      while (index < text.length) {
        const char = text[index]
        // Code span: the backtick content is literal.
        if (char === '`') {
          const end = text.indexOf('`', index + 1)
          if (end > index) {
            push(h('code', { key: `${keyPrefix}c${n}`, style: RICH.code }, text.slice(index + 1, end)))
            index = end + 1
            continue
          }
        }
        // Bold, then italic; a double marker must be tested first.
        if (char === '*' || char === '_') {
          const doubled = text.startsWith(char + char, index)
          // An underscore inside a word is part of the word, not emphasis.
          const wordy = char === '_' && /[A-Za-z0-9]/.test(text[index - 1] ?? '')
          if (doubled && !wordy) {
            const end = text.indexOf(char + char, index + 2)
            if (end > index + 2) {
              push(h('strong', { key: `${keyPrefix}s${n}` }, ...richInline(text.slice(index + 2, end), `${keyPrefix}s${n}`)))
              index = end + 2
              continue
            }
          }
          if (!doubled && !wordy) {
            const end = text.indexOf(char, index + 1)
            if (end > index + 1) {
              push(h('em', { key: `${keyPrefix}e${n}` }, ...richInline(text.slice(index + 1, end), `${keyPrefix}e${n}`)))
              index = end + 1
              continue
            }
          }
        }
        if (char === '~' && text.startsWith('~~', index)) {
          const end = text.indexOf('~~', index + 2)
          if (end > index + 2) {
            push(h('del', { key: `${keyPrefix}d${n}` }, ...richInline(text.slice(index + 2, end), `${keyPrefix}d${n}`)))
            index = end + 2
            continue
          }
        }
        if (char === '[') {
          const link = /^\[([^\]]*)\]\(([^)\s]+)\)/.exec(text.slice(index))
          if (link !== null) {
            const href = safeHref(link[2])
            if (href !== null) {
              push(h('a', {
                key: `${keyPrefix}a${n}`,
                href,
                target: '_blank',
                rel: 'noreferrer noopener',
                style: { color: 'var(--dsw-alias-brand-primary)', textDecoration: 'underline' },
              }, ...richInline(link[1], `${keyPrefix}a${n}`)))
            } else {
              // A refused scheme stays visible as text rather than becoming a link.
              push(link[0])
            }
            index += link[0].length
            continue
          }
        }
        buffer += char
        index += 1
      }
      flush()
      return out
    }

    /**
     * Accept only schemes that cannot execute.
     * @param url - the destination as written.
     * @returns a usable href, or null when it must not become a link.
     */
    function safeHref(url) {
      const text = String(url ?? '').trim()
      if (text === '') return null
      if (/^(?:https?:|mailto:)/i.test(text)) return text
      if (/^[a-z][a-z0-9+.-]*:/i.test(text)) return null
      return text
    }

    /**
     * Split Markdown into block nodes.
     *
     * Blank lines separate blocks, so a summary written with a stray blank line
     * between every sentence no longer produces a column of gaps; a single newline
     * inside a paragraph stays a line break, because agents use it that way.
     * @param text - the Markdown source.
     * @param keyPrefix - stable key prefix for the produced nodes.
     * @returns the block nodes.
     */
    function richBlocks(text, keyPrefix = 'b') {
      const lines = normalizeNewlines(text).split('\n')
      const blocks = []
      let index = 0
      let key = 0
      const nextKey = () => { key += 1; return `${keyPrefix}${key}` }
      // A list or quote ends when a line stops belonging to it.
      const isSpecial = line => /^\s*(#{1,6}\s|>|```|~~~|[-*+]\s|\d+[.)]\s|(?:-{3,}|\*{3,}|_{3,})\s*$)/.test(line)

      while (index < lines.length) {
        const line = lines[index]
        if (/^\s*$/.test(line)) { index += 1; continue }

        // Fenced code block.
        const fence = /^\s*(`{3,}|~{3,})\s*([\w+#-]*)\s*$/.exec(line)
        if (fence !== null) {
          const marker = fence[1][0]
          const body = []
          index += 1
          const closer = new RegExp(`^\\s*${marker === '`' ? '`' : '~'}{3,}\\s*$`)
          while (index < lines.length && !closer.test(lines[index])) { body.push(lines[index]); index += 1 }
          index += 1
          blocks.push(h('pre', { key: nextKey(), style: RICH.block },
            h('code', null, body.join('\n'))))
          continue
        }

        // Heading.
        const heading = /^\s*(#{1,6})\s+(.*)$/.exec(line)
        if (heading !== null) {
          const level = heading[1].length
          blocks.push(h(`h${Math.min(level + 2, 6)}`, {
            key: nextKey(),
            style: {
              fontSize: level <= 1 ? 15 : level === 2 ? 13.5 : 12.5,
              fontWeight: 700,
              margin: blocks.length === 0 ? '0 0 2px' : '8px 0 2px',
              lineHeight: 1.5,
            },
          }, ...richInline(heading[2], `${keyPrefix}h${key}`)))
          index += 1
          continue
        }

        // Horizontal rule.
        if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
          blocks.push(h('hr', {
            key: nextKey(),
            style: { border: 0, borderTop: '1px solid var(--dsw-alias-border-l1)', margin: '8px 0' },
          }))
          index += 1
          continue
        }

        // Blockquote: recurse into the quoted text.
        if (/^\s*>/.test(line)) {
          const quoted = []
          while (index < lines.length && (/^\s*>/.test(lines[index]) || (/^\s*$/.test(lines[index]) === false && quoted.length > 0 && !isSpecial(lines[index])))) {
            quoted.push(lines[index].replace(/^\s*>\s?/, ''))
            index += 1
          }
          blocks.push(h('blockquote', {
            key: nextKey(),
            style: {
              margin: 0,
              padding: '2px 0 2px 11px',
              borderLeft: '3px solid var(--dsw-alias-border-l2)',
              color: 'var(--dsw-alias-label-secondary)',
            },
          }, ...richBlocks(quoted.join('\n'), `${keyPrefix}q${key}`)))
          continue
        }

        // Lists, with nesting by indentation.
        const item = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line)
        if (item !== null) {
          const parsed = parseList(lines, index, keyPrefix, nextKey)
          blocks.push(parsed.node)
          index = parsed.next
          continue
        }

        // Paragraph: consecutive plain lines, each kept on its own line.
        const paragraph = []
        while (index < lines.length && !/^\s*$/.test(lines[index]) && !isSpecial(lines[index])) {
          paragraph.push(lines[index])
          index += 1
        }
        if (paragraph.length > 0) {
          const children = []
          paragraph.forEach((text, at) => {
            if (at > 0) children.push(h('br', { key: `br${key}-${at}` }))
            children.push(...richInline(text, `p${key}-${at}`))
          })
          blocks.push(h('div', { key: nextKey(), style: { lineHeight: 1.72 } }, ...children))
        } else {
          // A line that looks special but matched nothing must not stall the loop.
          blocks.push(h('div', { key: nextKey(), style: { lineHeight: 1.72 } }, ...richInline(line, `x${key}`)))
          index += 1
        }
      }
      return blocks
    }

    /**
     * Parse one list, including its nested items.
     * @param lines - every line of the source.
     * @param start - index of the first item.
     * @param keyPrefix - stable key prefix.
     * @param nextKey - key allocator.
     * @returns the list node and the index after it.
     */
    function parseList(lines, start, keyPrefix, nextKey) {
      const first = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[start])
      const baseIndent = first[1].length
      const ordered = /^\d/.test(first[2])
      const items = []
      let index = start
      while (index < lines.length) {
        const match = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[index])
        if (match === null) {
          // A blank line inside a list is skipped while more items follow.
          if (/^\s*$/.test(lines[index])) {
            let probe = index + 1
            while (probe < lines.length && /^\s*$/.test(lines[probe])) probe += 1
            if (probe < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[probe])) { index = probe; continue }
          }
          break
        }
        const indent = match[1].length
        if (indent < baseIndent) break
        if (indent > baseIndent) {
          // Deeper lines belong to the previous item.
          const nested = parseList(lines, index, `${keyPrefix}n${items.length}`, nextKey)
          const last = items[items.length - 1]
          if (last !== undefined) last.children = [...(last.children ?? []), nested.node]
          index = nested.next
          continue
        }
        items.push({ text: match[3], children: [] })
        index += 1
      }
      const node = h(ordered ? 'ol' : 'ul', {
        key: nextKey(),
        style: {
          margin: '2px 0',
          paddingLeft: ordered ? 20 : 18,
          display: 'flex',
          flexDirection: 'column',
          gap: 2,
        },
      }, ...items.map((entry, at) => {
        // A task list reads as a checklist, not as bracketed text.
        const task = /^\[( |x|X)\]\s+(.*)$/.exec(entry.text)
        const body = task !== null
          ? [h('span', {
            key: `t${at}`,
            style: {
              display: 'inline-block',
              width: 12,
              marginRight: 4,
              color: task[1] === ' ' ? 'var(--dsw-alias-label-secondary)' : 'var(--dsw-alias-state-success-primary)',
              fontWeight: 700,
            },
          }, task[1] === ' ' ? '☐' : '☑'), ...richInline(task[2], `${keyPrefix}i${at}`)]
          : richInline(entry.text, `${keyPrefix}i${at}`)
        return h('li', { key: `li${at}`, style: { lineHeight: 1.7 } },
          ...body,
          ...(entry.children.length > 0 ? entry.children : []))
      }))
      return { node, next: index }
    }

    /**
     * Turn a summary's line breaks into real ones.
     *
     * A summary that travelled through a JSON round-trip can hold the two
     * characters `\n` instead of a line feed; such a text has no real newline at
     * all, which is how a document ends up as one paragraph with visible slashes.
     * @param text - the stored summary.
     * @returns the text with real line breaks.
     */
    function normalizeNewlines(text) {
      const raw = String(text ?? '').replace(/\r\n?/g, '\n')
      if (raw.includes('\n')) return raw
      return raw.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\\t/g, '  ')
    }

    /** Render one Markdown document as rich blocks. */
    function RichText(props) {
      return h('div', { style: { ...(props.style ?? {}) } }, ...richBlocks(props.text, props.keyPrefix ?? 'r'))
    }

    /**
     * Strip Markdown to the words, for places that need one plain line: an
     * attribute title, a preview, a log message.
     * @param text - the Markdown source.
     * @returns the text without markers, newlines folded to spaces.
     */
    function plainText(text) {
      return normalizeNewlines(text)
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/`([^`]*)`/g, '$1')
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/^\s{0,3}#{1,6}\s+/gm, '')
        .replace(/^\s{0,3}>\s?/gm, '')
        .replace(/^\s{0,3}[-*+]\s+/gm, '')
        .replace(/^\s{0,3}\d+[.)]\s+/gm, '')
        .replace(/[*_~]{1,3}/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    }

    // ---- Report document (weekly / monthly) --------------------------------

    /** Display label of one polish mode id, falling back to the id itself. */
    function modeLabel(id) {
      const found = POLISH_MODE_LABELS[id]
      return found === undefined ? String(id ?? '') : found
    }

    /**
     * The dialog that shows one saved report.
     *
     * A saved report is read on its own: it has a period, a size, and often a
     * polished twin. Opening it in a dialog keeps the list behind it, so moving
     * between periods does not lose the work in progress.
     */
    function ReportViewer(props) {
      const record = props.record
      const [showPolished, setShowPolished] = useState(
        // A polished version is what the user chose to keep, so it opens first.
        record?.polished !== null && record?.polished !== undefined,
      )
      const hasPolished = typeof record?.polished === 'string' && record.polished !== ''
      const text = showPolished && hasPolished ? record.polished : record.markdown
      const kindLabel = record.kind === 'monthly' ? T('月报') : T('周报')
      return h(Modal, {
        title: T('查看报告'),
        onClose: props.onClose,
        onConfirm: props.onClose,
        titleNode: h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, flexWrap: 'wrap' } },
          h('span', { style: { fontSize: 13, fontWeight: 600 } }, T('查看报告')),
          h('span', { style: { fontSize: 11.5, color: 'var(--dsw-alias-label-secondary)' } },
            `${kindLabel} ${record.fromDay} ~ ${record.toDay}`),
          h('span', { style: { flex: 1 } }),
          hasPolished && h('button', {
            type: 'button',
            className: 'dsh-todo-segment' + (showPolished ? ' is-active' : ''),
            style: viewTabStyle(showPolished),
            onClick: () => setShowPolished(true),
          }, T('润色版')),
          hasPolished && h('button', {
            type: 'button',
            className: 'dsh-todo-segment' + (showPolished ? '' : ' is-active'),
            style: viewTabStyle(!showPolished),
            onClick: () => setShowPolished(false),
          }, T('原文'))),
        body: h('div', {
          style: {
            maxHeight: '62vh',
            overflowY: 'auto',
            padding: '14px 16px',
            borderRadius: 10,
            background: 'var(--dsw-alias-bg-layer-2)',
            wordBreak: 'break-word',
          },
        }, h(RichText, { text, keyPrefix: 'view' })),
        footer: h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginTop: 14, flexWrap: 'wrap' } },
          h('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', flex: 1 } },
            `${text.length} ${T('字')}${record.polishMode ? ` · ${T(modeLabel(record.polishMode))}` : ''}${record.polishModel ? ` · ${record.polishModel}` : ''}`),
          h('button', {
            className: 'dsh-todo-quiet',
            style: ui.actionQuiet,
            onClick: () => props.onCopy(text),
          }, T('复制')),
          h('button', {
            className: 'dsh-todo-quiet dsh-todo-quiet-danger',
            style: ui.actionQuiet,
            onClick: () => props.onDelete(record.id),
          }, h(IconTrash), T('删除')),
          h('button', {
            style: { ...css.ghost, height: 30 },
            className: 'dsh-todo-quiet',
            onClick: props.onClose,
          }, T('关闭'))),
      })
    }

    /** One labelled checkbox in the report settings. */
    function ReportToggle(props) {
      return h('label', {
        style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' },
      },
        h('input', {
          type: 'checkbox',
          checked: props.checked === true,
          style: { margin: 0, cursor: 'pointer' },
          onChange: event => props.onChange(event.target.checked),
        }),
        props.label)
    }

    /** One number field in the report settings. */
    function ReportNumber(props) {
      return h('label', { style: { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } },
        h('span', null, props.label),
        h('input', {
          type: 'number',
          min: props.min ?? 1,
          max: props.max ?? 20000,
          value: props.value,
          style: { ...css.input, width: 120 },
          onChange: event => props.onChange(Number(event.target.value)),
        }))
    }

    /**
     * The weekly / monthly report: settings on the left, the document on the right.
     *
     * The document is the same Markdown the detail panel renders, so headings,
     * lists and emphasis come through; the settings drive the host, which decides
     * what counts as done, in progress, or overdue for the chosen period.
     */
    /**
     * The weekly / monthly report view.
     *
     * The document is the point of this view, so the settings live in a collapsed
     * panel above it: a report is read far more often than it is configured, and a
     * tall settings column pushed the document below the fold.
     */
    function ReportDocBody(props) {
      const cfg = props.cfg ?? {}
      const doc = props.doc
      const set = (key, value) => props.onChange({ ...cfg, [key]: value })
      const headingKey = props.kind === 'monthly' ? 'monthlyHeading' : 'heading'
      const mode = cfg.polishMode ?? 'none'
      const polishing = mode !== 'none' && props.polishInfo?.available !== false
      const info = props.polishInfo

      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
        // ---- Toolbar: the actions that matter, always visible ----
        h('div', {
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
            padding: '8px 10px',
            borderRadius: 10,
            border: '1px solid var(--dsw-alias-border-l1)',
            background: 'var(--dsw-alias-bg-layer-1)',
          },
        },
          h('button', {
            className: 'dsh-todo-solid',
            style: ui.actionPrimary,
            disabled: props.loading === true,
            onClick: () => props.onGenerate(cfg),
          }, props.loading === true ? T('生成中…') : T('生成报告')),
          h('button', {
            className: 'dsh-todo-quiet',
            style: ui.actionQuiet,
            disabled: props.polishing === true || doc === null || !polishing,
            title: doc === null
              ? T('请先生成报告')
              : !polishing ? T('先在设置里选一种润色模式') : undefined,
            onClick: () => props.onPolish(cfg),
          }, props.polishing === true ? T('润色中…') : T('AI 润色')),
          h('button', {
            className: 'dsh-todo-quiet',
            style: ui.actionQuiet,
            disabled: props.loading === true,
            onClick: () => props.onSave(cfg),
          }, T('保存配置')),
          h('span', { style: { flex: 1 } }),
          h('button', {
            className: 'dsh-todo-quiet',
            style: ui.actionQuiet,
            onClick: () => props.onToggleSettings(),
          }, props.settingsOpen === true ? T('收起设置') : T('展开设置'))),

        // ---- Settings: collapsed by default ----
        props.settingsOpen === true && h('div', {
          style: {
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: 12,
            padding: '12px 14px',
            borderRadius: 10,
            border: '1px solid var(--dsw-alias-border-l1)',
            background: 'var(--dsw-alias-bg-layer-1)',
          },
        },
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
            h('span', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, T('标题')),
            h('input', {
              value: cfg[headingKey] ?? '',
              style: css.input,
              onChange: event => set(headingKey, event.target.value),
            })),
          h('div', { style: { display: 'flex', gap: 10, flexWrap: 'wrap' } },
            h(ReportNumber, {
              label: T('字数上限'), value: cfg.maxChars ?? 900, min: 120, max: 20000,
              onChange: value => set('maxChars', value),
            }),
            h(ReportNumber, {
              label: T('每项字数'), value: cfg.perItemChars ?? 80, min: 20, max: 500,
              onChange: value => set('perItemChars', value),
            })),
          h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' } },
            h(ReportToggle, { label: T('含进行中'), checked: cfg.includeDoing !== false, onChange: value => set('includeDoing', value) }),
            h(ReportToggle, { label: T('含逾期'), checked: cfg.includeOverdue !== false, onChange: value => set('includeOverdue', value) }),
            h(ReportToggle, { label: T('含备注'), checked: cfg.includeNotes === true, onChange: value => set('includeNotes', value) }),
            h(ReportToggle, { label: T('显示状态'), checked: cfg.showStatus !== false, onChange: value => set('showStatus', value) })),
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
            h('span', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, T('开头语')),
            h('textarea', {
              value: cfg.intro ?? '',
              rows: 2,
              style: { ...css.input, height: 'auto', padding: 7, resize: 'vertical', lineHeight: 1.6, fontFamily: 'inherit' },
              onChange: event => set('intro', event.target.value),
            })),
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
            h('span', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, T('结尾语')),
            h('textarea', {
              value: cfg.outro ?? '',
              rows: 2,
              style: { ...css.input, height: 'auto', padding: 7, resize: 'vertical', lineHeight: 1.6, fontFamily: 'inherit' },
              onChange: event => set('outro', event.target.value),
            })),
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4, gridColumn: '1 / -1' } },
            h('span', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, T('补充条目')),
            h('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', opacity: 0.8 } },
              T('每行一条：项目 | 内容，用于待办里没有的工作')),
            h('textarea', {
              value: cfg.extraItems ?? '',
              rows: 3,
              style: { ...css.input, height: 'auto', padding: 7, resize: 'vertical', lineHeight: 1.6, fontFamily: 'inherit' },
              onChange: event => set('extraItems', event.target.value),
            })),

          // Polish settings share the same panel: they only matter when polishing.
          h('div', {
            style: {
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              gridColumn: '1 / -1',
              paddingTop: 10,
              borderTop: '1px solid var(--dsw-alias-border-l1)',
            },
          },
            h('span', { style: { fontSize: 12, fontWeight: 600 } }, T('AI 润色')),
            info?.available === false
              ? h('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } },
                T('当前 profile 没有可用的模型服务'))
              : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
                h('div', { style: { display: 'flex', gap: 10, flexWrap: 'wrap' } },
                  h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 150 } },
                    h('span', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, T('润色模式')),
                    h('select', {
                      style: css.input,
                      value: mode,
                      onChange: event => set('polishMode', event.target.value),
                    },
                      h('option', { value: 'none' }, T('不润色')),
                      ...(info?.modes ?? []).map(item => h('option', { key: item.id, value: item.id }, T(item.label))))),
                  h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 150 } },
                    h('span', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, T('改写幅度')),
                    h('select', {
                      style: css.input,
                      value: cfg.polishStrength ?? 'medium',
                      disabled: mode === 'none',
                      onChange: event => set('polishStrength', event.target.value),
                    },
                      ...(info?.strengths ?? []).map(item => h('option', { key: item.id, value: item.id }, T(item.label))))),
                  h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 200 } },
                    h('span', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, T('润色模型')),
                    h('select', {
                      style: css.input,
                      value: cfg.polishModel ?? '',
                      disabled: mode === 'none',
                      onChange: event => set('polishModel', event.target.value),
                    },
                      h('option', { value: '' },
                        info?.defaultRoute === null || info?.defaultRoute === undefined
                          ? T('默认模型')
                          : `${T('默认模型')}（${info.defaultRoute}）`),
                      ...(info?.models ?? []).map(item => h('option', {
                        key: item.value,
                        value: item.value,
                      }, `${item.name}（${item.providerName}）`)))),
                  h(ReportNumber, {
                    label: T('目标字数（0 = 跟随上限）'), value: cfg.polishTargetChars ?? 0, min: 0, max: 20000,
                    onChange: value => set('polishTargetChars', value),
                  })),
                h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
                  h('span', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, T('额外要求')),
                  h('textarea', {
                    value: cfg.polishCustom ?? '',
                    rows: 2,
                    placeholder: T('例如：每条不超过 30 字，突出结果'),
                    style: { ...css.input, height: 'auto', padding: 7, resize: 'vertical', lineHeight: 1.6, fontFamily: 'inherit' },
                    onChange: event => set('polishCustom', event.target.value),
                  }))))),

        // ---- Saved reports: a compact strip, each opening a dialog ----
        (props.savedReports ?? []).length > 0 && h('div', {
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            flexWrap: 'wrap',
            padding: '8px 10px',
            borderRadius: 10,
            border: '1px solid var(--dsw-alias-border-l1)',
            background: 'var(--dsw-alias-bg-layer-1)',
          },
        },
          h('span', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, T('已保存')),
          ...(props.savedReports ?? []).slice(0, 12).map(item => h('button', {
            key: item.id,
            type: 'button',
            className: 'dsh-todo-quiet',
            style: { ...ui.actionQuiet, height: 24, padding: '0 8px' },
            title: `${item.charCount} ${T('字')}${item.polished === true ? ` · ${T('含润色')}` : ''}`,
            onClick: () => props.onOpenSaved(item.id),
          }, `${item.kind === 'monthly' ? T('月报') : T('周报')} ${item.fromDay}`))),

        // ---- Document: the main area ----
        doc === null
          ? h('div', {
            style: {
              padding: '40px 16px',
              textAlign: 'center',
              color: 'var(--dsw-alias-label-secondary)',
              fontSize: 12.5,
              borderRadius: 10,
              border: '1px dashed var(--dsw-alias-border-l1)',
            },
          }, T('点「生成报告」开始。'))
          : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
            h('div', {
              style: {
                padding: '16px 18px',
                borderRadius: 10,
                border: '1px solid var(--dsw-alias-border-l1)',
                background: 'var(--dsw-alias-bg-layer-1)',
              },
            },
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 } },
                h('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', flex: 1 } },
                  `${doc.range?.fromDay ?? ''} ~ ${doc.range?.toDay ?? ''} · ${doc.charCount} ${T('字')}`),
                h('button', {
                  className: 'dsh-todo-quiet',
                  style: ui.actionQuiet,
                  onClick: () => props.onCopy(doc.markdown),
                }, T('复制'))),
              h(RichText, { text: doc.markdown, keyPrefix: 'rep' })),
            // The polished text sits beside the original: a polish that loses a
            // fact is visible rather than silently replacing the report.
            props.polished !== null && h('div', {
              style: {
                padding: '16px 18px',
                borderRadius: 10,
                border: '1px solid var(--dsw-alias-state-success-primary)',
                background: 'var(--dsw-alias-bg-layer-1)',
              },
            },
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap' } },
                h('span', { style: { fontSize: 12, fontWeight: 600, color: 'var(--dsw-alias-state-success-primary)' } },
                  T('润色结果')),
                h('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', flex: 1 } },
                  `${T(modeLabel(props.polished.mode))} · ${props.polished.model} · ${props.polished.charCount} ${T('字')}`),
                h('button', {
                  className: 'dsh-todo-quiet',
                  style: ui.actionQuiet,
                  onClick: () => props.onCopy(props.polished.markdown),
                }, T('复制')),
                h('button', {
                  className: 'dsh-todo-quiet',
                  style: ui.actionQuiet,
                  onClick: () => props.onClearPolish(),
                }, T('放弃'))),
              h(RichText, { text: props.polished.markdown, keyPrefix: 'pol' }))),

        // ---- Period totals ----
        // The counts behind the document, so a reader can tell at a glance whether
        // the period was busy without counting the items themselves.
        doc !== null && doc.stats !== undefined && h('div', {
          style: {
            display: 'flex',
            gap: 16,
            flexWrap: 'wrap',
            fontSize: 11.5,
            color: 'var(--dsw-alias-label-secondary)',
          },
        },
          h('span', null, T('完成 {n}', { n: doc.stats.completed })),
          h('span', null, T('进行中 {n}', { n: doc.stats.doing })),
          h('span', null, T('逾期 {n}', { n: doc.stats.overdue })),
          h('span', null, T('补充 {n}', { n: doc.stats.extras }))))
    }

    /** Display label of one work kind. */
    const TYPE_LABEL = { task: '任务', defect: '缺陷', feature: '新功能', improvement: '改进' }

    /** Display label of one recurrence frequency. */
    const FREQ_LABEL = { daily: '每天', weekly: '每周', monthly: '每月' }

    /** Display label of one audited field. */
    const FIELD_LABEL = {
      title: '标题', status: '状态', priority: '优先级', startAt: '开始时间', endAt: '截止时间',
      notes: '备注', tags: '标签', fileRefs: '关联文件', projectId: '项目', requesterId: '需求人', assigneeId: '负责人',
    }

    /** Render one value inside a history summary. */
    function historyValue(change, value) {
      if (value === null || value === undefined || value === '') return T('空')
      if (change.ref === true) return String(value)
      if (change.list === true) return String(value)
      if (change.field === 'status') return T(STATUS_LABEL[value] ?? String(value))
      return String(value)
    }

    /**
     * The summary a history entry wrote, when it wrote one.
     * @param entry - one history record.
     * @returns the new summary text, or null.
     */
    function historySummaryText(entry) {
      const changes = Array.isArray(entry?.meta?.changes) ? entry.meta.changes : []
      const change = changes.find(item => item.field === 'summary')
      if (change === undefined) return null
      const value = typeof change.to === 'string' ? change.to : ''
      return value === '' ? null : value
    }

    /**
     * Render one audit entry in the active locale. Entries saved before the
     * structured `meta` field existed fall back to their stored Chinese text.
     * @param entry - one history record.
     * @returns the summary line.
     */
    function historySummary(entry) {
      const meta = entry.meta
      if (meta === null || meta === undefined) return entry.detail ?? ''
      const via = meta.viaCommand === true ? T('（聊天命令）') : ''
      if (meta.kind === 'create') return T('创建「{title}」', { title: meta.title ?? '' }) + via
      if (meta.kind === 'restore') return T('从回收站恢复「{title}」', { title: meta.title ?? '' }) + via
      if (meta.kind === 'delete') return T('移入回收站「{title}」', { title: meta.title ?? '' }) + via
      if (meta.kind === 'dispatch') return T('派发到会话 {id}', { id: String(meta.sessionId ?? '').slice(0, 12) })
      if (meta.kind === 'update') {
        const changes = Array.isArray(meta.changes) ? meta.changes : []
        if (changes.length === 0) return T('保存（无字段变化）')
        return changes
          .map(change => change.field === 'summary'
            ? T('执行摘要已更新')
            : T('{field} {from} → {to}', {
              field: T(FIELD_LABEL[change.field] ?? change.field),
              from: historyValue(change, change.from),
              to: historyValue(change, change.to),
            }))
          .join('; ') + via
      }
      return entry.detail ?? ''
    }

    /** Human-readable label of one audit action. */
    function historyActionLabel(action) {
      if (action === 'create') return T('创建')
      if (action === 'update') return T('修改')
      if (action === 'delete') return T('删除')
      if (action === 'restore') return T('恢复')
      if (action === 'dispatch') return T('派发')
      if (action === 'purge') return T('永久删除')
      return action
    }

    /** Format an instant as local `MM-DD HH:mm`. */
    function shortTime(iso) {
      if (typeof iso !== 'string' || iso === '') return ''
      const date = new Date(iso)
      if (Number.isNaN(date.getTime())) return iso
      return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
    }

    /**
     * Recycle bin body: soft-deleted todos with restore and permanent removal.
     * Deletion is always recoverable until purged here, so an accidental delete
     * costs nothing.
     * @param props - loaded deleted todos and their writers.
     * @returns the recycle bin rows.
     */
    function TrashBody(props) {
      const { trash, onRestore, onPurge, onPurgeAll } = props
      const [confirming, setConfirming] = useState(false)
      if (trash.loading) {
        return h('div', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, T('加载中…'))
      }
      if (trash.error !== null) {
        return h('div', { style: { fontSize: 12, color: 'var(--dsw-alias-state-error-primary)' } }, trash.error)
      }
      if (trash.todos.length === 0) {
        return h('div', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } },
          T('回收站是空的。删除待办事项时会先移到这里，可随时恢复。'))
      }
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
          h('span', { style: { flex: 1, minWidth: 0, fontSize: 11, color: 'var(--dsw-alias-label-secondary)', lineHeight: 1.7 } },
            T('共 {n} 条。恢复后回到原状态；永久删除不可撤销。', { n: trash.todos.length })),
          // Two-step so a single click cannot destroy the bin.
          !confirming && h('button', {
            type: 'button',
            className: 'dsh-todo-quiet dsh-todo-quiet-danger',
            style: { ...css.ghostMuted, height: 24, color: 'var(--dsw-alias-state-error-primary)' },
            title: T('永久删除回收站里的全部内容'),
            onClick: () => setConfirming(true),
          }, T('清空回收站')),
          confirming && h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 6 } },
            h('span', { style: { fontSize: 11, color: 'var(--dsw-alias-state-error-primary)' } },
              T('确认永久删除这 {n} 条？', { n: trash.todos.length })),
            h('button', {
              type: 'button',
              style: { ...css.primary, height: 24, padding: '0 10px', background: 'var(--dsw-alias-state-error-primary)' },
              onClick: () => { setConfirming(false); void onPurgeAll() },
            }, T('清空')),
            h('button', {
              type: 'button',
              className: 'dsh-todo-quiet',
              style: { ...css.ghostMuted, height: 24 },
              onClick: () => setConfirming(false),
            }, T('取消')))),
        ...trash.todos.map(todo => h('div', {
          key: todo.id,
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 10px',
            borderRadius: 8,
            border: '1px solid var(--dsw-alias-border-l1)',
            background: 'var(--dsw-alias-bg-layer-1)',
          },
        },
          h('div', { style: { flex: 1, minWidth: 0 } },
            h('div', {
              style: { fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
            }, todo.title),
            h('div', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', marginTop: 2 } },
              T('删除于 {when} · 原状态 {status}', { when: shortTime(todo.deletedAt), status: T(STATUS_LABEL[todo.status] ?? todo.status) }))),
          h('button', {
            style: { ...css.ghost, height: 26, color: 'var(--dsw-alias-brand-primary)' },
            onClick: () => { void onRestore(todo.id) },
          }, T('恢复')),
          h('button', {
            style: { ...css.ghost, height: 26, color: 'var(--dsw-alias-state-error-primary)' },
            title: T('永久删除，不可撤销'),
            onClick: () => { void onPurge(todo.id) },
          }, T('永久删除')))))
    }

    /**
     * Audit trail body for one todo.
     * @param props - the loaded entries.
     * @returns the history rows.
     */
    function HistoryBody(props) {
      const { panel } = props
      if (panel.loading) {
        return h('div', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, T('加载中…'))
      }
      if (panel.error !== null) {
        return h('div', { style: { fontSize: 12, color: 'var(--dsw-alias-state-error-primary)' } }, panel.error)
      }
      if (panel.entries.length === 0) {
        return h('div', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, T('还没有变更记录。'))
      }
      const tone = action => action === 'delete' || action === 'purge'
        ? 'var(--dsw-alias-state-error-primary)'
        : action === 'create' ? 'var(--dsw-alias-state-success-primary)'
          : action === 'dispatch' ? 'var(--dsw-alias-brand-primary)'
            : 'var(--dsw-alias-label-secondary)'
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6, maxHeight: '52vh', overflowY: 'auto' } },
        ...panel.entries.map(entry => h('div', {
          key: entry.id,
          style: {
            display: 'flex',
            gap: 10,
            padding: '6px 10px',
            borderRadius: 7,
            border: '1px solid var(--dsw-alias-border-l1)',
            background: 'var(--dsw-alias-bg-layer-1)',
            fontSize: 12,
          },
        },
        h('span', { style: { flex: '0 0 auto', color: 'var(--dsw-alias-label-secondary)', fontSize: 11 } }, shortTime(entry.at)),
        h('span', { style: { flex: '0 0 auto', color: tone(entry.action), fontWeight: 600 } }, historyActionLabel(entry.action)),
        h('div', { style: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 5 } },
          h('span', { style: { wordBreak: 'break-word' } }, historySummary(entry)),
          historySummaryText(entry) !== null && h('div', {
            style: {
              padding: '7px 10px',
              borderRadius: 7,
              background: 'var(--dsw-alias-bg-layer-2)',
              borderLeft: '2px solid var(--dsw-alias-state-success-primary)',
              fontSize: 12,
            },
          }, h(RichText, { text: historySummaryText(entry), keyPrefix: `h${entry.id}` }))))))
    }

    /**
     * Project settings body. A project keeps its own name — the requirement axis —
     * and may optionally pin the DSH workspace its work executes in, which is the
     * execution axis. Keeping them separate stops a directory from masquerading as
     * a project and keeps per-project reporting honest.
     * @param props - loaded workspaces, the project rows, and their writers.
     * @returns the settings rows.
     */
    function ProjectPanelBody(props) {
      const { panel, projects, onUpdate, onDelete, onMergeDuplicates, onToggleArchived } = props
      if (panel.loading) {
        return h('div', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, T('加载中…'))
      }
      const workspaceOptions = panel.workspaces ?? []
      const archivedCount = projects.filter(project => project.archived).length
      // Archived rows are history, not choices: they stay behind a toggle so the
      // list a user actually works with stays short.
      const shown = panel.showArchived === true ? projects : projects.filter(project => !project.archived)
      const nameCount = new Map()
      for (const project of projects) {
        const key = project.name.trim().toLowerCase()
        nameCount.set(key, (nameCount.get(key) ?? 0) + 1)
      }
      const duplicateGroups = [...nameCount.values()].filter(count => count > 1).length
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
        panel.error !== null && h('div', { style: { fontSize: 12, color: 'var(--dsw-alias-state-error-primary)' } }, panel.error),
        h('div', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', lineHeight: 1.7 } },
          T('项目是需求归类，「默认工作区」只决定派发给 AI 时在哪个目录执行。两者独立：一个项目可跨多个工作区，一个工作区也可承载多个项目。不绑定则自动推断。')),
        workspaceOptions.length === 0 && h('div', {
          style: { fontSize: 11, color: 'var(--dsw-alias-state-warn-primary)' },
        }, T('当前环境没有可用的 DSH 工作区，暂时无法绑定。')),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
          h('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } },
            T('共 {n} 个项目 · 显示 {m} 个', { n: projects.length, m: shown.length })),
          duplicateGroups > 0 && h('button', {
            type: 'button',
            className: 'dsh-todo-quiet',
            'data-action': 'merge-duplicates',
            style: {
              ...css.ghostMuted,
              height: 24,
              color: 'var(--dsw-alias-state-warn-primary)',
              cursor: 'pointer',
            },
            title: T('把同名项目合并为一个，引用一并转移'),
            onClick: event => {
              event.preventDefault()
              event.stopPropagation()
              void onMergeDuplicates()
            },
          }, panel.merging === true ? T('合并中…') : T('合并 {n} 组重名', { n: duplicateGroups })),
          archivedCount > 0 && h('button', {
            type: 'button',
            className: 'dsh-todo-quiet',
            style: { ...css.ghostMuted, height: 24 },
            onClick: onToggleArchived,
          }, panel.showArchived === true ? T('隐藏已归档') : T('显示已归档（{n}）', { n: archivedCount }))),
        shown.length === 0 && h('div', {
          style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' },
        }, T('还没有项目。新建待办事项时在「所属项目」里输入名字即可创建。')),
        ...shown.map(project => h('div', {
          key: project.id,
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 10px',
            borderRadius: 8,
            border: '1px solid var(--dsw-alias-border-l1)',
            background: 'var(--dsw-alias-bg-layer-1)',
            opacity: project.archived ? 0.6 : 1,
          },
        },
          h('input', {
            style: { ...css.input, flex: '0 1 150px', height: 28 },
            defaultValue: project.name,
            title: T('重命名项目'),
            onBlur: event => {
              const next = event.target.value.trim()
              if (next !== '' && next !== project.name) void onUpdate(project.id, { name: next })
            },
            onKeyDown: event => {
              // Enter commits the new name without leaving the field.
              if (event.key !== 'Enter') return
              event.preventDefault()
              const next = event.target.value.trim()
              if (next !== '' && next !== project.name) void onUpdate(project.id, { name: next })
            },
          }),
          h('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', flex: '0 0 auto' } }, T('→ 工作区')),
          h('select', {
            style: { ...css.input, flex: '1 1 180px', height: 28 },
            value: project.workspaceId ?? '',
            title: T('派发到 AI 时使用的默认工作区'),
            onChange: event => { void onUpdate(project.id, { workspaceId: event.target.value }) },
          },
            h('option', { value: '' }, T('不绑定（自动推断）')),
            ...workspaceOptions.map(workspace => h('option', {
              key: workspace.id,
              value: workspace.id,
            }, workspace.title))),
          h('button', {
            className: 'dsh-todo-quiet',
            style: { ...css.ghostMuted, height: 26, flex: '0 0 auto' },
            title: project.archived ? T('恢复项目') : T('归档项目（历史任务保留）'),
            onClick: () => { void onUpdate(project.id, { archived: !project.archived }) },
          }, project.archived ? T('恢复') : T('归档')),
          h('button', {
            className: 'dsh-todo-quiet dsh-todo-quiet-danger',
            style: { ...css.ghostMuted, height: 26, flex: '0 0 auto' },
            title: T('永久删除（无待办引用时可用）'),
            onClick: () => { void onDelete(project.id) },
          }, T('删除')))))
    }


    // ───────────────────────── view support ─────────────────────────

    /** Local calendar helpers shared by the calendar, gantt and report views. */
    const DAY_MS = 86400000

    /** Format a Date as `YYYY-MM-DD`. */
    function ymd(date) {
      return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
    }

    /** Parse `YYYY-MM-DD` into a local Date at midnight. */
    function fromYmd(text) {
      const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text ?? ''))
      if (parts === null) return null
      return new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]))
    }

    /** Add whole days to a Date without mutating it. */
    function addDays(date, count) {
      const next = new Date(date)
      next.setDate(next.getDate() + count)
      return next
    }

    /** Monday of the week containing the given date. */
    function weekStart(date) {
      const next = new Date(date)
      const weekday = (next.getDay() + 6) % 7
      next.setDate(next.getDate() - weekday)
      next.setHours(0, 0, 0, 0)
      return next
    }

    /** First day of the month containing the given date. */
    function monthStart(date) {
      return new Date(date.getFullYear(), date.getMonth(), 1)
    }

    /** Whole-day distance between two dates (b - a). */
    function dayDiff(a, b) {
      return Math.round((fromYmd(ymd(b)) - fromYmd(ymd(a))) / DAY_MS)
    }

    /** The calendar day a todo should be placed on: due date, else start date. */
    function anchorDay(todo) {
      if (typeof todo.endAt === 'string' && todo.endAt.length >= 10) return todo.endAt.slice(0, 10)
      if (typeof todo.startAt === 'string' && todo.startAt.length >= 10) return todo.startAt.slice(0, 10)
      return null
    }

    /** The span a todo covers, clamped to at least one day. */
    function spanOf(todo) {
      const start = typeof todo.startAt === 'string' ? todo.startAt.slice(0, 10) : anchorDay(todo)
      const end = typeof todo.endAt === 'string' ? todo.endAt.slice(0, 10) : start
      if (start === null) return null
      return start <= end ? { start, end } : { start: end, end: start }
    }

    /** Priority colour used across every view. */
    function priorityColor(priority) {
      if (priority === 'P0') return 'var(--dsw-alias-state-error-primary)'
      if (priority === 'P1') return 'var(--dsw-alias-state-warn-primary)'
      if (priority === 'P2') return 'var(--dsw-alias-brand-primary)'
      return 'var(--dsw-alias-label-secondary)'
    }

    /** Keyboard/AT label of one view tab. */
    /** Display labels of the polish modes and strengths the host offers. */
    const POLISH_MODE_LABELS = {
      none: '不润色', concise: '精简', formal: '书面化',
      detailed: '展开', bullet: '要点化', narrative: '叙述化',
    }
    const POLISH_STRENGTH_LABELS = { light: '轻度', medium: '中度', strong: '重度' }

    const VIEWS = [
      ['list', '列表'],
      ['board', '看板'],
      ['week', '周'],
      ['month', '月'],
      ['person', '按人'],
      ['project', '按项目'],
      ['gantt', '甘特'],
      ['report', '报表'],
      ['weekly', '周报'],
      ['monthly', '月报'],
    ]

    /** Shared style of one view tab. */
    const viewTabStyle = active => ({
      display: 'inline-flex',
      alignItems: 'center',
      height: 26,
      padding: '0 10px',
      borderRadius: 6,
      border: 'none',
      background: active ? 'var(--dsw-alias-bg-base)' : 'transparent',
      color: active ? 'var(--dsw-alias-label-primary)' : 'var(--dsw-alias-label-secondary)',
      fontSize: 12,
      fontWeight: active ? 600 : 400,
      cursor: 'pointer',
      outline: 'none',
      whiteSpace: 'nowrap',
    })

    /** The view switcher: one segmented track, same language as the dispatch modes. */
    function ViewTabs(props) {
      return h('div', {
        style: {
          display: 'inline-flex',
          gap: 2,
          padding: 2,
          borderRadius: 8,
          background: 'var(--dsw-alias-bg-layer-2)',
          overflowX: 'auto',
          maxWidth: '100%',
        },
      }, ...VIEWS.map(([id, label]) => h('button', {
        key: id,
        type: 'button',
        className: 'dsh-todo-segment',
        style: viewTabStyle(props.view === id),
        'aria-pressed': props.view === id,
        onClick: () => props.onChange(id),
      }, T(label))))
    }

    /** One empty-view notice. */
    function ViewEmpty(props) {
      return h('div', {
        style: { padding: '26px 0', textAlign: 'center', fontSize: 12, color: 'var(--dsw-alias-label-secondary)' },
      }, T(props.text ?? '没有符合条件的待办事项'))
    }

    /** Small coloured status dot with the status name. */
    function StatusPill(props) {
      return h('span', {
        style: {
          display: 'inline-flex',
          alignItems: 'center',
          gap: 4,
          fontSize: 10.5,
          color: statusColor(props.status),
        },
      },
        h('span', {
          style: { width: 5, height: 5, borderRadius: 3, background: statusColor(props.status), display: 'inline-block' },
        }),
        T(STATUS_LABEL[props.status] ?? props.status))
    }

    // ───────────────────────── kanban ─────────────────────────

    /** The five lifecycle columns, in order. */
    const BOARD_COLUMNS = ['todo', 'doing', 'in_review', 'done', 'closed']

    /**
     * Board view: one column per status, cards move by drag and drop (or by the
     * keyboard-accessible status menu). Dropping a card writes the new status.
     * @param props - todos, the move handler, and the open handler.
     * @returns the five columns.
     */
    function BoardView(props) {
      const [dragging, setDragging] = useState(null)
      const [overColumn, setOverColumn] = useState(null)
      const byStatus = status => props.todos.filter(todo => todo.status === status)
      return h('div', {
        style: { display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 8, alignItems: 'start' },
      }, ...BOARD_COLUMNS.map(status => {
        const cards = byStatus(status)
        const isOver = overColumn === status
        return h('div', {
          key: status,
          onDragOver: event => { event.preventDefault(); setOverColumn(status) },
          onDragLeave: () => setOverColumn(current => (current === status ? null : current)),
          onDrop: event => {
            event.preventDefault()
            setOverColumn(null)
            const id = event.dataTransfer?.getData('text/plain') || dragging
            setDragging(null)
            if (id && id !== '') props.onMove(id, status)
          },
          style: {
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            padding: 8,
            borderRadius: 10,
            border: `1px solid ${isOver ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-border-l1)'}`,
            background: isOver ? 'var(--dsw-alias-bg-layer-2)' : 'var(--dsw-alias-bg-layer-1)',
            minHeight: 120,
          },
        },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, padding: '0 2px 2px' } },
            h(StatusPill, { status }),
            h('span', { style: { marginLeft: 'auto', fontSize: 10.5, color: 'var(--dsw-alias-label-secondary)' } }, cards.length)),
          ...cards.map(todo => h('div', {
            key: todo.id,
            draggable: true,
            onDragStart: event => {
              event.dataTransfer?.setData('text/plain', todo.id)
              setDragging(todo.id)
            },
            onDragEnd: () => { setDragging(null); setOverColumn(null) },
            onClick: () => props.onOpen(todo),
            style: {
              padding: '6px 8px',
              borderRadius: 7,
              border: '1px solid var(--dsw-alias-border-l1)',
              borderLeft: `2px solid ${priorityColor(todo.priority)}`,
              background: 'var(--dsw-alias-bg-base)',
              cursor: 'grab',
              opacity: dragging === todo.id ? 0.5 : 1,
            },
          },
            h('div', { style: { fontSize: 12, lineHeight: 1.35, wordBreak: 'break-word' } }, todo.title),
            h('div', { style: { display: 'flex', gap: 6, marginTop: 3, fontSize: 10, color: 'var(--dsw-alias-label-secondary)', flexWrap: 'wrap' } },
              h('span', { style: { color: priorityColor(todo.priority) } }, todo.priority),
              (todo.type ?? 'task') !== 'task' && h('span', null, T(TYPE_LABEL[todo.type] ?? todo.type)),
              props.projectName(todo) !== null && h('span', null, props.projectName(todo)),
              anchorDay(todo) !== null && h('span', null, anchorDay(todo))))),
          cards.length === 0 && h('div', {
            style: { padding: '10px 0', textAlign: 'center', fontSize: 11, color: 'var(--dsw-alias-label-secondary)' },
          }, T('拖到这里')))
      }))
    }

    // ───────────────────────── week ─────────────────────────

    /**
     * Week view: seven day columns with one bar per todo spanning its start and
     * due dates. Overdue bars and today are tinted.
     * @param props - todos and the week anchor.
     * @returns the week grid.
     */
    function WeekView(props) {
      const start = weekStart(props.anchor)
      const days = Array.from({ length: 7 }, (_, index) => addDays(start, index))
      const today = ymd(new Date())
      const visible = props.todos.filter(todo => {
        const span = spanOf(todo)
        if (span === null) return false
        const from = ymd(start)
        const to = ymd(addDays(start, 6))
        return span.start <= to && span.end >= from
      })
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
        h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 4 } },
          ...days.map(day => {
            const key = ymd(day)
            const active = key === today
            return h('div', {
              key,
              style: {
                padding: '4px 6px',
                borderRadius: 7,
                textAlign: 'center',
                fontSize: 11,
                background: active ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-bg-layer-2)',
                color: active ? '#fff' : 'var(--dsw-alias-label-secondary)',
                fontWeight: active ? 600 : 400,
              },
            }, `${pad2(day.getMonth() + 1)}-${pad2(day.getDate())}`)
          })),
        h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 4, alignItems: 'start' } },
          ...days.map(day => {
            const key = ymd(day)
            return h('div', {
              key,
              style: {
                display: 'flex',
                flexDirection: 'column',
                gap: 3,
                padding: 4,
                minHeight: 90,
                borderRadius: 8,
                border: '1px solid var(--dsw-alias-border-l1)',
                background: 'var(--dsw-alias-bg-layer-1)',
              },
            }, ...visible.filter(todo => {
              const span = spanOf(todo)
              return span !== null && span.start <= key && span.end >= key
            }).map(todo => {
              const overdue = todo.status !== 'done' && todo.status !== 'closed' && anchorDay(todo) < today
              return h('div', {
                key: todo.id,
                title: todo.title,
                onClick: () => props.onOpen(todo),
                style: {
                  padding: '2px 5px',
                  borderRadius: 5,
                  fontSize: 10.5,
                  lineHeight: 1.3,
                  cursor: 'pointer',
                  background: overdue ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-bg-layer-2)',
                  color: overdue ? '#fff' : 'var(--dsw-alias-label-primary)',
                  borderLeft: `2px solid ${priorityColor(todo.priority)}`,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                },
              }, todo.title)
            }))
          })))
    }

    // ───────────────────────── month ─────────────────────────

    /**
     * Month view: a calendar grid where each cell counts the todos due that day,
     * plus a side panel listing the selected day.
     * @param props - todos, the anchor month, and selection state.
     * @returns the month grid and its day panel.
     */
    function MonthView(props) {
      const first = monthStart(props.anchor)
      const gridStart = weekStart(first)
      const cells = Array.from({ length: 42 }, (_, index) => addDays(gridStart, index))
      const today = ymd(new Date())
      const selected = props.selectedDay
      const dayTodos = selected === null ? [] : props.todos.filter(todo => anchorDay(todo) === selected)
      return h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 220px', gap: 10, alignItems: 'start' } },
        h('div', null,
          h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 2, marginBottom: 3 } },
            ...['一', '二', '三', '四', '五', '六', '日'].map(label => h('div', {
              key: label,
              style: { textAlign: 'center', fontSize: 10, color: 'var(--dsw-alias-label-secondary)' },
            }, T(label)))),
          h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 2 } },
            ...cells.map(day => {
              const key = ymd(day)
              const inMonth = day.getMonth() === first.getMonth()
              const isToday = key === today
              const isSelected = key === selected
              const count = props.todos.filter(todo => anchorDay(todo) === key).length
              const overdueCount = props.todos.filter(todo =>
                anchorDay(todo) === key && todo.status !== 'done' && todo.status !== 'closed' && key < today).length
              return h('button', {
                key,
                type: 'button',
                onClick: () => props.onSelectDay(isSelected ? null : key),
                style: {
                  position: 'relative',
                  height: 40,
                  borderRadius: 6,
                  border: `1px solid ${isToday ? 'var(--dsw-alias-brand-primary)' : 'transparent'}`,
                  background: isSelected
                    ? 'var(--dsw-alias-bg-layer-2)'
                    : inMonth ? 'var(--dsw-alias-bg-layer-1)' : 'transparent',
                  color: inMonth ? 'var(--dsw-alias-label-primary)' : 'var(--dsw-alias-label-secondary)',
                  opacity: inMonth ? 1 : 0.45,
                  fontSize: 11,
                  cursor: 'pointer',
                  padding: 2,
                  outline: 'none',
                },
              },
                pad2(day.getDate()),
                count > 0 && h('span', {
                  style: {
                    position: 'absolute',
                    right: 3,
                    bottom: 3,
                    minWidth: 14,
                    height: 14,
                    padding: '0 3px',
                    borderRadius: 7,
                    fontSize: 9,
                    lineHeight: '14px',
                    background: overdueCount > 0 ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-brand-primary)',
                    color: '#fff',
                  },
                }, count))
            }))),
        h('div', {
          style: {
            display: 'flex',
            flexDirection: 'column',
            gap: 5,
            padding: 8,
            borderRadius: 9,
            border: '1px solid var(--dsw-alias-border-l1)',
            background: 'var(--dsw-alias-bg-layer-1)',
            minHeight: 120,
          },
        },
          h('div', { style: { fontSize: 11.5, fontWeight: 600 } },
            selected === null ? T('选择日期查看当日安排') : selected),
          selected !== null && dayTodos.length === 0 && h('div', {
            style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' },
          }, T('当天没有安排')),
          ...dayTodos.map(todo => h('div', {
            key: todo.id,
            onClick: () => props.onOpen(todo),
            style: {
              padding: '3px 6px',
              borderRadius: 5,
              fontSize: 11,
              cursor: 'pointer',
              background: 'var(--dsw-alias-bg-layer-2)',
              borderLeft: `2px solid ${priorityColor(todo.priority)}`,
            },
          }, todo.title))))
    }

    // ───────────────────────── by person / by project ─────────────────────────

    /**
     * One grouped load row: a name, a stacked bar, and the counts.
     * @param props - label, open/doing counts, finished count, overdue count.
     * @returns the row.
     */
    function LoadRow(props) {
      const total = Math.max(1, props.max)
      return h('div', {
        style: {
          display: 'grid',
          gridTemplateColumns: '130px minmax(0, 1fr) 108px 44px',
          alignItems: 'center',
          gap: 8,
          padding: '6px 9px',
          borderRadius: 8,
          border: '1px solid var(--dsw-alias-border-l1)',
          background: 'var(--dsw-alias-bg-layer-1)',
        },
      },
        h('div', { style: { fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, props.label),
        h('div', { style: { display: 'flex', height: 12, borderRadius: 6, overflow: 'hidden', background: 'var(--dsw-alias-bg-layer-2)' } },
          props.pending > 0 && h('span', { style: { width: `${(props.pending / total) * 100}%`, background: 'var(--dsw-alias-brand-primary)' } }),
          props.doing > 0 && h('span', { style: { width: `${(props.doing / total) * 100}%`, background: 'var(--dsw-alias-state-warn-primary)' } }),
          props.done > 0 && h('span', { style: { width: `${(props.done / total) * 100}%`, background: 'var(--dsw-alias-state-success-primary)' } })),
        h('div', { style: { fontSize: 10.5, color: 'var(--dsw-alias-label-secondary)', textAlign: 'right', whiteSpace: 'nowrap' } },
          `${props.pending} / ${props.doing} / ${props.done}`),
        h('div', {
          style: {
            fontSize: 10.5,
            textAlign: 'center',
            color: props.overdue > 0 ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-label-secondary)',
          },
        }, props.overdue))
    }

    /**
     * Grouped load view, used for both people and projects. A group is one row
     * with its workload split into pending / in-progress / done plus overdue.
     * @param props - groups with their todos and the empty notice.
     * @returns the grouped rows.
     */
    function GroupView(props) {
      if (props.groups.length === 0) {
        return h(ViewEmpty, { text: props.emptyText })
      }
      const max = Math.max(1, ...props.groups.map(group => group.open + group.done))
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 5 } },
        h('div', {
          style: {
            display: 'grid',
            gridTemplateColumns: '130px minmax(0, 1fr) 108px 44px',
            gap: 8,
            padding: '0 9px',
            fontSize: 10,
            color: 'var(--dsw-alias-label-secondary)',
          },
        },
          h('span', null, props.nameHeader),
          h('span', null, T('负载（待办 / 进行中 / 完成）')),
          h('span', { style: { textAlign: 'right' } }, T('待办/进行/完成')),
          h('span', { style: { textAlign: 'center' } }, T('逾期'))),
        ...props.groups.map(group => h(LoadRow, {
          key: group.key,
          label: group.label,
          pending: group.pending,
          doing: group.doing,
          done: group.done,
          overdue: group.overdue,
          max,
        })))
    }

    // ───────────────────────── gantt ─────────────────────────

    /**
     * Gantt view: one row per todo, a bar placed on a shared day axis.
     * @param props - todos and the axis anchor date.
     * @returns the timeline.
     */
    function GanttView(props) {
      const rows = props.todos
        .filter(todo => spanOf(todo) !== null)
        .sort((left, right) => (spanOf(left).start).localeCompare(spanOf(right).start))
      if (rows.length === 0) return h(ViewEmpty, { text: '没有设置起止时间的待办事项' })
      const spans = rows.map(spanOf)
      const min = spans.map(span => span.start).sort()[0]
      const max = spans.map(span => span.end).sort().slice(-1)[0]
      const first = fromYmd(min)
      const last = fromYmd(max)
      const total = Math.max(1, dayDiff(first, last) + 1)
      const today = ymd(new Date())
      const todayOffset = today >= min && today <= max ? dayDiff(first, fromYmd(today)) : null
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 3 } },
        h('div', { style: { display: 'grid', gridTemplateColumns: '190px minmax(0, 1fr)', gap: 8 } },
          h('div', { style: { fontSize: 10, color: 'var(--dsw-alias-label-secondary)' } }, `${min} → ${max}`),
          h('div', {
            style: {
              position: 'relative',
              height: 14,
              borderBottom: '1px solid var(--dsw-alias-border-l1)',
            },
          },
            todayOffset !== null && h('span', {
              style: {
                position: 'absolute',
                left: `${(todayOffset / total) * 100}%`,
                top: 0,
                bottom: 0,
                width: 1,
                background: 'var(--dsw-alias-state-error-primary)',
              },
            }))),
        ...rows.map(todo => {
          const span = spanOf(todo)
          const offset = dayDiff(first, fromYmd(span.start))
          const length = Math.max(1, dayDiff(fromYmd(span.start), fromYmd(span.end)) + 1)
          const overdue = todo.status !== 'done' && todo.status !== 'closed' && span.end < today
          return h('div', {
            key: todo.id,
            style: { display: 'grid', gridTemplateColumns: '190px minmax(0, 1fr)', gap: 8, alignItems: 'center' },
          },
            h('div', {
              onClick: () => props.onOpen(todo),
              title: todo.title,
              style: {
                fontSize: 11,
                cursor: 'pointer',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                opacity: todo.status === 'done' ? 0.55 : 1,
              },
            }, todo.title),
            h('div', { style: { position: 'relative', height: 18, background: 'var(--dsw-alias-bg-layer-1)', borderRadius: 4 } },
              h('div', {
                title: `${span.start} → ${span.end}`,
                style: {
                  position: 'absolute',
                  left: `${(offset / total) * 100}%`,
                  width: `${(length / total) * 100}%`,
                  top: 3,
                  bottom: 3,
                  borderRadius: 4,
                  background: overdue
                    ? 'var(--dsw-alias-state-error-primary)'
                    : todo.status === 'done' ? 'var(--dsw-alias-state-success-primary)' : priorityColor(todo.priority),
                  opacity: todo.status === 'done' ? 0.55 : 0.9,
                },
              })))
        }))
    }

    // ───────────────────────── charts ─────────────────────────

    /** A donut chart drawn from coloured segments. */
    function Donut(props) {
      const total = Math.max(1, props.segments.reduce((sum, segment) => sum + segment.value, 0))
      const radius = 38
      const circumference = 2 * Math.PI * radius
      let offset = 0
      return h('div', { style: { display: 'flex', alignItems: 'center', gap: 12 } },
        h('svg', { viewBox: '0 0 100 100', width: 96, height: 96, 'aria-hidden': true },
          h('circle', { cx: 50, cy: 50, r: radius, fill: 'none', stroke: 'var(--dsw-alias-bg-layer-2)', strokeWidth: 16 }),
          ...props.segments.filter(segment => segment.value > 0).map(segment => {
            const length = (segment.value / total) * circumference
            const dash = `${length} ${circumference - length}`
            const element = h('circle', {
              key: segment.label,
              cx: 50,
              cy: 50,
              r: radius,
              fill: 'none',
              stroke: segment.color,
              strokeWidth: 16,
              strokeDasharray: dash,
              strokeDashoffset: -offset,
              transform: 'rotate(-90 50 50)',
            })
            offset += length
            return element
          })),
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 3 } },
          ...props.segments.map(segment => h('div', {
            key: segment.label,
            style: { display: 'flex', alignItems: 'center', gap: 5, fontSize: 11 },
          },
            h('span', { style: { width: 7, height: 7, borderRadius: 2, background: segment.color, display: 'inline-block' } }),
            h('span', { style: { color: 'var(--dsw-alias-label-secondary)' } }, T(segment.label)),
            h('span', { style: { marginLeft: 'auto', fontWeight: 600 } }, segment.value)))))
    }

    /** Horizontal bars with labels and values. */
    function BarList(props) {
      if (props.rows.length === 0) return h(ViewEmpty, { text: props.emptyText })
      const max = Math.max(1, ...props.rows.map(row => row.value))
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 5 } },
        ...props.rows.map(row => h('div', {
          key: row.label,
          style: { display: 'grid', gridTemplateColumns: '92px minmax(0, 1fr) 56px', alignItems: 'center', gap: 6 },
        },
          h('span', {
            title: row.label,
            style: { fontSize: 10.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--dsw-alias-label-secondary)' },
          }, row.label),
          h('span', { style: { height: 10, borderRadius: 5, background: 'var(--dsw-alias-bg-layer-2)', overflow: 'hidden' } },
            h('span', {
              style: {
                display: 'block',
                height: '100%',
                width: `${(row.value / max) * 100}%`,
                background: row.color ?? 'var(--dsw-alias-brand-primary)',
              },
            })),
          h('span', { style: { fontSize: 10.5, textAlign: 'right', fontWeight: 600 } }, row.display ?? row.value))))
    }

    /** Two-series line chart over a shared x axis. */
    function TrendChart(props) {
      const width = 260
      const height = 84
      const pad = 6
      const max = Math.max(1, ...props.series.flatMap(series => series.values))
      const pointsOf = values => values.map((value, index) => {
        const x = pad + (index / Math.max(1, values.length - 1)) * (width - pad * 2)
        const y = height - pad - (value / max) * (height - pad * 2)
        return `${x.toFixed(1)},${y.toFixed(1)}`
      }).join(' ')
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
        h('svg', { viewBox: `0 0 ${width} ${height}`, width: '100%', height, 'aria-hidden': true, style: { display: 'block' } },
          h('line', { x1: pad, y1: height - pad, x2: width - pad, y2: height - pad, stroke: 'var(--dsw-alias-border-l1)' }),
          ...props.series.map(series => h('polyline', {
            key: series.label,
            points: pointsOf(series.values),
            fill: 'none',
            stroke: series.color,
            strokeWidth: 1.8,
            strokeLinejoin: 'round',
          }))),
        h('div', { style: { display: 'flex', gap: 10, fontSize: 10, color: 'var(--dsw-alias-label-secondary)' } },
          ...props.series.map(series => h('span', { key: series.label, style: { display: 'inline-flex', alignItems: 'center', gap: 4 } },
            h('span', { style: { width: 7, height: 7, borderRadius: 2, background: series.color, display: 'inline-block' } }),
            T(series.label)))))
    }

    /** Calendar heat scale for due dates. */
    function Heatmap(props) {
      const max = Math.max(1, ...props.days.map(day => day.value))
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 5 } },
        h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 2 } },
          ...props.days.map(day => h('span', {
            key: day.day,
            title: `${day.day}: ${day.value}`,
            style: {
              height: 14,
              borderRadius: 3,
              background: day.value === 0
                ? 'var(--dsw-alias-bg-layer-2)'
                : `color-mix(in srgb, var(--dsw-alias-brand-primary) ${Math.round(30 + (day.value / max) * 70)}%, transparent)`,
            },
          }))),
        h('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--dsw-alias-label-secondary)' } },
          h('span', null, props.days[0]?.day ?? ''),
          h('span', null, T('深色 = 到期任务更多'))))
    }

    /** One titled card for the report grid. */
    function ReportCard(props) {
      return h('div', {
        style: {
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          padding: 10,
          borderRadius: 10,
          border: '1px solid var(--dsw-alias-border-l1)',
          background: 'var(--dsw-alias-bg-layer-1)',
          minWidth: 0,
        },
      },
        h('div', { style: { fontSize: 11.5, fontWeight: 600 } }, props.title),
        props.children)
    }

    /**
     * Trigger a browser download for generated text.
     * @param filename - suggested file name.
     * @param text - file contents.
     */
    function downloadText(filename, text) {
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = filename
      anchor.click()
      URL.revokeObjectURL(url)
    }

    /**
     * Ask for one file and read it as text.
     * @returns the text, or null when the dialog was dismissed.
     */
    function pickTextFile() {
      return new Promise(resolve => {
        const input = document.createElement('input')
        input.type = 'file'
        input.accept = '.json,application/json'
        input.onchange = () => {
          const file = input.files?.[0]
          if (file === undefined) { resolve(null); return }
          const reader = new FileReader()
          reader.onload = () => resolve(String(reader.result ?? ''))
          reader.onerror = () => resolve(null)
          reader.readAsText(file)
        }
        input.click()
      })
    }

    /**
     * Sessions matching the picker's search box.
     * @param state - the dispatch state carrying the query.
     * @param suggestion - the host suggestion carrying the sessions.
     * @returns the matching sessions, in host order.
     */
    function matchingSessions(state, suggestion) {
      const list = suggestion?.sessions ?? []
      const query = String(state?.sessionQuery ?? '').trim().toLowerCase()
      if (query === '') return list
      return list.filter(session => [session.label, session.title, session.directory, session.cwd, session.sessionId]
        .filter(value => typeof value === 'string')
        .join(' ')
        .toLowerCase()
        .includes(query))
    }

    /**
     * One line of the session picker. Titles repeat often, so the directory and a
     * short id follow to tell two same-named conversations apart.
     * @param session - one session choice from the host.
     * @returns the option text.
     */
    function sessionOptionText(session) {
      const title = typeof session.label === 'string' && session.label !== ''
        ? session.label
        : String(session.sessionId ?? '').slice(0, 8)
      const clipped = title.length > 46 ? `${title.slice(0, 45)}…` : title
      const parts = [clipped]
      const directory = typeof session.directory === 'string' ? session.directory : ''
      if (directory !== '' && directory !== clipped) parts.push(directory)
      parts.push(String(session.sessionId ?? '').slice(-6))
      const text = parts.join(' · ')
      return session.running === true ? `${text}${T('（运行中）')}` : text
    }

    /**
     * Backup panel body: export choices, then a file picker with a dry-run.
     * @param props - current panel step and its writers.
     * @returns the panel content.
     */
    function BackupBody(props) {
      const { panel, onExport, onPickFile } = props
      if (panel.step === 'done') {
        const written = panel.result?.written ?? {}
        const total = Object.values(written).reduce((sum, value) => sum + value, 0)
        return h('div', { style: { fontSize: 12, lineHeight: 1.9 } },
          h('div', null, T('导入完成：{n} 条记录', { n: total })),
          h('div', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } },
            Object.entries(written).filter(([, value]) => value > 0).map(([key, value]) => `${key} ${value}`).join(' · ')))
      }
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
        h('div', null,
          h('div', { style: css.label }, T('导出')),
          h('div', { style: { display: 'flex', gap: 6, marginTop: 4, flexWrap: 'wrap' } },
            h('button', { type: 'button', style: css.primary, onClick: () => onExport('json') }, T('导出 JSON 备份')),
            h('button', { type: 'button', className: 'dsh-todo-quiet', style: css.ghost, onClick: () => onExport('markdown') }, T('导出 Markdown')))),
        h('div', null,
          h('div', { style: css.label }, T('导入')),
          h('div', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', margin: '3px 0 6px' } },
            T('选择此前导出的 JSON 备份。相同 id 的记录会被覆盖，新记录会被创建。')),
          h('button', { type: 'button', className: 'dsh-todo-quiet', style: css.ghost, onClick: onPickFile }, T('选择备份文件…'))),
        panel.error !== undefined && h('div', { style: { fontSize: 11.5, color: 'var(--dsw-alias-state-error-primary)' } }, panel.error),
        panel.plan !== null && panel.plan !== undefined && h('div', {
          style: {
            padding: 8,
            borderRadius: 8,
            border: '1px solid var(--dsw-alias-border-l1)',
            background: 'var(--dsw-alias-bg-layer-1)',
            fontSize: 11.5,
            lineHeight: 1.8,
          },
        },
          h('div', null, T('将新建 {create} 条 · 覆盖 {update} 条 · 跳过 {skip} 条', {
            create: panel.plan.create, update: panel.plan.update, skip: panel.plan.skip,
          })),
          (panel.plan.problems ?? []).map((problem, index) => h('div', {
            key: index,
            style: { color: 'var(--dsw-alias-state-warn-primary)', fontSize: 10.5 },
          }, problem))))
    }

    /** The todo settings page. */
    function TodoSection() {
      const [data, setData] = useState(null)
      const [error, setError] = useState(null)
      const [filter, setFilter] = useState({ q: '', status: 'open', due: '', type: '', projectId: '', requesterId: '', assigneeId: '', priority: '' })
      const [editor, setEditor] = useState(null)
      const [dispatchState, setDispatchState] = useState(null)
      // Last lifecycle change, so a status move is reversible without hunting for
      // the task after it left the current filter.
      const [notice, setNotice] = useState(null)
      // Project settings panel: name, optional default workspace, archived flag.
      const [projectPanel, setProjectPanel] = useState(null)
      // Recycle bin and per-todo audit trail.
      const [trash, setTrash] = useState(null)
      // Backup panel: export targets, import preview and its result.
      const [backupPanel, setBackupPanel] = useState(null)
      const [historyPanel, setHistoryPanel] = useState(null)
      // Subscribe last so its hook index never shifts the earlier state slots.
      useLocaleTick()
      // View state lives last so the earlier hook positions stay stable.
      const [view, setView] = useState('list')
      const [anchor, setAnchor] = useState(() => new Date())
      const [selectedDay, setSelectedDay] = useState(null)
      const [repairing, setRepairing] = useState(false)
      const [detailId, setDetailId] = useState(null)
      const [summaryId, setSummaryId] = useState(null)
      const [reportCfg, setReportCfg] = useState(null)
      const [reportDocs, setReportDocs] = useState({ weekly: null, monthly: null })
      const [reportLoading, setReportLoading] = useState(false)
      const [polishInfo, setPolishInfo] = useState(null)
      const [polishedDocs, setPolishedDocs] = useState({ weekly: null, monthly: null })
      // The document and its polish belong to one report kind; the view reads the
      // pair for the kind it shows.
      const reportKind = view === 'monthly' ? 'monthly' : 'weekly'
      const reportDoc = (reportDocs ?? {})[reportKind] ?? null
      const polished = (polishedDocs ?? {})[reportKind] ?? null
      const [polishing, setPolishing] = useState(false)
      const [savedReports, setSavedReports] = useState([])
      const [savingReport, setSavingReport] = useState(false)
      const [reportSettingsOpen, setReportSettingsOpen] = useState(false)
      const [viewingReport, setViewingReport] = useState(null)

      const load = useCallback(async () => {
        try {
          const next = await api('state')
          setData(next)
          setError(null)
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        }
      }, [])

      useEffect(() => { void load() }, [load])

      // The self owner's real id, so the editor can point at it like any other.
      const selfOwnerId = useMemo(
        () => (data?.assignees ?? []).find(item => item.name === SELF_OWNER_KEY)?.id ?? '',
        [data],
      )

      const maps = useMemo(() => {
        const build = list => new Map((list ?? []).map(item => [item.id, item]))
        return {
          projects: build(data?.projects),
          requesters: build(data?.requesters),
          assignees: build(data?.assignees),
          subtasksByTodo: (data?.subtasks ?? []).reduce((acc, item) => {
            const bucket = acc.get(item.todoId) ?? []
            bucket.push(item)
            acc.set(item.todoId, bucket)
            return acc
          }, new Map()),
          relations: data?.relations ?? [],
        }
      }, [data])

      const today = new Date().toISOString().slice(0, 10)
      const weekEnd = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10)

      const visible = useMemo(() => {
        const todos = (data?.todos ?? []).filter(todo => todo.deletedAt == null)
        const query = filter.q.trim().toLowerCase()
        return todos.filter(todo => {
          if (filter.status === 'open' && (todo.status === 'done' || todo.status === 'closed')) return false
          if (filter.status !== 'open' && filter.status !== 'all' && todo.status !== filter.status) return false
          if (filter.due === 'overdue') {
            if (todo.status === 'done' || todo.status === 'closed') return false
            if (typeof todo.endAt !== 'string' || todo.endAt.slice(0, 10) >= today) return false
          }
          if (filter.due === 'unscheduled') {
            if (todo.status === 'done' || todo.status === 'closed') return false
            if (hasDueDate(todo)) return false
          }
          if (filter.due === 'today') {
            if (todo.status === 'done' || todo.status === 'closed') return false
            if (typeof todo.endAt !== 'string' || todo.endAt.slice(0, 10) !== today) return false
          }
          if (filter.projectId !== '' && todo.projectId !== filter.projectId) return false
          if (filter.requesterId !== '' && todo.requesterId !== filter.requesterId) return false
          if (filter.assigneeId !== '' && todo.assigneeId !== filter.assigneeId) return false
          if (filter.priority !== '' && todo.priority !== filter.priority) return false
          if (filter.type !== undefined && filter.type !== '' && (todo.type ?? 'task') !== filter.type) return false
          if (query !== '') {
            const haystack = [
              todo.title,
              todo.notes,
              todo.summary ?? '',
              ...(todo.tags ?? []),
              maps.projects.get(todo.projectId)?.name ?? '',
              entityName(maps.assignees.get(todo.assigneeId)),
            ].join(' ').toLowerCase()
            if (!haystack.includes(query)) return false
          }
          return true
        })
      }, [data, filter, maps, today])

      // One flat list instead of stacked group sections: with many rows the
      // sections made the page very long, and the tab strip already narrows the
      // view. Ordering keeps the urgent work on top.
      const rows = useMemo(() => {
        const bucket = todo => {
          if (todo.status === 'done' || todo.status === 'closed') return 3
          const day = typeof todo.endAt === 'string' ? todo.endAt.slice(0, 10) : ''
          if (day === '') return 2
          if (day < today) return 0
          return 1
        }
        return [...visible].sort((left, right) => {
          const byBucket = bucket(left) - bucket(right)
          if (byBucket !== 0) return byBucket
          const leftDue = String(left.endAt ?? '9999')
          const rightDue = String(right.endAt ?? '9999')
          if (leftDue !== rightDue) return leftDue.localeCompare(rightDue)
          return String(left.title).localeCompare(String(right.title))
        })
      }, [visible, today])

      // The two read-only views are keyed by id, so a reload always shows the
      // stored record rather than a copy captured when the dialog opened.
      const detailTodo = useMemo(() => {
        if (detailId === null) return null
        return (data?.todos ?? []).find(todo => todo.id === detailId && todo.deletedAt == null) ?? null
      }, [data, detailId])

      const summaryTodo = useMemo(() => {
        if (summaryId === null) return null
        return (data?.todos ?? []).find(todo => todo.id === summaryId && todo.deletedAt == null) ?? null
      }, [data, summaryId])

      const stats = useMemo(() => {
        const allTodos = data?.todos ?? []
        const todos = allTodos.filter(todo => todo.deletedAt == null)
        const open = todos.filter(todo => todo.status !== 'done' && todo.status !== 'closed')
        return {
          total: todos.length,
          open: open.length,
          doing: todos.filter(todo => todo.status === 'doing').length,
          review: todos.filter(todo => todo.status === 'in_review').length,
          done: todos.filter(todo => todo.status === 'done').length,
          overdue: open.filter(todo => typeof todo.endAt === 'string' && todo.endAt.slice(0, 10) < today).length,
          dueToday: open.filter(todo => typeof todo.endAt === 'string' && todo.endAt.slice(0, 10) === today).length,
          // Open work with no due date never gets an automation, so it needs its
          // own number instead of hiding inside the total.
          unscheduled: open.filter(todo => !hasDueDate(todo)).length,
          deleted: allTodos.filter(todo => todo.deletedAt != null).length,
        }
      }, [data, today])

      const mutate = useCallback(async (action, payload) => {
        try {
          await api(action, payload)
          await load()
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        }
      }, [load])

      const openCreate = useCallback(() => {
        // Make sure "me" exists before the form opens: the dropdown lists owner
        // entities, and a fresh profile has none.
        void api('selfOwner').then(load).catch(() => {})
        setEditor({
          mode: 'create',
          draft: {
            title: '',
            projectId: '',
            projectName: '',
            requesterId: '',
            requesterName: '',
            // The self owner: resolved to its real id so the field shows its name.
            assigneeId: selfOwnerId,
            assigneeName: '',
            priority: 'P2',
            startAt: '',
            endAt: '',
            tags: '',
            notes: '',
            summary: '',
            type: 'task',
            estimateMinutes: '',
            recurrenceFreq: '',
            recurrenceInterval: '1',
            recurrenceUntil: '',
          },
        })
      }, [])

      const openEdit = useCallback(todo => {
        setEditor({
          mode: 'edit',
          id: todo.id,
          draft: {
            title: todo.title,
            projectId: todo.projectId ?? '',
            projectName: '',
            requesterId: todo.requesterId ?? '',
            requesterName: '',
            assigneeId: todo.assigneeId ?? '',
            assigneeName: '',
            priority: todo.priority,
            startAt: toLocalInput(todo.startAt),
            endAt: toLocalInput(todo.endAt),
            tags: (todo.tags ?? []).join(', '),
              notes: todo.notes ?? '',
          summary: todo.summary ?? '',
            status: todo.status,
            type: todo.type ?? 'task',
            estimateMinutes: todo.estimateMinutes === null || todo.estimateMinutes === undefined ? '' : String(todo.estimateMinutes),
            recurrenceFreq: todo.recurrence?.freq ?? '',
            recurrenceInterval: String(todo.recurrence?.interval ?? 1),
            recurrenceUntil: todo.recurrence?.until ?? '',
          },
        })
      }, [])

      const submitEditor = useCallback(async () => {
        if (editor === null) return
        const draft = editor.draft
        if (draft.title.trim() === '') return
        // Create takes `draft`, update takes `patch`; both carry the same fields.
        const body = {
          title: draft.title.trim(),
          projectId: draft.projectId === '' ? null : draft.projectId,
          requesterId: draft.requesterId === '' ? null : draft.requesterId,
          assigneeId: draft.assigneeId === '' ? null : draft.assigneeId,
          priority: draft.priority,
          startAt: fromLocalInput(draft.startAt),
          endAt: fromLocalInput(draft.endAt),
          tags: draft.tags.split(',').map(item => item.trim()).filter(Boolean),
          notes: draft.notes,
          summary: draft.summary ?? '',
          type: draft.type ?? 'task',
          estimateMinutes: Number.isFinite(Number(draft.estimateMinutes)) && Number(draft.estimateMinutes) > 0
            ? Math.round(Number(draft.estimateMinutes))
            : null,
          recurrence: draft.recurrenceFreq === '' || draft.recurrenceFreq === undefined
            ? null
            : {
                freq: draft.recurrenceFreq,
                interval: Math.max(1, Number(draft.recurrenceInterval) || 1),
                until: draft.recurrenceUntil === '' ? null : draft.recurrenceUntil,
              },
          ...(draft.status === undefined ? {} : { status: draft.status }),
        }
        const names = {
          projectName: draft.projectName,
          requesterName: draft.requesterName,
          // A picked owner travels as an id; only free text needs a name.
          assigneeName: draft.assigneeName,
        }
        if (editor.mode === 'create') await mutate('create', { draft: body, ...names })
        else await mutate('update', { id: editor.id, patch: body, ...names })
        setEditor(null)
      }, [editor, mutate])

      const openDispatch = useCallback(async todo => {
        setDispatchState({
          todo, loading: true, suggestion: null, prompt: '', files: [], mode: 'new',
          workspaceId: null, sessionId: null, sessionQuery: '', includeArchived: false, sessionsLoading: false,
        })
        try {
          const [suggestion, preview] = await Promise.all([
            api('suggest', { draft: { projectId: todo.projectId } }),
            api('dispatch.preview', { id: todo.id }),
          ])
          setDispatchState(current => current === null || current.todo.id !== todo.id
            ? current
            : {
                ...current,
                loading: false,
                suggestion,
                prompt: preview.prompt,
                files: (suggestion.files ?? []).map(item => item.path),
                workspaceId: suggestion.workspaceId ?? null,
                sessionId: suggestion.preferredSessionId ?? suggestion.sessionId ?? null,
              })
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
          setDispatchState(null)
        }
      }, [])

      const submitDispatch = useCallback(async () => {
        if (dispatchState === null) return
        const { todo, suggestion, prompt, files, mode } = dispatchState
        setDispatchState({ ...dispatchState, busy: true })
        try {
          const result = await api('dispatch', {
            id: todo.id,
            mode,
            prompt,
            fileRefs: files,
            ...(dispatchState.workspaceId ? { workspaceId: dispatchState.workspaceId } : {}),
            ...(mode === 'session' && dispatchState.sessionId ? { sessionId: dispatchState.sessionId } : {}),
          })
          await load()
          const usedWorkspace = (suggestion?.workspaces ?? []).find(item => item.id === dispatchState.workspaceId)?.title
            ?? T('默认目录')
          // Close the panel and land in the session: the point of dispatching is
          // to watch the work happen, not to read a receipt.
          if (openSession !== null) {
            setDispatchState(null)
            setNotice({ text: T('已派发到「{title}」，正在打开会话', { title: todo.title }), todo: null, previous: null })
            openSession(result.sessionId)
            return
          }
          setDispatchState({
            ...dispatchState,
            busy: false,
            result: { sessionId: result.sessionId, workspace: usedWorkspace },
          })
        } catch (cause) {
          setDispatchState({ ...dispatchState, busy: false })
          setError(cause instanceof Error ? cause.message : String(cause))
        }
      }, [dispatchState, load])

      /** Copy one task into a fresh row and report it in the notice bar. */
      const duplicateTodo = useCallback(async todo => {
        try {
          const result = await api('duplicate', { id: todo.id })
          await load()
          setNotice({ text: T('已复制「{title}」', { title: todo.title }), todo: null, previous: null })
          if ((result.copiedSubtasks ?? 0) > 0) {
            setNotice({ text: T('已复制「{title}」及 {n} 个子任务', { title: todo.title, n: result.copiedSubtasks }), todo: null, previous: null })
          }
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        }
      }, [load])

      /**
       * Advance one task along the lifecycle. The checkbox is the fast path: it
       * finishes an open task and reopens a finished one, while the status menu
       * owns every explicit transition and the review buttons own acceptance.
       * @param todo - the task being changed.
       * @param target - explicit status, or omitted for the checkbox behaviour.
       */
      const setStatus = useCallback(async (todo, target) => {
        const next = target ?? (todo.status === 'done' ? 'todo' : 'done')
        await mutate('update', { id: todo.id, patch: { status: next } })
        setNotice({
          text: `「${todo.title}」→ ${STATUS_LABEL[next] ?? next}`,
          todo,
          previous: todo.status,
        })
      }, [mutate])

      /**
       * Apply one stat card as the active view filter. The cards behave as one
       * radio group: exactly one is always selected, so the mark moves rather
       * than accumulating, and T('全部') is a real selection like any other.
       * @param card - card key that was clicked.
       */
      const applyStat = useCallback(card => {
        setFilter(current => {
          if (card === 'overdue') return { ...current, status: 'open', due: 'overdue' }
          if (card === 'today') return { ...current, status: 'open', due: 'today' }
          if (card === 'unscheduled') return { ...current, status: 'open', due: 'unscheduled' }
          if (card === 'open') return { ...current, status: 'open', due: '' }
          if (card === 'all') return { ...current, status: 'all', due: '' }
          return { ...current, status: card, due: '' }
        })
      }, [])

      /** Show the chat-command cheat sheet so the flow is discoverable. */
      const copyCommandHint = useCallback(async () => {
        const hint = [
          '/todos              列表',
          '/todos done <id>    完成（验收通过）',
          '/todos start <id>   开始',
          '/todos review <id>  转待验收',
          '/todos add <标题>   新增',
        ].join('\n')
        try {
          await navigator.clipboard.writeText(hint)
          setNotice({ text: T('聊天命令已复制到剪贴板'), todo: null, previous: null })
        } catch {
          setNotice({ text: hint, todo: null, previous: null })
        }
      }, [])

      /** Export the store and hand the text to the browser as a download. */
      const exportBackup = useCallback(async format => {
        try {
          if (format === 'markdown') {
            const result = await api('export.markdown')
            downloadText(`todo-${ymd(new Date())}.md`, result.markdown)
            setNotice({ text: T('已导出 Markdown'), todo: null, previous: null })
            return
          }
          const result = await api('export.json')
          downloadText(`todo-backup-${ymd(new Date())}.json`, JSON.stringify(result, null, 2))
          setNotice({ text: T('已导出 JSON 备份'), todo: null, previous: null })
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        }
      }, [])

      /** Validate a chosen backup and show what importing it would do. */
      const previewBackup = useCallback(async () => {
        try {
          const text = await pickTextFile()
          if (text === null) return
          const parsed = JSON.parse(text)
          const plan = await api('import.preview', { backup: parsed })
          setBackupPanel({ step: 'preview', plan, backup: parsed })
        } catch (cause) {
          setBackupPanel({ step: 'preview', plan: null, backup: null, error: cause instanceof Error ? cause.message : String(cause) })
        }
      }, [])

      /** Merge the previewed backup into the store. */
      const applyBackup = useCallback(async () => {
        if (backupPanel?.backup === null || backupPanel?.backup === undefined) return
        try {
          const result = await api('import.apply', { backup: backupPanel.backup })
          await load()
          setBackupPanel({ step: 'done', result })
        } catch (cause) {
          setBackupPanel({ step: 'preview', backup: backupPanel.backup, plan: backupPanel.plan, error: cause instanceof Error ? cause.message : String(cause) })
        }
      }, [backupPanel, load])

      /** Open the recycle bin and read the soft-deleted todos. */
      const openTrash = useCallback(async () => {
        setTrash({ loading: true, todos: [], error: null })
        try {
          const result = await api('deleted.list')
          setTrash({ loading: false, todos: result.todos ?? [], error: null })
        } catch (cause) {
          setTrash({ loading: false, todos: [], error: cause instanceof Error ? cause.message : String(cause) })
        }
      }, [])

      /** Open one todo's audit trail. */
      /** Show one todo's full record. */
      const openDetail = useCallback(todo => {
        setSummaryId(null)
        setDetailId(todo.id)
      }, [])

      /** Show one todo's execution summary on its own. */
      const openSummary = useCallback(todo => {
        setSummaryId(todo.id)
      }, [])

      /** Tick one subtask from the detail panel. */
      const toggleChild = useCallback(async child => {
        const todo = (data?.todos ?? []).find(item => item.id === child.todoId)
        if (todo === undefined) return
        const siblings = (data?.subtasks ?? []).filter(item => item.todoId === child.todoId)
        // `subtask.replace` rewrites the whole list: it needs every sibling, in
        // order, with the toggled one flipped.
        await mutate('subtask.replace', {
          todoId: child.todoId,
          items: siblings.map(item => ({
            id: item.id,
            text: item.text,
            done: item.id === child.id ? !item.done : item.done,
          })),
        })
      }, [data, mutate])

      /** Load the stored report settings and the polish catalogue once. */
      const loadReportOptions = useCallback(async () => {
        try {
          const result = await api('report.options', {})
          setReportCfg(result?.options ?? {})
        } catch {
          // The defaults are enough when the host refuses or the action is absent.
          setReportCfg(current => current ?? {})
        }
        try {
          setPolishInfo(await api('report.polishInfo', {}))
        } catch {
          // An older host has no polish: the panel simply hides the controls.
          setPolishInfo({ available: false, modes: [], strengths: [], models: [], defaultRoute: null })
        }
      }, [])

      useEffect(() => {
        void loadReportOptions()
      }, [loadReportOptions])

      /** Build a report for the given kind and show it. */
      /** Load every saved report, newest period first. */
      const loadSavedReports = useCallback(async () => {
        try {
          const result = await api('report.list', {})
          setSavedReports(result?.reports ?? [])
        } catch {
          // An older host has no saved reports; the section simply stays empty.
          setSavedReports([])
        }
      }, [])

      useEffect(() => {
        void loadSavedReports()
      }, [loadSavedReports])

      /**
       * Store one document for its period.
       *
       * The document is passed in rather than read from state: a report is saved
       * the instant it is generated, before the state update has landed.
       * @param kind - `weekly` or `monthly`.
       * @param built - the generated document.
       * @param polish - the polished version to store alongside it, or null.
       * @param quiet - true when saving is a side effect rather than the user's action.
       */
      const persistReport = useCallback(async (kind, built, polish, quiet) => {
        if (built === null || built === undefined) return
        if (quiet !== true) setSavingReport(true)
        try {
          await api('report.save', {
            kind,
            markdown: built.markdown,
            fromDay: built.range?.fromDay,
            toDay: built.range?.toDay,
            polished: polish?.markdown ?? null,
            polishMode: polish?.mode ?? null,
            polishModel: polish === null || polish === undefined ? null : `${polish.provider}/${polish.model}`,
          })
          if (quiet !== true) setNotice({ text: T('报告已保存'), todo: null, previous: null })
          await loadSavedReports()
        } catch (cause) {
          // A failed auto-save must not look like a failed generation.
          if (quiet === true) {
            setNotice({ text: T('报告已生成，但自动保存失败'), todo: null, previous: null })
          } else {
            setError(cause instanceof Error ? cause.message : String(cause))
          }
        } finally {
          if (quiet !== true) setSavingReport(false)
        }
      }, [loadSavedReports])

      /** Save the document currently on screen. */
      const saveCurrentReport = useCallback(async (kind, options) => {
        await persistReport(kind, reportDocs[kind], polishedDocs[kind], false)
        void options
      }, [persistReport, reportDocs, polishedDocs])

      const generateReport = useCallback(async (kind, options) => {
        setReportLoading(true)
        try {
          const result = await api('report.build', { kind, options })
          setReportDocs(current => ({ ...current, [kind]: result }))
          setReportCfg(result?.options ?? options)
          // The previous polish described the previous document of this kind only.
          setPolishedDocs(current => ({ ...current, [kind]: null }))
          // Saving is part of generating: a report nobody can reopen is not kept.
          await persistReport(kind, result, null, true)
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setReportLoading(false)
        }
      }, [persistReport])

      /** Persist the settings, and use the generated document as feedback. */
      const saveReportOptions = useCallback(async (kind, options) => {
        setReportLoading(true)
        try {
          const result = await api('report.build', { kind, options, save: true })
          setReportDocs(current => ({ ...current, [kind]: result }))
          setReportCfg(result?.options ?? options)
          setPolishedDocs(current => ({ ...current, [kind]: null }))
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setReportLoading(false)
        }
      }, [])

      /** Rewrite the current document with the model; the original stays visible. */
      const polishReport = useCallback(async (kind, options) => {
        const target = reportDocs[kind]
        if (target === null || target === undefined) return
        setPolishing(true)
        try {
          const result = await api('report.polish', { markdown: target.markdown, options })
          setPolishedDocs(current => ({ ...current, [kind]: result }))
          // The polished text is what the user chose to keep, so it is stored with
          // the report rather than living only in this tab.
          await persistReport(kind, target, result, true)
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
          setNotice({ text: T('润色失败，已保留原文'), todo: null, previous: null })
        } finally {
          setPolishing(false)
        }
      }, [reportDocs, persistReport])

      /**
       * Open one saved report in a dialog.
       *
       * Reading a saved period must not disturb the report being edited, so the
       * record is shown over the view rather than loaded into it.
       */
      const openSavedReport = useCallback(async id => {
        try {
          const record = await api('report.get', { id })
          setViewingReport(record)
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        }
      }, [])

      /** Forget one saved report. */
      const deleteSavedReport = useCallback(async id => {
        try {
          await api('report.delete', { id })
          setViewingReport(current => (current?.id === id ? null : current))
          await loadSavedReports()
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        }
      }, [loadSavedReports])

      /** Put a generated report on the clipboard. */
      const copyReport = useCallback(async markdown => {
        try {
          await navigator.clipboard.writeText(markdown)
          setNotice({ text: T('已复制到剪贴板'), todo: null, previous: null })
        } catch {
          setNotice({ text: T('复制失败，请手动选择'), todo: null, previous: null })
        }
      }, [])

      const openHistory = useCallback(async todo => {
        setHistoryPanel({ todo, loading: true, entries: [], error: null })
        try {
          const result = await api('history.list', { todoId: todo.id })
          setHistoryPanel(current => current === null || current.todo.id !== todo.id
            ? current
            : { ...current, loading: false, entries: result.entries ?? [] })
        } catch (cause) {
          setHistoryPanel(current => current === null
            ? current
            : { ...current, loading: false, error: cause instanceof Error ? cause.message : String(cause) })
        }
      }, [])

      /** Open the project settings panel and load the bindable workspaces. */
      const openProjectPanel = useCallback(async () => {
        setProjectPanel({ loading: true, workspaces: [], error: null, showArchived: false })
        try {
          const result = await api('workspaces')
          setProjectPanel({ loading: false, workspaces: result.workspaces ?? [], error: null, showArchived: false })
        } catch (cause) {
          setProjectPanel({ loading: false, workspaces: [], error: cause instanceof Error ? cause.message : String(cause), showArchived: false })
        }
      }, [])

      /** Move one todo to another status from the board. */
      const moveTodo = useCallback(async (id, status) => {
        const todo = (data?.todos ?? []).find(item => item.id === id)
        if (todo === undefined || todo.status === status) return
        await mutate('update', { id, patch: { status } })
      }, [data, mutate])

      /** Group todos by one field for the load views and the report bars. */
      const groupBy = useCallback((list, keyOf, fallbackLabel) => {
        const buckets = new Map()
        for (const todo of list) {
          const key = keyOf(todo) ?? ''
          if (!buckets.has(key)) buckets.set(key, [])
          buckets.get(key).push(todo)
        }
        return [...buckets.entries()]
          .map(([key, todos]) => {
            const open = todos.filter(todo => todo.status !== 'done' && todo.status !== 'closed')
            return {
              key,
              label: key === '' ? T(fallbackLabel) : key,
              todos,
              open: open.length,
              pending: todos.filter(todo => todo.status === 'todo').length,
              doing: todos.filter(todo => todo.status === 'doing').length,
              done: todos.filter(todo => todo.status === 'done').length,
              overdue: open.filter(todo => typeof todo.endAt === 'string' && todo.endAt.slice(0, 10) < today).length,
            }
          })
          .sort((left, right) => right.open - left.open || left.label.localeCompare(right.label))
      }, [today])

      /** Every aggregate the report view draws. */
      const report = useMemo(() => {
        const allTodos = data?.todos ?? []
        const todos = allTodos.filter(todo => todo.deletedAt == null)
        const open = todos.filter(todo => todo.status !== 'done' && todo.status !== 'closed')
        const byProject = groupBy(todos, todo => maps.projects.get(todo.projectId)?.name ?? '', '无项目')
        const byAssignee = groupBy(todos, todo => entityName(maps.assignees.get(todo.assigneeId)), '未指派')
        const byPriority = ['P0', 'P1', 'P2', 'P3'].map(priority => ({
          label: priority,
          value: open.filter(todo => todo.priority === priority).length,
          color: priorityColor(priority),
        }))
        const completionOf = group => group.open + group.done === 0 ? 0 : Math.round((group.done / (group.open + group.done)) * 100)
        const days = Array.from({ length: 14 }, (_, index) => {
          const day = ymd(addDays(new Date(), index - 13))
          return { day: day.slice(5), value: todos.filter(todo => typeof todo.endAt === 'string' && todo.endAt.slice(0, 10) === day).length }
        })
        const trend = Array.from({ length: 14 }, (_, index) => {
          const day = ymd(addDays(new Date(), index - 13))
          return day
        })
        const createdSeries = trend.map(day => todos.filter(todo => typeof todo.createdAt === 'string' && todo.createdAt.slice(0, 10) === day).length)
        const doneSeries = trend.map(day => todos.filter(todo => typeof todo.completedAt === 'string' && todo.completedAt.slice(0, 10) === day).length)
        const heatDays = Array.from({ length: 28 }, (_, index) => {
          const day = ymd(addDays(new Date(), index - 27))
          return { day: day.slice(5), value: todos.filter(todo => typeof todo.endAt === 'string' && todo.endAt.slice(0, 10) === day).length }
        })
        const byType = ['task', 'defect', 'feature', 'improvement'].map(type => ({
          label: TYPE_LABEL[type],
          value: todos.filter(todo => (todo.type ?? 'task') === type).length,
          color: type === 'defect' ? 'var(--dsw-alias-state-error-primary)'
            : type === 'feature' ? 'var(--dsw-alias-brand-primary)'
              : type === 'improvement' ? 'var(--dsw-alias-state-warn-primary)'
                : 'var(--dsw-alias-label-secondary)',
        })).filter(row => row.value > 0)

        // Estimate accuracy: compare the estimated minutes against the real span
        // from creation to completion, over finished tasks that declared one.
        const estimated = todos.filter(todo => todo.estimateMinutes !== null && todo.estimateMinutes !== undefined
          && typeof todo.completedAt === 'string' && typeof todo.createdAt === 'string')
        const elapsedOf = todo => Math.round((Date.parse(todo.completedAt) - Date.parse(todo.createdAt)) / 60000)
        const sumEstimate = estimated.reduce((sum, todo) => sum + todo.estimateMinutes, 0)
        const sumElapsed = estimated.reduce((sum, todo) => sum + Math.max(0, elapsedOf(todo)), 0)

        // On-time rate: finished rows whose completion did not exceed their due date.
        const withDue = todos.filter(todo => todo.status === 'done'
          && typeof todo.completedAt === 'string' && typeof todo.endAt === 'string')
        const onTime = withDue.filter(todo => todo.completedAt.slice(0, 10) <= todo.endAt.slice(0, 10)).length

        return {
          byProject,
          byAssignee,
          byPriority,
          byType,
          estimate: {
            count: estimated.length,
            sumEstimate,
            sumElapsed,
            accuracy: sumEstimate === 0 ? null : Math.round((sumElapsed / sumEstimate) * 100),
          },
          onTime: {
            total: withDue.length,
            rate: withDue.length === 0 ? null : Math.round((onTime / withDue.length) * 100),
          },
          completionOf,
          heatDays,
          series: [
            { label: '新建', values: createdSeries, color: 'var(--dsw-alias-brand-primary)' },
            { label: '完成', values: doneSeries, color: 'var(--dsw-alias-state-success-primary)' },
          ],
          counts: {
            total: todos.length,
            open: open.length,
            doing: todos.filter(todo => todo.status === 'doing').length,
            review: todos.filter(todo => todo.status === 'in_review').length,
            done: todos.filter(todo => todo.status === 'done').length,
            overdue: stats.overdue,
            unscheduled: stats.unscheduled,
          },
        }
      }, [data, maps, groupBy, stats.overdue, stats.unscheduled])

      const projectOptions = (data?.projects ?? []).filter(item => !item.archived)

      const requesterOptions = (data?.requesters ?? []).filter(item => !item.archived)
      const assigneeOptions = (data?.assignees ?? []).filter(item => !item.archived)

      return h('div', { style: css.root },
        h(RowActionStyles),
        error !== null && h('div', {
          style: {
            padding: '8px 12px',
            borderRadius: 8,
            border: '1px solid var(--dsw-alias-state-error-primary)',
            color: 'var(--dsw-alias-state-error-primary)',
            fontSize: 12,
          },
        }, error),

        h('div', { style: css.stats },
          h(Stat, { label: T('未完成'), value: stats.open, card: 'open', active: filter.status === 'open' && filter.due === '', onSelect: applyStat }),
          h(Stat, { label: T('进行中'), value: stats.doing, color: 'var(--dsw-alias-state-warn-primary)', card: 'doing', active: filter.status === 'doing', onSelect: applyStat }),
          h(Stat, { label: T('待验收'), value: stats.review, color: 'var(--dsw-alias-brand-primary)', card: 'in_review', active: filter.status === 'in_review', onSelect: applyStat }),
          h(Stat, { label: T('已完成'), value: stats.done, color: 'var(--dsw-alias-state-success-primary)', card: 'done', active: filter.status === 'done', onSelect: applyStat }),
          h(Stat, { label: T('已逾期'), value: stats.overdue, color: 'var(--dsw-alias-state-error-primary)', card: 'overdue', active: filter.due === 'overdue', onSelect: applyStat }),
          h(Stat, { label: T('今日到期'), value: stats.dueToday, color: 'var(--dsw-alias-state-warn-primary)', card: 'today', active: filter.due === 'today', onSelect: applyStat }),
          h(Stat, { label: T('未排期'), value: stats.unscheduled, color: 'var(--dsw-alias-label-secondary)', card: 'unscheduled', active: filter.due === 'unscheduled', onSelect: applyStat }),
          h(Stat, { label: T('全部'), value: stats.total, card: 'all', active: filter.status === 'all' && filter.due === '', onSelect: applyStat })),

        notice !== null && h('div', {
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '7px 12px',
            borderRadius: 8,
            border: '1px solid var(--dsw-alias-border-l1)',
            background: 'var(--dsw-alias-bg-layer-2)',
            fontSize: 12,
          },
        },
          h('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, notice.text),
          notice.todo !== null && h('button', {
            style: { ...css.ghost, height: 24, color: 'var(--dsw-alias-brand-primary)' },
            onClick: () => {
              void setStatus(notice.todo, notice.previous)
              setNotice(null)
            },
          }, T('撤销')),
          h('button', { style: { ...css.ghost, height: 24 }, className: 'dsh-todo-quiet', onClick: () => setNotice(null) }, T('知道了'))),

        /* A stopped reminder never fires, and nothing on the list shows it. Say so,
           and offer the repair the host action performs. */
        (data?.reminders?.stopped ?? 0) > 0 && h('div', {
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '7px 12px',
            borderRadius: 8,
            border: '1px solid var(--dsw-alias-state-warn-primary)',
            background: 'var(--dsw-alias-bg-layer-2)',
            fontSize: 12,
            color: 'var(--dsw-alias-state-warn-primary)',
          },
        },
          h('span', { style: { flex: 1, minWidth: 0 } },
            T('{n} 条到期提醒已被停止（通常是承载它的会话被归档了），到期不会通知。', { n: data.reminders.stopped })),
          h('button', {
            type: 'button',
            style: { ...css.ghost, height: 24, color: 'var(--dsw-alias-brand-primary)' },
            disabled: repairing === true,
            onClick: () => {
              setRepairing(true)
              void api('reminders.repair', {})
                .then(result => {
                  setNotice({
                    text: T('已恢复 {n} 条到期提醒', { n: result?.repaired ?? 0 }),
                    todo: null,
                    previous: null,
                  })
                })
                .catch(cause => setError(cause instanceof Error ? cause.message : String(cause)))
                .finally(() => {
                  setRepairing(false)
                  void load()
                })
            },
          }, repairing === true ? T('修复中…') : T('重新启用'))),

        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
          h(ViewTabs, { view, onChange: setView }),
          (view === 'week' || view === 'month' || view === 'gantt') && h('div', {
            style: { display: 'flex', alignItems: 'center', gap: 4, marginLeft: 'auto' },
          },
            h('button', {
              type: 'button',
              className: 'dsh-todo-quiet',
              style: { ...css.ghostMuted, height: 24, padding: '0 8px' },
              onClick: () => setAnchor(view === 'month'
                ? new Date(anchor.getFullYear(), anchor.getMonth() - 1, 1)
                : addDays(anchor, view === 'week' ? -7 : -14)),
            }, '‹'),
            h('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', minWidth: 74, textAlign: 'center' } },
              view === 'month'
                ? T('{y} 年 {m} 月', { y: anchor.getFullYear(), m: anchor.getMonth() + 1 })
                : T('{a} 起', { a: ymd(view === 'week' ? weekStart(anchor) : addDays(anchor, -7)) })),
            h('button', {
              type: 'button',
              className: 'dsh-todo-quiet',
              style: { ...css.ghostMuted, height: 24, padding: '0 8px' },
              onClick: () => setAnchor(view === 'month'
                ? new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1)
                : addDays(anchor, view === 'week' ? 7 : 14)),
            }, '›'),
            h('button', {
              type: 'button',
              className: 'dsh-todo-quiet',
              style: { ...css.ghostMuted, height: 24, padding: '0 8px' },
              onClick: () => setAnchor(new Date()),
            }, T('今天')))),

        h('div', { style: css.bar },
          h('input', {
            style: { ...css.input, flex: '1 1 160px' },
            placeholder: T('搜索标题 / 备注 / 标签'),
            value: filter.q,
            onChange: event => setFilter({ ...filter, q: event.target.value }),
          }),
          h('select', {
            style: css.input,
            value: filter.status,
            onChange: event => setFilter({ ...filter, status: event.target.value }),
          },
            h('option', { value: 'open' }, T('未完成')),
            h('option', { value: 'all' }, T('全部')),
            ...Object.entries(STATUS_LABEL).map(([value, label]) => h('option', { key: value, value }, T(label)))),
          h('select', {
            style: css.input,
            value: filter.projectId,
            onChange: event => setFilter({ ...filter, projectId: event.target.value }),
          },
            h('option', { value: '' }, T('全部项目')),
            ...projectOptions.map(item => h('option', { key: item.id, value: item.id }, item.name))),
          h('select', {
            style: css.input,
            value: filter.requesterId,
            onChange: event => setFilter({ ...filter, requesterId: event.target.value }),
          },
            h('option', { value: '' }, T('全部需求人')),
            ...requesterOptions.map(item => h('option', { key: item.id, value: item.id }, entityName(item)))),
          h('select', {
            style: css.input,
            value: filter.assigneeId,
            onChange: event => setFilter({ ...filter, assigneeId: event.target.value }),
          },
            h('option', { value: '' }, T('全部负责人')),
            ...assigneeOptions.map(item => h('option', { key: item.id, value: item.id }, entityName(item)))),
          h('select', {
            style: css.input,
            value: filter.priority,
            onChange: event => setFilter({ ...filter, priority: event.target.value }),
          },
            h('option', { value: '' }, T('全部优先级')),
            ...Object.keys(PRIORITY_LABEL).map(value => h('option', { key: value, value }, value))),
          h('select', {
            style: css.input,
            value: filter.due,
            title: T('按截止时间筛选'),
            onChange: event => setFilter({ ...filter, due: event.target.value }),
          },
            h('option', { value: '' }, T('全部截止')),
            h('option', { value: 'unscheduled' }, T('未排期（无截止）')),
            h('option', { value: 'overdue' }, T('已逾期')),
            h('option', { value: 'today' }, T('今日到期'))),
          h('select', {
            style: css.input,
            value: filter.type,
            onChange: event => setFilter({ ...filter, type: event.target.value }),
          },
            h('option', { value: '' }, T('全部类型')),
            ...['task', 'defect', 'feature', 'improvement'].map(value =>
              h('option', { key: value, value }, T(TYPE_LABEL[value] ?? value)))),
          h('button', { style: css.primary, onClick: openCreate }, T('＋ 新增待办事项')),
          h('button', {
            style: css.ghostMuted,
            className: 'dsh-todo-quiet',
            title: T('在对话里输入 /todos 完成 验收 新增'),
            onClick: () => { void copyCommandHint() },
          }, T('聊天命令')),
          h('button', { style: css.ghostMuted, title: T('管理项目名称与默认工作区'), onClick: () => { void openProjectPanel() } }, T('项目设置')),
          h('button', {
            style: css.ghostMuted,
            className: 'dsh-todo-quiet',
            title: T('导出备份或从备份导入'),
            onClick: () => setBackupPanel({ step: 'choose', plan: null, backup: null }),
          }, T('备份')),
          h('button', {
            style: css.ghostMuted,
            className: 'dsh-todo-quiet',
            title: T('回收站：恢复或永久删除已删除的待办事项'),
            onClick: () => { void openTrash() },
          }, (stats.deleted > 0 ? T('回收站 {n}', { n: stats.deleted }) : T('回收站')))),

        // Explicit filter read-out: whatever a card is doing visually, the active
        // filter and its clear action are always spelled out here.
        h('div', {
          style: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, minHeight: 18 },
        },
          h('span', { style: { color: 'var(--dsw-alias-label-secondary)' } },
            T('筛选中：{what}', { what: filterLabel(filter) })),
          (filter.status !== 'open' || filter.due !== '') && h('button', {
            style: { ...css.ghostMuted, height: 22, color: 'var(--dsw-alias-brand-primary)' },
            onClick: () => setFilter(current => ({ ...current, status: 'all', due: '' })),
          }, T('清除筛选')),
          h('span', {
            style: { marginLeft: 'auto', fontSize: 10, color: 'var(--dsw-alias-label-secondary)', opacity: 0.7 },
            title: T('客户端构建标记（用于确认是否加载了最新版本）'),
          }, T('{build} · 负责人 {n}', { build: BUILD, n: assigneeOptions.length }))),

        data === null && h('div', { style: { color: 'var(--dsw-alias-label-secondary)' } }, T('加载中…')),

        view === 'list' && [
              ...rows.map(todo => {
              const project = maps.projects.get(todo.projectId)
              const assignee = maps.assignees.get(todo.assigneeId)
              const requester = maps.requesters.get(todo.requesterId)
              const children = maps.subtasksByTodo.get(todo.id) ?? []
              const doneChildren = children.filter(item => item.done).length
              const day = typeof todo.endAt === 'string' ? todo.endAt.slice(0, 10) : ''
              const overdue = todo.status !== 'done' && todo.status !== 'closed' && day !== '' && day < today
              const dueToday = todo.status !== 'done' && todo.status !== 'closed' && day === today
              const tone = overdue
                ? 'var(--dsw-alias-state-error-primary)'
                : dueToday
                  ? 'var(--dsw-alias-state-warn-primary)'
                  : 'var(--dsw-alias-label-secondary)'
              const finished = todo.status === 'done' || todo.status === 'closed'
              return h('div', {
                key: todo.id,
                className: 'dsh-todo-row-open',
                style: { ...css.row, ...css.rowOpen, ...(overdue ? { borderColor: 'var(--dsw-alias-state-error-primary)' } : {}) },
                // The row itself is the way into the record; the controls inside it
                // stop the click so they keep their own meaning.
                onClick: () => openDetail(todo),
              },
                h('div', {
                  style: {
                    ...css.check,
                    ...(finished ? { background: 'var(--dsw-alias-state-success-primary)', borderColor: 'var(--dsw-alias-state-success-primary)' } : {}),
                  },
                  title: finished ? T('重新打开（回到待办）') : T('标记为已完成'),
                  onClick: event => { event.stopPropagation(); void setStatus(todo) },
                }),
                h('div', { style: css.rowMain },
                  h('div', { style: { ...css.rowTitle, ...(finished ? { textDecoration: 'line-through', opacity: 0.6 } : {}) } }, todo.title),
                  h('div', { style: css.rowMeta },
                    h('span', { onClick: event => event.stopPropagation() },
                      h(StatusChip, {
                        status: todo.status,
                        onChange: next => { void setStatus(todo, next) },
                      })),
                    project !== undefined && h(Chip, null, project.name),
                    requester !== undefined && h(Chip, null, T('需求 {name}', { name: entityName(requester) })),
                    assignee !== undefined && h(Chip, null, T('负责 {name}', { name: entityName(assignee) })),
                    h(Chip, { style: { color: todo.priority === 'P0' ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-label-secondary)' } }, todo.priority),
                    children.length > 0 && h(Chip, null, T('子任务 {done}/{total}', { done: doneChildren, total: children.length })),
                    (todo.summary ?? '') !== '' && h(Chip, {
                      style: { color: 'var(--dsw-alias-state-success-primary)', cursor: 'pointer' },
                      title: T('打开完整摘要'),
                      onClick: event => { event.stopPropagation(); openSummary(todo) },
                    }, T('有摘要')),
                    day === ''
                      ? h(Chip, { style: { color: 'var(--dsw-alias-label-secondary)' } }, T('未排期'))
                      : h('span', { style: { color: tone } }, `${overdue ? T('已逾期 · ') : dueToday ? T('今日到期 · ') : ''}${day}`))),
                h('span', { onClick: event => event.stopPropagation() },
                  h(RowActions, {
                  todo,
                  onDispatch: openDispatch,
                  onAccept: current => { void setStatus(current, 'done') },
                  onReject: current => { void setStatus(current, 'doing') },
                  onEdit: openEdit,
                  onHistory: openHistory,
                  onDuplicate: current => { void duplicateTodo(current) },
                  onRemove: current => { void mutate('remove', { id: current.id }) },
                }))
              )
            }),
        ],

        view === 'board' && h(BoardView, {
          todos: visible,
          projectName: todo => maps.projects.get(todo.projectId)?.name ?? null,
          onMove: (id, status) => { void moveTodo(id, status) },
          onOpen: openDetail,
        }),

        view === 'week' && h(WeekView, { todos: visible, anchor, onOpen: openDetail }),

        view === 'month' && h(MonthView, {
          todos: visible,
          anchor,
          selectedDay,
          onSelectDay: setSelectedDay,
          onOpen: openDetail,
        }),

        view === 'person' && h(GroupView, {
          groups: groupBy(visible, todo => entityName(maps.assignees.get(todo.assigneeId)), '未指派'),
          nameHeader: T('负责人'),
          emptyText: '没有可统计的负责人',
        }),

        view === 'project' && h(GroupView, {
          groups: groupBy(visible, todo => maps.projects.get(todo.projectId)?.name ?? '', '无项目'),
          nameHeader: T('项目'),
          emptyText: '没有可统计的项目',
        }),

        view === 'gantt' && h(GanttView, { todos: visible, anchor, onOpen: openDetail }),

        (view === 'weekly' || view === 'monthly') && h(ReportDocBody, {
          kind: view,
          cfg: reportCfg ?? {},
          doc: reportDoc,
          loading: reportLoading,
          polishInfo,
          polished,
          polishing,
          onChange: next => setReportCfg(next),
          onGenerate: options => { void generateReport(view, options) },
          onSave: options => { void saveReportOptions(view, options) },
          onPolish: options => { void polishReport(view === 'monthly' ? 'monthly' : 'weekly', options) },
          onClearPolish: () => setPolishedDocs(current => ({ ...current, [view === 'monthly' ? 'monthly' : 'weekly']: null })),
          onCopy: markdown => { void copyReport(markdown) },
          savedReports,
          savingReport,
          settingsOpen: reportSettingsOpen,
          onToggleSettings: () => setReportSettingsOpen(open => !open),
          onSaveReport: options => { void saveCurrentReport(view, options) },
          onOpenSaved: id => { void openSavedReport(id) },
          onDeleteSaved: id => { void deleteSavedReport(id) },
        }),

        viewingReport !== null && h(ReportViewer, {
          record: viewingReport,
          onClose: () => setViewingReport(null),
          onCopy: text => { void copyReport(text) },
          onDelete: id => { void deleteSavedReport(id) },
        }),

        view === 'report' && h('div', {
          style: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 },
        },
          h(ReportCard, { title: T('状态分布') },
            h(Donut, {
              segments: [
                { label: '待办', value: report.counts.open - report.counts.doing - report.counts.review, color: 'var(--dsw-alias-label-secondary)' },
                { label: '进行中', value: report.counts.doing, color: 'var(--dsw-alias-state-warn-primary)' },
                { label: '待验收', value: report.counts.review, color: 'var(--dsw-alias-brand-primary)' },
                { label: '已完成', value: report.counts.done, color: 'var(--dsw-alias-state-success-primary)' },
              ],
            })),
          h(ReportCard, { title: T('项目完成率') },
            h(BarList, {
              rows: report.byProject.slice(0, 6).map(group => ({
                label: group.label,
                value: report.completionOf(group),
                display: `${report.completionOf(group)}%`,
                color: 'var(--dsw-alias-state-success-primary)',
              })),
              emptyText: '还没有项目数据',
            })),
          h(ReportCard, { title: T('负责人负载') },
            h(BarList, {
              rows: report.byAssignee.slice(0, 6).map(group => ({
                label: group.label,
                value: group.open,
                display: String(group.open),
                color: 'var(--dsw-alias-state-warn-primary)',
              })),
              emptyText: '还没有负责人数据',
            })),
          h(ReportCard, { title: T('负责人完成') },
            h(BarList, {
              rows: report.byAssignee.slice(0, 6).map(group => ({
                label: group.label,
                value: report.completionOf(group),
                display: `${report.completionOf(group)}%`,
                color: 'var(--dsw-alias-state-success-primary)',
              })),
              emptyText: '还没有负责人数据',
            })),
          h(ReportCard, { title: T('创建 vs 完成趋势（近 14 天）') },
            h(TrendChart, { series: report.series })),
          h(ReportCard, { title: T('优先级分布') },
            h(BarList, {
              rows: report.byPriority.map(row => ({ ...row, display: String(row.value) })),
              emptyText: '没有未完成任务',
            })),
          h(ReportCard, { title: T('逾期统计') },
            h('div', { style: { display: 'flex', gap: 16 } },
              h('div', null,
                h('div', { style: { fontSize: 24, fontWeight: 700, color: 'var(--dsw-alias-state-error-primary)' } }, report.counts.overdue),
                h('div', { style: { fontSize: 10.5, color: 'var(--dsw-alias-label-secondary)' } }, T('已逾期'))),
              h('div', null,
                h('div', { style: { fontSize: 24, fontWeight: 700 } },
                  report.counts.open === 0 ? '0%' : `${Math.round((report.counts.overdue / report.counts.open) * 100)}%`),
                h('div', { style: { fontSize: 10.5, color: 'var(--dsw-alias-label-secondary)' } }, T('逾期率'))))),
          h(ReportCard, { title: T('未排期统计') },
            h('div', { style: { display: 'flex', gap: 16 } },
              h('div', null,
                h('div', { style: { fontSize: 24, fontWeight: 700, color: 'var(--dsw-alias-label-secondary)' } }, report.counts.unscheduled),
                h('div', { style: { fontSize: 10.5, color: 'var(--dsw-alias-label-secondary)' } }, T('未设置截止'))),
              h('div', null,
                h('div', { style: { fontSize: 24, fontWeight: 700 } },
                  report.counts.open === 0 ? '0%' : `${Math.round((report.counts.unscheduled / report.counts.open) * 100)}%`),
                h('div', { style: { fontSize: 10.5, color: 'var(--dsw-alias-label-secondary)' } }, T('占未完成'))),
              h('div', { style: { fontSize: 10.5, color: 'var(--dsw-alias-label-secondary)', maxWidth: 200, lineHeight: 1.7 } },
                T('这些待办没有到期提醒，补上截止时间后会自动创建自动化任务。')))),
          h(ReportCard, { title: T('到期热力（近 28 天）') },
            h(Heatmap, { days: report.heatDays })),
          h(ReportCard, { title: T('类型分布') },
            h(BarList, {
              rows: report.byType.map(row => ({ ...row, display: String(row.value) })),
              emptyText: '没有任务',
            })),
          h(ReportCard, { title: T('预估 vs 实际') },
            h('div', { style: { display: 'flex', gap: 16, alignItems: 'baseline' } },
              h('div', null,
                h('div', { style: { fontSize: 22, fontWeight: 700 } },
                  report.estimate.accuracy === null ? '—' : `${report.estimate.accuracy}%`),
                h('div', { style: { fontSize: 10.5, color: 'var(--dsw-alias-label-secondary)' } }, T('实际 / 预估'))),
              h('div', null,
                h('div', { style: { fontSize: 13, fontWeight: 600 } }, `${report.estimate.sumEstimate} / ${report.estimate.sumElapsed}`),
                h('div', { style: { fontSize: 10.5, color: 'var(--dsw-alias-label-secondary)' } }, T('分钟（预估 / 实际）'))),
              h('div', null,
                h('div', { style: { fontSize: 22, fontWeight: 700, color: 'var(--dsw-alias-state-success-primary)' } },
                  report.onTime.rate === null ? '—' : `${report.onTime.rate}%`),
                h('div', { style: { fontSize: 10.5, color: 'var(--dsw-alias-label-secondary)' } },
                  T('按时完成率（{n} 条）', { n: report.onTime.total })))))),

        // Every view says "nothing here" exactly once: list, by-person, by-project
        // and gantt carry their own notice, so the shared one covers only the
        // views that would otherwise render an empty frame.
        view === 'list' && visible.length === 0 && data !== null && h(ViewEmpty, {
          text: '没有符合条件的待办事项，点右上「＋ 新增待办事项」开始。',
        }),

        (view === 'board' || view === 'week' || view === 'month')
          && visible.length === 0 && data !== null && h(ViewEmpty, {
            text: '没有符合条件的待办事项，点右上「＋ 新增待办事项」开始。',
          }),

        editor !== null && h(Modal, {
          title: editor.mode === 'create' ? T('新增待办事项') : T('编辑待办事项'),
          onClose: () => setEditor(null),
          confirmText: editor.mode === 'create' ? T('保存') : T('保存修改'),
          onConfirm: () => { void submitEditor() },
          body: h('div', null,
            h('div', { style: css.form },
              h(Field, { label: T('任务目标 *'), full: true },
                h('textarea', {
                  style: {
                    ...css.input,
                    width: '100%',
                    height: 60,
                    padding: 8,
                    resize: 'vertical',
                    fontFamily: 'inherit',
                    lineHeight: 1.6,
                  },
                  autoFocus: true,
                  value: editor.draft.title,
                  placeholder: T('一句话描述要完成的事'),
                  onChange: event => setEditor({ ...editor, draft: { ...editor.draft, title: event.target.value } }),
                })),
              h(Field, { label: T('所属项目') },
                h('input', {
                  style: css.input,
                  list: 'todo-projects',
                  placeholder: T('选择或输入新项目'),
                  value: editor.draft.projectName !== '' ? editor.draft.projectName : (maps.projects.get(editor.draft.projectId)?.name ?? ''),
                  onChange: event => setEditor({
                    ...editor,
                    draft: { ...editor.draft, projectName: event.target.value, projectId: '' },
                  }),
                })),
              h(Field, { label: T('需求人') },
                h('input', {
                  style: css.input,
                  list: 'todo-requesters',
                  placeholder: T('选择或输入新需求人'),
                  value: editor.draft.requesterName !== '' ? editor.draft.requesterName : entityName(maps.requesters.get(editor.draft.requesterId)),
                  onChange: event => setEditor({
                    ...editor,
                    draft: { ...editor.draft, requesterName: event.target.value, requesterId: '' },
                  }),
                })),
              h(Field, { label: T('负责人') },
                // Defaults to me but stays editable: the id carries the owner and
                // the box shows its name, exactly like the requester field.
                h('input', {
                  style: css.input,
                  list: 'todo-assignees',
                  placeholder: T('选择或输入新负责人'),
                  value: editor.draft.assigneeId !== ''
                    ? entityName(maps.assignees.get(editor.draft.assigneeId))
                    : (editor.draft.assigneeName !== '' ? editor.draft.assigneeName : ''),
                  onChange: event => setEditor({
                    ...editor,
                    draft: { ...editor.draft, assigneeName: event.target.value, assigneeId: '' },
                  }),
                })),
              h(Field, { label: T('优先级') },
                h('select', {
                  style: css.input,
                  value: editor.draft.priority,
                  onChange: event => setEditor({ ...editor, draft: { ...editor.draft, priority: event.target.value } }),
                }, ...Object.keys(PRIORITY_LABEL).map(value => h('option', { key: value, value }, value)))),
              h(Field, { label: T('开始时间') },
                h(DateTimePicker, {
                  value: editor.draft.startAt,
                  placeholder: T('未设置'),
                  onChange: next => setEditor({ ...editor, draft: { ...editor.draft, startAt: next } }),
                })),
              h(Field, { label: T('截止时间（到期提醒）') },
                h(DateTimePicker, {
                  value: editor.draft.endAt,
                  placeholder: T('未设置'),
                  onChange: next => setEditor({ ...editor, draft: { ...editor.draft, endAt: next } }),
                })),
              h(Field, { label: T('标签（逗号分隔）'), full: true },
                h('input', {
                  style: css.input,
                  value: editor.draft.tags,
                  placeholder: T('发布, 文档'),
                  onChange: event => setEditor({ ...editor, draft: { ...editor.draft, tags: event.target.value } }),
                })),
              h(Field, { label: T('类型') },
                h('select', {
                  style: css.input,
                  value: editor.draft.type ?? 'task',
                  onChange: event => setEditor({ ...editor, draft: { ...editor.draft, type: event.target.value } }),
                }, ...['task', 'defect', 'feature', 'improvement'].map(value =>
                  h('option', { key: value, value }, T(TYPE_LABEL[value] ?? value))))),
              h(Field, { label: T('预估工时（分钟）') },
                h('input', {
                  style: css.input,
                  type: 'number',
                  min: 0,
                  step: 15,
                  placeholder: T('留空表示不预估'),
                  value: editor.draft.estimateMinutes ?? '',
                  onChange: event => setEditor({ ...editor, draft: { ...editor.draft, estimateMinutes: event.target.value } }),
                })),
              h(Field, { label: T('循环') },
                h('select', {
                  style: css.input,
                  value: editor.draft.recurrenceFreq ?? '',
                  onChange: event => setEditor({ ...editor, draft: { ...editor.draft, recurrenceFreq: event.target.value } }),
                },
                  h('option', { value: '' }, T('不循环')),
                  ...['daily', 'weekly', 'monthly'].map(value =>
                    h('option', { key: value, value }, T(FREQ_LABEL[value] ?? value))))),
              h(Field, { label: T('循环间隔') },
                h('input', {
                  style: css.input,
                  type: 'number',
                  min: 1,
                  max: 365,
                  disabled: (editor.draft.recurrenceFreq ?? '') === '',
                  value: editor.draft.recurrenceInterval ?? '1',
                  onChange: event => setEditor({ ...editor, draft: { ...editor.draft, recurrenceInterval: event.target.value } }),
                })),
              (editor.draft.recurrenceFreq ?? '') !== '' && h(Field, { label: T('循环截止日期'), full: true },
                h('input', {
                  style: css.input,
                  type: 'date',
                  value: editor.draft.recurrenceUntil ?? '',
                  onChange: event => setEditor({ ...editor, draft: { ...editor.draft, recurrenceUntil: event.target.value } }),
                })),
              h(Field, { label: T('备注'), full: true },
                h('textarea', {
                  style: { ...css.input, height: 132, minHeight: 132, padding: 8, resize: 'vertical', lineHeight: 1.6 },
                  rows: 6,
                  value: editor.draft.notes,
                  onChange: event => setEditor({ ...editor, draft: { ...editor.draft, notes: event.target.value } }),
                })),
              h(Field, { label: T('执行摘要'), full: true },
                h('textarea', {
                  style: { ...css.input, height: 96, minHeight: 96, padding: 8, resize: 'vertical', lineHeight: 1.6 },
                  rows: 4,
                  value: editor.draft.summary ?? '',
                  placeholder: T('AI 完成任务后写入的摘要'),
                  onChange: event => setEditor({ ...editor, draft: { ...editor.draft, summary: event.target.value } }),
                }))),
            h('datalist', { id: 'todo-projects' }, ...projectOptions.map(item => h('option', { key: item.id, value: item.name }))),
            h('datalist', { id: 'todo-requesters' }, ...requesterOptions.map(item => h('option', { key: item.id, value: entityName(item) }))),
            h('datalist', { id: 'todo-assignees' }, ...assigneeOptions
              .map(item => h('option', { key: item.id, value: entityName(item) }))),
          ),
        }),

        detailTodo !== null && h(DetailModal, {
          todo: detailTodo,
          project: maps.projects.get(detailTodo.projectId),
          requester: maps.requesters.get(detailTodo.requesterId),
          assignee: maps.assignees.get(detailTodo.assigneeId),
          children: maps.subtasksByTodo.get(detailTodo.id) ?? [],
          onStatus: next => { void setStatus(detailTodo, next) },
          onOpenSummary: openSummary,
          onToggleChild: child => { void toggleChild(child) },
          onEdit: todo => { setDetailId(null); openEdit(todo) },
          onHistory: todo => { setDetailId(null); void openHistory(todo) },
          onDispatch: todo => { setDetailId(null); openDispatch(todo) },
          onClose: () => setDetailId(null),
        }),

        summaryTodo !== null && h(SummaryModal, {
          title: summaryTodo.title,
          summary: summaryTodo.summary,
          onClose: () => setSummaryId(null),
        }),

        backupPanel !== null && h(Modal, {
          title: T('备份与导入'),
          onClose: () => setBackupPanel(null),
          cancelText: T('关闭'),
          confirmText: backupPanel.step === 'preview' ? T('确认导入') : T('完成'),
          busy: false,
          onConfirm: () => {
            if (backupPanel.step === 'preview') { void applyBackup(); return }
            setBackupPanel(null)
          },
          body: h(BackupBody, {
            panel: backupPanel,
            onExport: format => { void exportBackup(format) },
            onPickFile: () => { void previewBackup() },
          }),
        }),

        trash !== null && h(Modal, {
          title: T('回收站'),
          onClose: () => setTrash(null),
          cancelText: T('关闭'),
          confirmText: T('完成'),
          onConfirm: () => setTrash(null),
          body: h(TrashBody, {
            trash,
            onRestore: async id => {
              await mutate('restore', { id })
              const result = await api('deleted.list')
              setTrash({ loading: false, todos: result.todos ?? [], error: null })
            },
            onPurge: async id => {
              await mutate('purge', { id })
              const result = await api('deleted.list')
              setTrash({ loading: false, todos: result.todos ?? [], error: null })
            },
            onPurgeAll: async () => {
              try {
                const result = await api('purgeAll')
                await load()
                // The bin is empty now, so close it instead of leaving an empty
                // panel behind.
                setTrash(null)
                setNotice({ text: T('已清空回收站（{n} 条）', { n: result.removed }), todo: null, previous: null })
              } catch (cause) {
                setError(cause instanceof Error ? cause.message : String(cause))
              }
            },
          }),
        }),

        historyPanel !== null && h(Modal, {
          title: T('变更历史：{title}', { title: historyPanel.todo.title }),
          onClose: () => setHistoryPanel(null),
          cancelText: T('关闭'),
          confirmText: T('完成'),
          onConfirm: () => setHistoryPanel(null),
          body: h(HistoryBody, { panel: historyPanel }),
        }),

        projectPanel !== null && h(Modal, {
          title: T('项目设置'),
          onClose: () => setProjectPanel(null),
          cancelText: T('关闭'),
          confirmText: T('完成'),
          onConfirm: () => setProjectPanel(null),
          body: h(ProjectPanelBody, {
            panel: projectPanel,
            projects: (data?.projects ?? []).slice().sort((left, right) => Number(left.archived) - Number(right.archived) || left.name.localeCompare(right.name)),
            onUpdate: async (id, patch) => {
              await mutate('entity.update', { kind: 'projects', id, ...patch })
            },
            onMerge: async (fromId, toId) => {
              await mutate('entity.merge', { kind: 'projects', fromId, toId })
            },
            onDelete: async id => {
              await mutate('entity.delete', { kind: 'projects', id })
            },
            onMergeDuplicates: async () => {
              setProjectPanel(current => current === null ? current : { ...current, merging: true, error: null })
              try {
                const result = await api('entity.mergeDuplicates', { kind: 'projects' })
                await load()
                setProjectPanel(current => current === null ? current : { ...current, merging: false, error: null })
                setNotice({
                  text: T('已合并 {n} 组重名项目', { n: result.groups ?? 0 }),
                  todo: null,
                  previous: null,
                })
              } catch (cause) {
                const message = cause instanceof Error ? cause.message : String(cause)
                setProjectPanel(current => current === null ? current : { ...current, merging: false, error: message })
              }
            },
            onToggleArchived: () => {
              setProjectPanel(current => current === null ? current : { ...current, showArchived: !current.showArchived })
            },
          }),
        }),

        dispatchState !== null && h(Modal, {
          title: dispatchState.result !== undefined ? T('已派发') : T('开始执行：{title}', { title: dispatchState.todo.title }),
          onClose: () => setDispatchState(null),
          busy: dispatchState.busy === true,
          onConfirm: dispatchState.result !== undefined
            ? () => setDispatchState(null)
            : () => { void submitDispatch() },
          confirmText: dispatchState.result !== undefined
            ? T('知道了')
            : dispatchState.busy === true ? T('派发中…') : T('开始执行'),
          body: dispatchState.result !== undefined
            ? h(DispatchedBody, { result: dispatchState.result })
            : h(DispatchForm, {
                state: dispatchState,
                setState: setDispatchState,
                onToggleArchived: checked => { void reloadSessions(checked) },
              }),
        })
      )
    }

    /**
     * Sidebar glyph of the Todo main panel. It is decorative: the sidebar owns
     * the button, its geometry, and its accessible label, and paints the glyph in
     * the row's own state colours, so the stroke stays `currentColor`.
     * @param props - the sidebar's icon share: requested edge and selection state.
     * @returns the ledger glyph.
     */
    function TodoPanelIcon(props) {
      const size = typeof props?.size === 'number' ? props.size : 20
      return h('svg', {
        viewBox: '0 0 20 20',
        width: size,
        height: size,
        fill: 'none',
        'aria-hidden': true,
        style: { display: 'block' },
      },
        h('rect', {
          x: 3.25,
          y: 2.75,
          width: 13.5,
          height: 14.5,
          rx: 2.5,
          stroke: 'currentColor',
          strokeWidth: 1.4,
        }),
        h('path', {
          d: 'M6.6 7.1 L7.9 8.4 L10 5.9',
          stroke: 'currentColor',
          strokeWidth: 1.4,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
        h('path', { d: 'M12.1 7.15 H14.4', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }),
        h('path', { d: 'M6.6 12.1 H14.4', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', opacity: 0.72 }),
        h('path', { d: 'M6.6 14.6 H12', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', opacity: 0.45 }))
    }

    /**
     * Main-column host of the Todo page. The center panel owns scrolling and its
     * own padding, so the section is mounted inside a sized scroll container.
     * @returns the paged surface.
     */
    function TodoPage() {
      return h('div', {
        style: {
          height: '100%',
          minHeight: 0,
          overflowY: 'auto',
          padding: '20px 24px 28px',
          boxSizing: 'border-box',
          background: 'var(--dsw-alias-bg-base)',
        },
      }, h('div', { style: { maxWidth: 980, margin: '0 auto' } },
        h('div', { style: { fontSize: 16, fontWeight: 600, marginBottom: 14 } }, T('待办事项')),
        h(TodoSection)))
    }

    return {
      inject: ['slots', 'locale'],
      /**
       * Register the Todo surface twice: a first-class main-column panel reached
       * from the sidebar (right below Plugins and Automation tasks), and the same
       * page inside the Settings shell for users who look for it there.
       * @param ctx - Client plugin context carrying the slot registry.
       */
      apply(ctx) {
        // Bind the locale namespace so every T(...) follows the host language.
        // A missing locale service leaves `translate` as the identity function,
        // which keeps the Chinese source text working on its own.
        // The Client exposes the locale service as a Context member, not through
        // `ctx.get()` (that lookup is the Host convention). Probing only `get()`
        // silently left every string untranslated.
        // `locale` is a declared dependency, so cordis resolves it here; reading
        // an undeclared service throws instead of returning undefined, which is
        // what previously took every slot registration down with it.
        try {
          const locale = ctx.locale
          ctx.effect(() => locale.register(LOCALE_NS, { zh: DICT_ZH, en: DICT_EN }), 'dsh-todo-pro.dictionaries')
          translate = locale.bind(LOCALE_NS)
          ctx.effect(() => locale.subscribe(() => {
            for (const listener of localeListeners) listener()
          }), 'dsh-todo-pro.locale-subscription')
        } catch (error) {
          // A profile without the locale service keeps the Chinese source text.
          ctx.logger?.warn?.(`dsh-todo: locale unavailable, using source text: ${String(error)}`)
        }
        // Optional: bind session navigation without making the whole panel depend
        // on it. `ctx.inject` fires whenever the service becomes available.
        // Guarded: a host that does not expose `inject` simply gets no jump, and
        // every other registration must still land.
        typeof ctx.inject === 'function' && ctx.inject(['uiWorkspace'], workspaceCtx => {
          const workspace = workspaceCtx.uiWorkspace
          if (workspace === undefined || workspace === null) return undefined
          openSession = sessionId => {
            try {
              workspace.openSession(sessionId)
            } catch (error) {
              ctx.logger?.warn?.(`dsh-todo: could not open session: ${String(error)}`)
            }
          }
          return () => { openSession = null }
        })

        // Center panel; the key is the sidebar entry id that dispatches to it.
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: 'dsh-todo-pro',
          label: () => T('待办事项'),
        }, TodoPage))
        // Sidebar entry, ordered after Plugins (0) and Automation tasks (10).
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: 'dsh-todo-pro',
          order: 15,
          label: () => T('待办事项'),
        }, TodoPanelIcon))
        // Same page under Settings, for discoverability.
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'dsh-todo-pro',
          order: 120,
          label: () => T('待办事项'),
        }, TodoSection))
      },
    }
  },
})
