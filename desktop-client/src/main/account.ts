// Login status and plan usage of an instance. Neither check sends a prompt to
// a model, so neither uses tokens (starting a session does: planSession.ts).
//
// Login: `claude auth status --json` with CLAUDE_CONFIG_DIR pointing at the
// instance. Claude Code answers from its own files; no network call.
//
// Usage: the endpoint Claude Code's /usage reads (GET /api/oauth/usage), with
// the instance's OAuth access token. It is not a documented API, so any
// failure is reported as "usage unavailable", never as an error of the app.
// The token is only ever sent to api.anthropic.com and is never logged. The app
// never refreshes tokens itself: Claude Code rotates them, and refreshing from
// here could log a running session out.

import { spawn } from 'node:child_process'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { net } from 'electron'
import type { LoginState, LoginStatus, PlanUsage, UsageLimit } from '../shared/types'
import { keepLastUsed } from './lastUsed'
import { configDir, instanceEnv, isMac, isWindows, stateFile } from './paths'

const USAGE_URL = 'https://api.anthropic.com/api/oauth/usage'
/** Server checks closer together than this return the last answer. */
const USAGE_MIN_INTERVAL_MS = 15_000

// ---- running claude ------------------------------------------------------------

interface ClaudeResult {
  /** null when claude could not be started at all. */
  code: number | null
  stdout: string
}

/** On Windows, `claude` may only be reachable through cmd (e.g. an npm .cmd shim). */
let useCmd = false

function spawnClaude(viaCmd: boolean, args: string[], env: NodeJS.ProcessEnv): Promise<ClaudeResult> {
  const [program, argv] = viaCmd ? ['cmd.exe', ['/d', '/c', 'claude', ...args]] : ['claude', args]
  return new Promise((resolve) => {
    let out = ''
    let done = false
    const finish = (code: number | null): void => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve({ code, stdout: out })
    }
    const child = spawn(program, argv, { env, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    const timer = setTimeout(() => child.kill(), 20_000)
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (c: string) => (out += c))
    child.on('error', () => finish(null))
    child.on('close', (code) => finish(code ?? -1))
  })
}

