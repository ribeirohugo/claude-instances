import { describe, expect, it } from 'vitest'
import { planSessionState, startSessionCommand } from './planSession'
import type { PlanUsage, UsageLimit } from './types'

const now = Date.parse('2026-06-15T12:00:00Z')
const later = '2026-06-15T14:00:00Z'
const earlier = '2026-06-15T11:00:00Z'
const week: UsageLimit = { kind: 'weekly_all', label: 'Weekly', percent: 20, resetsAt: later, severity: null }

function usage(session: Partial<UsageLimit> | null, error: string | null = null): PlanUsage {
  const limits = session ? [week, { kind: 'session', label: 'Current session', percent: 0, resetsAt: null, severity: null, ...session }] : [week]
  return { limits, extraUsage: null, error, rejected: false, checkedAt: now }
}

describe('planSessionState', () => {
  it('is running until the reset time, also by numbers that could not be updated', () => {
    expect(planSessionState(usage({ resetsAt: later }), now)).toBe('running')
    expect(planSessionState(usage({ kind: 'five_hour', resetsAt: later }), now)).toBe('running')
    expect(planSessionState(usage({ resetsAt: later }, 'offline'), now)).toBe('running')
  })

  it('has not started without a reset time, or after it', () => {
    expect(planSessionState(usage({}), now)).toBe('not-started')
    expect(planSessionState(usage({ percent: 60, resetsAt: earlier }), now)).toBe('not-started')
  })

  it('is unknown when the numbers do not tell', () => {
    expect(planSessionState(usage({ resetsAt: earlier }, 'access token expired'), now)).toBe('unknown')
    expect(planSessionState(usage({ percent: 5 }), now)).toBe('unknown')
    // Only the weekly limit: its reset time says nothing about the session.
    expect(planSessionState(usage(null), now)).toBe('unknown')
  })
})

it('shows a command that can be pasted in a terminal', () => {
  expect(startSessionCommand('work', ' say "hi"\n')).toBe(
    'claude-work -p "say \\"hi\\"" --model haiku --effort low --safe-mode --no-session-persistence --tools ""'
  )
  expect(startSessionCommand('main', 'hi')).toMatch(/^claude -p "hi" /)
})
