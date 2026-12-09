import type { Api } from '../../shared/types'

declare global {
  interface Window {
    api: Api
  }
}

export const api: Api = window.api
export const isWindows = api.platform === 'win32'
export const isMac = api.platform === 'darwin'
/** Path separator for paths shown to the user. */
export const SEP = isWindows ? '\\' : '/'

export const REPO_URL = 'https://github.com/ribeirohugo/claude-instances'
