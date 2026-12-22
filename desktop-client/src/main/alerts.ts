// When to notify: plan usage that reaches 80%, a limit that reset after
// that, and a login that stops working. Each only once. No I/O here, to test it.

import type { AppAlert, LoginState, PlanUsage } from '../shared/types'

export const WARN_PERCENT = 80
/** A reset time this close to the one warned about is the same limit window (the server rounds it). */
const SAME_WINDOW_MS = 30 * 60 * 1000

interface Warned {
  name: string
  limit: string
  resetsAt: number
}

export class Alerts {
  /** Limits warned about, by `<name>|<kind>`, until they reset. */
  private readonly warned = new Map<string, Warned>()
  private readonly logins = new Map<string, LoginState>()
  /** Logins the server refused, which still look fine to the local check. */
  private readonly rejected = new Set<string>()

  /** New numbers of an instance's plan. */
  usage(name: string, u: PlanUsage, now = Date.now()): AppAlert[] {
    if (u.rejected) {
      const alerts = this.login(name, 'rejected')
      this.rejected.add(name)
      return alerts
    }
    if (u.error !== null) return []
    this.rejected.delete(name)
    const out: AppAlert[] = []
    for (const l of u.limits) {
      const resetsAt = l.resetsAt ? Date.parse(l.resetsAt) : NaN
      if (l.percent < WARN_PERCENT || Number.isNaN(resetsAt) || resetsAt <= now) continue
      const key = `${name}|${l.kind}`
      const before = this.warned.get(key)
      if (before && Math.abs(before.resetsAt - resetsAt) < SAME_WINDOW_MS) continue
      this.warned.set(key, { name, limit: l.label, resetsAt })
      out.push({ kind: 'usage', name, limit: l.label, percent: Math.round(l.percent), resetsAt: l.resetsAt })
    }
    return out
  }

  /** The limits warned about that have reset by now. */
  due(now = Date.now()): AppAlert[] {
    const out: AppAlert[] = []
    for (const [key, w] of this.warned) {
      if (w.resetsAt > now) continue
      this.warned.delete(key)
      out.push({ kind: 'reset', name: w.name, limit: w.limit })
    }
    return out
  }

  /** The login state of an instance. Only a login that worked and then stops is news. */
  login(name: string, state: LoginState): AppAlert[] {
    if (state === 'unknown' || (state === 'logged-in' && this.rejected.has(name))) return []
    const before = this.logins.get(name)
    this.logins.set(name, state)
    return before === 'logged-in' && (state === 'expired' || state === 'rejected') ? [{ kind: 'login', name, state }] : []
  }

  /** Forgets an instance that was removed or renamed. */
  forget(name: string): void {
    this.logins.delete(name)
    this.rejected.delete(name)
    for (const key of this.warned.keys()) if (key.startsWith(name + '|')) this.warned.delete(key)
  }
}
