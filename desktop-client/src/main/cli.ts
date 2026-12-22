// Wraps the claude-instances command line tool (the Go program in ../core).
// Every change the app makes to instances goes through it, so the app and the
// CLI never disagree.
//
// The app ships its own copy of the program (see electron-builder.yml). It
// uses the installed claude-instances when that is the same version or newer,
// and its own copy otherwise, and it can install or update the command with
// its copy ('claude-instances self install').

import { spawn } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import type {
  CliInstallAction,
  CliRun,
  CliSource,
  DoctorReport,
  Instance,
  InstalledCli,
  SessionEntry,
  SessionEntryKind,
  SessionInfo,
  SessionQuery,
  SessionTranscript,
  SyncPlan
} from '../shared/types'
import { isInstanceOrMain, isSessionId, isValidName, MAIN_NAME } from '../shared/names'
import { parseDoctor, parseSyncPlan } from './health'
import { binDir, childEnv, configDir, home, isWindows } from './paths'

/** File name of the program on this system. */
export const CLI_BINARY = isWindows ? 'claude-instances.exe' : 'claude-instances'

export interface CliLocation {
  source: CliSource
  /** The program, as shown to the user. */
  path: string
  /** Builds the program and arguments that run the CLI with the given args. */
  command(args: string[]): { program: string; args: string[] }
}

/** Output of `claude-instances self status --json`. */
export interface SelfStatus {
  version: string
  installed: InstalledCli | null
  self: boolean
  outdated: boolean
  binDir: string
  binDirOnPath: boolean
}

/** What the app found: the CLI it uses, and what its bundled copy says is installed. */
export interface CliState {
  location: CliLocation | null
  /** The program bundled with the app, when there is one. */
  bundled: string | null
  /** The bundled program's report on the installed command. */
  status: SelfStatus | null
  /** What installing with the bundled program would do. */
  installAction: CliInstallAction
  /** Version of the CLI in use, when known without running it. */
  version: string | null
}

const TIMEOUT_MS = 5 * 60 * 1000
const STATUS_TIMEOUT_MS = 20 * 1000

function isFile(p: string): boolean {
  try {
    return statSync(p).isFile()
  } catch {
    return false
  }
}

function isExecutable(p: string): boolean {
  if (!isFile(p)) return false
  if (isWindows) return true
  try {
    accessSync(p, constants.X_OK)
    return true
  } catch {
    return false
  }
}

export function locationFor(source: CliSource, path: string): CliLocation {
  // A custom path may point at a .cmd wrapper; Windows only runs those through cmd.exe.
  if (isWindows && /\.(cmd|bat)$/i.test(path)) {
    return { source, path, command: (args) => ({ program: 'cmd.exe', args: ['/d', '/c', path, ...args] }) }
  }
  return { source, path, command: (args) => ({ program: path, args }) }
}

/** The installed program in the launchers folder or on PATH, or null. */
export function findInstalled(): string | null {
  const candidates = [join(binDir, CLI_BINARY)]
  for (const dir of (childEnv().PATH ?? childEnv().Path ?? '').split(delimiter)) {
    if (dir) candidates.push(join(dir, CLI_BINARY))
  }
  return candidates.find(isExecutable) ?? null
}

/** Reads `self status --json`; null when the output is not that. */
export function parseSelfStatus(text: string): SelfStatus | null {
  try {
    const j = JSON.parse(text) as Partial<SelfStatus>
    if (typeof j?.version !== 'string' || typeof j.outdated !== 'boolean') return null
    const inst = j.installed
    return {
      version: j.version,
      installed:
        inst && typeof inst.path === 'string'
          ? { path: inst.path, version: typeof inst.version === 'string' ? inst.version : null, kind: inst.kind === 'script' ? 'script' : 'binary' }
          : null,
      self: j.self === true,
      outdated: j.outdated,
      binDir: typeof j.binDir === 'string' ? j.binDir : binDir,
      binDirOnPath: j.binDirOnPath !== false
    }
  } catch {
    return null
  }
}

/**
 * Picks the CLI to use. A custom path always wins. Otherwise the installed
 * command, unless the bundled program says it is missing or older (an older
 * one may not know what this app relies on); both work on the same files, so
 * using the newer one is safe.
 */
export function chooseCli(options: {
  customPath: string
  bundled: string | null
  status: SelfStatus | null
  installed: string | null
}): Omit<CliState, 'bundled'> {
  const { customPath, bundled, status, installed } = options
  const installAction: CliInstallAction =
    bundled && status ? (status.installed === null ? 'install' : status.outdated ? 'update' : null) : null
  if (customPath) {
    return { location: isFile(customPath) ? locationFor('custom', customPath) : null, status, installAction, version: null }
  }
  if (status?.installed && !status.outdated) {
    return { location: locationFor('installed', status.installed.path), status, installAction, version: status.installed.version }
  }
  if (bundled) {
    return { location: locationFor('bundled', bundled), status, installAction, version: status?.version ?? null }
  }
  return { location: installed ? locationFor('installed', installed) : null, status, installAction, version: null }
}

