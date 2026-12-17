# 03 · 客户端设置面板

浏览器半侧文件：`template/packages/dsh-plugin-demo-client/lib/client.js`。它是一个**无构建链的 lazy-CJS 单文件**，只依赖宿主平台种子表与主题令牌。

## 1. 文件形态

```js
window.__ModuleLoader__.load({
  id: '@example/dsh-plugin-demo-client',     // 必须等于客户端包名
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    const React = require('react')
    const h = React.createElement

    function apply(ctx) { /* 注册字典、槽位 */ }

    exports.apply = apply
    exports.inject = ['slots', 'locale', 'remote.commands']
    exports.DemoSection = DemoSection        // 可选：供测试/排查导出
    exports.SectionNavIcon = SectionNavIcon
    exports.messages = messages
    return module.exports
  },
})
```

硬性约束（违反后宿主往往只表现为“面板没出现”，没有明显报错）：

1. **脚本不是 ESM**：顶层不能出现 `import` / `export`，不能依赖编译产物。
2. **只登记 factory**：执行 bundle 时除了 `load(...)` 不应触发业务副作用；样式注入放在 `apply` 中。
3. **`id` 等于包名**：客户端模块系统的模块身份就是包名，`<id>/client` 与裸包名解析到同一 exports。
4. **只 `require` 平台种子表模块**：模板只用 `react`。第三方包无法新增 Remote 服务，不要假设能 require 宿主内部路径。
5. `factory` 返回对象必须导出 `apply` 函数与 `inject` 数组。

## 2. 槽位注册

`@deepseek-ai/dsh-client-ui-settings` 在根作用域声明了两个列表槽位：

| 槽位 | 用途 | 注册选项 | 组件收到的 props |
|---|---|---|---|
| `settings.section` | 设置面板左侧导航的一项及右侧页面 | `id`（section key）、`order`（导航顺序）、`label: () => t('nav')`、`locale: NS`、`inject: () => face` | owner props `{ close }` + `inject()` 返回的 face + 注入的 `t` |
| `settings.section.icon` | 对应 section 的导航图标（inline 列表） | `id` **必须等于目标 section 的 id**、`order`；`label` 选项不显示 | `{ size, active }`（模板只用 `size`） |

注册模板：

```js
const inject = ['slots', 'locale', 'remote.commands']

function apply(ctx) {
  injectStyleOnce()
  const t = ctx.locale.bind(NS)
  ctx.effect(() => ctx.locale.register(NS, messages), 'plugin-demo-client: dictionaries')

  const localeService = ctx.locale
  const activeLocale = () => {
    try { return localeService?.getSnapshot?.()?.active === 'en' ? 'en' : 'zh' } catch { return 'zh' }
  }

  ctx.inject(['slots', 'remote'], (scope) => {
    const readStatus = async (localeArg) => { /* 见 §3 */ }

    scope.slots.inject('settings.section.icon', () => scope.slots.register({
      name: 'settings.section.icon',
      id: 'plugin-demo',
      order: 80,
    }, SectionNavIcon))

    scope.slots.inject('settings.section', () => scope.slots.register({
      name: 'settings.section',
      id: 'plugin-demo',
      order: 80,
      label: () => t('nav'),
      locale: NS,
      inject: () => ({ readStatus }),
    }, DemoSection))
  })
}
```

关键点：

- **两层 `inject` 各司其职**：顶层 `inject = ['slots', 'locale', 'remote.commands']` 声明 `apply` 本身需要的服务；`ctx.inject([...], scope => ...)` 在回调作用域里懒读取 `scope.remote`、`scope.get('sessions')`、`scope.slots`。在 `apply` 根阶段读 `ctx.remote` 会抛 `cannot get property "remote" without inject`，直接中断后续槽位注册。
- **组件不接收 `ctx`**。`apply` 里准备好 `readStatus` 等回调，通过 `inject: () => ({ readStatus })` 投影给组件；组件只依赖注入 props，方便用 React stub 单测。
- **所有服务读取都在调用时发生**。不要在注册回调或模块顶层拿 `scope.remote` 快照后长期持有旧值。
- **`label` 是函数**，语言切换时槽位重新渲染会重新调用；模板注册 `locale: NS`，组件拿到与命名空间绑定的 `t`。
- 图标与 section 同 `id`；如果 `settings.section.icon` 用别的 id，图标永远不会出现。

