import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

export const DEFAULT_COMMAND = 'jupyter lab'
export const MAX_COMMAND_LENGTH = 4096

export function normalizeCommand(value: unknown): string {
  if (typeof value !== 'string') throw new Error('启动命令必须是文本')
  const command = value.trim()
  if (!command) throw new Error('启动命令不能为空')
  if (command.length > MAX_COMMAND_LENGTH) throw new Error('启动命令过长')
  if (/[\0\r\n]/.test(command)) throw new Error('启动命令不能包含换行或空字符')
  return command
}

export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

function quoteForShell(value: string, platform: NodeJS.Platform): string {
  if (platform === 'win32') return `"${value.replace(/"/g, '""')}"`
  return shellQuote(value)
}

// Flags appended to the user's command. ServerApp.token is deprecated on Jupyter Server 2 but still
// works there and on Jupyter Server 1; the modern IdentityProvider.token does not exist on the old one.
export function jupyterArguments(platform: NodeJS.Platform, options: { port: number; token: string; rootDir: string }): string {
  return [
    '--no-browser',
    '--ip=127.0.0.1',
    `--port=${options.port}`,
    `--ServerApp.token=${options.token}`,
    '--ServerApp.password=',
    `--ServerApp.root_dir=${quoteForShell(options.rootDir, platform)}`,
    '--ServerApp.port_retries=0'
  ].join(' ')
}

// A login shell so that PATH is the one the user's terminal has. exec makes the shell become the
// command, so the pid we keep is Jupyter itself; the command should therefore be one command, not
// a shell pipeline.
export function shellInvocation(command: string, options: { platform?: NodeJS.Platform; env?: NodeJS.ProcessEnv; userShell?: string } = {}): { command: string; args: string[] } {
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  if (platform === 'win32') return { command: env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', command] }
  return { command: env.SHELL || options.userShell || '/bin/sh', args: ['-l', '-c', `exec ${command}`] }
}

// What Jupyter gets to run with. The plugin process only receives the manifest's env whitelist, so
// fill in what a normal login session has and what Python and Jupyter need to find their dirs.
export function jupyterEnvironment(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const home = os.homedir()
  const next: NodeJS.ProcessEnv = { ...env, HOME: env.HOME || home, BROWSER: 'none' }
  try {
    const user = os.userInfo()
    next.USER ||= user.username
    next.LOGNAME ||= user.username
    if (process.platform !== 'win32' && user.shell) next.SHELL ||= user.shell
  } catch { /* No passwd entry: HOME still points somewhere usable. */ }
  if (process.platform === 'win32') {
    next.USERPROFILE ||= home
    next.APPDATA ||= path.join(home, 'AppData', 'Roaming')
    next.LOCALAPPDATA ||= path.join(home, 'AppData', 'Local')
    next.TEMP ||= os.tmpdir()
    next.TMP ||= os.tmpdir()
    next.SystemRoot ||= 'C:\\Windows'
    next.ComSpec ||= 'C:\\Windows\\System32\\cmd.exe'
  }
  delete next.ELECTRON_RUN_AS_NODE
  return next
}

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    let settled = false
    const fail = (error: Error) => {
      if (settled) return
      settled = true
      try { server.close() } catch { /* Never listened. */ }
      reject(error)
    }
    server.once('error', fail)
    server.unref()
    server.listen({ port: 0, host: '127.0.0.1' }, () => {
      if (settled) return
      const address = server.address()
      if (!address || typeof address !== 'object') { fail(new Error('无法分配端口')); return }
      settled = true
      server.close(() => resolve(address.port))
    })
  })
}

// Jupyter prints the address it actually listens on, which may include a configured base_url or a
// different host spelling. Prefer that over a constructed URL.
export function urlFromLog(text: string, token: string): string | null {
  const clean = text
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\x1b[@-Z\\-_]/g, '')
  const candidates = clean.match(/https?:\/\/[^\s"'<>`\\]+/g) ?? []
  for (let index = candidates.length - 1; index >= 0; index--) {
    const raw = candidates[index]
    if (!raw) continue
    const url = raw.replace(/[.,;:!?]+$/, '')
    if (!url.includes(`token=${token}`)) continue
    if (!/\/(?:lab|tree)(?:[/?#]|$)/.test(url)) continue
    return url
  }
  return null
}
