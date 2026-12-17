/**
 * DSH 插件模板（服务端）。
 *
 * 演示四件事：
 *   1. 插件入口导出 `name` / `inject` / `Config` / `apply`；
 *   2. 用 Schemastery 声明配置，其中 `displayMode` 是 `.volatile()` live 字段；
 *   3. 通过 `ctx.commands.register` 注册 `/plugindemo` 命令（含 `--json`）；
 *   4. 设置面板通过命令桥读取 `plugin-demo/1` 结构化 JSON。
 *
 * 复制模板后先全局替换 `@example/dsh-plugin-demo`（含 `-client`）与 `plugindemo`。
 */
import Schema from '@deepseek-ai/schemastery'

export const name = '@example/dsh-plugin-demo'

/** cordis 静态依赖：缺少 commands 服务时整个插件不激活。 */
export const inject = ['commands']

export const Config = Schema.object({
  enabled: Schema.boolean().default(true).description('总开关'),
  greeting: Schema.string().default('Hello from DSH plugin demo').description('面板显示的问候语'),
  displayMode: Schema.union(['compact', 'detailed']).volatile().description('展示模式（live Config 字段）'),
  diagnostics: Schema.string().default('').description('可选诊断 JSONL 文件路径'),
})

function unwrapVolatile(value) {
  return value != null && typeof value === 'object' && typeof value.get === 'function'
    ? value.get()
    : value
}

function readConfig(config) {
  return {
    enabled: config?.enabled !== false,
    greeting: typeof config?.greeting === 'string' && config.greeting !== ''
      ? config.greeting
      : 'Hello from DSH plugin demo',
    displayMode: unwrapVolatile(config?.displayMode) === 'detailed' ? 'detailed' : 'compact',
  }
}

/** 解析 command rawInput：支持 `--json` 与 `--locale en` 以任意顺序组合。 */
function parseArgs(rawInput) {
  const tokens = String(rawInput ?? '').trim().split(/\s+/).filter(Boolean)
  let json = false
  let locale = 'zh'
  for (let i = 0; i < tokens.length; i += 1) {
    if (tokens[i] === '--json') json = true
    else if (tokens[i] === '--locale') {
      locale = tokens[i + 1] === 'en' ? 'en' : 'zh'
      i += 1
    }
  }
  return { json, locale }
}

export function apply(ctx, config = {}) {
  let cfg = readConfig(config)
  if (!cfg.enabled) return

  // live 配置更新：宿主替换 volatile 字段后触发事件；重新读取即可，不用重启插件。
  if (typeof ctx?.on === 'function') {
    ctx.on('loader/volatile-update', () => {
      cfg = readConfig(config)
    })
  }

  if (typeof ctx?.commands?.register !== 'function') return

  const dispose = ctx.commands.register({
    name: 'plugindemo',
    description: 'DSH plugin demo command',
    handler: async (invocation) => {
      const current = cfg
      const { json } = parseArgs(invocation?.rawInput)
      if (json) {
        return {
          kind: 'success',
          text: JSON.stringify({
            contract: 'plugin-demo/1',
            greeting: current.greeting,
            displayMode: current.displayMode,
            now: new Date().toISOString(),
          }),
        }
      }
      return { kind: 'success', text: `${current.greeting} (mode=${current.displayMode})` }
    },
  })
  if (typeof dispose === 'function' && typeof ctx.effect === 'function') {
    ctx.effect(() => dispose, 'plugin-demo: command')
  }
}
