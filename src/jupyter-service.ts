import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { appendFile, chmod } from 'node:fs/promises'
import { closeSync, openSync } from 'node:fs'
import path from 'node:path'
import { freePort, jupyterArguments, jupyterEnvironment, normalizeCommand, shellInvocation, urlFromLog } from './command.js'
import {
  clearState, ensureStateDir, homeDir, logTail, readConfig, readState, stateDir, withLock, writeConfig,
  writeState, type JupyterState
} from './state.js'

export type JupyterPhase = 'stopped' | 'starting' | 'running' | 'failed'

export type JupyterStatus = {
  phase: JupyterPhase
  cwd: string
  command: string
  url?: string
  port?: number
  startedAt?: number
  error?: string
  log?: string
}

const START_TIMEOUT_MS = 120_000
const HEALTH_TIMEOUT_MS = 1_500

function processAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch { return false }
}

function waitExit(pid: number, timeout: number): Promise<boolean> {
  const until = Date.now() + timeout
  return new Promise((resolve) => {
    const tick = () => {
      if (!processAlive(pid)) { resolve(true); return }
      if (Date.now() >= until) { resolve(false); return }
      setTimeout(tick, 100)
    }
    tick()
  })
}

async function currentUrl(state: JupyterState): Promise<string> {
  if (state.url) return state.url
  const parsed = urlFromLog(await logTail(200, null, false), state.token)
  return parsed ?? `http://127.0.0.1:${state.port}/lab?token=${state.token}`
}

async function healthy(state: JupyterState, url: string): Promise<boolean> {
  try {
    await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) })
    return true
  } catch { return false }
}

async function stopProcess(state: JupyterState): Promise<void> {
  if (!processAlive(state.pid)) return
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(state.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
    await waitExit(state.pid, 2_000)
    return
  }
  try { process.kill(-state.pid, 'SIGTERM') } catch { try { process.kill(state.pid, 'SIGTERM') } catch { /* Gone. */ } }
  if (await waitExit(state.pid, 3_000)) return
  try { process.kill(-state.pid, 'SIGKILL') } catch { try { process.kill(state.pid, 'SIGKILL') } catch { /* Gone. */ } }
  await waitExit(state.pid, 1_000)
}

export async function status(): Promise<JupyterStatus> {
  const command = (await readConfig()).command
  const cwd = homeDir()
  const state = await readState()
  if (!state) return { phase: 'stopped', cwd, command }
  if (!processAlive(state.pid)) {
    // Keep the state: its token is what lets the log be redacted, and start() replaces it.
    return { phase: 'failed', cwd: state.cwd, command, error: 'Jupyter 进程已退出', log: await logTail(40, state.token) }
  }
  const url = await currentUrl(state)
  if (await healthy(state, url)) {
    if (state.url !== url) await writeState({ ...state, url }).catch(() => {})
    return { phase: 'running', cwd: state.cwd, command, url, port: state.port, startedAt: state.startedAt }
  }
  if (Date.now() - state.startedAt < START_TIMEOUT_MS) {
    return { phase: 'starting', cwd: state.cwd, command, port: state.port, startedAt: state.startedAt }
  }
  return {
    phase: 'failed', cwd: state.cwd, command, port: state.port, startedAt: state.startedAt,
    error: 'Jupyter 启动超时，可以停止后检查启动命令和日志', log: await logTail(40, state.token)
  }
}

export async function start(): Promise<JupyterStatus> {
  return withLock(async () => {
    const command = (await readConfig()).command
    const cwd = homeDir()
    const existing = await readState()
    if (existing) {
      if (processAlive(existing.pid)) {
        const url = await currentUrl(existing)
        if (await healthy(existing, url)) {
          if (existing.url !== url) await writeState({ ...existing, url }).catch(() => {})
          return { phase: 'running', cwd: existing.cwd, command, url, port: existing.port, startedAt: existing.startedAt }
        }
        if (Date.now() - existing.startedAt < START_TIMEOUT_MS) {
          return { phase: 'starting', cwd: existing.cwd, command, port: existing.port, startedAt: existing.startedAt }
        }
        // It has had longer than any normal start; take it down before trying a fresh one.
        await stopProcess(existing)
      }
      await clearState()
    }

    await ensureStateDir()
    const port = await freePort()
    const token = randomBytes(24).toString('hex')
    const log = path.join(stateDir(), 'jupyter.log')
    const startedAt = Date.now()
    const state: JupyterState = { version: 1, pid: 0, port, token, cwd, startedAt, log }
    const full = `${command} ${jupyterArguments(process.platform, { port, token, rootDir: cwd })}`
    const invocation = shellInvocation(full, { platform: process.platform, env: process.env })

    await appendFile(log, `\n--- ${new Date(startedAt).toISOString()} Jupyter start ---\n`, { mode: 0o600 }).catch(() => {})
    try { await chmod(log, 0o600) } catch { /* Windows. */ }
    const fd = openSync(log, 'a', 0o600)
    let child
    try {
      child = spawn(invocation.command, invocation.args, {
        cwd,
        env: jupyterEnvironment(process.env),
        detached: true,
        stdio: ['ignore', fd, fd],
        windowsHide: true
      })
    } catch (error) {
      closeSync(fd)
      throw new Error(`无法启动 Jupyter：${error instanceof Error ? error.message : String(error)}`)
    }
    closeSync(fd)
    child.on('error', () => { /* A dead pid is how status reports this. */ })
    if (!child.pid) throw new Error('无法启动 Jupyter 进程')
    child.unref()
    state.pid = child.pid
    try {
      await writeState(state)
    } catch {
      await stopProcess(state)
      throw new Error('无法保存 Jupyter 状态，已停止刚启动的进程')
    }
    return { phase: 'starting', cwd, command, port, startedAt }
  })
}

export async function stop(): Promise<JupyterStatus> {
  return withLock(async () => {
    const command = (await readConfig()).command
    const state = await readState()
    if (state) await stopProcess(state)
    await clearState()
    return { phase: 'stopped', cwd: homeDir(), command }
  })
}

export async function config(): Promise<{ command: string }> {
  return { command: (await readConfig()).command }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export async function saveConfig(params: unknown): Promise<{ command: string }> {
  const command = normalizeCommand(record(params) ? params.command : undefined)
  await writeConfig({ version: 1, command })
  return { command }
}

export async function logs(params: unknown): Promise<{ text: string }> {
  const requested = record(params) ? params.lines : undefined
  const lines = typeof requested === 'number' && Number.isFinite(requested) ? requested : 40
  const state = await readState()
  return { text: await logTail(lines, state?.token) }
}
