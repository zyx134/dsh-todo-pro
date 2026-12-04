# 发布到 DSH 插件库

## 先理解模型

**DSH 没有中心化插件库。** 官方文档明确写「DSH 不内置任何索引源」——
所谓「插件库」是**索引文件**（一个 JSON），谁发布索引、谁就是一个源。

```
你的索引 index.json  +  icons/    →  任意静态托管（https）
                                          ↓
用户：设置 → 启用「自定义插件索引」 → 插件页「发现」→ 添加索引源（填 URL）
                                          ↓
                                     浏览 / 搜索 / 一键安装
```

所以「发布」= **把索引放上静态主机 + 让用户订阅你的 URL**。

---

## 当前状态

本仓库 `docs/` 下已生成**可发布、且已通过官方校验器**的索引：

```
docs/
├── index.json                  # format 1 索引
├── icons/dsh-todo-pro.svg      # 图标（相对引用，换主机不用改）
├── architecture.svg            # README 用的架构图
└── wireframes/                 # README 用的线框图
```

校验方式（与 DSH 内部同一份代码）：

```js
import { parseMarketIndex } from '@deepseek-ai/dsh-plugin-market-index'
parseMarketIndex(index, 'https://your-host/index.json')   // 不通过会抛错并给出 JSON 路径
```

---

## 当前配置

| 项 | 值 |
|---|---|
| 包名 | `dsh-todo-pro`（npm 上未被占用） |
| 仓库 | https://github.com/zyx134/dsh-todo-pro |
| 作者 | zyx134 |
| 版本 | 见 `package.json`（与索引同步由脚本保证） |
| `private` | 已移除，可发布 |
| `license` | MIT |
| `engines.dsh` | `>=0.2.0-rc.5` |

包名、仓库名都是 `dsh-todo-pro`；索引里的 `name` 是安装目标，`repository.url` 是页面上的源码链接。

**npm 已登录**（`zyx134`），0.1.1 与 0.1.2 已发布。

## 发布前自检

```bash
npm run verify:package
```

**发布前必须在 README 的「版本历史」里写好本次变更**，否则自检失败、发布中止：

```markdown
| **0.1.5** | 一句话说清这次改了什么 |
```

变更记录只能由人写——脚本不知道你改了什么。

**版本历史里最多只能有一条未发布条目**，且必须在表格最上面。一次 `npm publish`
只带一个版本，所以写成：

```markdown
| **0.1.9** | 计划中的再下一版 |   ← 多余
| **0.1.8** | 本次要发的版本 |     ← 应该只有这一条
```

会被 `verify:package` 拒绝（`0.1.9, 0.1.8` 两条未发布）。发 minor / major
不受影响：`0.1.7 → 0.2.0` 的条目仍算"一条未发布"，正常通过。

检查项：

| 检查 | 说明 |
|---|---|
| tarball 文件清单 | 实际会发布哪些文件 |
| `meta.detail` 是否在包里 | **缺失会让详情页直接报错**（DSH 不回退） |
| README 是否随包 | 详情页的兜底文档 |
| `cordis.patch.yml` 是否写对包名 | 装不上就没用 |
| 索引版本 = 包版本 | 否则市场显示旧版本 |
| **README 有本次版本的变更记录** | 否则发布在「检查变更记录」阶段中止，工作区不受影响 |
| **版本历史最多超前一条** | 一次发布只带一个版本；多写的高版本会被拦下，且待发布那条必须在最上面 |
| `private` / `license` / `author` / `repository` / `engines` | 发布必需字段 |

**已挂到 `prepublishOnly`**：`npm publish` 前自动跑，有问题直接拦下。

## 提交规范

提交信息一律用**英文**，格式为 **Conventional Commits**：`type(scope): summary`。

> 中文提交会被 `commit-msg` 钩子拒绝。README 双语，但 git 历史只保留英文：
> 历史是给工具和跨国协作者读的。

```
feat(panel): 支持周视图拖拽改期
fix(host): 提醒去重后不再残留
docs: 补充发布纪律
chore(release): v0.1.5
```

| type | 用途 |
|---|---|
| `feat` | 新功能 |
| `fix` | 修缺陷 |
| `docs` | 文档 |
| `refactor` | 重构（不改行为） |
| `perf` | 性能 |
| `test` | 测试 |
| `build` / `ci` | 构建、流水线 |
| `chore` | 杂务（含发布） |
| `revert` | 回滚 |

**拒绝**：`init`、`update config`、`update README.md` 这类只描述"动过文件"的信息。

### 自动生成

工作区有改动时不需要手写提交信息——脚本从 `git diff` 生成：

```bash
npm run release -- --bump patch          # 预演时能看到生成的信息
```

生成的形态：

```
feat: add docs and release tooling

release tooling:
  .githooks/commit-msg (new) — path, message, problems
  scripts/release.mjs (+120/-14)
docs:
  README.md (+340/-2)
package:
  package.json (+3/-1)
```

- **type** 由改动性质推断：新增代码文件 → `feat`，纯文档 → `docs`，净删除 → `chore`
- **scope** 由改动区域推断：`panel`（client.js）、`host`（index.js）、`release`（scripts/）、`docs` 等
- **正文**列出每个文件与它新增的声明名

不满意就用 `--message` 覆盖。

### 三道关口

