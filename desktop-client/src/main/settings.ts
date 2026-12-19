// App preferences, stored as JSON in Electron's userData folder.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { LANGUAGE_IDS } from '../shared/languages'
import { isSessionMessage } from '../shared/planSession'
import { DEFAULT_SETTINGS, type AppSettings } from '../shared/types'

const isString = (v: unknown): boolean => typeof v === 'string'
const isBoolean = (v: unknown): boolean => typeof v === 'boolean'
const isOneOf =
  (...values: string[]) =>
  (v: unknown): boolean =>
    typeof v === 'string' && values.includes(v)

/** Every setting, and which values it takes. */
const VALID: Record<keyof AppSettings, (v: unknown) => boolean> = {
  language: isOneOf('system', ...LANGUAGE_IDS),
  theme: isOneOf('system', 'light', 'dark'),
  terminal: isOneOf('auto', 'wt', 'console'),
  defaultCwd: isString,
  cliPath: isString,
  showBackground: isBoolean,
  checkUsage: isBoolean,
  sessionMessage: isSessionMessage,
  autoStartSession: isBoolean
}
const KEYS = Object.keys(VALID) as (keyof AppSettings)[]

/** The settings of `input` with a valid value. */
export function pickValid(input: Record<string, unknown>): Partial<AppSettings> {
  return Object.fromEntries(KEYS.filter((k) => Object.hasOwn(input, k) && VALID[k](input[k])).map((k) => [k, input[k]]))
}

export class SettingsStore {
  private value: AppSettings

  constructor(private readonly file: string) {
    let stored: unknown = null
    try {
      stored = JSON.parse(readFileSync(file, 'utf8'))
    } catch {
      // First run, or an unreadable file: use the defaults.
    }
    const known = typeof stored === 'object' && stored !== null ? pickValid(stored as Record<string, unknown>) : {}
    this.value = { ...DEFAULT_SETTINGS, ...known }
  }

  get(): AppSettings {
    return { ...this.value }
  }

  update(patch: Partial<AppSettings>): AppSettings {
    this.value = { ...this.value, ...pickValid(patch as Record<string, unknown>) }
    mkdirSync(dirname(this.file), { recursive: true })
    writeFileSync(this.file, JSON.stringify(this.value, null, 2) + '\n', 'utf8')
    return this.get()
  }
}