## 3. 通过命令桥取数

```text
readStatus(localeArg)
  ├─ scope.get('sessions') -> resolveSessionIds()
  │     items = sessions.manager.listSnapshotCache.items
  │     过滤 sessionId 为字符串，按 updatedAt 降序，最多 5 条
  ├─ 无候选 -> { kind: 'no-session' }
  ├─ scope.remote.commands 不可用 -> { kind: 'unavailable' }
  └─ 对每个候选:
        result = await bridge.commands.execute(sessionId, line, [])
        result.ok !== true              -> 记录原因，试下一个
        result.value === undefined      -> 未知命令，试下一个
        result.value.result.kind === 'error' -> 记录错误文本，试下一个
        text 为空                       -> { kind: 'empty' }
        JSON.parse 失败                 -> { kind: 'empty' }
        data.contract !== 'plugin-demo/1' -> { kind: 'contract' }
        否则                            -> { kind: 'ok', data, sessionId }
     全部失败 -> { kind: 'failed', detail }
```

约定：

- 命令名以 `/` 开头，模板为 `/plugindemo --json`；英语环境用 `/plugindemo --json --locale en`。
- **返回版本化契约**：服务端 JSON 顶层带 `contract: 'plugin-demo/1'`；字段变更时递增版本，客户端对不认识的版本显示 `contract` 错误而不是猜测字段。
- **会话候选重试**：宿主会拒绝在某些会话上执行命令（例如子代理路由归属的会话），而快照行没有公开字段可以预先分辨。只试第一个会话会在真机上偶发“读取失败”。重试全部失败时把最后原因与尝试次数放进 `detail`。
- **没有会话不是错误**：设置页只通过有活动会话的命令桥取数；`no-session` 时显示“请先打开一个对话”，不要自造 session id。
- **宿主结构变化时防御**：`sessions.manager.listSnapshotCache.items` 属于宿主内部形状，读取要 `try/catch` + 类型检查；变了就降级为没有会话。
- `/plugindemo --json` 只在面板挂载时取一次（模板 `useEffect(..., [readStatus, locale])`）；不要加轮询或刷新按钮，命令执行会在当前会话追加 `command/run`/`command/done` 噪音。

### 服务端返回给面板的 JSON 示例

```json
{
  "contract": "plugin-demo/1",
  "greeting": "Hello from DSH plugin demo",
  "displayMode": "compact",
  "now": "2026-12-17T14:05:32.292Z"
}
```

服务端应只返回**数据**；文案由客户端字典渲染，或者由服务端按 locale 直接返回已本地化字段（二者选一，避免双份翻译漂移）。

## 4. 组件与渲染

模板只使用 `React.createElement`：

```js
function DemoSection({ readStatus, t }) {
  const [state, setState] = React.useState({ status: 'loading' })
  const tr = typeof t === 'function' ? t : makeT('zh')
  const locale = tr('locale') === 'en' ? 'en' : 'zh'

  React.useEffect(() => {
    let alive = true
    Promise.resolve(readStatus(locale)).then((result) => {
      if (alive) setState({ status: 'ready', result })
    }).catch(() => {
      if (alive) setState({ status: 'error', kind: 'failed' })
    })
    return () => { alive = false }
  }, [readStatus, locale])

  // loading / ok / no-session / unavailable / empty / contract / error 各有明确文案
}
```

