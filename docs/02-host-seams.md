# 02 · 宿主接缝登记表

> 基线：`dsh@0.2.2-rc.5` 安装版（`~/.dsh/profiles/node_modules/@deepseek-ai/*`），核对日期 2026-12-17。
> 宿主在 rc 线变化快；升级前按 §4 重新核对，并同步 `engines.dsh`。

状态取值：

- **已核**：读过安装版类型声明 / README / 源码，锚点可复核。
- **已用**：模板代码实际采用，并由单元测试或烟测覆盖。
- **真机验证**：同一套接缝模式在真实 DSH Desktop 的同版本宿主上跑通过（来源于 `dsh-cost-ledger` v0.1.0 的 Desktop 回归，2026-12-17）。

## 1. 服务端（Node / cordis）

| 接缝 | 用途 | 契约要点 | 锚点（`dsh@0.2.2-rc.5`） | 状态 |
|---|---|---|---|---|
| `package.json#dsh.bundle.patch` | 声明 bundle patch 入口 | 指向 YAML 文件；patch 顶层是数组，`- insert:` 插入 loader 行，每行含 `id`、`name`、可选 `config` | 宿主 loader / `@deepseek-ai/cordis-plugin-loader`；模板 `cordis.patch.yml` | 已用 · 真机验证 |
| `engines.dsh` | 声明兼容宿主版本线 | 只覆盖实际验证过的版本；缺省才回退 peer 范围 | 宿主 `plugin-engines-dsh` 升级指南 | 已用 · 真机验证 |
| `export const name` | 插件名 | 与包名一致 | 模板 `src/index.js` | 已用 |
| `export const inject` | cordis 静态依赖 | 缺少任一服务时插件不激活；**在根作用域访问未 inject 的服务属性会抛 `cannot get property "X" without inject`**，与是否 optional 无关 | 模板 `src/index.js` 的 `['commands']` | 已用 · 真机验证 |
| `export const Config` | 配置 schema | 必须是 Schemastery schema；宿主在挂载前调 `Config['~standard'].validate(raw)`，普通对象会因缺 `validate` 导致插件不激活 | `@deepseek-ai/schemastery`；模板 `src/index.js` | 已用 · 真机验证 |
| `.volatile()` 字段 | live 配置 | 宿主提交后触发 `loader/volatile-update`；字段可能是普通值或带 `.get()` 的引用，读取时两种都要兼容 | 模板 `Config.displayMode` 与 `unwrapVolatile()` | 已用 · 真机验证 |
| `ctx.on('loader/volatile-update', fn)` | 重读 live 配置 | 返回 disposer；回调里重新读 config，不重建重资源，校验失败保留上一份有效配置 | 模板 `apply()`；`dsh-cost-ledger` 的 ADR-0018 实现 | 已用 · 真机验证 |
| `ctx.commands.register(def)` | 注册斜杠命令 | `def = { name, description, handler }`；`name` 小写且不带 `/`；`handler(invocation)` 可同步或异步，返回 `{ kind: 'success', text? }` 或 `{ kind: 'error', text }`；返回 disposer | `@deepseek-ai/dsh-commands/lib/types/index.d.ts`（`CommandDefinition`、`CommandRuntime.register`、`CommandResult`） | 已用 · 真机验证 |
| `invocation.rawInput` | 命令原始输入 | 命令名之后的完整文本（含分隔空白）；命令可自定义 `--json`、`--locale` 等子参数 | `dsh-commands/lib/types/index.d.ts`（`CommandInvocation.rawInput`） | 已用 · 真机验证 |
| `ctx.effect(fn, label)` | 生命周期清理 | 把 `register` 返回的 disposer 挂到插件 fiber；卸载时自动注销命令/字典 | 模板 `apply()`（`ctx.effect` 存在性判断后调用） | 已用 |
| `ctx.get(serviceName)` | 懒读取可选服务 | 可选能力不要进静态 `inject`，改为调用点读取并检查形状；缺服务时返回 `undefined` | 模板客户端 `scope.get('sessions')`、`scope.get('configForms')` | 已用 |
| `ctx.logger` | 日志 | 宿主注入 logger 时用 `info/warn/error`；写诊断文件时不要把日志当唯一证据 | 模板 smoke 的 fake ctx 提供空 logger | 已核 |

### 命令返回示例

```js
ctx.commands.register({
  name: 'plugindemo',
  description: 'DSH plugin demo command',
  handler: async (invocation) => {
    const raw = String(invocation?.rawInput ?? '').trim()
    if (raw === '--json') {
      return { kind: 'success', text: JSON.stringify({ contract: 'plugin-demo/1', ... }) }
    }
    return { kind: 'success', text: 'plain text' }
  },
})
```

