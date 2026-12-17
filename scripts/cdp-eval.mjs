#!/usr/bin/env node
/**
 * 在带 --remote-debugging-port=9333 启动的 DSH Electron 渲染进程里执行 JS。
 * 用法：node scripts/cdp-eval.mjs '<js expression>'  或  node scripts/cdp-eval.mjs -f file.js
 * 可用 CDP_PORT 覆盖端口。仅用于本地真实界面验证，不要写入业务代码。
 */
import { readFileSync } from 'node:fs'

const PORT = Number(process.env.CDP_PORT ?? 9333)
const expr = process.argv[2] === '-f' ? readFileSync(process.argv[3], 'utf8') : (process.argv[2] ?? '1')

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
const res = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true })
if (res.exceptionDetails) {
  console.error('EXCEPTION', JSON.stringify(res.exceptionDetails.exception?.description ?? res.exceptionDetails))
  process.exitCode = 1
} else {
  const v = res.result?.value
  console.log(typeof v === 'string' ? v : JSON.stringify(v, null, 2))
}
ws.close()
