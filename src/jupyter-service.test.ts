import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import os from 'node:os'
import path from 'node:path'
import { shellQuote } from './command.js'
import { config, logs, saveConfig, start, status, stop } from './jupyter-service.js'

const fake = fileURLToPath(new URL('../test/fake-jupyter.mjs', import.meta.url))
let home = ''
let previousHome: string | undefined
let previousCwd: string | undefined

beforeEach(async () => {
  previousHome = process.env.ANTUMI_JUPYTER_HOME
  previousCwd = process.env.ANTUMI_JUPYTER_CWD
  home = await mkdtemp(path.join(os.tmpdir(), 'antumi-jupyter-service-'))
  process.env.ANTUMI_JUPYTER_HOME = home
  process.env.ANTUMI_JUPYTER_CWD = home
})

afterEach(async () => {
  await stop().catch(() => {})
  if (previousHome === undefined) delete process.env.ANTUMI_JUPYTER_HOME
  else process.env.ANTUMI_JUPYTER_HOME = previousHome
  if (previousCwd === undefined) delete process.env.ANTUMI_JUPYTER_CWD
  else process.env.ANTUMI_JUPYTER_CWD = previousCwd
  await rm(home, { recursive: true, force: true })
})

test('status without a server is stopped', async () => {
  const current = await status()
  expect(current.phase).toBe('stopped')
  expect(current.cwd).toBe(home)
  expect(current.command).toBe('jupyter lab')
})

test('config and saveConfig validate the command', async () => {
  expect(await config()).toEqual({ command: 'jupyter lab' })
  expect(await saveConfig({ command: '  jupyter lab  ' })).toEqual({ command: 'jupyter lab' })
  await expect(saveConfig({ command: '' })).rejects.toThrow()
  await expect(saveConfig({ command: 'a\nb' })).rejects.toThrow()
})

test('logs are empty before a server starts', async () => {
  expect(await logs({})).toEqual({ text: '' })
})

describe.skipIf(process.platform === 'win32')('a fake Jupyter server', () => {
  test('starts, becomes healthy and stops', async () => {
    const command = `${shellQuote(process.execPath)} ${shellQuote(fake)}`
    await saveConfig({ command })
    const opened = await start()
    expect(['starting', 'running']).toContain(opened.phase)
    let current = opened
    const until = Date.now() + 20_000
    while (Date.now() < until && current.phase !== 'running') {
      await new Promise((resolve) => setTimeout(resolve, 300))
      current = await status()
    }
    expect(current.phase).toBe('running')
    expect(current.url).toContain('token=')
    expect(current.port).toBeGreaterThan(0)
    const stopped = await stop()
    expect(stopped.phase).toBe('stopped')
    expect((await status()).phase).toBe('stopped')
  }, 30_000)
})
