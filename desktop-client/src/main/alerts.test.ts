import { describe, expect, it } from 'vitest'
import type { PlanUsage, UsageLimit } from '../shared/types'
import { Alerts } from './alerts'

const NOW = Date.parse('2026-12-19T10:00:00Z')
const H = 60 * 60 * 1000

function usage(limits: Partial<UsageLimit>[], extra: Partial<PlanUsage> = {}): PlanUsage {
  return {
    limits: limits.map((l) => ({ kind: 'five_hour', label: '5-hour', percent: 0, resetsAt: new Date(NOW + 2 * H).toISOString(), severity: null, ...l })),
    extraUsage: null,
    error: null,
    rejected: false,
    checkedAt: NOW,
    ...extra
  }
}

describe('Alerts', () => {
  it('warns once when a limit reaches 80%, then when it resets', () => {
    const a = new Alerts()
    expect(a.usage('work', usage([{ percent: 79 }]), NOW)).toEqual([])
    const warn = a.usage('work', usage([{ percent: 80.4 }]), NOW)
    expect(warn).toEqual([{ kind: 'usage', name: 'work', limit: '5-hour', percent: 80, resetsAt: new Date(NOW + 2 * H).toISOString() }])
    // Higher, and a reset time the server rounded differently: the same window.
    expect(a.usage('work', usage([{ percent: 95, resetsAt: new Date(NOW + 2 * H + 1000).toISOString() }]), NOW)).toEqual([])

    expect(a.due(NOW + H)).toEqual([])
    expect(a.due(NOW + 2 * H)).toEqual([{ kind: 'reset', name: 'work', limit: '5-hour' }])
    expect(a.due(NOW + 3 * H)).toEqual([])

    // The next window warns again.
    expect(a.usage('work', usage([{ percent: 85, resetsAt: new Date(NOW + 7 * H).toISOString() }]), NOW + 3 * H)).toHaveLength(1)
  })

  it('keeps each limit and instance apart', () => {
    const a = new Alerts()
    const u = usage([{ percent: 90 }, { kind: 'seven_day', label: 'weekly', percent: 85, resetsAt: new Date(NOW + 48 * H).toISOString() }])
    expect(a.usage('work', u, NOW)).toHaveLength(2)
    expect(a.usage('home', u, NOW)).toHaveLength(2)
  })

  it('says nothing about old numbers or a limit that has reset already', () => {
    const a = new Alerts()
    expect(a.usage('work', usage([{ percent: 99 }], { error: 'offline' }), NOW)).toEqual([])
    expect(a.usage('work', usage([{ percent: 99, resetsAt: new Date(NOW - 1).toISOString() }]), NOW)).toEqual([])
    expect(a.usage('work', usage([{ percent: 99, resetsAt: null }]), NOW)).toEqual([])
  })

  it('warns when a login that worked expires or is rejected', () => {
    const a = new Alerts()
    // Already expired when the app started: the app shows it, no notification.
    expect(a.login('a', 'expired')).toEqual([])
    expect(a.login('b', 'logged-in')).toEqual([])
    expect(a.login('b', 'unknown')).toEqual([])
    expect(a.login('b', 'expired')).toEqual([{ kind: 'login', name: 'b', state: 'expired' }])
    expect(a.login('b', 'expired')).toEqual([])

    a.login('c', 'logged-in')
    expect(a.usage('c', usage([], { rejected: true, error: 'rejected' }), NOW)).toEqual([{ kind: 'login', name: 'c', state: 'rejected' }])
    // The local check still finds that login fine: no second notification.
    expect(a.login('c', 'logged-in')).toEqual([])
    expect(a.usage('c', usage([], { rejected: true, error: 'rejected' }), NOW)).toEqual([])
    // Logged in again, then rejected again: that is news.
    a.usage('c', usage([]), NOW)
    a.login('c', 'logged-in')
    expect(a.usage('c', usage([], { rejected: true, error: 'rejected' }), NOW)).toHaveLength(1)
  })

  it('forgets a removed instance', () => {
    const a = new Alerts()
    a.usage('work', usage([{ percent: 90 }]), NOW)
    a.forget('work')
    expect(a.due(NOW + 3 * H)).toEqual([])
  })
})