/** Runs a program and returns its output, or null when it fails. */
function capture(program: string, args: string[], timeoutMs: number): Promise<string | null> {
  return new Promise((resolve) => {
    let out = ''
    const child = spawn(program, args, { cwd: home, env: childEnv(), stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    const timer = setTimeout(() => child.kill(), timeoutMs)
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (c: string) => (out += c))
    child.on('error', () => {
      clearTimeout(timer)
      resolve(null)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve(code === 0 ? out : null)
    })
  })
}

/** First line of a failed run's error output, without the "claude-instances: " prefix. */
export function errorMessage(run: CliRun): string {
  const text = (run.stderr.trim() || run.stdout.trim()).split(/\r?\n/)[0] ?? ''
  return text.replace(/^claude-instances:\s*/, '') || `claude-instances exited with code ${run.exitCode}`
}

/** Parses the CLI's last-use time (RFC 3339). */
function parseLastUsed(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null
  const d = new Date(value)
  return isNaN(d.getTime()) ? null : d.toISOString()
}

function toStringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string' && v.length > 0)
  if (typeof value === 'string' && value) return [value]
  return []
}

export class Cli {
  private state: Promise<CliState> | undefined
  private nextId = 1
  private queue: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly options: {
      /** Folder with the program bundled with the app. */
      bundledDir: string
      customPath: () => string
      onRun: (run: CliRun) => void
    }
  ) {}

  /** What the app found; refresh looks again (after an install, or a settings change). */
  info(refresh = false): Promise<CliState> {
    if (refresh || this.state === undefined) this.state = this.detect()
    return this.state
  }

  async locate(refresh = false): Promise<CliLocation | null> {
    return (await this.info(refresh)).location
  }

  private async detect(): Promise<CliState> {
    const b = join(this.options.bundledDir, CLI_BINARY)
    const bundled = isFile(b) ? b : null
    const status = bundled ? parseSelfStatus((await capture(bundled, ['self', 'status', '--json'], STATUS_TIMEOUT_MS)) ?? '') : null
    const installed = bundled && status ? null : findInstalled()
    return { bundled, ...chooseCli({ customPath: this.options.customPath(), bundled, status, installed }) }
  }

  /** Runs the CLI once. Never throws: failures come back with a non-zero exit code. */
  run(args: string[], quiet = false): Promise<CliRun> {
    return this.exec(args, quiet, (loc) => loc.command(args))
  }

  private async exec(
    args: string[],
    quiet: boolean,
    build: (loc: CliLocation) => { program: string; args: string[] },
    display?: string
  ): Promise<CliRun> {
    const run = this.newRun(args, quiet, display)
    const loc = await this.locate()
    if (!loc) {
      run.stderr = 'claude-instances: the claude-instances command was not found. Install it, or set its path in Settings.'
      return this.finish(run, 127)
    }
    const { program, args: argv } = build(loc)
    return this.spawnRun(run, program, argv, childEnv(), TIMEOUT_MS)
  }

  /**
   * Installs or updates the claude-instances command with the program bundled
   * with the app. The bundled program does nothing when the same or a newer
   * version is installed already.
   */
  install(): Promise<CliRun> {
    const result = this.queue.then(async () => {
      const { bundled } = await this.info()
      if (!bundled) {
        return this.note(['self', 'install'], '', 'claude-instances: this build of the app has no bundled claude-instances to install\n', 1)
      }
      const run = this.newRun(['self', 'install'], false)
      const done = await this.spawnRun(run, bundled, ['self', 'install'], childEnv(), TIMEOUT_MS)
      await this.info(true)
      return done
    })
    this.queue = result.catch(() => undefined)
    return result
  }

  /**
   * Runs another program (Claude Code itself) and records it in the terminal
   * panel like a CLI run, shown as `display`. `input` goes to its stdin.
   */
  external(display: string, program: string, argv: string[], env: NodeJS.ProcessEnv, timeoutMs: number, input?: string): Promise<CliRun> {
    return this.spawnRun(this.newRun([], false, display), program, argv, env, timeoutMs, input)
  }

  private newRun(args: string[], quiet: boolean, display?: string): CliRun {
    return { id: this.nextId++, args, display, quiet, startedAt: Date.now(), finishedAt: null, exitCode: null, stdout: '', stderr: '' }
  }

  private finish(run: CliRun, code: number): CliRun {
    run.exitCode = code
    run.finishedAt = Date.now()
    this.options.onRun({ ...run })
    return { ...run }
  }

  private spawnRun(
    run: CliRun,
    program: string,
    argv: string[],
    env: NodeJS.ProcessEnv,
    timeoutMs: number,
    input?: string
  ): Promise<CliRun> {
    this.options.onRun({ ...run })
    return new Promise((resolve) => {
      let settled = false
      const done = (code: number | null): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(this.finish(run, code ?? -1))
      }
      const child = spawn(program, argv, {
        cwd: home,
        env,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true
      })
      // A program that ends without reading it is reported by its exit code.
      child.stdin.on('error', () => undefined)
      child.stdin.end(input)
      const timer = setTimeout(() => {
        run.stderr += `\n${program}: timed out`
        child.kill()
      }, timeoutMs)
      child.stdout.setEncoding('utf8')
      child.stderr.setEncoding('utf8')
      child.stdout.on('data', (chunk: string) => (run.stdout += chunk))
      child.stderr.on('data', (chunk: string) => (run.stderr += chunk))
      child.on('error', (err) => {
        run.stderr += `could not start ${program}: ${err.message}`
        done(-1)
      })
      child.on('close', (code) => done(code))
    })
  }

  /** Records a run the app handled itself (e.g. `run` typed in the terminal panel). */
  note(args: string[], stdout: string, stderr = '', exitCode = 0, display?: string): CliRun {
    const now = Date.now()
    const run: CliRun = { id: this.nextId++, args, display, quiet: false, startedAt: now, finishedAt: now, exitCode, stdout, stderr }
    this.options.onRun({ ...run })
    return run
  }

  /** Runs a command that changes instances. These run one at a time. */
  mutate(args: string[]): Promise<CliRun> {
    const result = this.queue.then(() => this.run(args))
    this.queue = result.catch(() => undefined)
    return result
  }

  async version(): Promise<string | null> {
    const known = (await this.info()).version
    if (known) return known
    const r = await this.run(['version'], true)
    const m = /claude-instances\s+(\S+)/.exec(r.stdout)
    return r.exitCode === 0 && m ? m[1] : null
  }

  /**
   * The main Claude Code first, then all instances, including config folders
   * left behind by `rm` (marked `removed`), in one run of the CLI.
   */
  async list(): Promise<Instance[]> {
    const r = await this.run(['ls', '-a', '--size', '--json'], true)
    if (r.exitCode !== 0) throw new Error(errorMessage(r))
    let parsed: unknown
    try {
      parsed = JSON.parse(r.stdout)
    } catch {
      throw new Error('could not read the output of claude-instances ls --json')
    }
    if (!Array.isArray(parsed)) throw new Error('could not read the output of claude-instances ls --json')
    return parsed.map((j) => toInstance(j as Record<string, unknown>)).filter((i): i is Instance => i !== null)
  }

  /** Sessions of one instance, or of every instance (removed ones included), newest first. */
  async sessions(query: SessionQuery): Promise<SessionInfo[]> {
    const args = ['sessions', 'ls', '--json']
    if (query.instance) args.push(query.instance)
    else args.push('--all')
    if (query.search) args.push('--search', query.search)
    const r = await this.run(args, true)
    if (r.exitCode !== 0) throw new Error(errorMessage(r))
    return parseSessions(r.stdout)
  }

  async transcript(name: string, id: string): Promise<SessionTranscript> {
    const r = await this.run(['sessions', 'show', name, id, '--json'], true)
    if (r.exitCode !== 0) throw new Error(errorMessage(r))
    const t = parseTranscript(r.stdout)
    if (!t) throw new Error('could not read the output of claude-instances sessions show --json')
    return t
  }

  /** `doctor --json`. It exits with 1 when it finds a problem, and still reports. */
  async doctor(): Promise<DoctorReport> {
    const r = await this.run(['doctor', '--json'], true)
    const report = parseDoctor(r.stdout)
    if (!report) throw new Error(r.exitCode === 0 ? 'could not read the output of claude-instances doctor --json' : errorMessage(r))
    return report
  }

  /** What sync can copy from one instance (or main) into another. */
  async syncPlan(from: string, to: string): Promise<SyncPlan> {
    const r = await this.run(['sync', from, to, '--json'], true)
    if (r.exitCode !== 0) throw new Error(errorMessage(r))
    const plan = parseSyncPlan(r.stdout)
    if (!plan) throw new Error('could not read the output of claude-instances sync --json')
    return plan
  }

  async inspect(name: string): Promise<Instance | null> {
    const r = await this.run(['inspect', name, '--json'], true)
    if (r.exitCode !== 0) return null
    try {
      return toInstance(JSON.parse(r.stdout))
    } catch {
      return null
    }
  }
}

