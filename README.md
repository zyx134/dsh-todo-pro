# 待办事项 · dsh-todo-pro

**中文** | [English](#english)

把「谁提的、谁做、什么时候要、做到哪一步」记清楚，并且**一键交给 AI 会话执行**。

DeepSeek Harness 自带的 `todo_write` 是**会话内**任务清单：整表替换、只有标题和状态、会话一关就翻篇。
本插件把待办变成**跨会话、可派发、可量化**的需求记录，并让到期的自动化任务落在**同一个 chat** 里。

![架构](docs/architecture.svg)

---

## 目录

- [核心概念](#核心概念)
- [功能](#功能)
- [AI 协作闭环](#ai-协作闭环)
- [界面](#界面)
- [聊天命令与 Agent 工具](#聊天命令与-agent-工具)
- [数据](#数据)
- [安装与入口](#安装与入口)
- [配置建议](#配置建议)
- [设计决策](#设计决策)
- [限制](#限制)
- [版本历史](#版本历史)
- [开发历程](docs/DEVELOPMENT.md)

---

## 核心概念

| 概念 | 含义 |
|---|---|
| **待办** | 一条需求记录，带目标、项目、需求人、负责人、起止时间等 |
| **状态** | 待办 → 进行中 → 待验收 → 已完成（另有已关闭） |
| **未排期** | 没有截止时间的待办：**不会**产生自动化提醒，单独统计 |
| **执行摘要** | AI 完成工作后写入的独立字段，与「备注」互不污染 |
| **自动化任务** | 待办的到期提醒，落在宿主的 Schedule 服务里 |
| **派发** | 把待办交给一个 AI 会话去执行，任务进入「进行中」 |
| **共享会话** | 所有自动化提醒与派发默认落进的**同一个**聊天 |

---

## 功能

### 需求字段

任务目标、所属项目、需求人、负责人、开始/截止时间、备注、标签、优先级（P0–P3）、
类型（任务 / 缺陷 / 新功能 / 改进）、预估工时、循环规则、执行摘要、关联文件。

> 「附件链接」字段已移除：链接内容由 AI 在关联文件里维护更可靠。

**任务目标**是多行输入（约两行高），便于写清一句话说不完的需求。

### 实体管理

项目 / 需求人 / 负责人是**独立实体**：

- 表单里直接输入新名字即创建，后续下拉复用
- 重命名到已存在的名字时，**自动吸收**同名实体（引用转移、旧行删除），不会留下两条同名
- 项目可绑定**默认工作区**（仅影响派发目录，不影响归类）
- 项目设置面板支持：改绑定、归档、删除、**一键合并同名**（含归档项）

**负责人默认是「我」**，且可随时改。`__self__` 是存储键，界面按语言显示为「我」/ "Me"。

### 状态与验收

```
待办 ──▶ 进行中 ──▶ 待验收 ──▶ 已完成
  └────────┴──────────┴──────▶ 已关闭
```

AI 完成后只能推进到**待验收**并附执行摘要；**「已完成」需要人确认**——
避免「AI 说做完了 ≠ 真的做完了」。

「待验收」「已完成」「已关闭」统称 **settled**：它们不再产生到期提醒。

### 未排期（无截止时间）

没有截止时间的待办会被标识出来，四处可查：

- **统计卡**：「未排期」独立计数，点击即筛选
- **筛选下拉**：「全部截止 / 未排期（无截止） / 已逾期 / 今日到期」
- **行标记**：无截止的行显示「未排期」标签
- **报表**：「未排期统计」卡，含数量、占未完成比例

补上截止时间后**自动创建**自动化任务；清空截止时间则自动撤销。

### 到期提醒

- 截止时间在未来时**自动**创建宿主定时任务——**添加待办时即创建**，无需额外操作
- 到期投递一条消息到共享会话，列表里以「已逾期 / 今日到期」标红
- 改期同步改提醒；任务进入 settled 或删除时**撤销提醒**
- 一个任务只拥有一条提醒（自动去重，清理历史遗留）
- **每个自动化任务独占一个会话**：归档某个会话只会停掉它自己那条提醒，不会牵连其他任务
- **提醒被停止时自动重新启用**：插件在激活、打开面板和手动点「重新启用」时都会重新武装，
  并把目标改指向可用的会话

### 循环任务

设置「每天 / 每周 / 每月」与间隔，可设截止日期。
任务标记完成时**自动生成下一周期**：日期前移、子任务重置为未完成、提醒重新挂载；超过截止日期则停止。

### 快速复制

行操作里的「复制」生成一条新待办：保留标题、项目、需求人、负责人、优先级、类型、预估、标签、备注、时间、子任务（重置为未完成）；
**重置**状态、完成时间、循环规则、派发记录。

### 数据管理

- **历史记录**：每条任务的全部变更（创建/修改/删除/恢复/派发），字段级差异，中英文自动切换
- **回收站**：删除先入回收站，可恢复、逐条永久删除，或**一键清空**（二次确认）
- **导出**：JSON 完整备份 / Markdown 可读清单
- **导入**：先预览「新建 / 覆盖 / 跳过」数量再确认

---

## AI 协作闭环

### 派发只有一种含义：立即执行

在列表上点「▶ 开始 / 继续」后：

1. 插件推断这条任务属于**哪个工作区、哪个会话、哪些文件**，并显示置信度与依据
2. **工作区可当场改选**（含「不指定工作区」）
3. **可复用已有会话**（支持搜索标题/目录/id，默认排除归档，可勾选包含）；
   选「新建会话」时会**在工作区里真的新建**一个
4. 预填提示词（任务目标 + 项目/需求人/负责人 + 截止 + 备注 + 关联文件）
5. 确认即派发：任务进入「进行中」，并**自动跳转到该会话**

派发失败不会污染任务（状态、会话、派发记录均不变）。

> 「仅创建待办」这条路径已移除：**添加待办本身就是创建**，且自动化任务在创建时就已经建好。

### 智能工作区匹配

项目**未绑定**工作区时，按**任务标题和项目名**匹配：

| 匹配强度 | 规则 | 分值 |
|---|---|---|
| 最强 | 标题含完整工作区名 | +45 |
| 强 | 工作区名含完整标题 | +40 |
| 中 | 最长公共字符片段 ≥ 4 | 最高 +38 |
| 弱 | 有区分度的共享词（≥2 字） | 最高 +35 |

标题权重 1.0，项目名权重 0.8——标题描述这次要做什么，项目名说明属于哪个系统。

三条防误判规则：

- **完整名称命中是决定性的**：标题里出现某个工作区全名，就只认它，其他工作区不再参与
- **拉丁文片段需 ≥6 字符**（中文 ≥4），`zops` 这种前缀不算
- **只有能区分工作区的词才算分**：一个词同时命中多个工作区（如 `zops` 对两个 zops 工作区）时忽略

项目已绑定时，**绑定优先**于一切匹配。都没有则落到「默认目录」。

例如标题「zops-operation 登录超时排查」命中 `zops-operation`；
标题「修复列表接口分页」但项目是 `zops-itsm-tickets` 时，命中 `zops-itsm-tickets`。

### 一个 chat 承载全部自动化

所有提醒与派发默认落在同一个**共享会话**（「待办助手」）：

- 会话 id 存在 `settings` 表里，重启后仍是同一个对话
- 会话被归档或删除时自动重建
- 投递被拒时降级为独立会话，提醒不会丢

### 执行摘要独立存储

AI 的产出写进 `summary` 字段，**不污染** `notes`：

- 派发提示词明确要求「执行摘要必须走 `summary` 参数，不要写进 notes/备注」
- 若 AI 仍把摘要写进备注（带 `【执行摘要】` 标记），插件会**自动搬移**到 `summary` 并清理备注

---

## 界面

十个视图，同一份数据：

| 视图 | 说明 |
|---|---|
| **列表** | 紧凑扁平列表，按紧急度排序 |
| **看板** | 五列，**拖拽卡片改状态** |
| **周** | 七天列，任务条按起止时间跨列铺展 |
| **月** | 月历网格，点日期看当日安排 |
| **按人** | 分组负载条 + 逾期数 |
| **按项目** | 同上，按项目分组 |
| **甘特** | 任务时间条 + 今天竖线 |
| **报表** | 11 张图表 |
| **周报** | 本周工作日（周一~周五）的总结文档 |
| **月报** | 本月整月（1 号~月末）的总结文档 |

**报表 11 张**：状态分布、项目完成率、负责人负载、负责人完成、创建 vs 完成趋势、
优先级分布、逾期统计、**未排期统计**、到期热力、类型分布、预估 vs 实际。

其余视图线框：[周](docs/wireframes/02-week.svg) ·
[月](docs/wireframes/03-month.svg) ·
[按人](docs/wireframes/04-by-person.svg) ·
[报表](docs/wireframes/05-reports.svg) ·
[看板](docs/wireframes/07-kanban.svg) ·
[甘特](docs/wireframes/08-gantt.svg) ·
[按项目](docs/wireframes/09-by-project.svg) ·
[表单](docs/wireframes/06-form.svg) ·
[任务详情](docs/wireframes/10-task-detail-ai.svg) ·
[派发](docs/wireframes/11-smart-dispatch.svg)

### 周报 / 月报

「周报」「月报」两个视图把待办数据聚合成一份可复制的文档：

- **周报**：本周**工作日**（周一 ~ 周五）已完成的任务 + 当前进行中/待验收 + 本期逾期
- **月报**：本月**整月**（1 号 ~ 月末），统计口径相同
- 按**项目分组**，条目按项目内序号排列，格式贴近手写周报
- 右侧文档按 Markdown **富文本渲染**，可一键复制

**可配置项**（保存后长期生效）：

| 配置 | 作用 |
|---|---|
| 标题 | 周报 / 月报各自的标题文案 |
| 字数上限 | 全文预算；超出时从末尾省略并注明 |
| 每项字数 | 单条标题的截断长度 |
| 含进行中 / 含逾期 / 含备注 / 显示状态 | 四个开关，控制内容与详略 |
| 开头语 / 结尾语 | 固定文案 |
| 补充条目 | 每行一条 `项目 | 内容`，用于**待办里没有的工作** |

补充条目是你提到的关键需求：周报里有不少工作没进待办，用它补进来，和待办数据
合并后按项目统一分组。

### 布局与保存

视图上半部分是**一条工具栏**（生成 / AI 润色 / 保存配置 / 展开设置），设置面板默认
**折叠**——报告是用来读的，配置只偶尔改。展开后是自适应网格，不再拉长页面。

**生成即保存**：点「生成报告」后自动按周期存下，不用再点保存。润色结果也会一并存进去。

已保存的周期以**标签条**列在工具栏下方，点一下**弹窗查看**：

- 弹窗里可切换「原文 / 润色版」，可**复制**、可删除
- 弹窗不打断当前正在编辑的报告
- **一个周期一份**：同一周再生成会覆盖，不会堆叠

存储键是 `类型-起始日`（如 `weekly-2026-12-07`），所以「这周的周报」是确定的唯一一份。

### AI 润色（可选）

生成报告后可以点「AI 润色」，让模型改写文案。**原文始终保留**，润色结果显示在下方，
可以对比、单独复制或放弃。

| 润色模式 | 效果 |
|---|---|
| 不润色 | 默认，保持确定性的原文 |
| 精简 | 每条压缩成更短的一句 |
| 书面化 | 改成正式书面语 |
| 展开 | 补足背景与结果 |
| 要点化 | 整理成层级要点 |
| 叙述化 | 改成连贯段落 |

其它设置：

| 设置 | 说明 |
|---|---|
| 改写幅度 | 轻度（只改措辞）/ 中度（可调语序）/ 重度（可合并条目） |
| **润色模型** | 下拉选择；默认用 profile 的默认模型 |
| 目标字数 | 0 表示跟随「字数上限」 |
| 额外要求 | 自由文本，例如「每条不超过 30 字」 |

润色有三条硬性约束写在提示词里：**不得新增或改动事实**、**保留所有数字日期人名**、
**保留 Markdown 结构**。模型输出里的开场白和整篇代码围栏会被自动剥掉。

模型下拉只列出**探测过确实可用**的路由（首次加载会逐个探测，结果缓存 6 小时），
避免选到一个网关拒绝的模型。

**逾期只统计本期内该交付的**：截止时间落在本期且已过。月报不会把上个月遗留的逾期
带进来，周报也不会带上一周的。

### 详情

点列表的行、看板的卡片、周/月/甘特的条目，都会打开**详情**：

- 标题、状态、优先级、类型、逾期/未排期标记
- 项目 / 需求人 / 负责人 / 起止时间 / 预估 / 循环 / 创建时间
- **执行摘要**独立成卡，点击打开全文；摘要是 AI 写的 Markdown，按**富文本渲染**
  （标题、列表、代码块、引用、粗体、行内代码、任务勾选），空行折叠、单换行保留
- 备注、子任务（可直接勾选）、关联文件、标签、派发记录
- 底部：开始执行 / 编辑 / 历史

点击行不再直接进编辑表单——先看，再决定改。

### 行操作

| 按钮 | 作用 |
|---|---|
| 开始 / 继续 | 派发给 AI（立即执行） |
| 通过 | 待验收 → 已完成 |
| 退回 | 待验收 → 进行中 |
| 编辑 | 打开完整表单 |
| 复制 | 生成副本 |
| 历史 | 查看字段级变更 |
| 删除 | 移入回收站 |

---

## 聊天命令与 Agent 工具

### 聊天命令 `/todos`

| 命令 | 作用 |
|---|---|
| `/todos` | 列出未完成项，每行带序号 |
| `/todos 1` | 完成第 1 条 |
| `/todos done` | 完成唯一的待验收项 |
| `/todos start <id或标题>` | 转为进行中 |
| `/todos add <标题>` | 新增 |

序号按会话隔离：每个会话记住自己的列表快照。

### Agent 工具 `todo`

模型可以读写同一份数据：

| 动作 | 作用 |
|---|---|
| `add` | 新增 |
| `list` | 列出（文本带 id，便于后续操作） |
| `get` | 读取单条（支持 id 前缀） |
| `update` | 改字段（含 `summary`） |
| `done` | 完成 → 待验收，可带 `summary` |
| `move` | 推进/回退状态 |
| `remove` | 移入回收站 |
| `dispatch` | 派发给会话 |

工具查不到时给出可执行的提示：id 前缀唯一则命中，歧义则说明，在回收站则明确告知。

---

## 数据

保存在本机，由 Harness 的 StorageDomain 管理（默认 JSON 后端，落在 `$DSH_HOME/storages/dsh_todo/`），不联网、不上传。

**九张表**：`todos`、`projects`、`requesters`、`assignees`、`subtasks`、`relations`、`history`、`settings`、`reports`。

> 存储域名为 `dsh_todo`，**与包名解耦**：改插件名不会影响已有数据。

域版本 3，声明 `compatibleVersions: [1, 2]`，旧数据可直接读取。

---

## 安装与入口

### 安装

**方式一：在插件页直接安装**（最省事）

打开 **插件** 页 → 点 **添加插件** → 输入包名并确认：

```
dsh-todo-pro
```

输入框同样接受 GitHub 仓库地址或本地目录路径。

**方式二：命令行**

```bash
dsh plugin install dsh-todo-pro
```

**方式三：插件市场**

插件 → 实验性插件 → 打开「自定义插件索引」→「发现」→ 添加索引源：

```
https://zyx134.github.io/dsh-todo-pro/index.json
```

**其它方式**：

```bash
# 本地目录（开发时）
dsh plugin install link:/path/to/dsh-todo-plugin

# 已打包的分发
dsh plugin install /path/to/dsh-todo-pro-0.1.7.tgz
```

改完代码后重载：

```bash
dsh plugin disable dsh-todo-pro && dsh plugin enable dsh-todo-pro
```

### 入口

- **主界面侧栏**：「插件」「自动化任务」下方的「待办事项」图标
- **设置页**：设置 → 待办事项（同一份页面）

### 打包分发

```bash
npm pack    # 产出 dsh-todo-pro-<version>.tgz
```

---

## 配置建议

| 项 | 建议 |
|---|---|
| **项目绑定工作区** | 常用的项目在「项目设置」里绑一次，派发就是零决策 |
| **截止时间** | 想被提醒就填；不填则归到「未排期」，可在报表里定期清理 |
| **负责人** | 默认是「我」，多人协作时改选 |
| **共享会话** | 想分开看不同任务的执行过程时，派发时改选「新建会话」 |

---

## 设计决策

### 为什么不用 `todo_write`

`todo_write` 是会话内的：整表替换、字段只有标题和状态、会话一关就翻篇。
需求记录需要跨会话存续、需要责任人与时间、需要统计——所以自建域存储。

### 为什么状态机是单向强约束

AI 只能把任务推进到「待验收」，**不能直接标记完成**。
理由：AI 的「做完了」和人的「验收合格」是两件事，混在一起会让统计失真。

### 为什么自动化任务落在同一个 chat

一个任务一条 chat 会产生大量零散会话，反而找不到重点。
统一到一个「待办助手」，是「所有自动化任务在一个聊天里」的直接实现；需要隔离时，派发可显式选「新建会话」。

### 为什么「仅创建待办」被移除

创建待办本来就是面板的职责，绕道 AI 只是多一层开销，还会让任务状态语义混乱。
现在：**添加即创建（含自动化）**，**派发即执行**。

### 为什么执行摘要独立成字段

早期把摘要追加进备注，导致「备注」既是需求又是产出，越用越乱。
现在 `notes` 记人的输入，`summary` 记 AI 的产出，各自可读、可统计。

### 字段设计取舍

| 字段 | 决策 |
|---|---|
| 优先级 | 单维度 P0–P3，不引入「重要/紧急」二维矩阵（认知成本高、数据稀疏） |
| 任务关联 | v1 同时支持 `blocks`（前置依赖）与 `related` |
| 需求人 | 自由文本但落库为实体，可筛选、可改名 |
| 截止时间 | 可空——空即「未排期」，这是合法状态而非缺失 |

---

## 测试

```bash
npm test              # 全部 9 套、318 条断言
npm run test:host     # 只跑宿主
npm run test:client   # 只跑客户端
npm run test -- report  # 只跑路径含 report 的套件
```

| 套件 | 覆盖 |
|---|---|
| `host/crud` | 创建、读取、更新、状态机、复制、回收站、历史 |
| `host/entity` | 项目/需求人/负责人的创建、改名、归档、合并、`__self__` |
| `host/report` | 周期边界（周一~周五 / 整月）、分组、字数上限、保存与回看、润色目录 |
| `host/schema` | 工具 JSON Schema 的结构合法性 |
| `host/host-compat` | 跨 DSH 版本的路由鉴权契约、每个 action 仍可调用 |
| `client/panel` | 工具栏、统计卡、筛选、行操作、空态 |
| `client/identity` | 侧栏 id 与主面板 key 一致、路由、locale 命名空间 |
| `client/i18n` | 词典完整性与无重复、占位符、中英切换 |
| `client/report` | 周月报各存一份、折叠设置、润色控件、报告弹窗 |

`tests/harness.mjs` 提供两边共用的启动器：客户端用桩 React 并**从源码读出 hook 顺序**
（手写槽位表会在加一个 `useState` 时静默错位），宿主用内存域和可替换的服务。

**`npm test` 已挂进 `prepublishOnly`**——测试红了就发不出去。

## 限制

- 依赖宿主的 Web 服务器与 Connection 信任闸门；纯 CLI profile 下没有面板，但仍可用 Agent 工具
- 到期提醒依赖宿主 Schedule 服务；该服务缺席时降级为仅列表标注
- 循环任务在**完成时**续期，不做后台预生成
- 导入只合并、不删除：备份里没有的记录不会从当前数据中移除
- 附件上传（真实文件）、评论/讨论、里程碑/迭代、外部系统同步尚未实现

---

## 版本历史

| 版本 | 主要变化 |
|---|---|
| **0.1.13** | 适配 DSH 0.3.0-rc.2：路由改为声明 `auth` 策略，不再手动调 `connection.admit`（新宿主上会抛 `cannot get property "connection.authentication" without inject`）；旧宿主保留带保护的兜底探测 |
| **0.1.12** | 测试套件入库（`tests/`，8 套 274 条断言），`npm test` 挂进 `prepublishOnly`；补全 7 条缺失的中文文案与 1 处硬编码的构建标记 |
| **0.1.11** | 修复 `todo` 工具 schema 里的非法 `required: true`（严格校验的网关会因此拒绝整个请求，报 "This turn failed"）；新增 `npm run verify:schema` 并在发布前自动执行 |
| **0.1.10** | 修复周报与月报共用同一份文档导致内容相同（改为按类型各存一份，润色版同样分开）；周报 / 月报能力完成：可选的 AI 润色（五种模式、三档幅度、模型可选、目标字数与额外要求）；**生成即自动保存**，按周期一份（覆盖不堆叠，原文与润色版都存），已保存报告以标签条列出、点开为弹窗（原文/润色切换、复制）；布局改为工具栏 + 折叠设置；新增 `reports` 表，存储域升到版本 3 并兼容 1/2 |

| **0.1.9** | 文档：安装方式补充「插件页 → 添加插件 → 输入包名」这条最省事的路径；视图数订正为十种 |
| **0.1.8** | 新增周报 / 月报视图：周报覆盖本周工作日（周一~周五）、月报覆盖整月（1 号~月末），按项目分组并渲染成可复制文档；逾期只统计本期内该交付的；支持标题、字数上限、每项字数、内容开关、开头/结尾语与补充条目等配置 |
| **0.1.7** | 新增待办详情视图（列表/看板/周/月/甘特均可点开），执行摘要按 Markdown 富文本渲染并可单独弹窗查看；修正存储中被转义成字面 `\n` 的换行；修复需求人筛选下拉显示存储键 `__self__` |
| **0.1.6** | 修复「新建会话」实际复用共享会话且丢失工作区；每个自动化任务独占一个会话；提醒被停止时自动重新启用；工作区匹配同时看项目名，并加入三条防误判规则 |
| **0.1.5** | README 支持中英文；提交信息自动从改动生成、强制英文与 Conventional Commits（commit-msg 钩子）；发布前必须写中英双份变更记录；新增开发历程文档 `docs/DEVELOPMENT.md` |
| **0.1.4** | 一键发布脚本 `scripts/release.mjs`（提交 dev → 合并 main → 打标签 → 发 npm） |
| **0.1.3** | 修复插件详情页无法打开（`meta.detail` 指向不存在的文件）；发布前自动校验 `npm run verify:package` |
| **0.1.2** | 市场索引随包分发（`docs/index.json`）；发布脚本 `scripts/sync-index.mjs` 自动校准版本与时间 |
| **0.1.1** | 命令改名 `/todos`；移除「仅创建待办」；新增未排期状态与报表；执行摘要独立字段；共享会话；智能工作区匹配；合并含归档项；复制功能；一键清空回收站 |
| 0.1.0 | 首个版本：CRUD、八视图、报表、派发、提醒、回收站、导入导出 |

插件包名 `dsh-todo-pro`，存储域 `dsh_todo`（与包名解耦，改包名不影响数据）。

---

## 延伸阅读

| 文档 | 内容 |
|---|---|
| [开发历程](docs/DEVELOPMENT.md) | 设计取舍、六个迭代阶段、**21 个真实踩过的坑**、方法论 |
| [发布指南](docs/PUBLISH.md) | 一键发布、市场索引、GitHub Pages 部署 |


---

<a id="english"></a>

# Todo items · dsh-todo-pro

[中文](#待办事项--dsh-todo-pro) | **English**

Track **who asked, who does it, when it is due, and where it stands** — and hand any task to an AI session in one click.

DeepSeek Harness ships `todo_write`, a **session-scoped** checklist: the whole list is replaced on every write, only a title and a status exist, and it is gone when the session ends. This plugin turns todos into **cross-session, dispatchable, measurable** requirement records, and puts every due-date automation into **one chat**.

![Architecture](docs/architecture.svg)

---

## Contents

- [Core concepts](#core-concepts)
- [Features](#features)
- [AI workflow](#ai-workflow)
- [Interface](#interface)
- [Chat command and agent tool](#chat-command-and-agent-tool)
- [Data](#data)
- [Install and entry points](#install-and-entry-points)
- [Recommended setup](#recommended-setup)
- [Design decisions](#design-decisions)
- [Limitations](#limitations)
- [Version history](#version-history)
- [Development log](docs/DEVELOPMENT.md)

---

## Core concepts

| Concept | Meaning |
|---|---|
| **Todo** | One requirement record: goal, project, requester, owner, dates, and more |
| **Status** | Todo → In progress → In review → Done (plus Closed) |
| **Unscheduled** | A todo with no due date; it gets **no** automation and is counted separately |
| **Run summary** | A field of its own, written by the AI, never mixed into the notes |
| **Automation** | The todo's due reminder, held by the host Schedule service |
| **Dispatch** | Hand a todo to an AI session; the todo moves to In progress |
| **Shared session** | The **one** chat that all reminders and dispatches land in by default |

---

## Features

### Fields

Goal, project, requester, owner, start/due time, notes, tags, priority (P0–P3), kind (task / defect / feature / improvement), estimate, recurrence, run summary, linked files.

> The "attachment link" field is gone: the AI maintains links more reliably inside linked files.

**Goal** is a multi-line input (about two rows), so a requirement that does not fit one line still reads well.

### Entities

Project, requester, and owner are **entities of their own**:

- Type a new name in the form and it is created; the dropdown reuses it afterwards
- Renaming onto an existing name **absorbs** that entity (references move, the duplicate row is deleted), so two rows never share a name
- A project can bind a **default workspace**; this only affects the dispatch directory, never the grouping
- The project panel supports rebinding, archiving, deleting, and **merging same-name projects in one click** (archived ones included)

**The owner defaults to "Me"** and can always be changed. `__self__` is the stored key; the UI shows 我 / "Me" per language.

### Status and acceptance

```
Todo ──▶ In progress ──▶ In review ──▶ Done
  └──────────┴──────────────┴────────▶ Closed
```

When the AI finishes, it can only advance a task to **In review** and attach a run summary. **Done needs a human** — so "the AI says it is done" never quietly becomes "it is done".

In review, Done, and Closed are **settled**: they no longer carry a due reminder.

### Unscheduled work

A todo without a due date is marked in four places:

- **Stat card** — its own count, click to filter
- **Filter dropdown** — any due date / unscheduled / overdue / due today
- **Row marker** — an "Unscheduled" chip where a date would sit
- **Report** — an "Unscheduled summary" card with the count and its share of open work

Setting a due date **creates** the automation; clearing it **removes** it.

### Due reminders

- A future due date **automatically** creates a host schedule — **when the todo is created**, with no extra step
- At due time a message is delivered to the shared session, and the list marks it "Overdue" / "Due today"
- Rescheduling updates the reminder; a settled or deleted task **drops** it
- One task holds exactly one reminder (duplicates are cleaned up, including old leftovers)
- **Each automation owns its own Session**: archiving a conversation stops only the one reminder that lives in it, never the others
- **A stopped reminder is re-armed automatically**: the plugin re-arms on activation, when the panel opens, and on the "Re-enable" button, re-pointing the target at a Session that can still receive it

### Recurring tasks

Set daily / weekly / monthly with an interval and an optional end date.
Completing the task **generates the next occurrence**: dates move forward, subtasks reset to open, the reminder is re-armed; past the end date it stops.

### Duplicate

The row action "Duplicate" creates a new todo: title, project, requester, owner, priority, kind, estimate, tags, notes, dates, and subtasks (reset to open) carry over. Status, completion time, recurrence, and dispatch records are **reset**.

### Data management

- **History** — every change per task (create / update / delete / restore / dispatch), field-level diffs, localized
- **Recycle bin** — deletes land here first; restore one, purge one, or **empty it in one click** (with confirmation)
- **Export** — full JSON backup, or a readable Markdown list
- **Import** — preview how many will be created / overwritten / skipped before confirming

---

## AI workflow

### Dispatch has one meaning: run it now

Pressing "▶ Start / Continue" on a row:

1. The plugin infers **which workspace, which session, which files** the task belongs to, showing confidence and reasons
2. **The workspace can be changed on the spot** (including "no workspace")
3. **An existing session can be reused** (search by title / directory / id; archived ones are hidden unless included);
   "New session" **really creates one** in the chosen workspace
4. The prompt is prefilled (goal + project / requester / owner + due + notes + linked files)
5. Confirming dispatches: the task moves to In progress and the UI **jumps to that session**

A failed dispatch never damages the task — its status, session, and dispatch records stay as they were.

> The "file it without running" path is gone: **adding a todo is already filing**, and its automation exists from creation.

### Smart workspace matching

When a project has **no** bound workspace, the **task title and the project name** are matched:

| Strength | Rule | Score |
|---|---|---|
| Strongest | Title contains the whole workspace name | +45 |
| Strong | Workspace name contains the whole title | +40 |
| Medium | Longest shared run of characters ≥ 4 | up to +38 |
| Weak | Discriminating shared words (≥ 2 characters) | up to +35 |

The title weighs 1.0 and the project name 0.8: the title says what this run does, the
project name says which system it belongs to.

Three rules keep the match honest:

- **A full name in the text is decisive**: the workspace named outright wins that text alone
- **A Latin run needs 6 characters** (4 for Chinese); a prefix such as `zops` does not count
- **Only discriminating words score**: a word that matches several workspaces says nothing about which

A bound project **wins over** every match. With neither, dispatch falls back to the default directory.

"zops-operation login timeout" matches `zops-operation`; "fix list pagination" in the
`zops-itsm-tickets` project matches `zops-itsm-tickets`.

### One chat for every automation

Every reminder and dispatch lands in one **shared session** ("Todo assistant"):

- Its id lives in the `settings` table, so a restart keeps the same conversation
- If the session is archived or deleted, it is recreated
- If delivery is refused, a private session is used instead so the reminder is not lost

### The run summary has its own field

The AI's output goes into `summary`, never into `notes`:

- The dispatch prompt says the summary must travel in the `summary` argument, not in notes
- If the AI still writes it into the notes (marked `【执行摘要】`), the plugin **moves it** to `summary` and cleans the notes

---

## Interface

Ten views over the same data:

| View | What it shows |
|---|---|
| **List** | Compact flat list, most urgent first |
| **Board** | Five columns; **drag a card to change its status** |
| **Week** | Seven columns; task bars span their dates |
| **Month** | Month grid; click a day to see that day |
| **By person** | Grouped load bars with overdue counts |
| **By project** | The same, grouped by project |
| **Gantt** | Task bars with a today line |
| **Report** | 11 charts |
| **Weekly report** | A summary document for this working week (Monday to Friday) |
| **Monthly report** | A summary document for the whole month (the 1st to the last day) |

**The 11 charts**: status split, project completion, owner load, owner completion, created vs completed trend, priority split, overdue summary, **unscheduled summary**, due heatmap, kind split, estimate vs actual.

Wireframes for the other views: [week](docs/wireframes/02-week.svg) ·
[month](docs/wireframes/03-month.svg) ·
[by person](docs/wireframes/04-by-person.svg) ·
[report](docs/wireframes/05-reports.svg) ·
[board](docs/wireframes/07-kanban.svg) ·
[gantt](docs/wireframes/08-gantt.svg) ·
[by project](docs/wireframes/09-by-project.svg) ·
[form](docs/wireframes/06-form.svg) ·
[task detail](docs/wireframes/10-task-detail-ai.svg) ·
[dispatch](docs/wireframes/11-smart-dispatch.svg)

### Weekly / monthly reports

Two views aggregate the todo data into a copyable document:

- **Weekly**: tasks completed in this **working week** (Monday to Friday), plus what is in progress or in review, plus what slipped this period
- **Monthly**: the same, over the **whole month** (the 1st through the last day)
- Grouped **by project**, items numbered within each group, in the shape of a hand-written report
- The document renders as **rich text** and copies with one click

**Settings** (persisted once saved):

| Setting | Effect |
|---|---|
| Title | The heading for the weekly and monthly document |
| Max length | Whole-document budget; items are dropped from the end with a note |
| Chars per item | How long one item's title may be |
| Include in-progress / overdue / notes / status | Four switches for content and detail |
| Intro / Outro | Fixed wording |
| Extra items | One per line, `project | text`, for **work missing from the todo list** |

Extra items are the point: a report usually mentions work that never became a todo. They merge
with the todo data and share the same project grouping.

### Layout and saving

The top of the view is a **single toolbar** (generate / AI polish / save settings / show settings);
the settings panel is **collapsed by default** — a report is read far more often than it is
configured, and the old settings column pushed the document below the fold. Expanded, it is a
responsive grid rather than a tall stack.

**Generating saves**: pressing "Generate" stores the report for its period on the spot. A polish is
stored with it.

Saved periods appear as **chips** under the toolbar; clicking one opens it **in a dialog**:

- The dialog switches between "Original" and "Polished", and can **copy** or delete
- It never disturbs the report currently being edited
- **One row per period**: generating the same week again overwrites rather than piling up

The storage key is `kind-startDay` (e.g. `weekly-2026-12-07`), so "this week's report" is exactly one row.

### AI polish (optional)

After generating a report, press "AI polish" to have a model rewrite the wording. **The original
is always kept**: the polished text appears below it, so the two can be compared, copied
separately, or discarded.

| Mode | Effect |
|---|---|
| No polish | The default; keeps the deterministic document |
| Concise | Compress each item into a shorter sentence |
| Formal | Rewrite into formal written language |
| Detailed | Fill in background and outcome |
| Bullet points | Restructure into hierarchical points |
| Narrative | Turn the items into connected paragraphs |

Other settings:

| Setting | Effect |
|---|---|
| Rewrite strength | Light (wording only) / Medium (may reorder) / Strong (may merge items) |
| **Polish model** | A dropdown; defaults to the profile's default model |
| Target length | 0 means "follow the max length" |
| Extra instruction | Free text, e.g. "keep each item under 30 characters" |

Three hard constraints are written into the prompt: **no fact may be added or changed**, **every
number, date and name is preserved**, and **the Markdown structure stays**. An acknowledgement
line or a whole-document code fence in the model's reply is stripped automatically.

The model dropdown lists only routes that were **probed and answered** (probed once on first load,
then cached for 6 hours), so a route the gateway refuses never appears.

**Overdue counts only this period's slipped work**: the due date must fall inside the period and
already be past. A monthly report does not inherit last month's backlog, and a weekly report does
not inherit the previous week's.

### Details

Clicking a list row, a board card, or a week/month/gantt entry opens the **detail**:

- Title, status, priority, kind, and overdue/unscheduled markers
- Project / requester / owner / dates / estimate / recurrence / created time
- The **run summary** as its own card; clicking opens the whole text. It is Markdown written by an agent, so it renders as **rich text** — headings, lists, code blocks, quotes, emphasis, inline code, task checkboxes — with blank lines collapsed and single newlines kept
- Notes, subtasks (tickable in place), linked files, tags, dispatch history
- Footer: run, edit, history

A click no longer jumps straight into the edit form — read first, then decide.

### Row actions

| Button | Effect |
|---|---|
| Start / Continue | Dispatch to the AI (runs now) |
| Accept | In review → Done |
| Return | In review → In progress |
| Edit | Open the full form |
| Duplicate | Create a copy |
| History | Field-level changes |
| Delete | Move to the recycle bin |

---

## Chat command and agent tool

### Chat command `/todos`

| Command | Effect |
|---|---|
| `/todos` | List open items, numbered |
| `/todos 1` | Complete item 1 |
| `/todos done` | Complete the single item in review |
| `/todos start <id or title>` | Move to In progress |
| `/todos add <title>` | Add one |

Numbering is per session: each session keeps its own snapshot.

### Agent tool `todo`

The model reads and writes the same data:

| Action | Effect |
|---|---|
| `add` | Add one |
| `list` | List (rows carry ids, so follow-up calls can address them) |
| `get` | Read one (id prefix accepted) |
| `update` | Change fields, including `summary` |
| `done` | Complete → In review, optionally with `summary` |
| `move` | Advance or roll back the status |
| `remove` | Move to the recycle bin |
| `dispatch` | Dispatch to a session |

A failed lookup explains what to do: a unique id prefix resolves, an ambiguous one says so, a recycled row is named as such.

---

## Data

Stored locally under Harness's StorageDomain (JSON backend by default, at `$DSH_HOME/storages/dsh_todo/`). No network, no upload.

**Nine tables**: `todos`, `projects`, `requesters`, `assignees`, `subtasks`, `relations`, `history`, `settings`, `reports`.

> The storage domain is `dsh_todo`, **decoupled from the package name**: renaming the plugin never touches existing data.

Domain version 3 declares `compatibleVersions: [1, 2]`, so older data reads as-is.

---

## Install and entry points

### Install

**Option 1: from the Plugins page** (easiest)

Open **Plugins** → press **Add plugin** → enter the package name and confirm:

```
dsh-todo-pro
```

The same field also accepts a GitHub repository address or a local directory path.

**Option 2: from the command line**

```bash
dsh plugin install dsh-todo-pro
```

**Option 3: from the plugin market**

Plugins → Experimental plugins → enable "Custom plugin index" → Discover → Add index source:

```
https://zyx134.github.io/dsh-todo-pro/index.json
```

**Other ways**:

```bash
# Local directory, while developing
dsh plugin install link:/path/to/dsh-todo-plugin

# A packed release
dsh plugin install /path/to/dsh-todo-pro-0.1.7.tgz
```

Reload after editing the code:

```bash
dsh plugin disable dsh-todo-pro && dsh plugin enable dsh-todo-pro
```

### Entry points

- **Sidebar** — the "Todo items" icon below Plugins and Automation tasks
- **Settings** — Settings → Todo items (the same page)

### Package

```bash
npm pack    # produces dsh-todo-pro-<version>.tgz
```

---

## Recommended setup

| Item | Advice |
|---|---|
| **Bind projects to workspaces** | Bind your usual projects once in the project panel; dispatch then needs no decisions |
| **Due dates** | Set one to be reminded; leave it empty and the task is "unscheduled", which the report helps you review |
| **Owner** | Defaults to "Me"; pick someone else for shared work |
| **Shared session** | Choose "New session" at dispatch time when you want a task's work kept apart |

---

## Design decisions

### Why not `todo_write`

`todo_write` is session-scoped: the whole list is replaced, only a title and a status exist, and it disappears with the session. Requirement records must outlive sessions, carry owners and dates, and support reporting — hence a storage domain of our own.

### Why the status machine is strictly one-way

The AI can advance a task to **In review** but **cannot mark it done**. The AI's "finished" and a human's "accepted" are different facts; merging them makes every statistic lie.

### Why every automation lands in one chat

One chat per task produces a scattering of sessions and hides the thread. One "Todo assistant" is the direct implementation of "all automations in one chat"; when isolation is wanted, dispatch offers "New session" explicitly.

### Why "file it without running" was removed

Filing is the panel's own job. Routing it through the AI added a step and blurred what a status means. Now: **adding creates (with its automation)**, **dispatch runs**.

### Why the run summary is a field of its own

Appending summaries to notes made "notes" both the request and the output, and it degraded with use. Now `notes` holds what a person wrote and `summary` holds what the AI produced — each readable, each measurable.

### Field trade-offs

| Field | Decision |
|---|---|
| Priority | One dimension, P0–P3; no importance/urgency matrix (high cognitive cost, sparse data) |
| Relations | v1 supports both `blocks` (a dependency) and `related` |
| Requester | Free text in the form, stored as an entity, so it can be filtered and renamed |
| Due date | Optional — empty means "unscheduled", a valid state, not missing data |

---

## Testing

```bash
npm test              # all 9 suites, 318 assertions
npm run test:host     # the host half only
npm run test:client   # the client half only
npm run test -- report  # suites whose path contains "report"
```

| Suite | Covers |
|---|---|
| `host/crud` | create, read, update, the status machine, duplicate, recycle bin, history |
| `host/entity` | project/requester/owner create, rename, archive, merge, `__self__` |
| `host/report` | period boundaries (Monday–Friday / whole month), grouping, character budget, save and reopen, polish catalogue |
| `host/schema` | the tool's JSON Schema is structurally valid |
| `host/host-compat` | the route-auth contract across DSH versions, and every action still answers |
| `client/panel` | toolbar, stat cards, filters, row actions, empty states |
| `client/identity` | sidebar id equals the main-panel key, route, locale namespace |
| `client/i18n` | dictionary completeness and no duplicates, placeholders, language switching |
| `client/report` | per-kind documents, collapsed settings, polish controls, the report dialog |

`tests/harness.mjs` supplies the shared launcher for both halves: the client gets a stub React
with the hook order **read from the source** (a hand-written slot table silently shifts when a
`useState` is added), and the host gets an in-memory domain and replaceable services.

**`npm test` runs in `prepublishOnly`** — a red suite cannot be published.

## Limitations

- Needs the host web server and the Connection trust gate; a CLI-only profile has no panel, though the agent tool still works
- Due reminders need the host Schedule service; without it the list still marks dates but nothing is delivered
- Recurring tasks roll over **on completion**; nothing is pre-generated in the background
- Import only merges: records absent from the backup are never removed
- Real file attachments, comments, milestones, and external sync are not implemented

---

## Version history

| Version | Changes |
|---|---|
| **0.1.13** | DSH 0.3.0-rc.2 compatibility: the route declares its `auth` policy instead of probing `connection.admit` by hand (which throws `cannot get property "connection.authentication" without inject` on the new host); an older host keeps a guarded fallback |
| **0.1.12** | Test suites moved into the repository (`tests/`, 8 suites, 274 assertions) with `npm test` in `prepublishOnly`; added 7 missing Chinese strings and one hardcoded build marker |
| **0.1.11** | Fixed an invalid `required: true` in the `todo` tool schema — a strictly validating gateway rejected the whole request with "This turn failed"; added `npm run verify:schema`, run automatically before publishing |
| **0.1.10** | Fixed the weekly and monthly views sharing one document (each kind now keeps its own, and so does its polish); completed the weekly and monthly report features: optional AI polish (five modes, three strengths, a selectable model, a target length and an extra instruction); **generating saves automatically**, one row per period (overwriting rather than piling up, both texts stored), with saved periods listed as chips that open in a dialog offering original/polished switching and copy; the layout is now a toolbar with collapsed settings; added the `reports` table and moved the storage domain to version 3, compatible with 1 and 2 |

| **0.1.9** | Docs: added the easiest install path — Plugins → Add plugin → enter the package name; corrected the view count to ten |
| **0.1.8** | Added weekly and monthly report views: the weekly covers the working week (Monday to Friday), the monthly the whole month (the 1st to the last day); grouped by project and rendered as a copyable document, with overdue limited to this period; supports a title, a character budget, per-item length, content switches, intro/outro wording, and extra items |
| **0.1.7** | Added a todo detail view, reachable from the list and every chart view, with the run summary rendered as Markdown rich text and openable in a dialog of its own; literal `\n` escapes left by storage now become real line breaks; fixed the requester filter showing the stored `__self__` key |
| **0.1.6** | Fixed "New session" quietly reusing the shared session and dropping the workspace; each automation owns its own Session, so archiving one affects only its own reminder; a stopped reminder is re-armed automatically; workspace matching now considers the project name, with three rules against false matches |
| **0.1.5** | README is bilingual; commit messages are generated from the diff and enforced as English Conventional Commits (commit-msg hook); a bilingual changelog entry is required before publishing; added the development log `docs/DEVELOPMENT.md` |
| **0.1.4** | One-step release script `scripts/release.mjs` (commit dev, merge main, tag, publish to npm) |
| **0.1.3** | Fixed the plugin detail page (it named a `meta.detail` file that did not exist); added `npm run verify:package` before publishing |
| **0.1.2** | The market index ships inside the package (`docs/index.json`); `scripts/sync-index.mjs` keeps version and publish time aligned |
| **0.1.1** | Command renamed to `/todos`; removed "file it without running"; added the unscheduled state and report; run summary became its own field; shared session; smart workspace matching; merge includes archived rows; duplicate; empty the recycle bin in one click |
| 0.1.0 | First release: CRUD, eight views, reports, dispatch, reminders, recycle bin, import and export |

Package `dsh-todo-pro`, storage domain `dsh_todo` (decoupled from the package name, so renaming never touches data).

---

## Further reading

| Document | Contents |
|---|---|
| [Development log](docs/DEVELOPMENT.md) | Design trade-offs, six iterations, **11 real pitfalls**, method notes |
| [Publishing guide](docs/PUBLISH.md) | One-step release, market index, GitHub Pages |
