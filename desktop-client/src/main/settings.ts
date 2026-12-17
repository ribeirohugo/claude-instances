// App preferences, stored as JSON in Electron's userData folder.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { isSessionMessage } from '../shared/planSession'
import { DEFAULT_SETTINGS, type AppSettings } from '../shared/types'

const THEMES = ['system', 'light', 'dark']
const TERMINALS = ['auto', 'wt', 'console']

function sanitize(input: Record<string, unknown>, base: AppSettings): AppSettings {
  const s = { ...base }
  if (typeof input.theme === 'string' && THEMES.includes(input.theme)) s.theme = input.theme as AppSettings['theme']
  if (typeof input.terminal === 'string' && TERMINALS.includes(input.terminal)) {
    s.terminal = input.terminal as AppSettings['terminal']
  }
  if (typeof input.defaultCwd === 'string') s.defaultCwd = input.defaultCwd
  if (typeof input.cliPath === 'string') s.cliPath = input.cliPath
  if (typeof input.showBackground === 'boolean') s.showBackground = input.showBackground
  if (typeof input.checkUsage === 'boolean') s.checkUsage = input.checkUsage
  if (isSessionMessage(input.sessionMessage)) s.sessionMessage = input.sessionMessage
  if (typeof input.autoStartSession === 'boolean') s.autoStartSession = input.autoStartSession
  return s
}

export class SettingsStore {
  private value: AppSettings

  constructor(private readonly file: string) {
    let stored: Record<string, unknown> = {}
    try {
      stored = JSON.parse(readFileSync(file, 'utf8'))
    } catch {
      // First run, or an unreadable file: use the defaults.
    }
    this.value = sanitize(stored, DEFAULT_SETTINGS)
  }

  get(): AppSettings {
    return { ...this.value }
  }

  update(patch: Partial<AppSettings>): AppSettings {
    this.value = sanitize(patch as Record<string, unknown>, this.value)
    mkdirSync(dirname(this.file), { recursive: true })
    writeFileSync(this.file, JSON.stringify(this.value, null, 2) + '\n', 'utf8')
    return this.get()
  }
}
