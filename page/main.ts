import { connect, type PageHost } from '@antumi/plugin-sdk/page'

type Phase = 'stopped' | 'starting' | 'running' | 'failed'

type Status = {
  phase: Phase
  cwd: string
  command: string
  url?: string
  port?: number
  startedAt?: number
  error?: string
  log?: string
}

type Config = { command: string }

type Messages = {
  backend: string
  runningOn: string
  stopped: string
  starting: string
  running: string
  failed: string
  port: string
  start: string
  open: string
  stop: string
  stopError: string
  settings: string
  commandLabel: string
  save: string
  saved: string
  logs: string
  hideLogs: string
  noLogs: string
  leave: string
  hint: string
  startError: string
  saveError: string
  statusError: string
  logError: string
  configError: string
}

const messages: Record<'zh-CN' | 'en', Messages> = {
  'zh-CN': {
    backend: '当前后端',
    runningOn: '运行在当前后端：{path}',
    stopped: '未运行',
    starting: '正在启动…',
    running: '运行中',
    failed: '启动失败',
    port: '端口 {port}',
    start: '启动 Jupyter Lab',
    open: '打开 Jupyter Lab',
    stop: '停止',
    stopError: '无法停止 Jupyter',
    settings: '启动命令',
    commandLabel: '命令',
    save: '保存',
    saved: '已保存',
    logs: '查看日志',
    hideLogs: '收起日志',
    noLogs: '暂无日志',
    leave: '返回会话',
    hint: '默认 jupyter lab。找不到时填完整路径，例如 /Users/you/micromamba/envs/jupyter/bin/jupyter lab，或 conda run -n jupyter jupyter lab。',
    startError: '无法启动 Jupyter',
    saveError: '无法保存命令',
    statusError: '无法读取 Jupyter 状态',
    logError: '无法读取日志',
    configError: '无法读取启动命令'
  },
  en: {
    backend: 'the current backend',
    runningOn: 'Runs on the current backend: {path}',
    stopped: 'Stopped',
    starting: 'Starting…',
    running: 'Running',
    failed: 'Failed to start',
    port: 'port {port}',
    start: 'Start Jupyter Lab',
    open: 'Open Jupyter Lab',
    stop: 'Stop',
    stopError: 'Could not stop Jupyter',
    settings: 'Startup command',
    commandLabel: 'Command',
    save: 'Save',
    saved: 'Saved',
    logs: 'Show log',
    hideLogs: 'Hide log',
    noLogs: 'No log yet',
    leave: 'Back to conversations',
    hint: 'Defaults to jupyter lab. If it is not found, give the full path, e.g. /Users/you/micromamba/envs/jupyter/bin/jupyter lab, or conda run -n jupyter jupyter lab.',
    startError: 'Could not start Jupyter',
    saveError: 'Could not save the command',
    statusError: 'Could not read Jupyter status',
    logError: 'Could not read the log',
    configError: 'Could not read the startup command'
  }
}

const template = `
<div class="page">
  <header class="head">
    <div class="mark" aria-hidden="true">Jupyter</div>
    <div>
      <h1>Jupyter Lab</h1>
      <p class="sub" id="where"></p>
    </div>
  </header>
  <section class="card" aria-live="polite">
    <div class="status-line">
      <span class="dot" id="dot"></span>
      <span class="phase" id="phase"></span>
      <span class="meta" id="meta"></span>
    </div>
    <div class="actions">
      <button type="button" class="button primary" id="primary" disabled></button>
      <button type="button" class="button" id="stop" hidden></button>
    </div>
  </section>
  <p class="error" id="error" role="alert" hidden></p>
  <details class="settings" id="settings">
    <summary id="settings-label"></summary>
    <label class="field" for="command" id="command-label"></label>
    <input class="input mono" id="command" spellcheck="false" autocomplete="off" autocapitalize="off" />
    <p class="hint" id="hint"></p>
    <div class="settings-actions">
      <button type="button" class="button" id="save"></button>
      <button type="button" class="button ghost" id="logs-button"></button>
    </div>
  </details>
  <pre class="logs" id="logs" hidden></pre>
  <footer class="foot">
    <button type="button" class="link" id="leave"></button>
  </footer>
</div>
`

function el<T extends Element>(selector: string): T {
  const found = document.querySelector<T>(selector)
  if (!found) throw new Error(`Missing element ${selector}`)
  return found
}

function messageOf(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  if (typeof error === 'string' && error) return error
  return 'Unknown error'
}

function phaseText(t: Messages, phase: Phase): string {
  if (phase === 'running') return t.running
  if (phase === 'starting') return t.starting
  if (phase === 'failed') return t.failed
  return t.stopped
}

void main()

