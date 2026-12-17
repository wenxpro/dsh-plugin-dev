#!/usr/bin/env node
/**
 * 校验 DSH 插件包元数据与客户端 bundle 契约。
 *
 * 用法：
 *   node scripts/validate-plugin-packages.mjs [plugin-root]
 * 默认 plugin-root 为 ../template（相对本脚本）。
 *
 * 规则：
 *   - packages/* 中带 dsh.bundle.patch 的是服务端包，带 dsh.client 的是客户端包；
 *   - 服务端：license、engines.dsh、files 含入口/patch/icon，patch 同时引用两个包名；
 *   - 客户端：exports["./client"]、lib/client.js 含 window.__ModuleLoader__.load 且 id 等于包名；
 *   - 发布文件不能含作者本机绝对路径、邮箱里的私密凭据或常见密钥形状。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const root = resolve(process.argv[2] ?? join(HERE, '..', 'template'))
const errors = []
const log = (...a) => console.log(...a)
const fail = (msg) => errors.push(msg)

function readJson(path) {
  try { return JSON.parse(readFileSync(path, 'utf8')) } catch (e) { fail(`${path}: 无法解析 JSON：${e.message}`); return null }
}

const packagesDir = join(root, 'packages')
if (!existsSync(packagesDir)) {
  console.error(`找不到 packages 目录：${packagesDir}`)
  process.exit(2)
}
const dirs = readdirSync(packagesDir).map((name) => join(packagesDir, name)).filter((p) => statSync(p).isDirectory())
const manifests = []
for (const dir of dirs) {
  const pkgPath = join(dir, 'package.json')
  if (!existsSync(pkgPath)) continue
  const pkg = readJson(pkgPath)
  if (pkg) manifests.push({ dir, pkg })
}

const server = manifests.find((m) => m.pkg.dsh?.bundle?.patch)
const client = manifests.find((m) => m.pkg.dsh?.client)
if (!server) fail('找不到服务端包（package.json 需声明 dsh.bundle.patch）')
if (!client) fail('找不到客户端包（package.json 需声明 dsh.client）')

function checkCommon(m, role) {
  const { pkg, dir } = m
  if (typeof pkg.name !== 'string' || !pkg.name.startsWith('@')) fail(`${role}: 包名应为带 scope 的包名，当前 ${pkg.name}`)
  if (pkg.private === true) fail(`${role}: 发布前不能保留 private: true`)
  if (pkg.license == null) fail(`${role}: 缺 license`)
  if (typeof pkg.engines?.dsh !== 'string' || pkg.engines.dsh === '') fail(`${role}: 缺 engines.dsh`)
  if (!Array.isArray(pkg.files) || pkg.files.length === 0) fail(`${role}: 缺 files 白名单`)
  if (!pkg.icon) fail(`${role}: 缺 icon 字段`)
  else if (!existsSync(join(dir, pkg.icon.replace(/^\.\//, '')))) fail(`${role}: icon 文件不存在 ${pkg.icon}`)
}

if (server) {
  checkCommon(server, 'server')
  const { pkg, dir } = server
  const patchFile = join(dir, String(pkg.dsh.bundle.patch).replace(/^\.\//, ''))
  if (!existsSync(patchFile)) fail(`server: bundle patch 不存在 ${patchFile}`)
  else {
    const patch = readFileSync(patchFile, 'utf8')
    if (!patch.includes(pkg.name)) fail(`server: cordis.patch.yml 未引用服务端包名 ${pkg.name}`)
    if (client && !patch.includes(client.pkg.name)) fail(`server: cordis.patch.yml 未引用客户端包名 ${client.pkg.name}`)
  }
  if (!existsSync(join(dir, 'src/index.js'))) fail('server: 缺 src/index.js')
}

if (client) {
  checkCommon(client, 'client')
  const { pkg, dir } = client
  if (pkg.dsh.client.platform !== 'web') fail('client: dsh.client.platform 应为 web')
  if (pkg.exports?.['./client'] == null) fail('client: exports 缺 "./client"')
  const bundlePath = join(dir, String(pkg.exports?.['./client'] ?? './lib/client.js').replace(/^\.\//, ''))
  if (!existsSync(bundlePath)) fail(`client: 客户端 bundle 不存在 ${bundlePath}`)
  else {
    const bundle = readFileSync(bundlePath, 'utf8')
    if (!bundle.includes('window.__ModuleLoader__.load')) fail('client: bundle 必须使用 window.__ModuleLoader__.load 登记')
    const idMatch = bundle.match(/id:\s*['"]([^'"]+)['"]/)
    if (!idMatch || idMatch[1] !== pkg.name) fail(`client: factory 登记 id 应等于包名 ${pkg.name}，实际 ${idMatch?.[1] ?? '缺失'}`)
  }
}

const SECRET_RE = /sk-(?:proj-|ant-|live_)?[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----/
function scanFile(path) {
  let text
  try { text = readFileSync(path, 'utf8') } catch { return }
  if (/\/Users\/[A-Za-z0-9_.-]+\/|\/Volumes\/[A-Za-z0-9_.-]+\/|\/home\/[A-Za-z0-9_.-]+\//.test(text)) fail(`${path}: 含本机绝对路径`)
  if (SECRET_RE.test(text)) fail(`${path}: 疑似硬编码密钥`)
}
function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git') continue
    const p = join(dir, name)
    const st = statSync(p)
    if (st.isDirectory()) walk(p)
    else if (/\.(js|mjs|cjs|json|ya?ml|md|svg)$/.test(name) || name === 'LICENSE') scanFile(p)
  }
}
for (const m of manifests) {
  // 包元数据本身也在发布文件里，同样做本机路径/密钥扫描。
  scanFile(join(m.dir, 'package.json'))
  for (const entry of m.pkg.files ?? []) {
    const p = join(m.dir, String(entry))
    if (existsSync(p)) {
      if (statSync(p).isDirectory()) walk(p)
      else scanFile(p)
    }
  }
}

if (errors.length > 0) {
  console.error(`❌ 插件包校验失败（${root}）`)
  for (const e of errors) console.error('  -', e)
  process.exit(1)
}
log(`✅ 插件包校验通过（${root}）`)
if (server) log(`  服务端：${server.pkg.name}@${server.pkg.version}`)
if (client) log(`  客户端：${client.pkg.name}@${client.pkg.version}`)
