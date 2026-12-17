# 04 · 测试、安装与调试

## 1. 测试层级

```text
第 1 层  包元数据与发布卫生    validate-plugin-packages.mjs
第 2 层  服务端纯逻辑单测      node --test（假 ctx / 假宿主服务）
第 3 层  客户端 bundle 测试    node client.test.mjs（契约 + 槽位注册/取数 + 渲染首帧）
第 4 层  发布包烟测            smoke-clean-install.mjs（npm pack -> 解包 -> apply -> 执行命令）
第 5 层  真实 profile 回归     Desktop 安装 tarball / 设置页验收 / CDP 取证（人工或脚本，按需）
```

### 第 1 层：包元数据校验

```sh
node scripts/validate-plugin-packages.mjs template
# 自己的仓库：node scripts/validate-plugin-packages.mjs /path/to/repo
```

检查项：

- `packages/*` 中找到带 `dsh.bundle.patch` 的服务端包与带 `dsh.client` 的客户端包
- 两包均有带 scope 的包名、非 `private`、`license`、`engines.dsh`、`files` 白名单、`icon` 且文件存在
- 服务端：bundle patch 文件存在，内容同时引用服务端包名与客户端包名；`src/index.js` 存在
- 客户端：`dsh.client.platform === 'web'`、`exports["./client"]` 存在、bundle 文件含 `window.__ModuleLoader__.load` 且登记 `id` 等于包名
- 发布文件（`files` 白名单展开）不含 `/Users/...`、`/Volumes/...`、`/home/...` 等本机绝对路径，也不含常见密钥形状（`sk-*`、`ghp_*`、`github_pat_*`、`AKIA*`、PEM 私钥头）

### 第 2 层：服务端单测

```sh
cd template/packages/dsh-plugin-demo
node --test
```

`test/plugin.test.js` 的假 ctx 只提供 `commands.register`、`on`、`effect`；覆盖：

- 入口导出 `name` / `inject` / `Config` / `apply`
- `Config['~standard'].validate({})` 成功且默认值正确
- `apply` 注册 `/plugindemo`，文本与 `--json`（含 `--json --locale en`、`--locale en --json` 两种顺序）调用分别验证 `kind`、文本与 JSON 契约
- `displayMode` 以 `{ get: () => 'compact' | 'detailed' }` 形状传入，触发 `loader/volatile-update` 监听后命令输出随之变化（模拟宿主 live 配置引用）
- `ctx.effect` 绑定命令 disposer
- `enabled: false` 时不注册命令与监听

新增依赖宿主服务的逻辑时，把假 ctx 扩成能记录调用参数、返回 disposer、手动触发事件的形状，并验证：

- 正常路径的返回值/副作用
- 缺服务或服务形状不对时的降级（不抛错）
- dispose 是否被调用
- 事件触发后的状态变化

### 第 3 层：客户端测试

```sh
node template/packages/dsh-plugin-demo-client/test/client.test.mjs
```

