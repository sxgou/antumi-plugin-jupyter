import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { mkdtemp, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import os from 'node:os'
import path from 'node:path'

const root = fileURLToPath(new URL('../', import.meta.url))
const main = path.join(root, 'dist/plugin/main.mjs')
const home = await mkdtemp(path.join(os.tmpdir(), 'antumi-jupyter-smoke-'))
const child = spawn(process.execPath, [main], {
  stdio: ['pipe', 'pipe', 'inherit'],
  env: { ...process.env, ANTUMI_JUPYTER_HOME: home }
})
const lines = createInterface({ input: child.stdout })
const pending = new Map()

// The plugin protocol names the handshake and the one page call 'hello' and 'call'.
function call(id, method, params) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(new Error(`timeout calling ${method}`))
    }, 10_000)
    pending.set(id, { resolve, reject, timer })
    child.stdin.write(`${JSON.stringify({ type: 'call', id, method, params })}\n`)
  })
}

lines.on('line', (line) => {
  let message
  try { message = JSON.parse(line) } catch { return }
  if (message.type !== 'result' && message.type !== 'error') return
  const entry = pending.get(message.id)
  if (!entry) return
  pending.delete(message.id)
  clearTimeout(entry.timer)
  if (message.type === 'error') entry.reject(new Error(message.error?.message ?? 'plugin error'))
  else entry.resolve(message.result)
})

try {
  const hello = await call('hello', 'handshake', { protocolVersion: 1 })
  if (hello.id !== 'antumi.jupyter') throw new Error(`unexpected plugin id ${hello.id}`)
  if (!Array.isArray(hello.pages) || !hello.pages.includes('jupyter')) throw new Error('jupyter page is missing')
  const page = await call('call', 'page', { page: 'jupyter', method: 'status', params: null })
  const status = page?.result
  if (!status || typeof status.phase !== 'string') throw new Error('status did not return a phase')
  process.stdout.write(`Smoke OK: ${hello.id} page=jupyter phase=${status.phase}\n`)
} finally {
  child.stdin.end()
  child.kill()
  await rm(home, { recursive: true, force: true }).catch(() => {})
}
