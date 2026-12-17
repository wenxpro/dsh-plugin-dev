import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply, name, inject, Config } from '../src/index.js'

function fakeCtx() {
  const commands = []
  const listeners = []
  const effects = []
  return {
    commands: {
      register(def) { commands.push(def); return () => {} },
    },
    on(event, fn) { listeners.push({ event, fn }); return () => {} },
    effect(fn, label) { effects.push({ fn, label }) },
    commandsList: commands,
    listeners,
    effects,
  }
}

test('入口导出 name / inject / Config / apply', () => {
  assert.equal(name, '@example/dsh-plugin-demo')
  assert.deepEqual(inject, ['commands'])
  assert.equal(typeof apply, 'function')
  assert.ok(Config != null)
})

test('Config schema：默认值可用，volatile 字段可声明', () => {
  const parsed = Config['~standard'].validate({})
  assert.equal(parsed.issues, undefined, JSON.stringify(parsed.issues))
  assert.equal(parsed.value.enabled, true)
  assert.equal(parsed.value.greeting, 'Hello from DSH plugin demo')
})

test('apply 注册 /plugindemo 命令，支持文本与 --json（可带 --locale）', async () => {
  const ctx = fakeCtx()
  apply(ctx, { greeting: 'Hi template' })
  assert.equal(ctx.commandsList.length, 1)
  const cmd = ctx.commandsList[0]
  assert.equal(cmd.name, 'plugindemo')
  const plain = await cmd.handler({ rawInput: '' })
  assert.equal(plain.kind, 'success')
  assert.match(plain.text, /Hi template/)
  const json = await cmd.handler({ rawInput: '--json' })
  const data = JSON.parse(json.text)
  assert.equal(data.contract, 'plugin-demo/1')
  assert.equal(data.greeting, 'Hi template')
  assert.equal(data.displayMode, 'compact')
  // 客户端在英文环境发的是 `/plugindemo --json --locale en`
  const jsonEn = await cmd.handler({ rawInput: '--json --locale en' })
  assert.equal(jsonEn.kind, 'success')
  assert.equal(JSON.parse(jsonEn.text).contract, 'plugin-demo/1')
  const localeFirst = await cmd.handler({ rawInput: '--locale en --json' })
  assert.equal(JSON.parse(localeFirst.text).contract, 'plugin-demo/1')
})

test('volatile 字段可读取，loader/volatile-update 后重读生效（宿主热更新形状）', async () => {
  const ctx = fakeCtx()
  const raw = { displayMode: { get: () => 'compact' } }
  apply(ctx, raw)
  assert.equal(ctx.listeners.length, 1)
  assert.equal(ctx.listeners[0].event, 'loader/volatile-update')
  const before = await ctx.commandsList[0].handler({ rawInput: '--json' })
  assert.equal(JSON.parse(before.text).displayMode, 'compact')

  raw.displayMode = { get: () => 'detailed' }
  ctx.listeners[0].fn()
  const after = await ctx.commandsList[0].handler({ rawInput: '--json' })
  assert.equal(JSON.parse(after.text).displayMode, 'detailed')
})

test('命令 disposer 通过 ctx.effect 绑定生命周期', () => {
  const ctx = fakeCtx()
  apply(ctx, {})
  assert.equal(ctx.effects.length, 1)
  assert.equal(ctx.effects[0].label, 'plugin-demo: command')
  assert.equal(typeof ctx.effects[0].fn(), 'function', 'effect 回调应返回 disposer')
})

test('enabled:false 时不注册命令与监听', () => {
  const ctx = fakeCtx()
  apply(ctx, { enabled: false })
  assert.equal(ctx.commandsList.length, 0)
  assert.equal(ctx.listeners.length, 0)
})
