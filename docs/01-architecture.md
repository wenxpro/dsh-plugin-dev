# 01 · 架构与链路

## 1. 双包结构

DSH 插件通常拆成两个 npm 包，共享同一个版本号与 scope：

| 包 | 运行环境 | 文件形态 | 职责 |
|---|---|---|---|
| `@example/dsh-plugin-demo` | 宿主 Node 进程（cordis） | ESM（`type: module`） | 声明 `Config`、注册命令、监听事件、读写存储/服务、向面板提供结构化 JSON |
| `@example/dsh-plugin-demo-client` | 浏览器（DSH Web / Desktop 渲染进程） | lazy-CJS 单文件 bundle（`lib/client.js`，无构建链） | 注册设置页槽位、渲染 React UI、经命令桥向服务端取数 |

拆开的原因：

- 服务端依赖 Node 与宿主 cordis 服务，浏览器侧只能 `require` 平台种子表里的模块（如 `react`）并遵守 `window.__ModuleLoader__` 的懒加载协议。
- 客户端包可以独立热替换；服务端 Node 半侧在客户端包里保持为空（`lib/index.js` 导出空 `apply`），只用于让 loader 挂载浏览器行。
- 两边通过**版本化 JSON 契约**（模板为 `plugin-demo/1`）解耦，界面不解析人类可读文本。

## 2. 安装与启动链路

```text
~/.dsh/profiles/<profile>/package.json
  dsh.profile.bundles: [..., "@example/dsh-plugin-demo"]
  dependencies:        "@example/dsh-plugin-demo", "@example/dsh-plugin-demo-client"
            |
            v
服务端包 package.json
  dsh.bundle.patch -> ./cordis.patch.yml
            |
            v
cordis.patch.yml
  - insert:
      - id: plugin-demo          name: @example/dsh-plugin-demo        config: {...}
      - id: plugin-demo-client   name: @example/dsh-plugin-demo-client
            |
            +--> 服务端行：Node 半侧加载 src/index.js
            |     校验 Config['~standard'].validate(raw)
            |     apply(ctx, config) -> 注册 /plugindemo、监听事件、ctx.effect 清理
            |
            +--> 客户端行：loader 发现 package.json 的 dsh.client
                  platform: web，exports["./client"] -> lib/client.js
                            |
                            v
            dsh-client-modules 把浏览器行编入 boot graph，经 /plugins 提供 bundle
                            |
                            v
            Desktop / Web 页面懒加载 bundle -> __ModuleLoader__.load 登记 factory
                            |
                            v
            factory(require) 返回 { apply, inject } -> 浏览器内核调用 apply(ctx)
                            |
                            v
            ctx.inject(['slots', 'remote'], scope => ...) 注册槽位与字典
                            |
                            v
            设置页出现「插件示例」，挂载后经命令桥取数渲染
```

要点：

- **profile 的 `dsh.profile.bundles` 只写服务端包名**。客户端包不单独列入 `bundles`；它由服务端包的 `cordis.patch.yml` 插入第二行，再由该行的包元数据 `dsh.client` 被模块系统发现。
- **客户端行在模板里不写 config**。浏览器插件需要的配置由服务端 Config 经命令响应或槽位注入传递；客户端行只负责把浏览器半侧挂进运行树。
- **bundle patch 的 `config` 是默认值**；profile 的 `cordis.patch.yml` 可覆盖或追加。settings 表单写入会追加同 id 覆盖块，整块替换 `config`（见 §4）。
- 包版本与 `engines.dsh` 由宿主校验；不满足时宿主拒绝加载/启动。

## 3. 一次设置页取数

```text
用户打开 设置 -> 插件示例
        |
        v
DemoSection 挂载，useEffect 调 readStatus(locale)
        |
        v
resolveSessionIds(scope.get('sessions'))
  优先读 sessions.manager.listSnapshotCache.items
  过滤 sessionId 为 string 的行，按 updatedAt 降序取前 5 个
        |
        +-- 没有候选 --> 返回 { kind: 'no-session' } --> 显示“没有活动会话”
        |
        v
scope.remote.commands.execute(sessionId, '/plugindemo --json', [])
        |
        +-- remote.commands 不可用 --> { kind: 'unavailable' }
        |
        v
服务端 /plugindemo handler 读取当前生效 Config
        |
        v
返回 { kind: 'success', text: '{"contract":"plugin-demo/1",...}' }
        |
        v
客户端解析 text
  JSON 解析失败 / 空文本        --> empty
  data.contract !== 'plugin-demo/1' --> contract
  ok                              --> 渲染问候语与展示模式
  本次 session 被拒绝             --> 换下一个候选重试；全部失败 --> failed
```