- 命令执行会在会话日志里追加 `command/run` 与 `command/done` 并渲染到聊天；设置面板不要每开一次刷新就反复执行命令（模板只在页面挂载时取一次）。
- 缺失输入/参数用 `kind: 'error'` 明确报错，不要抛未捕获异常让宿主兜底。

## 2. 客户端（浏览器）

| 接缝 | 用途 | 契约要点 | 锚点（`dsh@0.2.2-rc.5`） | 状态 |
|---|---|---|---|---|
| `package.json#dsh.client` | 声明浏览器插件 | `{ platform: 'web', inject: [locale, ui-settings ...] }`；`exports["./client"]` 指向 bundle；非平台种子表的模块写进 `dsh.client.external` | `@deepseek-ai/dsh-client-modules/README.md`「Declaring a client plugin」 | 已用 · 真机验证 |
| `window.__ModuleLoader__.load({ id, factory })` | 注册 lazy-CJS 模块 | `id` 必须等于客户端包名；`factory(require)` 返回 `module.exports`；bundle 不能有顶层 `import`/`export`；执行只登记 factory，模块体副作用推迟到 materialization | `dsh-client-modules/README.md`「Lazy-CJS model」「What the browser loads」 | 已用 · 真机验证 |
| `exports.apply` / `exports.inject` | 浏览器插件入口 | `factory(require)` 的返回值必须导出 `apply` 与 `inject` 数组 | `dsh-client-modules` 的 boot 要求；模板 `lib/client.js` | 已用 · 真机验证 |
| `ctx.locale.register(ns, { zh, en })` | 注册双语文案 | 命名空间 + 基线语言字典（zh/en 必填）；返回 disposer；重复 `(ns, locale)` 会抛错 | `@deepseek-ai/dsh-client-locale/lib/types/client/index.d.ts`（`register` 重载） | 已用 · 真机验证 |
| `ctx.locale.bind(ns)` | 取翻译函数 | 返回稳定引用；用于槽位 `label: () => t('nav')` | 同上（`bind`） | 已用 · 真机验证 |
| `ctx.locale.getSnapshot()` | 读当前语言 | `snapshot.active`；用于命令桥的 `--locale` 参数 | 同上（`getSnapshot`、`LocaleSnapshot`） | 已用 · 真机验证 |
| `ctx.inject(['slots', 'remote'], scope => ...)` | 进入可选服务作用域 | **槽位注册必须在这里做**；在 `apply` 根阶段读 `ctx.remote` 会报 `cannot get property "remote" without inject` 并静默中断注册 | 模板 `lib/client.js` 的 `apply` | 已用 · 真机验证 |
| `scope.slots.inject(name, fn)` / `scope.slots.register(def, Component)` | 注册槽位 | 见 [03-client-panel.md](03-client-panel.md#2-槽位注册)；`settings.section` 与 `settings.section.icon` 用同一 `id`，`icon` 的 `label` 不渲染 | `@deepseek-ai/dsh-client-ui-settings/lib/types/client/contract/slots.d.ts`（`SlotMap`、`SettingsSectionOwnerProps`、`SettingsSectionIconOwnerProps`） | 已用 · 真机验证 |
| `scope.remote.commands.execute(sessionId, line, [])` | 客户端经命令桥调用服务端命令 | 返回 `{ ok, value?: { result }, error? }`；`value === undefined` 表示未知命令；会受会话归属限制（子代理路由会话可能被拒），需候选重试 | 模板 `readStatus`；`dsh-cost-ledger` 真机踩坑记录 | 已用 · 真机验证 |
| `scope.get('sessions')` + `manager.listSnapshotCache.items` | 找候选会话 | 行形状 `{ sessionId, updatedAt }`；防御式读取并 `try/catch`，拿不到就当作没有会话，不编造 id | 模板 `resolveSessionIds`；真机验证 | 已用 · 真机验证 |
| `scope.get('configForms').get(configId)` | 可选配置表单 | 表单对象 `getSnapshot()`（`status/writable/revision/value`）、`subscribe(fn)`、`mutate(ops, revision)`；无该服务时只读降级 | `@deepseek-ai/dsh-client-ui-settings` 类型；`dsh-cost-ledger` 策略卡 | 已核 · 真机验证（按需接） |
| `document.head` 注入 `<style data-plugin-css>` | 客户端样式 | 按固定 key 去重，只注入一次；仅用宿主 `--dsw-*` 令牌 | 模板 `injectStyleOnce()` | 已用 · 真机验证 |

### 2.1 客户端 `require` 边界

- 平台种子表包含 `react` 等基础模块；`@deepseek-ai/dsh-client-ui-primitives` 等是否可用取决于当前宿主基线表。
- 模板只 `require('react')`，不依赖 UI primitives，所有控件用 `React.createElement` 构建。
- 需要非基线模块时先在宿主安装版里确认它是种子表成员；否则必须在 `dsh.client.external` 声明供应者，且供应者必须是已激活的动态包。第三方插件最稳妥的路径是只用 `react` 与宿主主题令牌。

## 3. 可选宿主能力（按需接，模板默认不依赖）

这些能力在 `dsh@0.2.2-rc.5` 上已核对过，但是否需要由业务插件决定：

| 能力 | 接缝 | 注意 |
|---|---|---|
| 持久化 domain 存储 | `@deepseek-ai/dsh-storage-domain` + `ctx.storageDomain.open` | 服务名是 `ctx.storageDomain` 而非 `ctx.storage.domain`；放进静态 `inject` 后缺服务的 profile 整个插件不激活，须配合接缝探测/降级 |
| 会话事件与会话头 | `ctx.on(...)` / `agent.session.header` 等 | 字段与事件随宿主版本变化，必须写清版本锚点；不是所有 profile 事件都可达 |
| 模型选择 / 上下文 | `agent.model.select/current`、`ctx.llm.listModels`、`resolveModelInfo` | 路由/模型业务专用，模板不引入；升级时属于重点复测项 |
| 可写配置表单 | 客户端 `configForms` + 服务端 volatile 字段 | 宿主写入是整块 config 替换语义；保存前校验、失败保留旧值并反馈 |

接缝设计原则：

1. **静态 `inject` 只放“缺了插件就完全无法工作”的服务**。
2. 可选服务一律在调用时 `get` 并检查方法形状（`typeof x === 'function'`），缺失时降级而不是抛错。
3. 每个业务接缝都写进登记表：版本、锚点、核对日期、缺失时的行为。

## 4. 宿主升级复核清单

1. 读目标版本升级指南与相关包 `README` / `lib/types`，先对照本表逐行检查。
2. 重点复核：`Config['~standard'].validate`、`loader/volatile-update`、`commands.register` 返回形状、`slots.d.ts` 中 `settings.section*` 选项、`dsh.client` 声明与 `__ModuleLoader__` 契约、`remote.commands.execute` 返回形状、sessions 快照结构。
3. 更新 `engines.dsh`，只声明实际验证过的范围。
4. 跑 `sh scripts/precommit.sh`；如果业务插件有真实 Desktop 验证，重新装进 profile 验证设置页与命令。
5. 更新 [02-host-seams.md](02-host-seams.md) 的核对日期与锚点。

## 5. 接缝失效时的典型症状

| 症状 | 可能原因 | 处置 |
|---|---|---|
| 插件完全没加载 | profile `bundles` 没写服务端包名、`engines.dsh` 不满足、bundle patch 路径不对 | 检查 profile `package.json`、`dsh.bundle.patch` 文件与 `engines.dsh` |
| 插件静默不激活、无报错 | `Config` 不是 Schemastery schema；静态 `inject` 缺服务；`package.json` 无 `dsh.bundle.patch` | 按 [04-testing-debugging.md](04-testing-debugging.md#5-故障排查) 逐项排查 |
| 命令不存在 | 没在 `apply` 注册；`apply` 提前 return（如 `enabled: false`）；参数/schema 校验失败 | `node scripts/check-profile-config.mjs <plugin-id>` 看 effective config；查宿主日志 |
| 设置页没有入口 | 客户端包没被 bundle patch 插入；客户端 `apply` 在根作用域读服务抛错中断；`settings.section` 注册 id 与 icon 不一致；`dsh.client`/exports 不合法 | 用 CDP 查页面模块与控制台；核对 `dsh.client`、`exports["./client"]`、注册代码 |
| 面板显示读取失败 | 候选会话都被宿主拒绝、命令返回错误、未编译进客户端等 | 先用同一会话手工执行 `/plugindemo --json` 验证服务端；再查候选重试与错误详情 |
| 改了配置不生效 | 覆盖块整块替换导致其他字段丢失；字段不是 `.volatile()` 又没重启；宿主拒绝配置 | `check-profile-config.mjs` 看生效值；看 `loader/volatile-update` 是否触发 |
