// Locations used by the claude-instances CLI, mirrored here so the app can
// find launchers and config folders without asking the CLI every time.

import { statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import { MAIN_NAME } from '../shared/names'

export const isWindows = process.platform === 'win32'
export const isMac = process.platform === 'darwin'

export const home = homedir()
export const binDir = process.env.CLAUDE_INSTANCE_BIN || join(home, '.local', 'bin')

/** Where the CLI keeps instance config folders, one per instance. */
export const instancesDir = process.env.CLAUDE_INSTANCES_DIR || join(home, '.claude-instances')

/** The main Claude Code's config folder: ~/.claude (childEnv() drops CLAUDE_CONFIG_DIR). */
export const mainConfigDir = join(home, '.claude')

export function configDir(name: string): string {
  return name === MAIN_NAME ? mainConfigDir : join(instancesDir, name)
}

/**
 * Claude Code's state file (login, last use). Without CLAUDE_CONFIG_DIR it is
 * ~/.claude.json, next to the config folder rather than in it.
 */
export function stateFile(name: string): string {
  return name === MAIN_NAME ? join(home, '.claude.json') : join(configDir(name), '.claude.json')
}

/**
 * Environment for running claude as the given instance. For main,
 * CLAUDE_CONFIG_DIR stays unset: pointing it at ~/.claude would make Claude
 * Code look for its state file somewhere else.
 */
export function instanceEnv(name: string): NodeJS.ProcessEnv {
  return name === MAIN_NAME ? childEnv() : { ...childEnv(), CLAUDE_CONFIG_DIR: configDir(name) }
}

/** `claude` itself, as found on PATH, or null. */
export function claudePath(): string | null {
  const exts = isWindows ? ['.exe', '.cmd', '.bat'] : ['']
  for (const dir of (childEnv().PATH ?? childEnv().Path ?? '').split(delimiter)) {
    if (!dir) continue
    for (const ext of exts) {
      const p = join(dir, 'claude' + ext)
      try {
        if (statSync(p).isFile()) return p
      } catch {
        // Not in this folder.
      }
    }
  }
  return null
}

/**
 * What a terminal should run: claude-<name>.cmd on Windows, claude-<name>
 * elsewhere, and claude itself for main.
 */
export function launcherPath(name: string): string {
  if (name === MAIN_NAME) {
    const p = claudePath()
    if (!p) throw new Error('Claude Code (claude) was not found on PATH')
    return p
  }
  return join(binDir, isWindows ? `claude-${name}.cmd` : `claude-${name}`)
}

/**
 * Environment for the CLI and for terminals the app opens. Drops the variables
 * that point Claude Code at one instance (the app may itself have been started
 * from inside an instance) and makes sure the launcher folder is on PATH: apps
 * started from a desktop shortcut do not always get the shell's PATH.
 */
export function childEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env }
  for (const key of ['CLAUDE_CONFIG_DIR', 'CLAUDE_INSTANCE', 'CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT']) {
    delete env[key]
  }
  const pathKey = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH'
  const parts = (env[pathKey] ?? '').split(delimiter).filter(Boolean)
  const extra = [binDir]
  if (!isWindows) extra.push('/usr/local/bin', '/opt/homebrew/bin', join(home, '.npm-global', 'bin'))
  const norm = (p: string): string => (isWindows ? p.toLowerCase().replace(/\\+$/, '') : p.replace(/\/+$/, ''))
  for (const dir of extra.reverse()) {
    if (!parts.some((p) => norm(p) === norm(dir))) parts.unshift(dir)
  }
  env[pathKey] = parts.join(delimiter)
  return env
}