| 关口 | 时机 |
|---|---|
| `commit-msg` 钩子 | 每次 `git commit`；`npm run hooks` 启用一次即可 |
| 自动生成 + 校验 | `release.mjs` 提交工作区改动前 |
| 发布提交正文 | 自动取自 README 的**英文**变更记录 |

```bash
npm run hooks                              # 启用钩子（每个 clone 一次）
npm run check:commit -- --last 10          # 检查历史
npm run check:commit -- "feat(x): y"       # 检查单条
```

确需跳过钩子：`git commit --no-verify`。

### 发布时的提交序列

一次发布产生四个提交，标题各不相同——两个提交共用标题会被当成重复：

```
feat: add docs and release tooling              ← 你的改动（自动生成）
chore(release): v0.1.5                          ← 版本 + 索引，正文是英文变更记录
chore(release): merge dev into main (v0.1.5)    ← 合并，正文是变更记录
chore(release): sync v0.1.5 back to dev         ← 回合同步
```

标签是 **annotated tag**，`git show v0.1.5` 直接看到发布说明。

## 一键发布

`scripts/release.mjs` 把整条发布链做完，顺序经过设计——**标签只在 npm 发布成功之后才打**，
所以 `vX.Y.Z` 永远意味着"这个版本确实在 npm 上"。

```bash
npm run release -- --bump patch        # 预演，什么都不改
npm run release -- --bump patch --yes  # 真正执行
```

### 它做什么

```
检查    分支存在 / 无未完成 git 操作 / 标签未占用 / 版本未发布 / npm 已登录
自检    verify-package.mjs（6 项）
──────────── 以上任一失败即中止，不产生任何改动 ────────────
1  切到 dev，提交工作区改动（用 --message）
2  npm version 升级（不自动打 tag）
3  sync-index 对齐市场索引
4  提交版本变更（正文 = README 变更记录）并推送
5  合并到 main（--no-ff）
6  npm publish
7  postpublish 校准真实发布时间 → 在 main 补一次提交
8  打 annotated tag vX.Y.Z（消息 = 变更记录）
9  推送 main + 标签
10 合并 main 回 dev，推送（两分支结束对齐）
```

### 参数

| 参数 | 作用 |
|---|---|
| `--bump patch\|minor\|major` | 自动升级版本 |
| `--version 0.2.0` | 指定确切版本（与 `--bump` 二选一） |
| `--branch dev` | 工作分支（默认 `dev`） |
| `--main main` | 主分支（默认 `main`） |
| `--yes` / `-y` | 真正执行；不加就是预演 |
| `--dry-run` | 显式预演 |
| `--no-push` | 只在本地提交、合并、打标签，不推远端 |
| `--skip-publish` | 不发 npm（配合 `--no-push` 可完整演练） |
| `--message "..."` / `-m` | 覆盖自动生成的提交信息 |

### 出错时的行为

| 阶段 | 退出码 | 处理 |
|---|---|---|
| 发布前失败 | 1 | 列出已做的改动，用 `git reset` 回退 |
| **发布后**失败 | 2 | 打印手动补救命令（补 tag、推分支） |

因为 `npm publish` 不可撤销，脚本在它之前的所有检查都是"宁可不做也不做错"。

### 只发 npm 不发 git？

用 `--skip-publish` 的反面：直接 `npm publish --access public`，
`prepublishOnly` 会先跑自检，`postpublish` 会校准索引。

## 部署索引

把 `docs/` 整个目录传到任意静态主机：

- GitHub Pages / GitLab Pages
- 对象存储（OSS / S3 + CDN）
- 任意能返回 `https` 的 Web 服务器

要求：**UTF-8 JSON、2xx、不重定向、≤128 MiB**。
相对图标随目录一起传即可，不用改文件。

仓库 Settings → Pages → Source 选 `main` 分支 **`/docs`**，则索引地址为：

```
https://zyx134.github.io/dsh-todo-pro/index.json
https://zyx134.github.io/dsh-todo-pro/icons/dsh-todo-pro.svg
```

### 让用户订阅

1. 打开 **插件** 页
2. **实验性插件** → 打开「**自定义插件索引**」
3. 「已安装」旁边出现「**发现**」→ 点「添加索引源」
4. 填入 `https://zyx134.github.io/dsh-todo-pro/index.json`
5. 浏览 → 卡片 → 安装

---

## 关于 dshmarket（另一套生态）

你已安装的 `dshmarket` 是**社区市场**，用的是另一套目录：

```
https://awesome-dsh-plugin.com/plugins.json
```

它和官方「发现」页**互不相通**。要从这里上架，需按社区仓库的贡献流程提交（当前网络无法访问该域名，无法核实其提交流程）。

---

## 校验清单

发布前逐项确认：

- [ ] `index.json` 通过 `parseMarketIndex`
- [ ] `icon` 用相对路径（或内联 data: ≤32 KiB）
- [ ] 每个 `version` 都有 `publishTimestamp`（Unix 秒）
- [ ] 版本按 SemVer 降序
- [ ] `engines.dsh` 与包自身声明一致
- [ ] Git 源用 40 位完整 SHA，不用分支名
- [ ] 索引与 `icons/` 一起部署，路径对得上
- [ ] 用 `curl -I` 确认返回 200、无重定向、content-type 为 JSON
