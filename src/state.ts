import { chmod, mkdir, open, readFile, rename, rm, stat, writeFile, type FileHandle } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { DEFAULT_COMMAND } from './command.js'

export type JupyterState = {
  version: 1
  pid: number
  port: number
  token: string
  cwd: string
  startedAt: number
  log: string
  url?: string
}

export type JupyterConfig = { version: 1; command: string }

const LOCK_STALE_MS = 30_000
const LOCK_WAIT_MS = 6_000

export function stateDir(): string {
  const override = process.env.ANTUMI_JUPYTER_HOME?.trim()
  return override ? path.resolve(override) : path.join(os.homedir(), '.antumi-plugin-jupyter')
}

// The folder Jupyter starts in: the plugin backend's home, i.e. the current server's home.
export function homeDir(): string {
  const override = process.env.ANTUMI_JUPYTER_CWD?.trim()
  return override ? path.resolve(override) : os.homedir()
}

const stateFile = () => path.join(stateDir(), 'state.json')
const configFile = () => path.join(stateDir(), 'config.json')
const lockFile = () => path.join(stateDir(), 'start.lock')

export async function ensureStateDir(): Promise<void> {
  await mkdir(stateDir(), { recursive: true, mode: 0o700 })
  try { await chmod(stateDir(), 0o700) } catch { /* Platforms without POSIX modes. */ }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function positiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

export async function readState(): Promise<JupyterState | null> {
  try {
    const value: unknown = JSON.parse(await readFile(stateFile(), 'utf8'))
    if (!record(value) || value.version !== 1) return null
    const { pid, port, token, cwd, startedAt, log, url } = value
    if (!positiveInteger(pid) || !positiveInteger(port) || !nonEmptyString(token)) return null
    if (!nonEmptyString(cwd) || !finiteNumber(startedAt) || !nonEmptyString(log)) return null
    if (url !== undefined && typeof url !== 'string') return null
    return { version: 1, pid, port, token, cwd, startedAt, log, ...(typeof url === 'string' ? { url } : {}) }
  } catch { return null }
}

export async function writeState(state: JupyterState): Promise<void> {
  await ensureStateDir()
  const file = stateFile()
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`
  try {
    await writeFile(temporary, JSON.stringify(state), { mode: 0o600 })
    await rename(temporary, file)
    try { await chmod(file, 0o600) } catch { /* Windows. */ }
  } finally {
    await rm(temporary, { force: true }).catch(() => {})
  }
}

export async function clearState(): Promise<void> {
  await rm(stateFile(), { force: true })
}

export async function readConfig(): Promise<JupyterConfig> {
  try {
    const value: unknown = JSON.parse(await readFile(configFile(), 'utf8'))
    if (record(value) && value.version === 1 && typeof value.command === 'string' && value.command.trim()) {
      return { version: 1, command: value.command }
    }
  } catch { /* First run or an unreadable file. */ }
  return { version: 1, command: DEFAULT_COMMAND }
}

export async function writeConfig(config: JupyterConfig): Promise<void> {
  await ensureStateDir()
  const file = configFile()
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`
  try {
    await writeFile(temporary, JSON.stringify(config), { mode: 0o600 })
    await rename(temporary, file)
    try { await chmod(file, 0o600) } catch { /* Windows. */ }
  } finally {
    await rm(temporary, { force: true }).catch(() => {})
  }
}

// One state transition at a time across page calls and clients. A process that died while holding
// the lock leaves it behind; it is taken over once old enough.
export async function withLock<T>(run: () => Promise<T>): Promise<T> {
  await ensureStateDir()
  const file = lockFile()
  const until = Date.now() + LOCK_WAIT_MS
  let handle: FileHandle | null = null
  while (!handle && Date.now() < until) {
    try {
      handle = await open(file, 'wx', 0o600)
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST') throw error
      const age = await stat(file).then((info) => Date.now() - info.mtimeMs).catch(() => Infinity)
      if (age > LOCK_STALE_MS) {
        await rm(file, { force: true }).catch(() => {})
        continue
      }
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
  }
  if (!handle) throw new Error('Jupyter 正在处理另一个操作，请稍后重试')
  try {
    return await run()
  } finally {
    await handle.close().catch(() => {})
    await rm(file, { force: true }).catch(() => {})
  }
}

export function stripAnsi(text: string): string {
  return text
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\x1b[@-Z\\-_]/g, '')
}

// Tokens are printed by Jupyter in its startup address; never hand that back to the page or a log.
export function redact(text: string, token?: string | null): string {
  let result = text
  if (token) result = result.split(token).join('***')
  return result.replace(/([?&]token=)[^&\s"']+/gi, '$1***')
}

export async function logTail(lines = 40, token?: string | null, mask = true): Promise<string> {
  try {
    const file = path.join(stateDir(), 'jupyter.log')
    const info = await stat(file)
    const length = Math.min(info.size, 16 * 1024)
    const handle = await open(file, 'r')
    try {
      const buffer = Buffer.alloc(length)
      await handle.read(buffer, 0, length, info.size - length)
      const text = stripAnsi(buffer.toString('utf8'))
      const count = Math.max(1, Math.min(Math.trunc(lines) || 40, 200))
      const tail = text.split('\n').slice(-count).join('\n').trim()
      return mask ? redact(tail, token) : tail
    } finally {
      await handle.close()
    }
  } catch { return '' }
}
