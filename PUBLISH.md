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
| 版本 | 0.1.1 |
| `private` | 已移除，可发布 |
| `license` | MIT |
| `engines.dsh` | `>=0.2.0-rc.5` |

> 注意：**包名是 `dsh-todo-pro`，仓库名是 `dsh-todo-manager`**，两者不同。
> 这没有问题——索引里 `name` 是安装目标，`repository.url` 只是展示链接。
> 但 Git 源安装时用的是**仓库地址**，不是包名。

### 仍需处理

- **无 npm 登录**：`npm whoami` → `ENEEDAUTH`（当前 registry 是 `registry.npmmirror.com`）

## 版本与索引同步

`docs/index.json` 里的 `version` 和 `publishTimestamp` 必须与 npm 上的真实版本一致，
否则市场会显示错误的版本或发布时间。用脚本维护：

```bash
npm run verify:index          # 只检查，不一致时退出码 1（可放 CI）
npm run sync-index            # 同步：版本取 package.json，时间取 npm（未发布则取当前）
npm run sync-index -- --stamp 1796349252   # 手动指定时间
```

**`postpublish` 已挂上**：`npm publish` 成功后自动跑一次同步，
此时 npm 已知道确切发布时间，索引的 `publishTimestamp` 会被校正。

完整的发布循环：

```bash
npm version patch    # 或 minor / major
npm publish --access public
git add docs/index.json package.json
git commit -m "release $(node -p 'require("./package.json").version')"
git push
```

## 步骤

### 走 npm

```bash
# 1. 改名或加 scope，补齐 package.json 字段
# 2. 登录
npm login

# 3. 发布（注意：public 包要显式声明）
npm publish --access public

# 4. 确认
npm view <包名> version
```

然后更新 `docs/index.json` 的 `versions`，重新校验。

### 走 Git 源（推荐，避开命名冲突）

```bash
# 1. 仓库打 tag（索引要精确 commit）
git tag v0.1.1 && git push --tags

# 2. 取 commit SHA
git rev-parse HEAD

# 3. 把它填进 docs/index.json 的 source.commit
node scripts/gen-index.mjs   # 或手改

# 4. 校验
node scripts/gen-index.mjs --check
```

### 部署索引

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
