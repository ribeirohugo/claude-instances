// Locations used by the claude-instances CLI, mirrored here so the app can
// find launchers and config folders without asking the CLI every time.

import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'

export const isWindows = process.platform === 'win32'
export const isMac = process.platform === 'darwin'

export const home = homedir()
export const binDir = process.env.CLAUDE_INSTANCE_BIN || join(home, '.local', 'bin')

/** Where the CLI keeps instance config folders, one per instance. */
export const instancesDir = process.env.CLAUDE_INSTANCES_DIR || join(home, '.claude-instances')

export function configDir(name: string): string {
  return join(instancesDir, name)
}

/** The launcher a terminal should run: claude-<name>.cmd on Windows, claude-<name> elsewhere. */
export function launcherPath(name: string): string {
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
