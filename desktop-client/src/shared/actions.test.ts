import { describe, expect, it } from 'vitest'
import { ACTION_GROUPS, ACTION_IDS, ACTIONS, actionAvailable, actionCommand, getAction } from './actions'

describe('action list', () => {
  it('has one entry per id, in a known group', () => {
    expect(ACTIONS.map((a) => a.id).sort()).toEqual([...ACTION_IDS].sort())
    for (const a of ACTIONS) expect(ACTION_GROUPS).toContain(a.group)
  })

  it('only uses plain words as arguments', () => {
    // Background actions may go through cmd.exe on Windows: nothing it could interpret.
    for (const a of ACTIONS) {
      expect(a.args.length).toBeGreaterThan(0)
      for (const arg of a.args) expect(arg).toMatch(/^-{0,2}[a-z][a-z-]*$/)
    }
  })

  it('asks before anything that removes a login or settings', () => {
    expect(getAction('logout')?.confirm).toBeTruthy()
    expect(getAction('auto-mode-reset')?.confirm).toBeTruthy()
    // A confirmation prompt of claude itself could never be answered in the background.
    expect(getAction('auto-mode-reset')?.args).toContain('--yes')
  })

  it('opens interactive commands in a terminal', () => {
    expect(getAction('login')?.terminal).toBe(true)
    expect(getAction('setup-token')?.terminal).toBe(true)
    expect(getAction('logout')?.terminal).toBeFalsy()
  })
})

describe('getAction', () => {
  it('returns undefined for anything not in the list', () => {
    expect(getAction('logout')?.args).toEqual(['auth', 'logout'])
    expect(getAction('rm -rf')).toBeUndefined()
    expect(getAction(undefined)).toBeUndefined()
    expect(getAction({ id: 'logout' })).toBeUndefined()
  })
})

describe('actionAvailable', () => {
  const logout = getAction('logout')!
  it('offers log out only to an instance with a login', () => {
    expect(actionAvailable(logout, 'logged-in')).toBe(true)
    expect(actionAvailable(logout, 'expired')).toBe(true)
    expect(actionAvailable(logout, 'logged-out')).toBe(false)
  })

  it('offers everything while the login is not known yet', () => {
    expect(actionAvailable(logout, undefined)).toBe(true)
    expect(actionAvailable(getAction('doctor')!, 'logged-out')).toBe(true)
  })
})

describe('actionCommand', () => {
  it('joins the command and the arguments', () => {
    expect(actionCommand('claude-work', getAction('logout')!)).toBe('claude-work auth logout')
    expect(actionCommand('claude', getAction('doctor')!)).toBe('claude doctor')
  })
})
