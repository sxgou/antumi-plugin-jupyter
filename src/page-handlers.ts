import { config, logs, saveConfig, start, status, stop } from './jupyter-service.js'

export const pageHandlers = {
  status: () => status(),
  start: () => start(),
  stop: () => stop(),
  config: () => config(),
  saveConfig: (params: unknown) => saveConfig(params),
  logs: (params: unknown) => logs(params)
}
