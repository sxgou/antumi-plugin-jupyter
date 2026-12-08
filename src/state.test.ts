import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {
  clearState, logTail, readConfig, readState, redact, withLock, writeConfig, writeState,
  type JupyterState
} from './state.js'

let home = ''
let previousHome: string | undefined
let previousCwd: string | undefined

beforeEach(async () => {
  previousHome = process.env.ANTUMI_JUPYTER_HOME
  previousCwd = process.env.ANTUMI_JUPYTER_CWD
  home = await mkdtemp(path.join(os.tmpdir(), 'antumi-jupyter-state-'))
  process.env.ANTUMI_JUPYTER_HOME = home
  process.env.ANTUMI_JUPYTER_CWD = home
})

afterEach(async () => {
  if (previousHome === undefined) delete process.env.ANTUMI_JUPYTER_HOME
  else process.env.ANTUMI_JUPYTER_HOME = previousHome
  if (previousCwd === undefined) delete process.env.ANTUMI_JUPYTER_CWD
  else process.env.ANTUMI_JUPYTER_CWD = previousCwd
  await rm(home, { recursive: true, force: true })
})

const sample: JupyterState = {
  version: 1,
  pid: 1234,
  port: 8888,
  token: 'secret-token',
  cwd: '/tmp',
  startedAt: Date.now(),
  log: '/tmp/jupyter.log'
}

test('config defaults to jupyter lab and can be replaced', async () => {
  expect(await readConfig()).toEqual({ version: 1, command: 'jupyter lab' })
  await writeConfig({ version: 1, command: 'conda run -n jupyter jupyter lab' })
  expect(await readConfig()).toEqual({ version: 1, command: 'conda run -n jupyter jupyter lab' })
})

test('state round-trips with private permissions', async () => {
  await writeState(sample)
  expect(await readState()).toEqual(sample)
  if (process.platform !== 'win32') {
    expect((await stat(home)).mode & 0o777).toBe(0o700)
    expect((await stat(path.join(home, 'state.json'))).mode & 0o777).toBe(0o600)
  }
  await clearState()
  expect(await readState()).toBeNull()
})

test('redaction removes the token from text and addresses', () => {
  expect(redact('token=secret-token and secret-token', 'secret-token')).toBe('token=*** and ***')
  expect(redact('http://host/lab?token=secret-token&x=1')).toBe('http://host/lab?token=***&x=1')
})

test('the log tail is redacted and limited', async () => {
  const lines = Array.from({ length: 100 }, (_, index) => `line ${index}`)
  lines[99] = `open http://127.0.0.1:8888/lab?token=secret-token`
  await writeFile(path.join(home, 'jupyter.log'), lines.join('\n'))
  const tail = await logTail(3, 'secret-token')
  expect(tail.split('\n')).toHaveLength(3)
  expect(tail).toContain('line 98')
  expect(tail).toContain('http://127.0.0.1:8888/lab')
  expect(tail).not.toContain('secret-token')
  expect(await logTail(3, 'secret-token', false)).toContain('secret-token')
})

test('a stale lock does not block the next transition', async () => {
  const lock = path.join(home, 'start.lock')
  await writeFile(lock, '')
  const old = (Date.now() - 120_000) / 1000
  await utimes(lock, old, old)
  await expect(withLock(async () => 'ok')).resolves.toBe('ok')
})

test('a state file with missing fields is ignored', async () => {
  await writeFile(path.join(home, 'state.json'), JSON.stringify({ version: 1, pid: 0 }))
  expect(await readState()).toBeNull()
})

test('the written config is JSON with the command', async () => {
  await writeConfig({ version: 1, command: 'jupyter lab' })
  expect(JSON.parse(await readFile(path.join(home, 'config.json'), 'utf8'))).toEqual({ version: 1, command: 'jupyter lab' })
})
