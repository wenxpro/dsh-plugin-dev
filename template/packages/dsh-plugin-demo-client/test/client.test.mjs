import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const src = readFileSync(join(here, '..', 'lib', 'client.js'), 'utf8')

const reactStub = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
  useState: (initial) => [initial, () => {}],
  useEffect: () => {},
}

function loadBundle(react = reactStub) {
  const registrations = []
  globalThis.window = { __ModuleLoader__: { load: (r) => registrations.push(r) } }
  globalThis.document = {
    querySelector: () => null,
    createElement: () => ({ dataset: {}, textContent: '' }),
    head: { appendChild: () => {} },
  }
  const fakeRequire = (name) => {
    if (name === 'react') return react
    throw new Error(`require("${name}") is not a platform seed module`)
  }
  new Function('window', 'require', src)(globalThis.window, fakeRequire)
  assert.equal(registrations.length, 1)
  return { reg: registrations[0], exp: registrations[0].factory(fakeRequire) }
}

function makeRemote(execute) {
  return { commands: { execute } }
}

function applyWith(exp, { sessions, execute, get } = {}) {
  const registered = []
  const slotApi = {
    inject(_name, fn) { fn() },
    register(def, component) { registered.push({ def, component }) },
  }
  const slots = {
    inject(_name, fn) { fn() },
    register: (def, component) => { registered.push({ def, component }) },
  }
  const remote = execute ? makeRemote(execute) : undefined
  const services = {
    sessions,
    ...(get ? get() : {}),
  }
  const ctx = {
    locale: {
      bind: () => (key) => exp.messages.zh[key] ?? key,
      register: () => () => {},
      getSnapshot: () => ({ active: 'zh' }),
    },
    effect: (fn) => fn(),
    inject: (_deps, cb) => cb({
      slots: slotApi,
      remote,
      get: (name) => services[name],
    }),
  }
  exp.apply(ctx)
  const section = registered.find((r) => r.def.name === 'settings.section')
  const icon = registered.find((r) => r.def.name === 'settings.section.icon')
  return { registered, section, icon, slots }
}

const parseTextResult = (text) => ({
  ok: true,
  value: { result: { kind: 'success', text } },
})

test('客户端 bundle 契约：lazy-CJS 登记 id、导出 apply/inject/messages', () => {
  const { reg, exp } = loadBundle()
  assert.equal(reg.id, '@example/dsh-plugin-demo-client')
  assert.equal(typeof exp.apply, 'function')
  assert.ok(Array.isArray(exp.inject))
  assert.ok(exp.inject.includes('slots'))
  assert.ok(exp.inject.includes('locale'))
  assert.ok(exp.inject.includes('remote.commands'))
  assert.equal(exp.messages.zh.nav, '插件示例')
  assert.equal(exp.messages.en.nav, 'Plugin Demo')
})

test('apply 注册同 id 的 settings.section 与 settings.section.icon，并按语言发命令', async () => {
  const { exp } = loadBundle()
  const executed = []
  const sessions = {
    manager: {
      listSnapshotCache: {
        items: [
          { sessionId: 'older-session', updatedAt: 1 },
          { sessionId: 'newer-session', updatedAt: 2 },
        ],
      },
    },
  }
  const { section, icon } = applyWith(exp, {
    sessions,
    execute: async (sessionId, line) => {
      executed.push({ sessionId, line })
      return parseTextResult(JSON.stringify({ contract: 'plugin-demo/1', greeting: 'Hi', displayMode: 'compact' }))
    },
  })
  assert.ok(section && icon)
  assert.equal(section.def.id, 'plugin-demo')
  assert.equal(icon.def.id, 'plugin-demo')
  assert.equal(typeof section.component, 'function')
  assert.equal(typeof icon.component, 'function')

  const face = section.def.inject()
  assert.equal(typeof face.readStatus, 'function')
  const zh = await face.readStatus('zh')
  assert.equal(zh.kind, 'ok')
  assert.equal(zh.data.greeting, 'Hi')
  assert.equal(zh.sessionId, 'newer-session', '优先尝试 updatedAt 最新的会话')
  assert.equal(executed[0].line, '/plugindemo --json')

  const en = await face.readStatus('en')
  assert.equal(en.kind, 'ok')
  assert.equal(executed[1].line, '/plugindemo --json --locale en')

  // 图标接受 { size } 并返回 svg
  const svg = icon.component({ size: 16 })
  assert.equal(svg.type, 'svg')
  assert.equal(svg.props.width, 16)
})

