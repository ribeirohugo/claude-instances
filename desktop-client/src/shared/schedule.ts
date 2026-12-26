// Prompts the user schedules in a project: when each one starts. Used by the
// main process and the UI.

import { sessionLimit } from './planSession'
import type { PlanUsage, UsageLimit } from './types'

/** At a set time, or when the next 5-hour session or the next week of the plan's limits starts. */
export const SCHEDULE_WHEN = ['time', 'session', 'week'] as const
export type ScheduleWhen = (typeof SCHEDULE_WHEN)[number]

const MINUTE = 60 * 1000
/** Later than this, a prompt for a set time is not started any more: the user may not expect it now. */
export const LATE_MS = 60 * MINUTE

/** The limit of the week for all models, under the name of either shape of the server's answer. */
function weekLimit(usage: PlanUsage): UsageLimit | undefined {
  return usage.limits.find((l) => l.kind === 'weekly_all' || l.kind === 'seven_day')
}

/**
 * When the next session or week can start: a minute after the current one
 * resets, or now when none is running. Null when the usage does not tell.
 */
export function nextStart(usage: PlanUsage, when: 'session' | 'week', now = Date.now()): number | null {
  const limit = when === 'session' ? sessionLimit(usage) : weekLimit(usage)
  if (!limit) return null
  const reset = limit.resetsAt === null ? NaN : Date.parse(limit.resetsAt)
  // Also true of old numbers: it runs until its reset time.
  if (reset > now) return reset + MINUTE
  if (usage.error !== null || (Number.isNaN(reset) && limit.percent > 0)) return null
  return now
}
