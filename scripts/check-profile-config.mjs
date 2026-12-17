#!/usr/bin/env node
/**
 * 查看本机 DSH profile 中某个插件的 effective config（合并 bundle patch 后的结果）。
 *
 * 用法：
 *   node scripts/check-profile-config.mjs <plugin-id> [profile=desktop]
 *   node scripts/check-profile-config.mjs [profile] <plugin-id>   # 两个参数时第一个是 profile
 * 例：
 *   node scripts/check-profile-config.mjs plugin-demo
 *   node scripts/check-profile-config.mjs desktop plugin-demo
 *
 * 说明：settings 写入会在 profile patch 末尾追加 `- id: <id>` 覆盖行，
 * 其 semantics 是整块替换 config，不是深合并；这里按同语义解析。
 * 不同版本的 DSH 可能把 YAML 依赖放在 `$DSH_HOME/profiles/node_modules/yaml`
 * 或 `$DSH_HOME/profiles/<profile>/node_modules/yaml`；脚本会按顺序尝试。
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const HOME = homedir()
const DSH_HOME = process.env.DSH_HOME || join(HOME, '.dsh')
const args = process.argv.slice(2)
const profile = args.length >= 2 ? args[0] : (process.env.DSH_PROFILE || 'desktop')
const pluginId = args.length >= 2 ? args[1] : args[0]
if (!pluginId) {
  console.error('用法：node scripts/check-profile-config.mjs <plugin-id> [profile]')
  process.exit(2)
}
const PATCH = join(DSH_HOME, 'profiles', profile, 'cordis.patch.yml')
if (!existsSync(PATCH)) {
  console.error(`找不到 ${PATCH}`)
  process.exit(2)
}

const yamlCandidates = [
  join(DSH_HOME, 'profiles', 'node_modules', 'yaml', 'dist', 'index.js'),
  join(DSH_HOME, 'profiles', profile, 'node_modules', 'yaml', 'dist', 'index.js'),
]
const yamlPath = yamlCandidates.find((p) => existsSync(p))
if (!yamlPath) {
  console.error('找不到宿主 profile 的 yaml 依赖；可手动查看 cordis.patch.yml，或在本机 profile 安装 yaml。')
  process.exit(2)
}
const { parse } = await import(yamlPath)
const doc = parse(readFileSync(PATCH, 'utf8'))

function findEntry(entries, id) {
  let entry = null
  for (const patch of entries ?? []) {
    for (const item of patch?.insert ?? []) {
      if (item?.id === id) entry = item
    }
    if (patch?.id === id && patch.insert === undefined) {
      entry = entry == null ? { ...patch } : { ...entry, ...patch }
    }
  }
  return entry
}

const entry = findEntry(doc, pluginId)
if (entry == null) {
  console.error(`❌ profile "${profile}" 的 patch 里没有 id=${pluginId} 的条目`)
  process.exit(1)
}
const pkgPath = join(DSH_HOME, 'profiles', profile, 'node_modules', entry.name ?? '', 'package.json')
if (existsSync(pkgPath)) {
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
    console.log(`包信息：${pkg.name}@${pkg.version}  engines.dsh=${pkg.engines?.dsh ?? '未声明'}`)
  } catch { /* ignore */ }
}
console.log(`profile=${profile} id=${pluginId} name=${entry.name ?? '—'}`)
console.log(JSON.stringify(entry.config ?? {}, null, 2))