test('候选会话被拒时逐个重试；全部失败返回 failed 详情', async () => {
  const { exp } = loadBundle()
  const sessions = {
    manager: {
      listSnapshotCache: {
        items: [
          { sessionId: 'rejected-session', updatedAt: 9 },
          { sessionId: 'usable-session', updatedAt: 1 },
        ],
      },
    },
  }
  const calls = []
  let mode = 'retry-success'
  const { section } = applyWith(exp, {
    sessions,
    execute: async (sessionId, line) => {
      calls.push({ sessionId, line })
      if (mode === 'retry-success' && sessionId === 'rejected-session') {
        return { ok: false, error: { message: 'owned by subagent routing' } }
      }
      if (mode === 'all-fail') return { ok: false, error: { message: 'denied' } }
      return parseTextResult(JSON.stringify({ contract: 'plugin-demo/1', greeting: 'Hi', displayMode: 'compact' }))
    },
  })
  const face = section.def.inject()

  const ok = await face.readStatus('zh')
  assert.equal(ok.kind, 'ok')
  assert.equal(ok.sessionId, 'usable-session')
  assert.deepEqual(calls.map((c) => c.sessionId), ['rejected-session', 'usable-session'])

  calls.length = 0
  mode = 'all-fail'
  const failed = await face.readStatus('zh')
  assert.equal(failed.kind, 'failed')
  assert.match(failed.detail, /denied/)
  assert.match(failed.detail, /tried 2/)
  assert.equal(calls.length, 2)
})

test('契约不匹配 / 非法 JSON / 空返回 / 无会话 / 命令桥不可用分别降级', async () => {
  const { exp } = loadBundle()
  const sessions = { manager: { listSnapshotCache: { items: [{ sessionId: 's1', updatedAt: 1 }] } } }

  const mismatch = applyWith(exp, {
    sessions,
    execute: async () => parseTextResult(JSON.stringify({ contract: 'other/9' })),
  }).section.def.inject()
  assert.equal((await mismatch.readStatus('zh')).kind, 'contract')

  const malformed = applyWith(exp, {
    sessions,
    execute: async () => parseTextResult('not json'),
  }).section.def.inject()
  assert.equal((await malformed.readStatus('zh')).kind, 'empty')

  const empty = applyWith(exp, {
    sessions,
    execute: async () => parseTextResult(''),
  }).section.def.inject()
  assert.equal((await empty.readStatus('zh')).kind, 'empty')

  const noSession = applyWith(exp, { sessions: undefined, execute: async () => ({}) }).section.def.inject()
  assert.equal((await noSession.readStatus('zh')).kind, 'no-session')

  const unavailable = applyWith(exp, { sessions, execute: undefined }).section.def.inject()
  assert.equal((await unavailable.readStatus('zh')).kind, 'unavailable')
})

test('DemoSection 渲染标题并显示读取中的数据', () => {
  const { exp } = loadBundle()
  const tree = exp.DemoSection({ readStatus: async () => ({ kind: 'no-session' }), t: (k) => exp.messages.zh[k] ?? k })
  assert.equal(tree.props.className, 'dpd-root')
  const text = JSON.stringify(tree)
  assert.match(text, /插件示例/)
  assert.match(text, /读取中/)
})
