#!/usr/bin/env node
/**
 * 发布包烟测（不依赖作者 profile / 真实 API）：
 *   npm pack 两个包 → 解包到临时 DSH_HOME 的 profile node_modules →
 *   从解包后的入口 apply() 并调用一次命令 → 检查发布包不含本机绝对路径/密钥。
 *
 * 用法：node scripts/smoke-clean-install.mjs [plugin-root]
 * 默认 plugin-root 为 ../template。
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, existsSync, statSync, symlinkSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const root = resolve(process.argv[2] ?? join(HERE, '..', 'template'))
const temp = mkdtempSync(join(tmpdir(), 'dsh-plugin-smoke-'))
let failed = false
const check = (name, ok, detail = '') => {
  if (ok) console.log(`  ✅ ${name}`)
  else { failed = true; console.error(`  ❌ ${name}${detail ? `：${detail}` : ''}`) }
}

try {
  const pkgRoot = join(root, 'packages')
  const entries = readdirSync(pkgRoot).map((n) => join(pkgRoot, n)).filter((p) => existsSync(join(p, 'package.json')))
  let server = null
  let client = null
  for (const dir of entries) {
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    if (pkg.dsh?.bundle?.patch) server = { dir, pkg }
    if (pkg.dsh?.client) client = { dir, pkg }
  }
  if (!server || !client) {
    console.error('找不到服务端/客户端包')
    process.exit(1)
  }

  const pack = (dir) => execFileSync('npm', ['pack', '--pack-destination', temp, '--silent'], {
    cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  }).trim().split('\n').pop().trim()
  const serverTgz = pack(server.dir)
  const clientTgz = pack(client.dir)
  console.log(`打包：${serverTgz}\n      ${clientTgz}`)

  const profileDir = join(temp, 'dsh-home', 'profiles', 'smoke')
  const scopeOf = (name) => name.split('/')[0]
  const baseOf = (name) => name.split('/')[1]
  const extract = (tgz, name) => {
    const dest = join(profileDir, 'node_modules', scopeOf(name), baseOf(name))
    mkdirSync(dest, { recursive: true })
    execFileSync('tar', ['-xzf', join(temp, tgz), '-C', dest, '--strip-components=1'])
    return dest
  }
  const serverDest = extract(serverTgz, server.pkg.name)
  const clientDest = extract(clientTgz, client.pkg.name)
  if (existsSync(join(server.dir, 'node_modules'))) {
    symlinkSync(join(server.dir, 'node_modules'), join(serverDest, 'node_modules'), 'dir')
  }

  check('服务端包名/版本', JSON.parse(readFileSync(join(serverDest, 'package.json'), 'utf8')).name === server.pkg.name)
  check('客户端 bundle 存在', existsSync(join(clientDest, 'lib', 'client.js')))
  check('服务端入口存在', existsSync(join(serverDest, 'src', 'index.js')))

  const code = `
    import { apply, name } from './node_modules/${server.pkg.name}/src/index.js'
    const commands = []
    const ctx = {
      on() { return () => {} },
      effect() {},
      inject() {},
      logger: { info() {}, warn() {}, error() {} },
      commands: { register(def) { commands.push(def); return () => {} }, list() { return commands } },
    }
    apply(ctx, {})
    if (commands.length !== 1) throw new Error('command not registered: ' + commands.length)
    const res = await commands[0].handler({ rawInput: '--json' })
    if (res.kind !== 'success') throw new Error('command failed: ' + JSON.stringify(res))
    const data = JSON.parse(res.text)
    if (data.contract !== 'plugin-demo/1') throw new Error('contract mismatch')
    console.log(JSON.stringify({ name, command: commands[0].name, contract: data.contract }))
  `
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: profileDir, encoding: 'utf8' })
  check('解包入口可 apply 并执行命令', run.status === 0, (run.stderr || run.stdout || '').trim().slice(0, 400))
  if (run.status === 0) console.log(`  ℹ ${run.stdout.trim()}`)

  const bad = []
  const scan = (dir) => {
    for (const name of readdirSync(dir)) {
      if (name === 'node_modules') continue
      const p = join(dir, name)
      if (statSync(p).isDirectory()) { scan(p); continue }
      if (!/\.(js|mjs|cjs|json|ya?ml|md|svg|txt)$/.test(name)) continue
      const text = readFileSync(p, 'utf8')
      if (/\/Users\/[A-Za-z0-9_.-]+\/|\/Volumes\/[A-Za-z0-9_.-]+\/|\/home\/[A-Za-z0-9_.-]+\//.test(text)) bad.push(`${p}: abs path`)
      if (/sk-(?:proj-|ant-|live_)?[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(text)) bad.push(`${p}: secret-like`)
    }
  }
  scan(serverDest)
  scan(clientDest)
  check('发布包不含本机绝对路径/密钥形状', bad.length === 0, bad.join(', '))
} finally {
  rmSync(temp, { recursive: true, force: true })
}

if (failed) {
  console.error('\n发布包烟测失败')
  process.exit(1)
}
console.log('\n发布包烟测通过')
