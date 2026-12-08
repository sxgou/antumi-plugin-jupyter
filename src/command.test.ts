import { describe, expect, test } from 'vitest'
import { freePort, jupyterArguments, jupyterEnvironment, normalizeCommand, shellInvocation, urlFromLog } from './command.js'

describe('normalizeCommand', () => {
  test('trims the command', () => {
    expect(normalizeCommand('  jupyter lab  ')).toBe('jupyter lab')
  })

  test('rejects empty, non-text, newlines and overlong commands', () => {
    expect(() => normalizeCommand('   ')).toThrow()
    expect(() => normalizeCommand(42)).toThrow()
    expect(() => normalizeCommand('jupyter\nlab')).toThrow()
    expect(() => normalizeCommand('x'.repeat(4097))).toThrow()
  })
})

describe('jupyterArguments', () => {
  test('appends the flags and quotes the root on POSIX', () => {
    const args = jupyterArguments('darwin', { port: 8888, token: 'abc123', rootDir: "/Users/a b/it's" })
    expect(args).toContain('--no-browser')
    expect(args).toContain('--port=8888')
    expect(args).toContain('--ServerApp.token=abc123')
    expect(args).toContain("--ServerApp.root_dir='/Users/a b/it'\\''s'")
    expect(args).toContain('--ServerApp.password=')
    expect(args).toContain('--ServerApp.port_retries=0')
  })

  test('quotes the root for cmd.exe', () => {
    const args = jupyterArguments('win32', { port: 1, token: 't', rootDir: 'C:\\Users\\A B' })
    expect(args).toContain('--ServerApp.root_dir="C:\\Users\\A B"')
  })
})

describe('shellInvocation', () => {
  test('uses the login shell and exec on POSIX', () => {
    expect(shellInvocation('jupyter lab', { platform: 'darwin', env: { SHELL: '/bin/zsh' } }))
      .toEqual({ command: '/bin/zsh', args: ['-l', '-c', 'exec jupyter lab'] })
  })

  test('uses ComSpec on Windows', () => {
    expect(shellInvocation('jupyter lab', { platform: 'win32', env: { ComSpec: 'C:\\Windows\\System32\\cmd.exe' } }))
      .toEqual({ command: 'C:\\Windows\\System32\\cmd.exe', args: ['/d', '/s', '/c', 'jupyter lab'] })
  })
})

describe('urlFromLog', () => {
  test('finds the address Jupyter printed', () => {
    const token = 'deadbeef'
    const text = `[I 2026-12-08] Jupyter is at http://127.0.0.1:8888/lab?token=${token}\n`
    expect(urlFromLog(text, token)).toBe(`http://127.0.0.1:8888/lab?token=${token}`)
  })

  test('handles ANSI colours and a base_url', () => {
    const token = 'abc'
    const text = `\u001b[32mhttp://localhost:9999/jupyter/lab?token=${token}\u001b[0m`
    expect(urlFromLog(text, token)).toBe(`http://localhost:9999/jupyter/lab?token=${token}`)
  })

  test('ignores addresses without our token', () => {
    expect(urlFromLog('http://127.0.0.1:8888/lab?token=other', 'mine')).toBeNull()
  })
})

test('freePort answers a port', async () => {
  const port = await freePort()
  expect(port).toBeGreaterThan(0)
  expect(port).toBeLessThan(65536)
})

test('jupyterEnvironment fills in what the plugin environment omits', () => {
  const env = jupyterEnvironment({ PATH: '/bin', ELECTRON_RUN_AS_NODE: '1' })
  expect(env.HOME).toBeTruthy()
  expect(env.BROWSER).toBe('none')
  expect(env.ELECTRON_RUN_AS_NODE).toBeUndefined()
})
