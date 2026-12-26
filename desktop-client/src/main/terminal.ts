// Opens an instance in a new terminal window, the way "Open in terminal" does
// in Docker Desktop. The terminal runs the instance's own launcher, so it is
// exactly what typing `claude-<name>` would do.

import { spawn, type SpawnOptions } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { TerminalSetting } from '../shared/types'
import { childEnv, isMac, isWindows } from './paths'

export interface TerminalRequest {
  name: string
  /** Window title: the instance's command. */
  title: string
  launcher: string
  cwd: string
  /** Extra arguments for claude, exactly as the user typed them. */
  args: string
  /** Arguments after those, passed on exactly as they are: the user's text is in them. */
  prompt?: string[]
  preference: TerminalSetting
}

/** Starts a detached program and resolves once it has started (or rejects if it could not). */
function launch(program: string, args: string[], options: SpawnOptions): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { detached: true, stdio: 'ignore', env: childEnv(), ...options })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

function onPath(program: string): string | null {
  const exts = isWindows ? ['', '.exe'] : ['']
  for (const dir of (childEnv().PATH ?? childEnv().Path ?? '').split(delimiter)) {
    if (!dir) continue
    for (const ext of exts) {
      const p = join(dir, program + ext)
      // lstat: Windows Terminal's wt.exe is an app execution alias, which stat cannot follow.
      try {
        lstatSync(p)
        return p
      } catch {
        // Not in this folder.
      }
    }
  }
  return null
}

export function hasWindowsTerminal(): boolean {
  return isWindows && onPath('wt') !== null
}

function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory()
  } catch {
    return false
  }
}

/** Quotes an argument for Windows programs. It must have no double quotes or line breaks: cmd.exe cannot pass them. */
function winQuote(s: string): string {
  if (/["\r\n]/.test(s)) throw new Error('Not a valid argument')
  return /^[\w=-]+$/.test(s) ? s : `"${s.replace(/(\\+)$/, '$1$1')}"`
}

/** The lines of the batch file that opens an instance. */
export function wrapperLines(r: TerminalRequest): string[] {
  const esc = (s: string): string => s.replace(/%/g, '%%')
  const line = `"${esc(r.launcher)}"${r.args ? ' ' + esc(r.args) : ''}`
  const start = ['@echo off', 'chcp 65001 >nul', `cd /d "${esc(r.cwd)}"`, `title ${r.title}`]
  if (!r.prompt?.length) return [...start, `call ${line}`, '(goto) 2>nul & del "%~f0"']
  // Not with `call`, which reads the line twice and changes any ^ and % in the
  // text. The rest of the line still runs once the launcher ends.
  return [...start, `${line} ${r.prompt.map((p) => esc(winQuote(p))).join(' ')} & (goto) 2>nul & del "%~f0"`]
}

/**
 * Writes a small batch file that opens the instance, for Windows Terminal.
 * wt.exe splits its command line and joins the parts again with its own
 * quoting, which breaks nested cmd quoting; a single quoted file path
 * survives it. The file deletes itself once Claude Code exits.
 */
function writeWrapper(r: TerminalRequest): string {
  const dir = join(tmpdir(), 'claude-instances-desktop')
  mkdirSync(dir, { recursive: true })
  // Clear wrappers left behind by terminals that were closed early.
  for (const f of readdirSync(dir)) {
    const p = join(dir, f)
    try {
      if (Date.now() - statSync(p).mtimeMs > 24 * 3600 * 1000) unlinkSync(p)
    } catch {
      // In use or already gone.
    }
  }
  const file = join(dir, `open-claude-${r.name}-${Date.now()}.cmd`)
  writeFileSync(file, wrapperLines(r).join('\r\n') + '\r\n', 'utf8')
  return file
}

async function openWindows(r: TerminalRequest): Promise<void> {
  const title = r.title
  const useWt = r.preference === 'wt' || (r.preference === 'auto' && hasWindowsTerminal())
  if (useWt) {
    const wrapper = writeWrapper(r)
    // A trailing backslash would escape the closing quote; ';' separates commands in wt's syntax.
    const dir = r.cwd.endsWith('\\') ? r.cwd + '.' : r.cwd
    const line = `-w new new-tab --title "${title}" --suppressApplicationTitle -d "${dir}" cmd.exe /k "${wrapper}"`.replace(/;/g, '\\;')
    try {
      await launch('wt.exe', [line], { windowsVerbatimArguments: true, cwd: r.cwd })
      return
    } catch {
      if (r.preference === 'wt') throw new Error('Windows Terminal (wt.exe) could not be started')
    }
  }
  // `start` opens a new console window; cmd /s /k "<line>" strips the outer
  // quotes and runs the rest as typed.
  const inner = r.prompt?.length ? `"${writeWrapper(r)}"` : `"${r.launcher}"${r.args ? ' ' + r.args : ''}`
  await launch('cmd.exe', [`/d /s /c start "${title}" /d "${r.cwd}" cmd.exe /s /k "${inner}"`], {
    windowsVerbatimArguments: true,
    windowsHide: true,
    cwd: r.cwd
  })
}

function shQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`
}

async function openMac(r: TerminalRequest): Promise<void> {
  const line = `cd ${shQuote(r.cwd)} && ${[shQuote(r.launcher), r.args, ...(r.prompt ?? []).map(shQuote)].filter(Boolean).join(' ')}`
  const asString = line.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  await launch('osascript', ['-e', `tell application "Terminal" to do script "${asString}"`, '-e', 'tell application "Terminal" to activate'], {})
}

async function openLinux(r: TerminalRequest): Promise<void> {
  // The prompt goes in as arguments of the script, so the shell never reads it.
  const script = `cd "$1" && launcher=$2 && shift 2 && "$launcher" ${r.args} "$@"; exec "\${SHELL:-sh}"`
  const command = ['sh', '-c', script, 'sh', r.cwd, r.launcher, ...(r.prompt ?? [])]
  const terminals: [string, string[]][] = [
    ['x-terminal-emulator', ['-e']],
    ['gnome-terminal', ['--']],
    ['konsole', ['-e']],
    ['xfce4-terminal', ['-x']],
    ['kitty', []],
    ['alacritty', ['-e']],
    ['wezterm', ['start', '--']],
    ['xterm', ['-e']]
  ]
  for (const [program, flags] of terminals) {
    if (!onPath(program)) continue
    await launch(program, [...flags, ...command], { cwd: r.cwd })
    return
  }
  throw new Error('No terminal emulator found (tried x-terminal-emulator, gnome-terminal, konsole, xterm, ...)')
}

export async function openTerminal(r: TerminalRequest): Promise<void> {
  if (!existsSync(r.launcher)) throw new Error(`Launcher not found: ${r.launcher}`)
  if (!isDir(r.cwd)) throw new Error(`Folder not found: ${r.cwd}`)
  if (isWindows) return openWindows(r)
  if (isMac) return openMac(r)
  return openLinux(r)
}