为什么走命令桥而不是自建 Remote：

- `ctx.remote` 的 namespace 是宿主构建期生成的产物，第三方包无法新增 Remote 服务。
- 复用命令桥可以零构建接入，并且 `/plugindemo --json` 同时可供脚本、测试与人工排查调用。
- 代价是命令执行依赖一个可用会话，且某些会话（例如子代理路由归属的会话）会被宿主拒绝，因此客户端必须做候选会话重试并把失败原因显示出来。

## 4. 配置、热更新与校验

### 4.1 配置声明

模板服务端：

```js
export const Config = Schema.object({
  enabled: Schema.boolean().default(true),
  greeting: Schema.string().default('Hello from DSH plugin demo'),
  displayMode: Schema.union(['compact', 'detailed']).volatile(),
  diagnostics: Schema.string().default(''),
})
```

- 必须用 `@deepseek-ai/schemastery` 构造；宿主的校验入口是 `Config['~standard'].validate(raw)`。
- 字段默认值直接体现在 schema 中；`cordis.patch.yml` 的 `config` 再提供安装默认值；profile 与 settings 写入优先级更高。
- `.volatile()` 标记可在运行期更新而无需重启插件的字段；宿主写入后触发 `loader/volatile-update` 事件。
- 模板的 `unwrapVolatile()` 兼容读取两种形状：普通值，或带 `.get()` 的引用对象。

### 4.2 热更新

```js
let cfg = readConfig(config)
if (typeof ctx?.on === 'function') {
  ctx.on('loader/volatile-update', () => { cfg = readConfig(config) })
}
```

- 只重读受影响的字段，不重建账本/队列之类的重资源（业务插件若同时有重资源，应像模板这样把热更新限制在轻量配置上）。
- 校验失败时保留上一份有效配置，并写日志/诊断，不要半切换。

### 4.3 生效配置查看

```sh
node scripts/check-profile-config.mjs plugin-demo
node scripts/check-profile-config.mjs desktop plugin-demo
# 环境变量 DSH_HOME 可覆盖 ~/.dsh；DSH_PROFILE 可指定单参数时的默认 profile
```

脚本按 loader 的 patch 语义解析 profile 的 `cordis.patch.yml`：先按 `insert` 找初始行，再按同 `id` 的覆盖块整块合并。**覆盖块的 `config` 会整块替换而非深合并**，所以手改 profile 时要把需要的字段写全。

## 5. 生命周期与降级

- **静态依赖用 `inject`**：模板 `inject = ['commands']`。cordis 在缺依赖时不会激活插件，因此 `ctx.commands.register` 只需在 apply 内再做一次形状防御。
- **可选能力不要放进静态 `inject`**：例如客户端 `configForms`、`sessions`。把它们列进根 `inject` 会让不支持该能力的 profile 整个插件不激活；应在调用点用 `scope.get(...)` 懒读取并容错。
- **`ctx.effect(() => dispose, label)`**：命令注册、字典注册等返回清理函数时交给宿主生命周期管理。
- **客户端槽位内注册**：`ctx.inject(['slots', 'remote'], (scope) => { ... })`，在 `scope` 内调用 `scope.slots.register(...)`。在 `apply` 根作用域读 `ctx.remote` 会抛错并中断注册。
- **降级而非崩溃**：取数失败、无会话、命令桥不可用、契约版本不匹配都映射为明确 UI 状态；不要静默显示空白。

## 6. 模板目录

```text
template/packages/
├── dsh-plugin-demo/
│   ├── package.json          dsh.bundle.patch / engines.dsh / files / peerDependencies
│   ├── cordis.patch.yml      插入服务端 + 客户端两行
│   ├── icon.svg
│   ├── src/index.js          name / inject / Config / apply / /plugindemo
│   └── test/plugin.test.js   假 ctx 单测（入口导出、Config、命令参数、volatile 热更新、effect、开关）
└── dsh-plugin-demo-client/
    ├── package.json          dsh.client / exports["./client"]
    ├── icon.svg
    ├── lib/index.js          Node 半侧空壳
    ├── lib/client.js         lazy-CJS 设置面板
    └── test/client.test.mjs  契约、槽位注册、取数、渲染测试
```

更具体的宿主契约见 [02-host-seams.md](02-host-seams.md)，客户端写法见 [03-client-panel.md](03-client-panel.md)。
