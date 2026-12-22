import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, type AppAlert, type AppSettings, type LoginState, type LoginStatus, type PlanUsage } from '../shared/types'
import { Monitor } from './monitor'

const MINUTE = 60 * 1000

const login = (state: LoginState, checkedAt = Date.now()): LoginStatus => ({
  state,
  method: null,
  email: null,
  org: null,
  plan: null,
  expiresAt: null,
  error: null,
  checkedAt
})

const usage = (percent: number, extra: Partial<PlanUsage> = {}): PlanUsage => ({
  limits: [{ kind: 'session', label: 'Current session', percent, resetsAt: new Date(Date.now() + 120 * MINUTE).toISOString(), severity: null }],
  extraUsage: null,
  error: null,
  rejected: false,
  checkedAt: Date.now(),
  ...extra
})

function setup(settings: Partial<AppSettings> = {}, online = true) {
  const s = { ...DEFAULT_SETTINGS, ...settings }
  const alerts: AppAlert[] = []
  const checkLogin = vi.fn(async () => login('logged-in'))
  const readUsage = vi.fn(async (name: string) => {
    const u = usage(90)
    monitor.observeUsage(name, u)
    return u
  })
  const monitor: Monitor = new Monitor({
    settings: () => s,
    names: () => ['work', 'demo'],
    refreshNames: async () => undefined,
    checkLogin,
    readUsage,
    online: () => online,
    onAlert: (a) => alerts.push(a),
    onUsage: () => undefined
  })
  return { monitor, alerts, checkLogin, readUsage, s }
}

describe('Monitor', () => {
  it('checks only what is old', async () => {
    const { monitor, alerts, checkLogin, readUsage } = setup()
    await monitor.tick()
    expect(checkLogin.mock.calls).toEqual([['work'], ['demo']])
    expect(readUsage.mock.calls).toEqual([['work'], ['demo']])
    expect(alerts).toMatchObject([
      { kind: 'usage', name: 'work', percent: 90 },
      { kind: 'usage', name: 'demo', percent: 90 }
    ])

    // All of it is recent now.
    await monitor.tick()
    expect(checkLogin).toHaveBeenCalledTimes(2)
    expect(readUsage).toHaveBeenCalledTimes(2)

    await monitor.tick(Date.now() + 6 * MINUTE)
    expect(checkLogin).toHaveBeenCalledTimes(2)
    expect(readUsage).toHaveBeenCalledTimes(4)
  })

  it('does nothing on its own offline, or with notifications and the tray off', async () => {
    for (const { monitor, checkLogin } of [setup({}, false), setup({ notifications: false, closeToTray: false })]) {
      await monitor.tick()
      expect(checkLogin).not.toHaveBeenCalled()
    }
  })

  it('reads no usage when that is off, and sends no alerts when notifications are', async () => {
    const off = setup({ checkUsage: false })
    await off.monitor.tick()
    expect(off.readUsage).not.toHaveBeenCalled()

    const quiet = setup({ notifications: false, closeToTray: true })
    await quiet.monitor.tick()
    expect(quiet.readUsage).toHaveBeenCalled()
    expect(quiet.alerts).toEqual([])
  })

  it('keeps the last numbers after a failed check, until told to forget them', () => {
    const { monitor } = setup()
    monitor.observeUsage('work', usage(40))
    monitor.observeUsage('work', usage(0, { limits: [], error: 'offline' }))
    expect(monitor.usage('work')?.limits[0].percent).toBe(40)
    monitor.clearUsage()
    expect(monitor.usage('work')).toBeUndefined()

    monitor.observeUsage('work', usage(40))
    monitor.keep(['home'])
    expect(monitor.usage('work')).toBeUndefined()
  })
})
