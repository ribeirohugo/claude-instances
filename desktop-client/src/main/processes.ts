// Finds which instances are running right now.
//
// Launchers set CLAUDE_INSTANCE=<name> before starting claude. Where another
// process's environment can be read (Linux /proc, macOS `ps -E`), that settles
// it. On Windows it cannot be read easily, so the app looks at the processes
// that started claude instead: `claude-<name>.cmd`, the Git Bash launcher, or
// `claude-instances run <name>`.
//
// A Claude Code process that belongs to no instance is the main one (plain
// `claude`), unless the app itself started it (its login checks).

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { MAIN_NAME } from '../shared/names'
import type { RunningMap } from '../shared/types'
import { childEnv, isWindows, mainConfigDir } from './paths'

interface Proc {
  pid: number
  ppid: number
  name: string
  cmd: string
}

function capture(program: string, args: string[], timeoutMs = 20000): Promise<string> {
  return new Promise((resolve) => {
    let out = ''
    const child = spawn(program, args, { env: childEnv(), stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    const timer = setTimeout(() => child.kill(), timeoutMs)
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (c: string) => (out += c))
    child.on('error', () => {
      clearTimeout(timer)
      resolve('')
    })
    child.on('close', () => {
      clearTimeout(timer)
      resolve(out)
    })
  })
}

/**
 * One PowerShell process kept open for the periodic process scan: starting
 * PowerShell costs a second or two, the scan itself a few hundred ms.
 * Commands go in on stdin (`-Command -`), one line each; a marker line ends
 * each answer.
 */
class PowerShellWorker {
  private child: ChildProcessWithoutNullStreams | null = null
  private buffer = ''
  private pending: { resolve: (out: string) => void; timer: NodeJS.Timeout } | null = null
  private chain: Promise<unknown> = Promise.resolve()
  private static readonly END = '__claude_instances_end__'

  run(line: string): Promise<string> {
    const result = this.chain.then(() => this.send(line))
    this.chain = result.catch(() => undefined)
    return result
  }

  stop(): void {
    this.child?.kill()
    this.child = null
  }

  private start(): ChildProcessWithoutNullStreams {
    const child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', '-'], {
      env: childEnv(),
      windowsHide: true
    })
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      this.buffer += chunk
      const at = this.buffer.indexOf(PowerShellWorker.END)
      if (at >= 0 && this.pending) {
        const out = this.buffer.slice(0, at)
        this.buffer = ''
        const { resolve, timer } = this.pending
        this.pending = null
        clearTimeout(timer)
        resolve(out)
      }
    })
    child.stderr.resume()
    child.on('exit', () => {
      if (this.child === child) this.child = null
      this.finish('')
    })
    child.on('error', () => this.finish(''))
    child.stdin.write("$ProgressPreference = 'SilentlyContinue'; [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false\n")
    return child
  }

  private finish(out: string): void {
    if (!this.pending) return
    clearTimeout(this.pending.timer)
    this.pending.resolve(out)
    this.pending = null
  }

  private send(line: string): Promise<string> {
    if (!this.child) this.child = this.start()
    const child = this.child
    this.buffer = ''
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.stop()
        this.finish('')
      }, 30000)
      this.pending = { resolve, timer }
      child.stdin.write(`${line}; '${PowerShellWorker.END}'\n`)
    })
  }
}

const worker = isWindows ? new PowerShellWorker() : null

export function stopProcessWorker(): void {
  worker?.stop()
}

function baseName(p: string): string {
  return p.split(/[\\/]/).pop() ?? p
}

function isClaude(p: Proc): boolean {
  const name = baseName(p.name).toLowerCase()
  if (name === 'claude' || name === 'claude.exe') return true
  // Native installs on Linux and macOS run ~/.local/share/claude/versions/<version>
  // through the ~/.local/bin/claude symlink: the process name is then the
  // version, but argv[0] is still "claude" or that path.
  const argv0 = p.cmd.trim().split(/\s+/)[0] ?? ''
  if (baseName(argv0) === 'claude' || /[\\/]claude[\\/]versions[\\/]/.test(argv0)) return true
  // Claude Code installed with npm runs on node.
  return (name === 'node' || name === 'node.exe') && /claude-code/i.test(p.cmd)
}

/** Claude processes, without the child processes a claude spawns of itself. */
function claudeRoots(procs: Proc[]): { roots: Proc[]; byPid: Map<number, Proc> } {
  const byPid = new Map(procs.map((p) => [p.pid, p]))
  const roots = procs.filter((p) => {
    if (!isClaude(p)) return false
    const parent = byPid.get(p.ppid)
    return !(parent && isClaude(parent))
  })
  return { roots, byPid }
}