function toInstance(j: Record<string, unknown>): Instance | null {
  const name = typeof j?.name === 'string' ? j.name : ''
  // Only trust 'main' when the CLI says it is the main Claude Code.
  const main = name === MAIN_NAME && j.main === true
  if (!main && !isValidName(name)) return null
  const command = main ? 'claude' : typeof j.command === 'string' && j.command ? j.command : null
  return {
    name,
    command,
    // Computed here rather than read from the output, which may not survive
    // the console code page for non-ASCII user names.
    config: configDir(name),
    launchers: toStringArray(j.launchers),
    account: typeof j.account === 'string' && j.account ? j.account : null,
    org: typeof j.org === 'string' && j.org ? j.org : null,
    lastUsed: parseLastUsed(j.lastUsed),
    sizeBytes: typeof j.sizeBytes === 'number' ? j.sizeBytes : Number(j.sizeBytes) || 0,
    removed: command === null,
    main,
    shares: !main && typeof j.shares === 'boolean' ? j.shares : null
  }
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const optStr = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)

/** One session from `sessions --json`; null when it is not one. */
export function toSession(j: Record<string, unknown>): SessionInfo | null {
  const id = str(j?.id)
  const instance = str(j?.instance)
  if (!isSessionId(id) || !isInstanceOrMain(instance)) return null
  const s: SessionInfo = {
    instance,
    id,
    title: str(j.title),
    firstPrompt: str(j.firstPrompt),
    lastPrompt: str(j.lastPrompt),
    cwd: str(j.cwd),
    gitBranch: optStr(j.gitBranch),
    started: parseLastUsed(j.started),
    updated: parseLastUsed(j.updated) ?? new Date(0).toISOString(),
    sizeBytes: typeof j.sizeBytes === 'number' ? j.sizeBytes : 0,
    file: str(j.file),
    live: j.live === true
  }
  if (typeof j.matches === 'number') s.matches = j.matches
  if (typeof j.snippet === 'string') s.snippet = j.snippet
  return s
}

