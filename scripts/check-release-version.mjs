#!/usr/bin/env node
/**
 * 发布前校验：tag / 目标版本是否与服务端、客户端两个包的版本一致。
 *
 * 用法：
 *   node scripts/check-release-version.mjs <version-or-tag> [plugin-root=template]
 * 例：
 *   node scripts/check-release-version.mjs v0.1.0
 *   node scripts/check-release-version.mjs 0.1.0 /path/to/plugin-repo
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const raw = process.argv[2]
if (!raw) {
  console.error('用法：node scripts/check-release-version.mjs <version-or-tag> [plugin-root]')
  process.exit(2)
}
const version = String(raw).replace(/^v/, '')
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error(`❌ 版本/tag 不是合法 semver：${raw}`)
  process.exit(1)
}
const root = resolve(process.argv[3] ?? join(HERE, '..', 'template'))
const packagesDir = join(root, 'packages')
if (!existsSync(packagesDir)) {
  console.error(`❌ 找不到 packages 目录：${packagesDir}`)
  process.exit(2)
}

const errors = []
const found = { server: null, client: null }
for (const name of readdirSync(packagesDir)) {
  const dir = join(packagesDir, name)
  if (!statSync(dir).isDirectory()) continue
  const pkgPath = join(dir, 'package.json')
  if (!existsSync(pkgPath)) continue
  let pkg
  try { pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) } catch (e) {
    errors.push(`${pkgPath}: 无法解析 JSON：${e.message}`)
    continue
  }
  if (pkg.dsh?.bundle?.patch) found.server = { pkg, dir }
  else if (pkg.dsh?.client) found.client = { pkg, dir }
}

if (!found.server) errors.push('找不到服务端包（dsh.bundle.patch）')
if (!found.client) errors.push('找不到客户端包（dsh.client）')

const expected = `v${version}`
for (const [role, item] of Object.entries(found)) {
  if (!item) continue
  const { pkg } = item
  const label = role === 'server' ? '服务端' : '客户端'
  if (pkg.version !== version) errors.push(`${label} ${pkg.name} 版本为 ${pkg.version}，与 tag ${expected} 不一致`)
  if (pkg.private === true) errors.push(`${label} ${pkg.name} 仍是 private: true，不能发布`)
  if (typeof pkg.name !== 'string' || !pkg.name.startsWith('@')) errors.push(`${label} 包名应为带 scope 的包名：${pkg.name}`)
  if (!pkg.license) errors.push(`${label} ${pkg.name} 缺 license`)
  if (!pkg.engines?.dsh) errors.push(`${label} ${pkg.name} 缺 engines.dsh`)
}
if (found.server && found.client && found.server.pkg.name === found.client.pkg.name) {
  errors.push('服务端与客户端包名不能相同')
}

if (errors.length > 0) {
  console.error(`❌ 发布版本校验失败（${root}）`)
  for (const e of errors) console.error('  -', e)
  process.exit(1)
}
console.log(`✅ 发布版本校验通过：tag ${expected}`)
console.log(`  服务端：${found.server.pkg.name}@${found.server.pkg.version}`)
console.log(`  客户端：${found.client.pkg.name}@${found.client.pkg.version}`)