async function main(): Promise<void> {
  const host = await connect()
  const t = messages[host.locale] ?? messages.en
  document.documentElement.lang = host.locale

  const app = el<HTMLElement>('#app')
  app.innerHTML = template
  const where = el<HTMLParagraphElement>('#where')
  const dot = el<HTMLSpanElement>('#dot')
  const phaseLabel = el<HTMLSpanElement>('#phase')
  const meta = el<HTMLSpanElement>('#meta')
  const primary = el<HTMLButtonElement>('#primary')
  const stopButton = el<HTMLButtonElement>('#stop')
  const errorBox = el<HTMLParagraphElement>('#error')
  const settings = el<HTMLDetailsElement>('#settings')
  const settingsLabel = el<HTMLElement>('#settings-label')
  const commandLabel = el<HTMLLabelElement>('#command-label')
  const commandInput = el<HTMLInputElement>('#command')
  const hint = el<HTMLParagraphElement>('#hint')
  const saveButton = el<HTMLButtonElement>('#save')
  const logsButton = el<HTMLButtonElement>('#logs-button')
  const logsPre = el<HTMLPreElement>('#logs')
  const leaveButton = el<HTMLButtonElement>('#leave')

  let status: Status | null = null
  let phase: Phase = 'stopped'
  let busy = false
  let loaded = false
  let polling = false
  let startedHere = false
  let opened = false
  let logsOpen = false
  let initialized = false
  let errorText = ''
  let hintText = ''
  let timer: number | undefined
  let hintTimer: number | undefined

  commandInput.value = 'jupyter lab'

  function render(): void {
    settingsLabel.textContent = t.settings
    commandLabel.textContent = t.commandLabel
    saveButton.textContent = t.save
    logsButton.textContent = logsOpen ? t.hideLogs : t.logs
    leaveButton.textContent = t.leave
    stopButton.textContent = t.stop
    hint.textContent = hintText || t.hint
    where.textContent = status?.cwd ? t.runningOn.replace('{path}', status.cwd) : t.backend
    phaseLabel.textContent = phaseText(t, phase)
    dot.dataset.phase = phase
    meta.textContent = status?.port ? t.port.replace('{port}', String(status.port)) : ''
    primary.textContent = phase === 'running' ? t.open : phase === 'starting' ? t.starting : t.start
    primary.disabled = busy || !loaded || phase === 'starting'
    stopButton.hidden = phase !== 'running' && phase !== 'starting'
    stopButton.disabled = busy
    saveButton.disabled = busy
    logsPre.hidden = !logsOpen
    const message = errorText || status?.error || ''
    errorBox.hidden = !message
    errorBox.textContent = message
  }

  function apply(next: Status): void {
    status = next
    phase = next.phase
    if (next.log && next.phase === 'failed') {
      logsPre.textContent = next.log
      logsOpen = true
    }
    if (!initialized) {
      initialized = true
      settings.open = next.phase === 'stopped' || next.phase === 'failed'
    }
    render()
  }

  function showError(prefix: string, error: unknown): void {
    errorText = `${prefix}: ${messageOf(error)}`
    render()
  }

  function flash(text: string): void {
    hintText = text
    render()
    if (hintTimer !== undefined) window.clearTimeout(hintTimer)
    hintTimer = window.setTimeout(() => {
      hintText = ''
      hintTimer = undefined
      render()
    }, 2000)
  }

  function schedule(): void {
    if (timer !== undefined) {
      window.clearTimeout(timer)
      timer = undefined
    }
    if (document.visibilityState === 'hidden') return
    const delay = phase === 'starting' ? 1000 : phase === 'running' ? 5000 : 15000
    timer = window.setTimeout(() => { void refresh() }, delay)
  }

  async function refresh(): Promise<void> {
    if (polling) return
    polling = true
    try {
      const next = await host.call<Status>('status')
      apply(next)
      if (next.phase === 'running' && next.url && startedHere && !opened && document.visibilityState !== 'hidden') {
        opened = true
        host.open(next.url)
      }
    } catch (error) {
      showError(t.statusError, error)
    } finally {
      polling = false
      render()
      schedule()
    }
  }

  async function saveCommand(): Promise<void> {
    const saved = await host.call<Config>('saveConfig', { command: commandInput.value })
    commandInput.value = saved.command
  }

  async function onPrimary(): Promise<void> {
    if (busy) return
    if (phase === 'running') {
      if (status?.url) host.open(status.url)
      return
    }
    if (phase === 'starting') return
    busy = true
    errorText = ''
    render()
    try {
      await saveCommand()
      const next = await host.call<Status>('start')
      startedHere = true
      opened = false
      apply(next)
      if (next.phase === 'running' && next.url && document.visibilityState !== 'hidden') {
        opened = true
        host.open(next.url)
      }
    } catch (error) {
      showError(t.startError, error)
    } finally {
      busy = false
      render()
      schedule()
    }
  }

  async function onStop(): Promise<void> {
    if (busy) return
    busy = true
    errorText = ''
    render()
    try {
      const next = await host.call<Status>('stop')
      startedHere = false
      opened = false
      apply(next)
    } catch (error) {
      showError(t.stopError, error)
    } finally {
      busy = false
      render()
      schedule()
    }
  }

  async function onSave(): Promise<void> {
    if (busy) return
    busy = true
    errorText = ''
    render()
    try {
      await saveCommand()
      flash(t.saved)
    } catch (error) {
      showError(t.saveError, error)
    } finally {
      busy = false
      render()
    }
  }

  async function onLogs(): Promise<void> {
    if (logsOpen) {
      logsOpen = false
      render()
      return
    }
    try {
      const result = await host.call<{ text: string }>('logs', { lines: 80 })
      logsPre.textContent = result.text || t.noLogs
      logsOpen = true
      render()
    } catch (error) {
      showError(t.logError, error)
    }
  }

  primary.addEventListener('click', () => { void onPrimary() })
  stopButton.addEventListener('click', () => { void onStop() })
  saveButton.addEventListener('click', () => { void onSave() })
  logsButton.addEventListener('click', () => { void onLogs() })
  leaveButton.addEventListener('click', () => host.leave())
  commandInput.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    void onSave()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refresh()
    else schedule()
  })

  render()
  const [statusResult, configResult] = await Promise.allSettled([
    host.call<Status>('status'),
    host.call<Config>('config')
  ])
  if (configResult.status === 'fulfilled') commandInput.value = configResult.value.command
  if (statusResult.status === 'fulfilled') apply(statusResult.value)
  else showError(t.statusError, statusResult.reason)
  if (configResult.status === 'rejected') showError(t.configError, configResult.reason)
  loaded = true
  render()
  schedule()
}
