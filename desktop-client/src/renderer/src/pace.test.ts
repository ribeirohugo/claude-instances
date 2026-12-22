import { afterEach, describe, expect, it } from 'vitest'
import type { PlanUsage } from '../../shared/types'
import { setLanguage } from './i18n'
import { paceText, paceWarning, runsOutAt } from './pace'

/** Local times of June 2026: the 15th is a Monday. */
const at = (day: number, hour: number): number => new Date(2026, 5, day, hour).getTime()

afterEach(() => setLanguage('en'))

const now = Date.parse('2026-06-15T12:00:00Z')

describe('runsOutAt', () => {
  const HOUR = 60 * 60 * 1000
  const DAY = 24 * HOUR
  /** A weekly limit whose week began this long ago. */
  const weekly = (percent: number, elapsed: number, kind = 'weekly_all') => ({
    label: 'Weekly',
    severity: null,
    kind,
    percent,
    resetsAt: new Date(now - elapsed + 7 * DAY).toISOString()
  })

  it('goes on at the pace of the week so far', () => {
    // Half in 2 days: the other half takes 2 more.
    expect(runsOutAt(weekly(50, 2 * DAY), now, now)).toBe(now + 2 * DAY)
    expect(runsOutAt(weekly(50, 2 * DAY, 'seven_day_opus'), now, now)).toBe(now + 2 * DAY)
  })

  it('says nothing when the limit lasts until it resets', () => {
    expect(runsOutAt(weekly(50, 4 * DAY), now, now)).toBeNull()
    expect(runsOutAt(weekly(50, 3.5 * DAY), now, now)).toBeNull()
  })

  it('says nothing too early, or once the limit is reached', () => {
    expect(runsOutAt(weekly(9.9, 12 * HOUR), now, now)).toBeNull()
    expect(runsOutAt(weekly(10, 12 * HOUR), now, now)).toBe(now + 108 * HOUR)
    expect(runsOutAt(weekly(60, 12 * HOUR - 1), now, now)).toBeNull()
    expect(runsOutAt(weekly(100, 2 * DAY), now, now)).toBeNull()
  })

  it('is only for weekly limits that have a reset time to come', () => {
    expect(runsOutAt(weekly(50, 2 * DAY, 'session'), now, now)).toBeNull()
    expect(runsOutAt({ ...weekly(50, 2 * DAY), resetsAt: null }, now, now)).toBeNull()
    expect(runsOutAt(weekly(50, 7 * DAY), now - DAY, now)).toBeNull()
  })

  it('counts from when the numbers were read, and drops a time already past', () => {
    const l = weekly(50, 2 * DAY)
    expect(runsOutAt(l, now, now + DAY)).toBe(now + 2 * DAY)
    expect(runsOutAt(l, now, now + 2 * DAY)).toBeNull()
  })
})

describe('paceText', () => {
  it('says it as the Claude app does', () => {
    expect(paceText(at(22, 23), at(25, 9), at(19, 12))).toBe('Heads up. At this pace you’ll run out Monday night, before Thursday’s reset.')
    expect(paceText(at(15, 18), at(16, 9), at(15, 12))).toBe('Heads up. At this pace you’ll run out this evening, before tomorrow’s reset.')
    expect(paceText(at(15, 15), at(15, 20), at(15, 12))).toBe('Heads up. At this pace you’ll run out this afternoon, before today’s reset.')
  })

  it('gives the date of a reset a week ahead', () => {
    setLanguage('de')
    expect(paceText(at(16, 9), at(22, 1), at(15, 13))).toBe('Hinweis: Bei diesem Tempo erreichst du dein Limit morgen früh, bevor es am 22. Juni zurückgesetzt wird.')
  })

  const when = (runsOut: number, now = at(15, 12)): string => /run out (.+), before/.exec(paceText(runsOut, at(20, 12), now))![1]

  it('names the part of the day', () => {
    expect([5, 11, 12, 16, 17, 21, 22].map((h) => when(at(17, h)))).toEqual([
      'Wednesday morning',
      'Wednesday morning',
      'Wednesday afternoon',
      'Wednesday afternoon',
      'Wednesday evening',
      'Wednesday evening',
      'Wednesday night'
    ])
    expect(when(at(16, 6))).toBe('tomorrow morning')
  })

  it('counts the hours before 5 as the night of the day before', () => {
    expect(when(at(16, 4))).toBe('tonight')
    expect(when(at(17, 4))).toBe('tomorrow night')
    expect(when(at(18, 0))).toBe('Wednesday night')
    expect(when(at(15, 4), at(15, 2))).toBe('tonight')
  })

  it('has the words of the Claude app in its languages', () => {
    setLanguage('pt-BR')
    expect(paceText(at(22, 23), at(25, 9), at(19, 12))).toBe(
      'Atenção. Nesse ritmo, você vai esgotar seu limite na noite de segunda-feira, antes da redefinição de quinta-feira.'
    )
  })
})

describe('paceWarning', () => {
  const limit = { kind: 'weekly_all', label: 'Weekly · all models', percent: 50, resetsAt: new Date(at(20, 12)).toISOString(), severity: null }
  const usage = { checkedAt: at(15, 12) } as PlanUsage

  it('is there only when the limit runs out before it resets', () => {
    expect(paceWarning(limit, usage, at(15, 12))).toBe('Heads up. At this pace you’ll run out Wednesday afternoon, before Saturday’s reset.')
    expect(paceWarning({ ...limit, percent: 20 }, usage, at(15, 12))).toBeNull()
  })
})
