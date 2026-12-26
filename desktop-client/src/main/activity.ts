// What the open sessions of Claude Code are doing: working, or waiting for the
// user. It asks `claude agents --json` with the instance's config, which lists
// the sessions of that config folder only. That sends no prompt, uses no
// network and changes no file, but it starts a program (about half a second),
// so instances without open sessions are asked less often.

import { stat } from 'node:fs/promises'
import type { ActivityMap, AppAlert, LiveSession, SessionState } from '../shared/types'
import { instanceEnv, stateFile } from './paths'
import { runClaude } from './runClaude'

const SECOND = 1000
/** How often it sees which instances are due. Finer than the times below, so none waits for a second turn. */
const TICK_MS = 5 * SECOND
/** Instances with open sessions. */
const OPEN_MS = 10 * SECOND
/** With the window hidden, for the notifications only. */
const HIDDEN_MS = 20 * SECOND
/** Instances where nothing was open. */
const QUIET_MS = 60 * SECOND
/** Instances whose Claude Code keeps failing to answer, such as an old version. */
const FAILING_MS = 10 * 60 * SECOND
const MAX_FAILURES = 3

// ---- asking Claude Code -----------------------------------------------------------

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)

function stateOf(s: Record<string, unknown>): SessionState {
  // `status` is about its process; `state`, of background sessions only, about its task.
  if (s.status === 'waiting' || s.state === 'blocked') return 'waiting'
  if (s.status === 'busy' || (s.status === undefined && s.state === 'working')) return 'working'
  return 'idle'
}

/** Reads the output of `claude agents --json`; null when it is not that. */
export function parseOpenSessions(stdout: string): LiveSession[] | null {
  let list: unknown
  try {
    list = JSON.parse(stdout)
  } catch {
    return null
  }
  if (!Array.isArray(list)) return null
  const out: LiveSession[] = []
  for (const s of list as (Record<string, unknown> | null)[]) {
    if (typeof s !== 'object' || s === null) continue
    const alive = typeof s.pid === 'number'
    const key = str(s.sessionId) ?? str(s.id) ?? (alive ? String(s.pid) : null)
    // Without a process, only a task that is not over is of interest.
    if (!key || (!alive && s.state !== 'working' && s.state !== 'blocked')) continue
    const state = stateOf(s)
    out.push({
      key,
      id: str(s.sessionId),
      title: str(s.name),
      cwd: str(s.cwd) ?? '',
      background: s.kind === 'background',
      alive,
      state,
      waitingFor: state === 'waiting' ? str(s.waitingFor) : null
    })
  }
  return out
}

/** The open sessions of an instance; null when it could not tell. */
export async function listOpenSessions(name: string): Promise<LiveSession[] | null> {
  // Never started: running claude here would create its files and make it look used.
  const used = await stat(stateFile(name)).then(
    () => true,
    () => false
  )
  if (!used) return []
  const r = await runClaude(['agents', '--json'], instanceEnv(name), (out) => /^\s*\[/.test(out))
  return r.code === 0 ? parseOpenSessions(r.stdout) : null
}

// ---- watching ---------------------------------------------------------------------

export interface ActivityOptions {
  /** The instances that can be started, main included, as last listed. */
  names: () => string[]
  list: (name: string) => Promise<LiveSession[] | null>
  /** The window is on screen. */
  visible: () => boolean
  notifications: () => boolean
  onChange: (activity: ActivityMap) => void
  onAlert: (alert: AppAlert) => void
}

interface Known {
  sessions: LiveSession[]
  at: number
  failures: number
  /** Sessions seen waiting, by key, and whether the user was told. */
  waiting: Map<string, boolean>
}

/** A dialog the user opened, such as /config, is not news to them. */
const needsUser = (s: LiveSession): boolean => s.state === 'waiting' && s.waitingFor !== 'dialog open'

export class Activity {
  private readonly known = new Map<string, Known>()
  private timer: NodeJS.Timeout | undefined
  private busy = false
  private sent = '{}'

  constructor(private readonly o: ActivityOptions) {}

  start(): void {
    this.timer ??= setInterval(() => void this.tick(), TICK_MS)
  }

  stop(): void {
    clearInterval(this.timer)
    this.timer = undefined
  }

  get(): ActivityMap {
    return Object.fromEntries([...this.known].filter(([, k]) => k.sessions.length > 0).map(([n, k]) => [n, k.sessions]))
  }

  /** Forgets instances that are gone. */
  keep(names: string[]): void {
    for (const n of this.known.keys()) if (!names.includes(n)) this.known.delete(n)
    this.publish()
  }

  /** These instances are running: looks now at those without a session so far. */
  async started(names: string[]): Promise<void> {
    for (const n of names) {
      const k = this.known.get(n)
      if (k && k.failures === 0 && k.sessions.length === 0) k.at = 0
    }
    await this.tick()
  }

  async tick(now = Date.now()): Promise<void> {
    if (this.busy || (!this.o.visible() && !this.o.notifications())) return
    this.busy = true
    try {
      // One at a time: each starts a program.
      for (const name of this.o.names()) {
        if (!this.due(name, now)) continue
        const sessions = await this.o.list(name).catch(() => null)
        // It may have been removed meanwhile.
        if (this.o.names().includes(name)) this.observe(name, sessions, now)
      }
    } finally {
      this.busy = false
    }
  }

  private due(name: string, now: number): boolean {
    const k = this.known.get(name)
    if (!k) return true
    const open = k.sessions.some((s) => s.alive) || [...k.waiting.values()].includes(false)
    const every = k.failures >= MAX_FAILURES ? FAILING_MS : !open ? QUIET_MS : this.o.visible() ? OPEN_MS : HIDDEN_MS
    // Timers are not exact: a tick a little early still counts.
    return now - k.at >= every - SECOND
  }

  private observe(name: string, sessions: LiveSession[] | null, now: number): void {
    const before = this.known.get(name)
    if (!sessions) {
      this.known.set(name, { sessions: [], at: now, failures: (before?.failures ?? 0) + 1, waiting: before?.waiting ?? new Map() })
      return this.publish()
    }
    const waiting = new Map<string, boolean>()
    for (const s of sessions.filter(needsUser)) {
      const told = before?.waiting.get(s.key)
      // Waiting already when the app first looked: the app shows it, no notification.
      // Otherwise the second look tells, so that a question answered at once does not notify.
      if (told === false && this.o.notifications()) this.o.onAlert({ kind: 'session', name, title: s.title, waitingFor: s.waitingFor })
      waiting.set(s.key, !before || told !== undefined)
    }
    this.known.set(name, { sessions, at: now, failures: 0, waiting })
    this.publish()
  }

  private publish(): void {
    const map = this.get()
    const text = JSON.stringify(map)
    if (text === this.sent) return
    this.sent = text
    this.o.onChange(map)
  }
}
