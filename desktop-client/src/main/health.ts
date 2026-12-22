// What the app reads from `claude-instances doctor --json` and `sync --json`,
// and the fixes it agrees to run.

import { isInstanceOrMain, isValidName } from '../shared/names'
import type { CheckStatus, DoctorCheck, DoctorReport, SyncPlan, SyncState } from '../shared/types'

const STATUSES: CheckStatus[] = ['ok', 'info', 'warn', 'fail']
const SYNC_STATES: SyncState[] = ['different', 'missing', 'extra', 'same']

const optStr = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)

/** The report of `doctor --json`, or null when the text is not one. */
export function parseDoctor(text: string, now = Date.now()): DoctorReport | null {
  let j: { ok?: unknown; checks?: unknown }
  try {
    j = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof j?.ok !== 'boolean' || !Array.isArray(j.checks)) return null
  const checks: DoctorCheck[] = []
  for (const c of j.checks as Record<string, unknown>[]) {
    const status = c?.status as CheckStatus
    if (!STATUSES.includes(status) || typeof c.title !== 'string') continue
    checks.push({
      status,
      // An older claude-instances has no ids.
      id: optStr(c.id) ?? '',
      title: c.title,
      detail: optStr(c.detail),
      fix: optStr(c.fix),
      fixArgs: Array.isArray(c.fixArgs) && c.fixArgs.every((a) => typeof a === 'string') ? (c.fixArgs as string[]) : null
    })
  }
  return { ok: j.ok, checks, checkedAt: now }
}

/**
 * The fix of a doctor check, when it is one the app runs: rewriting an
 * instance, sharing instructions, deleting the folders of removed instances
 * (the UI asks first) or opening an instance to log in. Anything else throws.
 */
export function checkFixArgs(args: unknown): string[] {
  const a = Array.isArray(args) && args.every((x) => typeof x === 'string') ? (args as string[]) : []
  const managed = (n: string | undefined): boolean => n !== undefined && isValidName(n)
  const ok =
    (a.length === 3 && a[0] === 'create' && managed(a[1]) && a[2] === '--force') ||
    (a.length >= 2 && a[0] === 'share' && a.slice(1).every(managed)) ||
    (a.length === 2 && a[0] === 'prune' && a[1] === '--yes') ||
    (a.length === 2 && a[0] === 'run' && isInstanceOrMain(a[1]))
  if (!ok) throw new Error(`Not a fix the app runs: ${a.join(' ')}`)
  return a
}

/** The plan of `sync <from> <to> --json`, or null when the text is not one. */
export function parseSyncPlan(text: string): SyncPlan | null {
  let j: { from?: unknown; to?: unknown; items?: unknown }
  try {
    j = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof j?.from !== 'string' || typeof j.to !== 'string' || !Array.isArray(j.items)) return null
  const items = (j.items as Record<string, unknown>[])
    .filter((i) => typeof i?.path === 'string' && i.path && SYNC_STATES.includes(i.state as SyncState))
    .map((i) => ({ path: i.path as string, state: i.state as SyncState }))
  return { from: j.from, to: j.to, items }
}

/** A path from a sync plan: relative, no `..`, no option. */
export function isSyncItem(v: unknown): v is string {
  return typeof v === 'string' && /^[^-/\\][^\\]*$/.test(v) && !v.split('/').some((p) => p === '..' || p === '.' || p === '') && v.length <= 300
}