export function parseSessions(text: string): SessionInfo[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('could not read the output of claude-instances sessions --json')
  }
  if (!Array.isArray(parsed)) throw new Error('could not read the output of claude-instances sessions --json')
  return parsed.map((j) => toSession(j as Record<string, unknown>)).filter((s): s is SessionInfo => s !== null)
}

const ENTRY_KINDS: SessionEntryKind[] = ['prompt', 'reply', 'thinking', 'tool-call', 'tool-result', 'command', 'command-output', 'notice', 'summary']

export function parseTranscript(text: string): SessionTranscript | null {
  let j: { session?: unknown; entries?: unknown }
  try {
    j = JSON.parse(text)
  } catch {
    return null
  }
  const session = toSession(j?.session as Record<string, unknown>)
  if (!session || !Array.isArray(j.entries)) return null
  const entries: SessionEntry[] = []
  for (const raw of j.entries as Record<string, unknown>[]) {
    const kind = raw?.kind as SessionEntryKind
    if (!ENTRY_KINDS.includes(kind)) continue
    const e: SessionEntry = { kind, time: parseLastUsed(raw.time), text: str(raw.text) }
    if (typeof raw.tool === 'string') e.tool = raw.tool
    if (raw.isError === true) e.isError = true
    if (raw.truncated === true) e.truncated = true
    entries.push(e)
  }
  return { session, entries }
}

/** Tokenizes a line typed in the terminal panel, honouring single and double quotes. */
export function splitArgs(line: string): string[] {
  const out: string[] = []
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(line)) !== null) out.push(m[1] ?? m[2] ?? m[3])
  return out
}

/** Version of Claude Code itself, or null when `claude` is not on PATH. */
export function claudeVersion(): Promise<string | null> {
  const attempt = (program: string, args: string[]): Promise<string | null> =>
    new Promise((resolve) => {
      let out = ''
      const child = spawn(program, args, { env: childEnv(), stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
      const timer = setTimeout(() => child.kill(), 20000)
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (c: string) => (out += c))
      child.on('error', () => {
        clearTimeout(timer)
        resolve(null)
      })
      child.on('close', (code) => {
        clearTimeout(timer)
        const m = /\d+\.\d+\.\d+\S*/.exec(out)
        resolve(code === 0 && m ? m[0] : null)
      })
    })
  return attempt('claude', ['--version']).then((v) =>
    v !== null || !isWindows ? v : attempt('cmd.exe', ['/d', '/c', 'claude', '--version'])
  )
}

