# DSH Plugin Dev

从 [`dsh-cost-ledger`](https://github.com/wenxpro/dsh-cost-ledger) 抽离出来的 **DeepSeek Harness（DSH）插件研发模板与工具集**：服务端 / 浏览器双包骨架、Cordis bundle patch、设置面板槽位、配置与热更新、校验与发布包烟测、CI 工作流，以及真实 Desktop 调试脚本。

> 本仓库只包含 DSH 插件研发的通用工程内容，不包含成本、计价、账本、模型路由等任何业务领域逻辑。

- 宿主基线：`dsh@0.2.2-rc.5`（`engines.dsh: >=0.2.2-rc.5 <0.4.0-0`），Node 22+
- 文档与脚本最近核对：2026-12-17
- 许可证：MIT

## 仓库内容

| 路径 | 作用 |
|---|---|
| [`template/packages/dsh-plugin-demo/`](template/packages/dsh-plugin-demo/) | 服务端插件骨架：`name` / `inject` / `Config`（Schemastery）/ `apply`、`/plugindemo` 命令、`cordis.patch.yml`、包元数据与假 ctx 单测 |
| [`template/packages/dsh-plugin-demo-client/`](template/packages/dsh-plugin-demo-client/) | 浏览器半侧骨架：lazy-CJS `lib/client.js`、中英文字典、`settings.section` + `settings.section.icon` 槽位注册、命令桥取数与测试 |
| [`scripts/validate-plugin-packages.mjs`](scripts/validate-plugin-packages.mjs) | 校验两个包的元数据、bundle patch、客户端契约，并扫描发布文件里的本机绝对路径 / 密钥形状 |
| [`scripts/smoke-clean-install.mjs`](scripts/smoke-clean-install.mjs) | 发布包烟测：`npm pack` 两个包 → 解包到临时目录 → 解包入口 `apply()` 并执行命令 |
| [`scripts/check-profile-config.mjs`](scripts/check-profile-config.mjs) | 解析本机 profile 的 `cordis.patch.yml`，查看某个插件合并后的 effective config |
| [`scripts/cdp-eval.mjs`](scripts/cdp-eval.mjs) / [`scripts/cdp-shot.mjs`](scripts/cdp-shot.mjs) | 通过 CDP 在真实 DSH Desktop 渲染进程中执行 JS / 截图 |
| [`scripts/precommit.sh`](scripts/precommit.sh) | 提交前完整自检（包校验 → 服务端单测 → 客户端契约/渲染测试 → 发布包烟测） |
| [`.github/workflows/verify.yml`](.github/workflows/verify.yml) / [`release.yml`](.github/workflows/release.yml) | CI 校验；推 `v*` tag 时打包两个 tarball 并创建 GitHub Release（可选 npm 发布） |
| [`docs/`](docs/README.md) | 宿主接缝、客户端槽位、测试调试、发布流程 |

## 快速开始

### 1. 直接验证本仓库

要求 Node 22+。`precommit.sh` 在缺少模板依赖时会自动 `npm ci`；也可以手动先装：

```sh
sh scripts/precommit.sh            # 自动安装依赖（如有需要）并跑全部检查
sh scripts/precommit.sh --clean    # 强制删除 node_modules 后重新 npm ci 再检查
```

脚本应输出服务端 6 项单测、客户端 5 项单测全部通过，以及发布包烟测通过。

### 2. 基于模板创建自己的插件

1. 复制 `template/packages/dsh-plugin-demo` 与 `template/packages/dsh-plugin-demo-client` 到新仓库的 `packages/` 下，并改成自己的目录名（例如 `packages/dsh-my-plugin`、`packages/dsh-my-plugin-client`）。
2. 全局替换以下占位符（**先替换客户端包名**，避免被服务端包名的前缀替换误伤）：

   | 占位符 | 替换为 |
   |---|---|
   | `@example/dsh-plugin-demo-client` | 客户端包名，如 `@acme/dsh-my-plugin-client` |
   | `@example/dsh-plugin-demo` | 服务端包名，如 `@acme/dsh-my-plugin` |
   | `plugin-demo` | 设置分区 id、patch 入口 id、CSS 前缀来源等，如 `my-plugin` |
   | `plugindemo` | 命令名，如 `myplugin` |
   | `plugin-demo/1` | 面板 JSON 契约版本，如 `my-plugin/1` |
   | `dpd-` | 面板 CSS 类前缀，如 `dmp-` |
   | `NS = 'plugin-demo-client'` | 客户端语言命名空间 |

3. 替换 `icon.svg`、`description`、`repository` / `homepage` / `bugs`、可选的 `engines.dsh`。
4. 把通用脚本、workflow 与文档按需拷到新仓库；校验和烟测脚本接受插件根目录参数（根目录下需有 `packages/`）：

   ```sh
   node scripts/validate-plugin-packages.mjs /path/to/your-plugin-repo
   node scripts/smoke-clean-install.mjs /path/to/your-plugin-repo
   ```

5. 安装并测试：

   ```sh
   cd packages/dsh-my-plugin
   npm install --no-audit --no-fund
   node --test
   ```

模板里的 `dsh-plugin-demo` 是一个可运行的最小插件：服务端注册 `/plugindemo`（支持 `--json`），设置页新增“插件示例”分区，打开时通过命令桥取数并显示问候语与展示模式。

## 最小插件契约

### 服务端包

- `package.json`
  - `"type": "module"`，`exports["."]` 指向入口
  - `"dsh": { "bundle": { "patch": "./cordis.patch.yml" } }`：声明本包是一个可插入宿主运行树的 bundle
  - `"engines": { "dsh": ">=0.2.2-rc.5 <0.4.0-0" }`：只覆盖实际验证过的宿主版本线
  - `"files"` 白名单包含运行时所需文件（`src`、`cordis.patch.yml`、`icon.svg`）
  - `"peerDependencies"` 声明 `@deepseek-ai/schemastery`（本地单测同时装进 `devDependencies`）
- 入口（默认 `src/index.js`）导出：
  - `name`：包名
  - `inject`：cordis 静态依赖（模板为 `['commands']`；缺了依赖插件不会激活）
  - `Config`：**必须是 Schemastery schema**，宿主挂载前会调用 `Config['~standard'].validate(raw)`；普通对象会抛错并导致插件不激活
  - `apply(ctx, config)`：注册命令 / 监听事件 / 声明清理逻辑
- `cordis.patch.yml`：一条 patch 同时 `insert` 服务端行与客户端行；客户端行只写 `id` + `name`，不需要 config
- live 字段：`.volatile()` 声明；宿主提交后触发 `ctx.on('loader/volatile-update', ...)`，重新读取即可，不重启插件
- 注册资源时用 `ctx.effect(() => dispose, 'label')` 绑定生命周期，避免卸载后残留

### 客户端包

- `package.json`
  - `"main": "./lib/index.js"`（Node 半侧空 `apply`），`exports["./client"]` 指向浏览器 bundle
  - `"dsh": { "client": { "platform": "web", "inject": ["@deepseek-ai/dsh-client-locale", "@deepseek-ai/dsh-client-ui-settings"] } }`
  - `"files"` 至少包含 `lib`、`icon.svg`
- `lib/client.js` 是 **lazy-CJS 脚本**，不是 ESM：
  - 无顶层 `import` / `export`，无构建链依赖
  - 调用 `window.__ModuleLoader__.load({ id: '<客户端包名>', factory: (require) => exports })`
  - 导出 `apply`、`inject`；`inject` 至少包含 `['slots', 'locale', 'remote.commands']`（按需增删）
- `apply(ctx)` 的硬约束：
  1. 组件不接触 `ctx`；服务在 `apply` 作用域捕获，通过槽位注册的 `inject: () => ({ ... })` 投影成回调
  2. **槽位注册放在 `ctx.inject(['slots', 'remote'], (scope) => { ... })` 内**；在 `apply` 阶段直接读 `ctx.remote` 会静默中断注册
  3. 所有服务读取都推迟到调用时（惰性函数 / 点击 / 组件效果内）
  4. `settings.section.icon` 与 `settings.section` 使用**同一个 id**；图标未匹配到 section 不会渲染
  5. 样式只用宿主 `body` 上真实存在的 `--dsw-*` 令牌，不使用原生 `select` 与渐变

### Profile 侧

- 把**服务端包名**加入 profile 的 `dsh.profile.bundles`（`~/.dsh/profiles/<profile>/package.json`）；客户端包由服务端包的 bundle patch 一并插入，不单独进 `bundles`
- 安装两个包到 profile 的 `node_modules`（本地开发可安装 `npm pack` 产物）
- profile 的 `cordis.patch.yml` 可覆盖插件 config；settings 写入会在文件末尾追加 `- id: <id>` 覆盖行，**整块替换 `config`，不是深合并**，用 `scripts/check-profile-config.mjs` 看最终生效值

## 常用命令

```sh
sh scripts/precommit.sh                                   # 提交前完整自检
node scripts/validate-plugin-packages.mjs template        # 校验包元数据与客户端契约
node scripts/smoke-clean-install.mjs template             # npm pack + 临时解包运行
node scripts/check-profile-config.mjs <plugin-id>         # 查看 desktop profile 中生效配置
node scripts/check-profile-config.mjs desktop <plugin-id> # 指定 profile
node scripts/cdp-eval.mjs 'document.title'                # Desktop 开 9333 调试端口时执行 JS
node scripts/cdp-shot.mjs /tmp/dsh-panel.png              # 截图
```

## 文档索引

- [docs/README.md](docs/README.md) —— 文档入口与阅读顺序
- [docs/01-architecture.md](docs/01-architecture.md) —— 双包结构、启动与取数链路、配置/热更新/生命周期
- [docs/02-host-seams.md](docs/02-host-seams.md) —— 宿主接缝登记表（基于 `dsh@0.2.2-rc.5` 核对）
- [docs/03-client-panel.md](docs/03-client-panel.md) —— 设置面板槽位、lazy-CJS 契约、命令桥取数、主题令牌
- [docs/04-testing-debugging.md](docs/04-testing-debugging.md) —— 测试层级、profile 安装验证、CDP 调试与故障排查
- [docs/05-publishing.md](docs/05-publishing.md) —— 版本号、打包、tag/Release、可选 npm 发布与回滚

## 来源与边界

- 抽离自 `dsh-cost-ledger` 的插件工程实践：服务端入口与配置、bundle patch、客户端 lazy-CJS 设置面板、假 ctx 测试、React stub 契约/渲染测试、profile 校验脚本、pack 烟测、CDP 调试脚本与发布流水线。
- **不包含**：成本与计价引擎、账本 / 存储 schema、影子成本、模型目录、路由规则等任何业务实现或文档。
- 宿主仍处于 rc 迭代期；升级宿主前先按 [docs/02-host-seams.md](docs/02-host-seams.md) 重新核对接缝，并同步调整 `engines.dsh`。
