import { describe, expect, it } from 'vitest'
import { nextStart } from './schedule'
import type { PlanUsage } from './types'

const NOW = Date.parse('2026-01-05T12:00:00Z')
const usage = (kind: string, resetsAt: string | null, percent = 10, error: string | null = null): PlanUsage => ({
  limits: [{ kind, label: '', percent, resetsAt, severity: null }],
  extraUsage: null,
  error,
  rejected: false,
  checkedAt: NOW
})

describe('nextStart', () => {
  const later = '2026-01-05T14:00:00Z'
  const afterIt = Date.parse(later) + 60_000

  it('is a minute after the reset, in both shapes of the answer', () => {
    for (const kind of ['session', 'five_hour']) expect(nextStart(usage(kind, later), 'session', NOW)).toBe(afterIt)
    for (const kind of ['weekly_all', 'seven_day']) expect(nextStart(usage(kind, later), 'week', NOW)).toBe(afterIt)
  })

  it('is now when none is running', () => {
    expect(nextStart(usage('session', null, 0), 'session', NOW)).toBe(NOW)
    expect(nextStart(usage('session', '2026-01-05T11:00:00Z'), 'session', NOW)).toBe(NOW)
  })

  it('does not guess', () => {
    expect(nextStart(usage('session', later), 'week', NOW)).toBeNull()
    expect(nextStart(usage('session', null, 10), 'session', NOW)).toBeNull()
    expect(nextStart(usage('session', null, 0, 'offline'), 'session', NOW)).toBeNull()
  })
})