见 [03-client-panel.md §6](03-client-panel.md#6-客户端测试)。测试直接执行真实 `lib/client.js` 源码，而不是复制逻辑；覆盖 bundle 契约、槽位注册、中英文命令、会话候选重试、错误降级与首帧渲染。

### 第 4 层：发布包烟测

```sh
node scripts/smoke-clean-install.mjs template
```

流程：

1. 在 `packages/*` 中识别服务端与客户端包。
2. 各自 `npm pack --pack-destination <tmp>`（不依赖已安装 profile）。
3. 解包到 `<tmp>/dsh-home/profiles/smoke/node_modules/<scope>/<name>`；把服务端包的本地 `node_modules` 链进去用于解析 `@deepseek-ai/schemastery` 等依赖。
4. 在解包目录里 `import` 服务端入口，用假 ctx `apply(ctx, {})`，调用命令 `--json`，断言返回 `contract: 'plugin-demo/1'`。
5. 再扫描两包发布文件，确认没有本机绝对路径或密钥形状。

它抓的是“单元测试通过但打包漏文件 / `files` 写错 / 入口路径错 / 模板占位符没替换干净”这类问题。

### 第 5 层：提交前总检

```sh
sh scripts/precommit.sh
```

要求 Node 22+。`sh scripts/precommit.sh` 依次执行以上四层；任何一步失败立即退出。缺少模板服务端依赖时会先自动 `npm ci`，需要强制干净重装时加 `--clean`。CI 的 [`verify.yml`](../.github/workflows/verify.yml) 在 Node 22 上显式 `npm ci` 后跑同样的步骤。

## 2. 本地安装到 DSH profile

> 以下操作会修改 `~/.dsh/profiles/<profile>`；先备份 `package.json` 与 `cordis.patch.yml`。`DSH_HOME` 可覆盖 `~/.dsh`。

1. 打包两个包：

   ```sh
   mkdir -p dist
   (cd template/packages/dsh-plugin-demo && npm pack --pack-destination ../../dist)
   (cd template/packages/dsh-plugin-demo-client && npm pack --pack-destination ../../dist)
   ```

   产物为 `<scope>-dsh-plugin-demo-<version>.tgz` 与 `<scope>-dsh-plugin-demo-client-<version>.tgz`（scope 的 `@` 去掉、`/` 换成 `-`）。

2. 把 tarball 复制到发布目录（示例）：`~/.dsh/plugins/releases/<version>/`。

3. 在 profile 目录安装 tarball（会写入 profile `package.json` 的 `dependencies` 并解包到 `node_modules`）：

   ```sh
   cd ~/.dsh/profiles/desktop
   npm install --no-audit --no-fund "<release-dir>/<server>.tgz" "<release-dir>/<client>.tgz"
   ```

4. 编辑 `~/.dsh/profiles/desktop/package.json` 的 `dsh.profile.bundles`，加入**服务端包名**（不是客户端包名）：

   ```json
   {
     "dsh": {
       "profile": {
         "bundles": [
           "...宿主原有 bundles...",
           "@example/dsh-plugin-demo"
         ]
       }
     }
   }
   ```

5. 退出并重启 DSH Desktop。打开 设置 → 插件示例，确认中英文、`--json` 取数与空/错误状态正常。

6. 查看生效配置：

   ```sh
   node scripts/check-profile-config.mjs plugin-demo
   # 或指定 profile
   node scripts/check-profile-config.mjs desktop plugin-demo
   ```

   脚本需要 profile 的 `node_modules` 里有 `yaml`（优先 `~/.dsh/profiles/node_modules/yaml`，其次 `~/.dsh/profiles/<profile>/node_modules/yaml`）；找不到时会提示手动查看 `cordis.patch.yml`。

### 手工验收清单

| 项 | 预期 |
|---|---|
| 设置导航 | 出现“插件示例 / Plugin Demo”及自定义图标；语言切换后标签跟着变 |
| 首屏 | 显示服务端 Config 的 `greeting` 与 `displayMode`，不是空白或“读取失败” |
| 无活动会话 | 新开空会话列表/未打开会话时显示“没有活动会话”，不抛异常 |
| 命令 | 在输入框执行 `/plugindemo` 显示问候语；`/plugindemo --json` 返回含 `contract` 的 JSON |
| 配置覆盖 | 改 profile `cordis.patch.yml` 的 `greeting`（整块写全 `config`）并重启，面板文本随之变化 |
| 卸载/回滚 | 移除 `bundles` 条目与两个依赖后重启，导航项消失，宿主其他功能不受影响 |

### 回滚

- 安装前备份 `~/.dsh/profiles/desktop/package.json`、`cordis.patch.yml`（以及包管理器 lockfile）。
- 回滚时停止 Desktop，恢复备份（或卸载两个包并从 `dsh.profile.bundles` 移除服务端包名），重启。
- 如果插件另外申请了存储 domain/数据文件，卸载代码不会自动删数据；按插件自己的文档决定保留还是清理。

## 3. 真实 Desktop 调试（CDP）

Electron 渲染进程可以用 Chrome DevTools Protocol 调试。仅在需要真实界面取证时临时开启，用完关闭。

### 3.1 启动带调试端口的实例

先完全退出正在运行的 DSH Desktop，再以临时调试端口启动（macOS 示例）：

```sh
open -na "DeepSeek Harness" --args --remote-debugging-port=9333
curl -s http://127.0.0.1:9333/json | head
```

Linux/Windows 使用对应可执行文件加 `--remote-debugging-port=9333`。端口监听在本机回环地址；调试期间任何本机进程都能控制该应用，不要长期保留。

### 3.2 `cdp-eval.mjs`

在渲染进程里执行表达式 / 脚本文件（`awaitPromise: true`、返回值按值输出）：

```sh
node scripts/cdp-eval.mjs 'document.title'
node scripts/cdp-eval.mjs 'Array.from(document.querySelectorAll("button")).map(b => b.textContent).filter(Boolean)'
node scripts/cdp-eval.mjs -f /path/to/check.js
```

脚本优先选 URL 包含 `dsh-app://` 的 page target，否则退到第一个 page target；可用 `CDP_PORT` 覆盖端口。

### 3.3 `cdp-shot.mjs`

截图前可先执行一段准备脚本（例如点击导航进入设置页），等待 350ms 后保存 PNG：

```sh
node scripts/cdp-shot.mjs /tmp/dsh-panel.png /path/to/open-settings.js
```

准备脚本示例：

```js
(async () => {
  const clickByText = (text) => {
    const el = Array.from(document.querySelectorAll('button, [role="button"], a'))
      .find((node) => (node.textContent || '').trim().includes(text))
    if (!el) return false
    el.click()
    return true
  }
  if (!clickByText('设置') && !clickByText('Settings')) return 'no-settings-button'
  await new Promise((r) => setTimeout(r, 200))
  const clicked = clickByText('插件示例') || clickByText('Plugin Demo')
  await new Promise((r) => setTimeout(r, 500))
  return clicked ? 'opened' : 'section-not-found'
})()
```

选择器与文案随宿主 UI 版本变化，先在 `cdp-eval` 里探索 DOM 再写脚本；只把脚本用于取证，不写入发布包。

### 3.4 收尾

退出带调试端口的实例，再用不带 `--remote-debugging-port` 的方式干净重启 Desktop，并确认 9333 已不可访问。

## 4. 排查真实加载链路

按从外到内的顺序检查，避免在错误层猜测：

1. **profile 依赖**：`~/.dsh/profiles/<profile>/node_modules/<scope>/<server>` 与 `<client>` 是否存在，`package.json` 版本是否为预期。
2. **profile bundles**：服务端包名是否在 `dsh.profile.bundles`；bundle patch 是否被应用（可对照 settings 写入后的 `cordis.patch.yml`）。
3. **effective config**：`node scripts/check-profile-config.mjs <plugin-id>` 是否能看到 `insert` 行与合并后的 config。
4. **服务端激活**：`Config` 是否 Schemastery、静态 `inject` 是否有缺服务、`apply` 是否提前 return、是否抛异常（看宿主日志）。
5. **客户端加载**：CDP 检查页面是否加载了客户端模块、控制台是否有 `factory`/`require` 错误、`window.__DSH_BOOT__` 或 `/plugins` 请求是否成功。
6. **设置页 UI**：槽位是否注册、`id` 是否与 icon 一致、组件是否渲染出 loading / error 文案。
7. **命令桥**：在同一会话手工执行 `/plugindemo --json`，确认服务端返回；再看 `readStatus` 的候选会话与错误详情。

## 5. 故障排查

| 症状 | 可能原因 | 处置 |
|---|---|---|
| 插件完全没出现，宿主启动正常 | 服务端包名没写进 `dsh.profile.bundles`；`engines.dsh` 不满足被宿主拒绝；tarball 没装上 | 核对 profile `package.json`、依赖目录与宿主日志；用 `check-profile-config.mjs` 看条目 |
| 设置页空白 / 导航项缺失 | 客户端包未被 bundle patch 插入；`dsh.client` 或 `exports["./client"]` 不合法；`apply` 在根阶段读 `ctx.remote` 抛错中断；`settings.section` 注册 id 与 icon 不一致；bundle 含顶层 ESM | 跑 `validate-plugin-packages.mjs`；用 CDP 看页面控制台与模块加载错误；确认槽位注册在 `ctx.inject(['slots','remote'], ...)` 内 |
| 面板显示“读取失败” | 所有候选会话都被宿主拒绝；命令 handler 抛错或返回 `kind: 'error'`；命令名写错 | 在会话里手动执行 `/plugindemo --json`；把 `detail` 显示出来；确认命令名不带 `/` 注册、客户端调用带 `/` |
| 面板显示“命令桥不可用” | `scope.remote.commands.execute` 不存在；服务端插件未加载 | 检查服务端包与 profile bundles；确认 `ctx.inject(['slots','remote'], ...)` 成功执行 |
| 面板显示“没有活动会话” | 会话列表缓存为空，或宿主结构变化导致 `resolveSessionIds` 返回空 | 先打开/新建一个会话再进设置页；若始终如此，用 CDP 检查 `sessions.manager.listSnapshotCache` 形状是否变化 |
| 面板显示“面板数据版本不匹配” | 服务端与客户端包版本不一致，JSON 契约升级但客户端未更新 | 两个包同版本发布、同时升级；核对 `contract` 字段 |
| 改了 `cordis.patch.yml` 配置没生效或被重置 | 覆盖块整块替换 `config`，漏写字段；字段不是 `.volatile()` 且未重启；profile 路径不对 | 用 `check-profile-config.mjs` 看最终值；覆盖块写全字段；live 字段重启/触发事件后生效 |
| `check-profile-config.mjs` 报找不到 yaml | 该 profile 的 `node_modules` 没有 `yaml` | 手动查看 `cordis.patch.yml`，或在所用 Node 环境安装 `yaml` 后直接解析 |
| 单测通过，安装后报找不到依赖 | `package.json` 的 `dependencies` 漏声明，或 `files` 漏了运行文件 | 跑 `smoke-clean-install.mjs`；检查两个包的 `files` 与依赖声明 |
| `npm pack` 产物含本机路径/密钥 | 包文件或元数据写入了本地信息 | 跑 `validate-plugin-packages.mjs`；清理后重新打包，不要绕过扫描 |
