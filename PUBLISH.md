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

检查项：

| 检查 | 说明 |
|---|---|
| tarball 文件清单 | 实际会发布哪些文件 |
| `meta.detail` 是否在包里 | **缺失会让详情页直接报错**（DSH 不回退） |
| README 是否随包 | 详情页的兜底文档 |
| `cordis.patch.yml` 是否写对包名 | 装不上就没用 |
| 索引版本 = 包版本 | 否则市场显示旧版本 |
| `private` / `license` / `author` / `repository` / `engines` | 发布必需字段 |

**已挂到 `prepublishOnly`**：`npm publish` 前自动跑，有问题直接拦下。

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
1  切到 dev，npm version 升级（不自动打 tag）
2  sync-index 对齐市场索引
3  提交 dev 并推送
4  合并到 main（--no-ff）
5  npm publish
6  postpublish 校准真实发布时间 → 在 main 补一次提交
7  打标签 vX.Y.Z
8  推送 main + 标签
9  合并 main 回 dev，推送（两分支结束对齐）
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
