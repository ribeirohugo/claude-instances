// Starts the 5-hour session of a Claude plan by sending a tiny message, and
// only when none is running: when the user asks, or on its own when that is
// turned on in Settings. This is the one thing in the app that sends a prompt.

import { commandFor } from '../shared/names'
import {
  CHECK_USAGE_ARGS,
  planSessionState,
  sessionLimit,
  sessionMessage,
  START_SESSION_ARGS,
  startSessionCommand
} from '../shared/planSession'
import type { AppSettings, CliRun, PlanUsage, StartSessionResult } from '../shared/types'
import { checkLogin, forgetUsage } from './account'
import { claudeInvocation } from './actions'
import type { Cli } from './cli'
import { keepLastUsed } from './lastUsed'
import { claudePath, instanceEnv } from './paths'

const CLAUDE_TIMEOUT_MS = 2 * 60 * 1000

export interface StartSessionOptions {
  /** Send also when it is not known whether a session is running; never when one is known to be. */
  force: boolean
  message: string
  /** Plan usage, as far as the app's settings allow reading it. */
  readUsage: (name: string) => Promise<PlanUsage>
}

let queue: Promise<unknown> = Promise.resolve()

/** One at a time: of two instances with the same account, the second finds the session of the first. */
export function startPlanSession(cli: Cli, name: string, options: StartSessionOptions): Promise<StartSessionResult> {
  const result = queue.then(() => startNow(cli, name, options))
  queue = result.catch(() => undefined)
  return result
}

async function runClaude(cli: Cli, name: string, display: string, args: readonly string[], input?: string): Promise<CliRun | null> {
  const how = claudeInvocation(claudePath(), args)
  if (!how) return null
  return keepLastUsed(name, () => cli.external(display, how.program, how.args, instanceEnv(name), CLAUDE_TIMEOUT_MS, input))
}

/** The plan usage as the server has it now, not the cached answer: a session may have started seconds ago. */
export async function freshUsage(cli: Cli, name: string, readUsage: (name: string) => Promise<PlanUsage>): Promise<PlanUsage> {
  forgetUsage(name)
  const usage = await readUsage(name)
  if (!usage.expired) return usage
  // Claude Code renews its own access token when it needs it. Showing the
  // usage does, and sends no prompt.
  await runClaude(cli, name, [commandFor(name), ...CHECK_USAGE_ARGS].join(' '), CHECK_USAGE_ARGS)
  forgetUsage(name)
  return readUsage(name)
}

async function startNow(cli: Cli, name: string, { force, message, readUsage }: StartSessionOptions): Promise<StartSessionResult> {
  // An API key or another token would pay for the message, or start the
  // session of another account.
  const login = await checkLogin(name)
  if (login.state !== 'logged-in') {
    return { outcome: 'failed', reason: login.error ?? 'This instance is not logged in.', retry: login.state === 'unknown' }
  }
  if (login.method !== 'claude.ai') {
    return {
      outcome: 'failed',
      reason: `Claude Code uses another login here (${login.method ?? 'unknown'}), not the Claude subscription, so nothing was sent. An API key or token variable may be set.`
    }
  }

  const usage = await freshUsage(cli, name, readUsage)
  const state = planSessionState(usage)
  if (state === 'running') return { outcome: 'running', resetsAt: sessionLimit(usage)?.resetsAt ?? null }
  if (usage.rejected) return { outcome: 'failed', reason: usage.error ?? 'The server rejected this login.' }
  if (state === 'unknown' && !force) {
    return { outcome: 'unknown', reason: usage.error ?? 'The server did not say whether a session is running.' }
  }

  // The message goes in through stdin: on Windows the arguments may pass
  // through cmd.exe, which would interpret it.
  const sent = await runClaude(cli, name, startSessionCommand(name, message), START_SESSION_ARGS, sessionMessage(message))
  if (!sent) return { outcome: 'failed', reason: 'Claude Code (claude) was not found on PATH' }
  // The numbers read before the message are wrong now.
  forgetUsage(name)
  if (sent.exitCode === 0) return { outcome: 'started' }
  const text = (sent.stderr.trim() || sent.stdout.trim()).split(/\r?\n/)[0]
  return { outcome: 'failed', reason: text || `Claude Code exited with code ${sent.exitCode}` }
}

// ---- starting on its own ---------------------------------------------------------

const MINUTE = 60 * 1000
const TICK_MS = MINUTE
/** Longest time between checks: the instance may get another account, whose session is another one. */
const MAX_WAIT_MS = 60 * MINUTE
const RETRY_MS = 10 * MINUTE

/** Whether the check itself failed, before anything was sent. */
function notChecked(result: StartSessionResult): boolean {
  return result.outcome === 'unknown' || (result.outcome === 'failed' && result.retry === true)
}

/**
 * When to look at an instance again. Never soon after a message, so a wrong
 * answer of the server cannot cause many. `failures` is how many checks in a
 * row failed before this one: the first are repeated soon, as the reason is
 * often gone in a moment (the computer just woke up).
 */
export function nextCheck(result: StartSessionResult, now: number, failures = 0): number {
  if (notChecked(result)) return now + Math.min(MINUTE * 2 ** failures, RETRY_MS)
  switch (result.outcome) {
    case 'running': {
      const reset = result.resetsAt ? Date.parse(result.resetsAt) + MINUTE : NaN
      return Number.isNaN(reset) ? now + RETRY_MS : Math.min(Math.max(reset, now + MINUTE), now + MAX_WAIT_MS)
    }
    default:
      return now + MAX_WAIT_MS
  }
}

/** Starts the sessions of all instances as soon as they can be, while the app is open and the setting is on. */
export class AutoSessions {
  private readonly due = new Map<string, number>()
  /** Failed checks in a row. */
  private readonly failures = new Map<string, number>()
  private timer: NodeJS.Timeout | undefined
  private busy = false

  constructor(
    private readonly options: {
      settings: () => AppSettings
      /** The instances that can be started, main included. */
      names: () => string[]
      start: (name: string) => Promise<StartSessionResult>
      /** While offline every check would fail, so none is made. */
      online: () => boolean
      /** A session is running now: just started, or found. The numbers shown may be older. */
      onSession: (name: string, started: boolean) => void
    }
  ) {}

  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => void this.tick(), TICK_MS)
  }

  /** Forgets when to check, so a change of the settings takes effect now. */
  reset(): void {
    this.due.clear()
    this.failures.clear()
    void this.tick()
  }

  private enabled(): boolean {
    const s = this.options.settings()
    // Without the usage it cannot know whether a session is running.
    return s.autoStartSession && s.checkUsage
  }

  async tick(): Promise<void> {
    if (this.busy) return
    this.busy = true
    try {
      for (const name of this.options.names()) {
        // Looked at each time: it may be turned off meanwhile.
        if (!this.enabled() || !this.options.online()) return
        if ((this.due.get(name) ?? 0) > Date.now()) continue
        const result = await this.options
          .start(name)
          .catch((err: Error): StartSessionResult => ({ outcome: 'failed', reason: err.message }))
        const failures = this.failures.get(name) ?? 0
        this.due.set(name, nextCheck(result, Date.now(), failures))
        this.failures.set(name, notChecked(result) ? failures + 1 : 0)
        if (result.outcome === 'started' || result.outcome === 'running') this.options.onSession(name, result.outcome === 'started')
      }
    } finally {
      this.busy = false
    }
  }
}