async function runClaude(args: string[], env: NodeJS.ProcessEnv): Promise<ClaudeResult> {
  if (!useCmd) {
    const r = await spawnClaude(false, args, env)
    if (r.code !== null || !isWindows) return r
  }
  const r = await spawnClaude(true, args, env)
  if (r.code !== null && /^\s*\{/.test(r.stdout)) useCmd = true
  return r
}

// ---- login -----------------------------------------------------------------------

function str(v: unknown): string | null {
  return typeof v === 'string' && v ? v : null
}

function loginStatus(state: LoginState, fields: Partial<LoginStatus> = {}): LoginStatus {
  return {
    state,
    method: null,
    email: null,
    org: null,
    plan: null,
    expiresAt: null,
    error: null,
    checkedAt: Date.now(),
    ...fields
  }
}

/** Login state of one instance, from `claude auth status`. */
export async function checkLogin(name: string): Promise<LoginStatus> {
  // Never started: it cannot be logged in, and running claude here would
  // create the file and make the instance look used.
  if (!(await stat(stateFile(name)).catch(() => null))) return loginStatus('logged-out')

  const r = await keepLastUsed(name, () => runClaude(['auth', 'status', '--json'], instanceEnv(name)))

  if (r.code === null) return loginStatus('unknown', { error: 'Claude Code (claude) was not found on PATH' })
  let j: Record<string, unknown>
  try {
    const text = r.stdout.slice(r.stdout.indexOf('{'), r.stdout.lastIndexOf('}') + 1)
    j = JSON.parse(text) as Record<string, unknown>
  } catch {
    return loginStatus('unknown', { error: 'Could not read the output of claude auth status' })
  }
  const expiresAt = str(j.loginExpiresAt)
  const expired = expiresAt !== null && Date.parse(expiresAt) < Date.now()
  const state: LoginState = expired ? 'expired' : j.loggedIn === true ? 'logged-in' : 'logged-out'
  return loginStatus(state, {
    method: str(j.authMethod) === 'none' ? null : str(j.authMethod),
    email: str(j.email),
    org: str(j.orgName),
    plan: str(j.subscriptionType) ?? str(j.planTier),
    expiresAt
  })
}

// ---- usage -----------------------------------------------------------------------

interface Token {
  accessToken: string
  expiresAt: number | null
}

async function readToken(dir: string): Promise<Token | null> {
  try {
    const j = JSON.parse(await readFile(join(dir, '.credentials.json'), 'utf8')) as Record<string, unknown>
    const oauth = j.claudeAiOauth as Record<string, unknown> | undefined
    const accessToken = oauth && typeof oauth.accessToken === 'string' ? oauth.accessToken : ''
    if (!accessToken) return null
    return { accessToken, expiresAt: typeof oauth?.expiresAt === 'number' ? oauth.expiresAt : null }
  } catch {
    return null
  }
}

const LABELS: Record<string, string> = {
  session: 'Current session',
  five_hour: 'Current session',
  weekly_all: 'Weekly · all models',
  seven_day: 'Weekly · all models',
  weekly_opus: 'Weekly · Opus',
  seven_day_opus: 'Weekly · Opus',
  weekly_sonnet: 'Weekly · Sonnet',
  seven_day_sonnet: 'Weekly · Sonnet'
}

function labelFor(kind: string): string {
  if (LABELS[kind]) return LABELS[kind]
  const words = kind.replace(/^weekly_/, '').replace(/_/g, ' ')
  return kind.startsWith('weekly_') ? `Weekly · ${words}` : words.charAt(0).toUpperCase() + words.slice(1)
}

function num(v: unknown): number | null {
  return typeof v === 'number' && isFinite(v) ? v : null
}

/** Reads the endpoint's answer; tolerant of fields coming and going. */
function parseUsage(j: Record<string, unknown>): Pick<PlanUsage, 'limits' | 'extraUsage'> {
  const limits: UsageLimit[] = []
  if (Array.isArray(j.limits)) {
    for (const item of j.limits as Record<string, unknown>[]) {
      const kind = str(item?.kind)
      const percent = num(item?.percent_precise) ?? num(item?.percent)
      if (!kind || percent === null) continue
      limits.push({ kind, label: labelFor(kind), percent, resetsAt: str(item.resets_at), severity: str(item.severity) })
    }
  }
  if (limits.length === 0) {
    // Older shape: one object per window.
    for (const key of ['five_hour', 'seven_day', 'seven_day_opus', 'seven_day_sonnet']) {
      const w = j[key] as Record<string, unknown> | null | undefined
      const percent = num(w?.utilization_precise) ?? num(w?.utilization)
      if (!w || percent === null) continue
      limits.push({ kind: key, label: labelFor(key), percent, resetsAt: str(w.resets_at), severity: null })
    }
  }
  const extra = j.extra_usage as Record<string, unknown> | null | undefined
  return {
    limits,
    extraUsage: extra && typeof extra.is_enabled === 'boolean' ? { enabled: extra.is_enabled, percent: num(extra.utilization) } : null
  }
}

function usageResult(fields: Partial<PlanUsage>): PlanUsage {
  return { limits: [], extraUsage: null, error: null, rejected: false, checkedAt: Date.now(), ...fields }
}

async function request(token: string): Promise<{ status: number; body: unknown }> {
  const res = await net.fetch(USAGE_URL, {
    headers: {
      Authorization: `Bearer ${token}`,
      'anthropic-beta': 'oauth-2025-04-20',
      Accept: 'application/json',
      'User-Agent': 'claude-instances-desktop'
    },
    signal: AbortSignal.timeout(15_000)
  })
  const body = res.ok ? await res.json().catch(() => null) : null
  return { status: res.status, body }
}

async function fetchUsage(name: string): Promise<PlanUsage> {
  if (isMac) {
    return usageResult({ error: 'Not available on macOS yet: Claude Code keeps the login in the Keychain there.' })
  }
  const dir = configDir(name)
  let token = await readToken(dir)
  if (!token) return usageResult({ error: 'No Claude subscription login in this instance.' })
  if (token.expiresAt !== null && token.expiresAt < Date.now() + 60_000) {
    return usageResult({ expired: true, error: 'The access token expired. Claude Code renews it the next time this instance runs.' })
  }
  try {
    let r = await request(token.accessToken)
    if (r.status === 401) {
      // A running session may have just renewed the token: retry once with the new one.
      const again = await readToken(dir)
      if (again && again.accessToken !== token.accessToken) {
        token = again
        r = await request(token.accessToken)
      }
    }
    if (r.status === 401) return usageResult({ rejected: true, error: 'The server rejected this login. Log in again.' })
    if (r.status === 403) return usageResult({ error: 'This login is not allowed to read plan usage.' })
    if (r.status === 429) return usageResult({ error: 'Too many requests. Try again in a minute.' })
    if (r.status < 200 || r.status >= 300 || !r.body || typeof r.body !== 'object') {
      return usageResult({ error: `Usage is unavailable right now (HTTP ${r.status}).` })
    }
    return usageResult(parseUsage(r.body as Record<string, unknown>))
  } catch (err) {
    const e = err as Error
    return usageResult({ error: e.name === 'TimeoutError' ? 'The usage request timed out.' : `Could not reach Anthropic: ${e.message}` })
  }
}

/** The answer while plan usage checks are turned off in Settings. */
export function usageOff(): PlanUsage {
  return usageResult({ error: 'Plan usage checks are turned off in Settings.' })
}

const usageCache = new Map<string, PlanUsage>()
const usageInFlight = new Map<string, Promise<PlanUsage>>()

/** Makes the next check ask the server, for when the last answer is known to be old. */
export function forgetUsage(name: string): void {
  usageCache.delete(name)
}

/** Plan usage of one instance. Answers from a short cache when asked again quickly. */
export function checkUsage(name: string): Promise<PlanUsage> {
  const cached = usageCache.get(name)
  if (cached && Date.now() - cached.checkedAt < USAGE_MIN_INTERVAL_MS) return Promise.resolve(cached)
  const pending = usageInFlight.get(name)
  if (pending) return pending
  const p = fetchUsage(name)
    .then((u) => {
      usageCache.set(name, u)
      return u
    })
    .finally(() => usageInFlight.delete(name))
  usageInFlight.set(name, p)
  return p
}