- 卸载后不要调用 `setState`（`alive` 标志）。
- 所有状态都要有可读文案：读取中、无会话、命令桥不可用、空返回、契约不匹配、读取失败。
- 可访问性：错误用 `role="alert"`；图标 SVG 加 `aria-hidden="true"`；命中区域不小于 24px。

## 5. 样式与主题令牌

宿主 `body` 上真实存在的 `--dsw-*` 令牌（`dsh@0.2.2-rc.5` 核对）：

```text
--dsw-alias-bg-layer-2            --dsw-alias-border-l1 / l2
--dsw-alias-label-primary / secondary / tertiary
--dsw-alias-settings-card-fill / settings-card-stroke
--dsw-alias-state-business-primary / tertiary
--dsw-alias-state-success-primary / tertiary
--dsw-alias-state-warn-primary / tertiary
--dsw-alias-state-error-primary
--dsw-alias-tooltip-bg / tooltip-label
--dsw-radius-md / lg
--dsw-shadow-lv1 / lv2
--dsw-focus-ring-color / focus-ring-width
```

写法约定：

- 每个 `var(--dsw-...)` 都给出合理回退，例如 `var(--dsw-radius-lg, 16px)`；但不要用自定义色值替代宿主语义色。
- 不用原生 `<select>`、不用渐变；需要分段/单选时用主题令牌画自定义控件。
- 样式只注入一次：

```js
function injectStyleOnce() {
  if (typeof document === 'undefined') return
  const tagId = '@example/dsh-plugin-demo-client/section.css'
  const query = 'style[data-plugin-css=' + JSON.stringify(tagId) + ']'
  if (document.querySelector(query) !== null) return
  const tag = document.createElement('style')
  tag.dataset.plugin = '@example/dsh-plugin-demo-client'
  tag.dataset.pluginCss = tagId
  tag.textContent = CSS
  document.head.appendChild(tag)
}
```

- 类名带插件前缀（模板 `dpd-`），避免与宿主或其他插件冲突。
- 界面文案全部走 `zh` / `en` 字典，不在 JSX 结构里硬编码单语字符串。

## 6. 客户端测试

`test/client.test.mjs` 用 Node 内置测试 + 假 loader + 假 React 跑真实 `lib/client.js` 源码：

1. **契约测试**：`window = { __ModuleLoader__: { load } }`，`document` stub，`new Function('window', 'require', src)` 执行源码；断言登记 `id` 等于包名，`factory(require)` 导出 `apply` / `inject` / `messages`，`inject` 含 `slots` / `locale` / `remote.commands`，且只 `require('react')`。
2. **槽位注册与取数**：构造假 `ctx`（`locale`、`effect`、`inject` 直接执行回调）、假 `slots` 记录 `register` 调用、假 `remote.commands.execute` 返回成功 JSON、假 sessions 快照；断言：
   - 注册了同 id 的 `settings.section` 与 `settings.section.icon`
   - 组件是函数，`inject()` face 的 `readStatus()` 优先使用 `updatedAt` 最新的候选会话，中文命令行为 `/plugindemo --json`，英文为 `/plugindemo --json --locale en`
   - 图标组件接受 `{ size }` 并返回对应宽度的 `svg`
3. **候选重试**：第一个（最新的）候选会话返回 `ok: false` 时自动尝试下一个并成功；全部失败时返回 `{ kind: 'failed', detail }`，`detail` 含最后原因与尝试次数。
4. **错误降级**：契约不匹配 → `contract`；非法 JSON / 空返回 → `empty`；无 sessions → `no-session`；无 `remote.commands` → `unavailable`。
5. **渲染形状**：用 React stub（`createElement`、`useState`、`useEffect` 不执行）调用 `DemoSection`，断言初始树有根 class 与“读取中”文案。

模板测试的 `useState` stub 不触发更新，所以只验证首帧；需要验证加载完成后的视图时，可以在假 React 里记录 effect 并手动 setState，或把纯展示子组件单独导出测试（契约与数据分支已在前四项覆盖）。
