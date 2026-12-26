import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ScheduleWhen } from '../shared/schedule'
import type { PlanUsage, ScheduleRun } from '../shared/types'
import { ProjectsStore } from './projects'
import { Schedules, scheduleTime } from './schedules'

const HOUR = 3600_000
const NOW = Date.now()
let root: string
let projects: ProjectsStore
let id: string
let names: string[]
let online: boolean
const open = vi.fn()
const onAlert = vi.fn()
const onChange = vi.fn()

beforeEach(() => {
  vi.resetAllMocks()
  root = mkdtempSync(join(tmpdir(), 'ai-instances-schedules-'))
  projects = new ProjectsStore(join(root, 'projects.json'))
  projects.change({ kind: 'add', paths: [root] })
  id = projects.get()[0].id
  names = ['work']
  online = true
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const make = (): Schedules => new Schedules({ projects, names: () => names, online: () => online, open, onAlert, onChange })
const add = (at: number, when: ScheduleWhen = 'time', instance = 'work'): void =>
  projects.schedule(id, { text: 'go', instance, model: '', effort: '', args: '', when }, at)
const runs = (): (ScheduleRun | null)[] => projects.get()[0].schedules.map((s) => s.run)

describe('Schedules', () => {
  it('starts what is due, once, also after a restart', async () => {
    add(NOW - 1000)
    add(NOW + HOUR)
    await make().tick(NOW)
    await make().tick(NOW)
    expect(open).toHaveBeenCalledTimes(1)
    expect(runs()).toMatchObject([{ outcome: 'started' }, null])
    expect(onAlert).toHaveBeenCalledWith(expect.objectContaining({ kind: 'schedule', outcome: 'started' }))
  })

  it('is marked before the terminal opens', async () => {
    add(NOW - 1000)
    open.mockImplementation(() => {
      expect(runs()).toMatchObject([{ outcome: 'started' }])
      return Promise.resolve()
    })
    await make().tick(NOW)
    expect(runs()).toMatchObject([{ outcome: 'started' }])
  })

  it('misses a set time after an hour, but not the next session or week', async () => {
    add(NOW - 2 * HOUR)
    add(NOW - 2 * HOUR, 'session')
    add(NOW - 2 * HOUR, 'week')
    await make().tick(NOW)
    expect(runs().map((r) => r?.outcome)).toEqual(['missed', 'started', 'started'])
    expect(open).toHaveBeenCalledTimes(2)
  })

  it('waits for the network and the list of instances', async () => {
    add(NOW - 1000)
    online = false
    await make().tick(NOW)
    online = true
    names = []
    await make().tick(NOW)
    expect(runs()).toEqual([null])
  })

  it('keeps why one failed, goes on with the others, and can start it again', async () => {
    add(NOW - 1000, 'time', 'gone')
    add(NOW - 1000)
    const schedules = make()
    await schedules.tick(NOW)
    expect(runs()).toMatchObject([{ outcome: 'failed', error: 'Instance not found: claude-gone' }, { outcome: 'started' }])
    const [failed, started] = projects.get()[0].schedules
    names.push('gone')
    onAlert.mockClear()
    await schedules.run(id, failed.id)
    expect(runs()).toMatchObject([{ outcome: 'started' }, { outcome: 'started' }])
    // The user is looking.
    expect(onAlert).not.toHaveBeenCalled()
    await expect(schedules.run(id, started.id)).rejects.toThrow('started already')
  })
})

describe('scheduleTime', () => {
  const usage = (resetsAt: string | null, error: string | null = null) => (): Promise<PlanUsage> =>
    Promise.resolve({
      limits: error ? [] : [{ kind: 'session', label: '', percent: 5, resetsAt, severity: null }],
      extraUsage: null,
      error,
      rejected: false,
      checkedAt: NOW
    })

  it('takes only a time in the next year', async () => {
    expect(await scheduleTime('time', NOW + HOUR, usage(null), NOW)).toBe(NOW + HOUR)
    for (const at of [NOW - 1, NaN, undefined, 'x', NOW + 400 * 24 * HOUR]) await expect(scheduleTime('time', at, usage(null), NOW)).rejects.toThrow('Pick a time')
  })

  it('reads when the next session starts, or says why it cannot', async () => {
    const reset = new Date(NOW + HOUR).toISOString()
    expect(await scheduleTime('session', undefined, usage(reset))).toBe(NOW + HOUR + 60_000)
    await expect(scheduleTime('session', undefined, usage(null, 'offline'))).rejects.toThrow('It is not known when that starts: offline')
    await expect(scheduleTime('week', undefined, usage(reset))).rejects.toThrow('did not say')
  })
})