function add(map: RunningMap, name: string, pid: number): void {
  ;(map[name] ??= []).push(pid)
}

/** True when this app (e.g. a login check) started the process. */
function startedByApp(p: Proc, byPid: Map<number, Proc>): boolean {
  let ppid = p.ppid
  const seen = new Set<number>()
  for (let depth = 0; depth < 8 && !seen.has(ppid); depth++) {
    if (ppid === process.pid) return true
    seen.add(ppid)
    const parent = byPid.get(ppid)
    if (!parent) return false
    ppid = parent.ppid
  }
  return false
}

const RUN_RE = /claude-instances(?:\.exe|\.ps1|\.cmd)?["']?\s+(?:run|start)\s+["']?([a-z0-9][a-z0-9-]*)/i
const LAUNCHER_RE = /(?:^|[\\/"'\s])claude-([a-z0-9][a-z0-9-]*?)(?:\.cmd)?(?=["'\s]|$)/gi

/** Name of the instance an ancestor's command line points to, if any. */
function nameFromCommandLine(cmd: string, known: Set<string>): string | null {
  const run = RUN_RE.exec(cmd)
  if (run && known.has(run[1].toLowerCase())) return run[1].toLowerCase()
  for (const m of cmd.matchAll(LAUNCHER_RE)) {
    const n = m[1].toLowerCase()
    if (known.has(n)) return n
  }
  return null
}

async function windowsRunning(known: Set<string>): Promise<RunningMap> {
  const out = await worker!.run(
    'Get-CimInstance Win32_Process | ForEach-Object { ' +
      "($_.ProcessId, $_.ParentProcessId, $_.Name, ($_.CommandLine -replace '[\\t\\r\\n]', ' ')) -join [char]9 }"
  )
  const procs: Proc[] = []
  for (const line of out.split(/\r?\n/)) {
    const [pid, ppid, name, cmd] = line.split('\t')
    if (!pid || !name) continue
    procs.push({ pid: Number(pid), ppid: Number(ppid), name, cmd: cmd ?? '' })
  }
  const { roots, byPid } = claudeRoots(procs)
  const result: RunningMap = {}
  for (const p of roots) {
    if (startedByApp(p, byPid)) continue
    let cur = byPid.get(p.ppid)
    const seen = new Set<number>()
    let owner: string = MAIN_NAME
    for (let depth = 0; cur && depth < 8 && !seen.has(cur.pid); depth++) {
      seen.add(cur.pid)
      const n = nameFromCommandLine(cur.cmd, known)
      if (n) {
        owner = n
        break
      }
      cur = byPid.get(cur.ppid)
    }
    add(result, owner, p.pid)
  }
  return result
}

async function unixRunning(known: Set<string>): Promise<RunningMap> {
  const out = await capture('ps', ['-axww', '-o', 'pid=,ppid=,comm=,args='])
  const procs: Proc[] = []
  for (const line of out.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s*(.*)$/.exec(line)
    if (m) procs.push({ pid: Number(m[1]), ppid: Number(m[2]), name: m[3], cmd: m[4] })
  }
  const { roots: all, byPid } = claudeRoots(procs)
  const roots = all.filter((p) => !startedByApp(p, byPid))
  const result: RunningMap = {}
  if (roots.length === 0) return result
  const fromEnv = (env: string): string | null => {
    const m = /(?:^|[\s\0])CLAUDE_INSTANCE=([a-z0-9][a-z0-9-]*)/.exec(env)
    if (m) return known.has(m[1]) ? m[1] : null
    // No instance: main, unless CLAUDE_CONFIG_DIR points somewhere else.
    const dir = /(?:^|[\s\0])CLAUDE_CONFIG_DIR=([^\0]*?)(?=\0|\s[A-Z_]+=|$)/.exec(env)?.[1]
    return !dir || dir.replace(/\/+$/, '') === mainConfigDir ? MAIN_NAME : null
  }
  if (process.platform === 'linux') {
    for (const p of roots) {
      const env = await readFile(`/proc/${p.pid}/environ`, 'utf8').catch(() => '')
      const n = fromEnv(env)
      if (n) add(result, n, p.pid)
    }
    return result
  }
  // macOS: -E appends the environment to the command (own processes only).
  const envOut = await capture('ps', ['-Eww', '-o', 'pid=,command=', '-p', roots.map((p) => p.pid).join(',')])
  for (const line of envOut.split('\n')) {
    const m = /^\s*(\d+)\s+(.*)$/.exec(line)
    if (!m) continue
    const n = fromEnv(m[2])
    if (n) add(result, n, Number(m[1]))
  }
  return result
}

export function getRunning(knownNames: string[]): Promise<RunningMap> {
  const known = new Set(knownNames)
  return isWindows ? windowsRunning(known) : unixRunning(known)
}
