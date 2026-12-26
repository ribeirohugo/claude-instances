import { describe, expect, it } from 'vitest'
import type { LiveSession, SessionState } from '../../shared/types'
import { summary, waitingText } from './activity'

const list = (...states: SessionState[]): LiveSession[] =>
  states.map((state, i) => ({ key: String(i), id: null, title: null, cwd: '', background: false, alive: true, state, waitingFor: null }))

describe('summary', () => {
  it('puts what needs the user first', () => {
    expect(summary(list('idle', 'working', 'waiting', 'working'))).toEqual({ state: 'waiting', count: 1 })
    expect(summary(list('idle', 'working', 'working'))).toEqual({ state: 'working', count: 2 })
    expect(summary(list('idle'))).toEqual({ state: 'idle', count: 1 })
    expect(summary([])).toEqual({ state: 'idle', count: 0 })
  })
})

describe('waitingText', () => {
  it('tells a permission from a question', () => {
    expect(waitingText('permission prompt')).toBe('It asks for your permission.')
    expect(waitingText('input needed')).toBe('It is waiting for your answer.')
    expect(waitingText(null)).toBe('It is waiting for your answer.')
  })
})
