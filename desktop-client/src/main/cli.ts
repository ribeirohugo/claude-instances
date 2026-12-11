// Wraps the claude-instances command line tool. Every change the app makes to
// instances goes through it, so the app and the CLI never disagree.

import { spawn } from 'node:child_process'
import { accessSync, constants, readFileSync, statSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import type { CliRun, CliSource, Instance } from '../shared/types'
import { isValidName, MAIN_NAME } from '../shared/names'
import { binDir, childEnv, configDir, home, isWindows } from './paths'
import { powershellArgs, psQuote } from './powershell'

export interface CliLocation {
  source: CliSource
  /** The script or executable, as shown to the user. */
  path: string
  /** Set when the CLI is the PowerShell script, so several calls can share one process. */
  psScript?: string
  /** Set when an installed CLI was skipped for being older than the bundled one. */
  outdated?: { path: string; version: string | null }
  /** Builds the program and arguments that run the CLI with the given args. */
  command(args: string[]): { program: string; args: string[] }
}

const TIMEOUT_MS = 5 * 60 * 1000

function isFile(p: string): boolean {
  try {
    return statSync(p).isFile()
  } catch {
    return false
  }
}

function isExecutable(p: string): boolean {
  if (!isFile(p)) return false
  try {
    accessSync(p, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function locationFor(source: CliSource, path: string): CliLocation {
  const lower = path.toLowerCase()
  if (lower.endsWith('.ps1')) {
    return {
      source,
      path,
      psScript: path,
      command: (args) => ({
        program: 'powershell.exe',
        args: powershellArgs(
          `try { & ${psQuote(path)} ${args.map(psQuote).join(' ')} }\n` +
            "catch { [Console]::Error.WriteLine('claude-instances: ' + $_.Exception.Message); exit 1 }\n" +
            'exit $LASTEXITCODE'
        )
      })
    }
  }
  if (lower.endsWith('.cmd') || lower.endsWith('.bat')) {
    return { source, path, command: (args) => ({ program: 'cmd.exe', args: ['/d', '/c', path, ...args] }) }
  }
  if (lower.endsWith('.sh')) {
    return { source, path, command: (args) => ({ program: 'sh', args: [path, ...args] }) }
  }
  return { source, path, command: (args) => ({ program: path, args }) }
}

/** The version written in a CLI script (`$Version = '1.3.0'` or `VERSION=1.3.0`), or null. */
export function scriptVersion(path: string): string | null {
  if (/\.(cmd|bat|exe)$/i.test(path)) return null
  try {
    const m = /^\$?Version\s*=\s*['"]?([\w.-]+)['"]?\s*$/im.exec(readFileSync(path, 'utf8'))
    return m ? m[1] : null
  } catch {
    return null
  }
}

/** Compares dotted versions: negative when a is older than b. Unknown counts as oldest. */
function compareVersions(a: string | null, b: string | null): number {
  if (a === b) return 0
  if (a === null) return -1
  if (b === null) return 1
  const pa = a.split(/[.-]/).map((x) => parseInt(x, 10) || 0)
  const pb = b.split(/[.-]/).map((x) => parseInt(x, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

/**
 * Finds the CLI: a path set in settings, else the installed one or the copy
 * shipped with the app, whichever is newer. An older installed CLI would not
 * know what this app relies on (e.g. the `main` instance); both work on the
 * same files, so using the newer one is safe.
 */
export function locateCli(customPath: string, bundledDir: string): CliLocation | null {
  if (customPath) {
    return isFile(customPath) ? locationFor('custom', customPath) : null
  }
  let installed: string | null = null
  let bundled: string | null = null
  if (isWindows) {
    const p = join(home, '.local', 'share', 'claude-instances', 'claude-instances.ps1')
    if (isFile(p)) installed = p
    const b = join(bundledDir, 'claude-instances.ps1')
    if (isFile(b)) bundled = b
  } else {
    const candidates = [join(binDir, 'claude-instances')]
    for (const dir of (childEnv().PATH ?? '').split(delimiter)) {
      if (dir) candidates.push(join(dir, 'claude-instances'))
    }
    installed = candidates.find(isExecutable) ?? null
    const b = join(bundledDir, 'claude-instances.sh')
    if (isFile(b)) bundled = b
  }
  if (installed && bundled && compareVersions(scriptVersion(installed), scriptVersion(bundled)) < 0) {
    return { ...locationFor('bundled', bundled), outdated: { path: installed, version: scriptVersion(installed) } }
  }
  if (installed) return locationFor('installed', installed)
  if (bundled) return locationFor('bundled', bundled)
  return null
}

/** First line of a failed run's error output, without the "claude-instances: " prefix. */
export function errorMessage(run: CliRun): string {
  const text = (run.stderr.trim() || run.stdout.trim()).split(/\r?\n/)[0] ?? ''
  return text.replace(/^claude-instances:\s*/, '') || `claude-instances exited with code ${run.exitCode}`
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = []
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++
      results[i] = await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

/** Parses the CLI's last-use time: ISO from PowerShell, "YYYY-MM-DD HH:MM" from sh. */
function parseLastUsed(value: unknown): string | null {
  if (typeof value !== 'string' || !value || value === 'never' || value === '?') return null
  const d = new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(value) ? value.replace(' ', 'T') : value)
  return isNaN(d.getTime()) ? null : d.toISOString()
}

function toStringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string' && v.length > 0)
  if (typeof value === 'string' && value) return [value]
  return []
}

export class Cli {
  private location: CliLocation | null | undefined
  private nextId = 1
  private queue: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly options: {
      bundledDir: string
      customPath: () => string
      onRun: (run: CliRun) => void
    }
  ) {}

  locate(refresh = false): CliLocation | null {
    if (refresh || this.location === undefined) {
      this.location = locateCli(this.options.customPath(), this.options.bundledDir)
    }
    return this.location
  }

  /** Runs the CLI once. Never throws: failures come back with a non-zero exit code. */
  run(args: string[], quiet = false): Promise<CliRun> {
    return this.exec(args, quiet, (loc) => loc.command(args))
  }

  private exec(
    args: string[],
    quiet: boolean,
    build: (loc: CliLocation) => { program: string; args: string[] },
    display?: string
  ): Promise<CliRun> {
    const run = this.newRun(args, quiet, display)
    const loc = this.locate()
    if (!loc) {
      run.stderr = 'claude-instances: the claude-instances command was not found. Install it, or set its path in Settings.'
      return Promise.resolve(this.finish(run, 127))
    }
    const { program, args: argv } = build(loc)
    return this.spawnRun(run, program, argv, childEnv(), TIMEOUT_MS)
  }

  /**
   * Runs another program (Claude Code itself) and records it in the terminal
   * panel like a CLI run, shown as `display`.
   */
  external(display: string, program: string, argv: string[], env: NodeJS.ProcessEnv, timeoutMs: number): Promise<CliRun> {
    return this.spawnRun(this.newRun([], false, display), program, argv, env, timeoutMs)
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

  private spawnRun(run: CliRun, program: string, argv: string[], env: NodeJS.ProcessEnv, timeoutMs: number): Promise<CliRun> {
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
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true
      })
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
    // Read from the script itself when possible: no process to start.
    const loc = this.locate()
    const v = loc ? scriptVersion(loc.path) : null
    if (v) return v
    const r = await this.run(['version'], true)
    const m = /claude-instances\s+(\S+)/.exec(r.stdout)
    return r.exitCode === 0 && m ? m[1] : null
  }

  /**
   * The main Claude Code first, then all instances, including config folders
   * left behind by `rm` (marked `removed`). Main is left out when the CLI is
   * too old to know it.
   */
  async list(): Promise<Instance[]> {
    if (this.locate()?.psScript) return this.listInOneProcess()
    const r = await this.run(['ls', '-a', '-q'], true)
    if (r.exitCode !== 0) throw new Error(errorMessage(r))
    const names = [...new Set(r.stdout.split(/\r?\n/).map((s) => s.trim()).filter(isValidName))]
    const all = await mapLimit([MAIN_NAME, ...names], 4, (n) => this.inspect(n))
    return all.filter((i): i is Instance => i !== null)
  }

  /**
   * Windows: starting PowerShell takes a second or two, so `ls` and every
   * `inspect` run in one PowerShell process that calls the script repeatedly.
   */
  private async listInOneProcess(): Promise<Instance[]> {
    const script = [
      'try {',
      // 'main' first: the original claude, not part of 'ls -q'.
      "  $names = @('main') + @(& $s 'ls' '-a' '-q')",
      // An older CLI does not know 'main': skip what fails instead of failing the whole list.
      "  $items = foreach ($n in $names) { try { $j = (& $s 'inspect' $n '--json' 2>$null | Out-String).Trim(); if ($j.StartsWith('{')) { $j } } catch { } }",
      "  '[' + (@($items) -join ',') + ']'",
      "} catch { [Console]::Error.WriteLine('claude-instances: ' + $_.Exception.Message); exit 1 }"
    ].join('\n')
    const r = await this.exec(
      ['ls', '-a', '-q'],
      true,
      (loc) => ({ program: 'powershell.exe', args: powershellArgs(`$s = ${psQuote(loc.psScript!)}\n${script}`) }),
      'claude-instances ls -a -q, then inspect --json for each'
    )
    if (r.exitCode !== 0) throw new Error(errorMessage(r))
    let parsed: unknown
    try {
      parsed = JSON.parse(r.stdout)
    } catch {
      throw new Error('could not read the output of claude-instances inspect')
    }
    const list = Array.isArray(parsed) ? parsed : [parsed]
    return list.map((j) => toInstance(j as Record<string, unknown>)).filter((i): i is Instance => i !== null)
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
    main
  }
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

