#!/usr/bin/env node
/**
 * 通过 CDP 对 DSH Electron 渲染进程截图。
 * 用法：node scripts/cdp-shot.mjs out.png [prepare.js]
 * 可用 CDP_PORT 覆盖端口。
 */
import { readFileSync, writeFileSync } from 'node:fs'

const PORT = Number(process.env.CDP_PORT ?? 9333)
const out = process.argv[2]
if (!out) { console.error('usage: cdp-shot.mjs out.png [prepare.js]'); process.exit(2) }
const prep = process.argv[3] ? readFileSync(process.argv[3], 'utf8') : null

const pages = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()
const page = pages.find((p) => p.type === 'page' && String(p.url).includes('dsh-app://')) ?? pages.find((p) => p.type === 'page')
if (!page) throw new Error('no page target')
const ws = new WebSocket(page.webSocketDebuggerUrl)
let id = 0
const pending = new Map()
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(String(ev.data))
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id)
    pending.delete(msg.id)
    if (msg.error) reject(new Error(JSON.stringify(msg.error)))
    else resolve(msg.result)
  }
})
await new Promise((resolve, reject) => { ws.addEventListener('open', resolve); ws.addEventListener('error', reject) })
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const myId = ++id
  pending.set(myId, { resolve, reject })
  ws.send(JSON.stringify({ id: myId, method, params }))
})
if (prep) {
  const r = await send('Runtime.evaluate', { expression: prep, awaitPromise: true, returnByValue: true, userGesture: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? JSON.stringify(r.exceptionDetails))
  if (r.result?.value !== undefined) console.log('prep:', typeof r.result.value === 'string' ? r.result.value : JSON.stringify(r.result.value))
}
await new Promise((r) => setTimeout(r, 350))
const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true })
writeFileSync(out, Buffer.from(shot.data, 'base64'))
console.log('saved', out)
ws.close()
