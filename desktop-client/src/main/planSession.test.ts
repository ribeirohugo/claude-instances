import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, type LoginStatus, type PlanUsage, type StartSessionResult } from '../shared/types'
import type { Cli } from './cli'

const mocks = vi.hoisted(() => ({ checkLogin: vi.fn(), forgetUsage: vi.fn() }))
vi.mock('./account', () => mocks)
vi.mock('./paths', () => ({ instanceEnv: () => ({}), claudePath: () => '/bin/claude', stateFile: () => '/nowhere/.claude.json' }))

import { AutoSessions, nextCheck, startPlanSession as startWith } from './planSession'

const external = vi.fn()
const startPlanSession = (c: Cli, name: string, force: boolean, readUsage: () => Promise<PlanUsage>): Promise<StartSessionResult> =>
  startWith(c, name, { force, message: 'good & morning', readUsage })
const cli = { external } as unknown as Cli
const login = (fields: Partial<LoginStatus> = {}): Partial<LoginStatus> => ({ state: 'logged-in', method: 'claude.ai', error: null, ...fields })

function usage(resetsAt: string | null, error: string | null = null): () => Promise<PlanUsage> {
  const limits = error ? [] : [{ kind: 'session', label: 'Current session', percent: 0, resetsAt, severity: null }]
  return () => Promise.resolve({ limits, extraUsage: null, error, rejected: false, checkedAt: 0 })
}
const inAnHour = new Date(Date.now() + 3600_000).toISOString()

beforeEach(() => {
  vi.clearAllMocks()
  mocks.checkLogin.mockResolvedValue(login())
  external.mockResolvedValue({ exitCode: 0, stdout: 'Hi!', stderr: '' })
})

describe('startPlanSession', () => {
  it('sends a small message when no session is running', async () => {
    expect(await startPlanSession(cli, 'work', false, usage(null))).toEqual({ outcome: 'started' })
    expect(external).toHaveBeenCalledTimes(1)
    const args = external.mock.calls[0][2] as string[]
    expect(args.join(' ')).toContain('--model haiku --effort low')
    // Through stdin only: cmd.exe would interpret it as an argument.
    expect(args.join(' ')).not.toContain('morning')
    expect(external.mock.calls[0][5]).toBe('good & morning')
    // Before the check, and again because the message changed the numbers.
    expect(mocks.forgetUsage).toHaveBeenCalledTimes(2)
  })

  it('sends nothing while a session is running, even when forced', async () => {
    for (const force of [false, true]) {
      expect(await startPlanSession(cli, 'work', force, usage(inAnHour))).toEqual({ outcome: 'running', resetsAt: inAnHour })
    }
    expect(external).not.toHaveBeenCalled()
  })

  it('asks first when it cannot tell', async () => {
    const unread = usage(null, 'The access token expired.')
    expect(await startPlanSession(cli, 'work', false, unread)).toEqual({ outcome: 'unknown', reason: 'The access token expired.' })
    expect(external).not.toHaveBeenCalled()
    expect(await startPlanSession(cli, 'work', true, unread)).toEqual({ outcome: 'started' })
  })

  it('lets Claude Code renew an expired access token, then checks again', async () => {
    const expired = { ...(await usage(null, 'The access token expired.')()), expired: true }
    const read = vi.fn().mockResolvedValueOnce(expired).mockImplementationOnce(usage(inAnHour))
    expect(await startPlanSession(cli, 'work', false, read)).toEqual({ outcome: 'running', resetsAt: inAnHour })
    // Showing the usage sends no prompt.
    expect(external).toHaveBeenCalledTimes(1)
    expect((external.mock.calls[0][2] as string[]).slice(0, 2)).toEqual(['-p', '/usage'])
  })

  it('starts one at a time', async () => {
    let running = false
    external.mockImplementation(() => {
      running = true
      return Promise.resolve({ exitCode: 0, stdout: '', stderr: '' })
    })
    const read = (): Promise<PlanUsage> => usage(running ? inAnHour : null)()
    const both = await Promise.all(['a', 'b'].map((n) => startPlanSession(cli, n, false, read)))
    expect(both.map((r) => r.outcome)).toEqual(['started', 'running'])
  })

  it('never sends with an API key or without a login', async () => {
    for (const status of [login({ method: 'api_key' }), login({ method: null }), login({ state: 'logged-out' })]) {
      mocks.checkLogin.mockResolvedValueOnce(status)
      expect(await startPlanSession(cli, 'work', true, usage(null))).toMatchObject({ outcome: 'failed' })
    }
    expect(external).not.toHaveBeenCalled()
  })

  it('reports why Claude Code failed', async () => {
    external.mockResolvedValueOnce({ exitCode: 1, stdout: 'Weekly limit reached\n', stderr: '' })
    expect(await startPlanSession(cli, 'work', false, usage(null))).toEqual({ outcome: 'failed', reason: 'Weekly limit reached' })
  })
})

describe('AutoSessions', () => {
  const setup = (fields: Partial<typeof DEFAULT_SETTINGS>, result: StartSessionResult = { outcome: 'started' }) => {
    const start = vi.fn().mockResolvedValue(result)
    const settings = { ...DEFAULT_SETTINGS, ...fields }
    return { start, settings, auto: new AutoSessions({ settings: () => settings, names: () => ['main', 'work'], start }) }
  }

  it('does nothing by default, or when it cannot read the usage', async () => {
    for (const fields of [{}, { autoStartSession: true, checkUsage: false }]) {
      const { auto, start } = setup(fields)
      await auto.tick()
      expect(start).not.toHaveBeenCalled()
    }
  })

  it('starts each one once, not at every look', async () => {
    const { auto, start } = setup({ autoStartSession: true })
    await auto.tick()
    await auto.tick()
    expect(start.mock.calls).toEqual([['main'], ['work']])
  })

  it('stops as soon as it is turned off', async () => {
    const { auto, start, settings } = setup({ autoStartSession: true })
    start.mockImplementationOnce(() => {
      settings.autoStartSession = false
      return Promise.resolve({ outcome: 'started' })
    })
    await auto.tick()
    expect(start).toHaveBeenCalledTimes(1)
  })

  it('looks again right after a reset, and within the hour', () => {
    const now = Date.parse('2026-06-15T12:00:00Z')
    const at = (resetsAt: string): number => (nextCheck({ outcome: 'running', resetsAt }, now) - now) / 60_000
    expect(at('2026-06-15T12:20:00Z')).toBe(21)
    expect(at('2026-06-15T16:00:00Z')).toBe(60)
    expect(nextCheck({ outcome: 'started' }, now)).toBe(now + 3600_000)
  })
})
