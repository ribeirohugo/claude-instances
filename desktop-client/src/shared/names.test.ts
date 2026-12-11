import { describe, expect, it } from 'vitest'
import { commandFor, isInstanceOrMain, isValidName, MAIN_NAME, nameProblem } from './names'

describe('isValidName', () => {
  it.each(['work', 'personal', 'client-a', 'a', '1', 'a-1-b', 'x--y'])('accepts %s', (name) => {
    expect(isValidName(name)).toBe(true)
  })

  it.each([
    '',
    'Work',
    '-work',
    'a b',
    'a_b',
    'a.b',
    '../evil',
    '..\\evil',
    'a/b',
    '$(id)',
    'a;rm',
    'café',
    MAIN_NAME,
    'code',
    'instance',
    'instances'
  ])('rejects %j', (name) => {
    expect(isValidName(name)).toBe(false)
  })
})

describe('isInstanceOrMain', () => {
  it('accepts main and valid names only', () => {
    expect(isInstanceOrMain(MAIN_NAME)).toBe(true)
    expect(isInstanceOrMain('work')).toBe(true)
    expect(isInstanceOrMain('code')).toBe(false)
    expect(isInstanceOrMain('../main')).toBe(false)
  })
})

describe('commandFor', () => {
  it('is plain claude for main and claude-<name> otherwise', () => {
    expect(commandFor(MAIN_NAME)).toBe('claude')
    expect(commandFor('work')).toBe('claude-work')
  })
})

describe('nameProblem', () => {
  it('explains each kind of bad name', () => {
    expect(nameProblem('')).toBe('Enter a name')
    expect(nameProblem('Work')).toMatch(/lowercase letters/)
    expect(nameProblem(MAIN_NAME)).toMatch(/main Claude Code/)
    expect(nameProblem('code')).toMatch(/reserved/)
    expect(nameProblem('work', ['work'])).toMatch(/already exists/)
  })

  it('returns null for a free valid name', () => {
    expect(nameProblem('work', ['personal'])).toBeNull()
  })
})
