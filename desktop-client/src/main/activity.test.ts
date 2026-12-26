import { describe, expect, it, vi } from 'vitest'
import type { ActivityMap, AppAlert, LiveSession } from '../shared/types'
import { Activity, parseOpenSessions } from './activity'

const S = 1000

describe('parseOpenSessions', () => {
  // As Claude Code 2.1.358 prints them.
  const interactive = { pid: 13852, cwd: 'C:\\code\\game', kind: 'interactive', startedAt: 1, sessionId: 'a', name: 'Logo', status: 'busy' }

  it('reads what each session is doing', () => {
    const out = parseOpenSessions(
      JSON.stringify([
        interactive,
        { ...interactive, sessionId: 'b', status: 'waiting', waitingFor: 'permission prompt' },
        { ...interactive, sessionId: 'c', status: 'idle' },
        { cwd: '/x', kind: 'background', id: 'job1', state: 'blocked', sessionId: 'd' },
        { cwd: '/x', kind: 'background', id: 'job2', state: 'working' },
        { cwd: '/x', kind: 'background', id: 'job3', state: 'done', pid: 5, status: 'idle' }
      ])
    )
    expect(out?.map((s) => [s.key, s.state, s.waitingFor, s.background, s.alive])).toEqual([
      ['a', 'working', null, false, true],
      ['b', 'waiting', 'permission prompt', false, true],
      ['c', 'idle', null, false, true],
      ['d', 'waiting', null, true, false],
      ['job2', 'working', null, true, false],
      ['job3', 'idle', null, true, true]
    ])
    expect(out?.[0]).toMatchObject({ id: 'a', title: 'Logo', cwd: 'C:\\code\\game' })
    expect(out?.[4].id).toBeNull()
  })

  it('leaves out background sessions that are over, and what it cannot read', () => {
    expect(parseOpenSessions(JSON.stringify([{ kind: 'background', id: 'x', state: 'done' }, null, 3, { status: 'busy' }]))).toEqual([])
    expect(parseOpenSessions('')).toBeNull()
    expect(parseOpenSessions('{"error":1}')).toBeNull()
    expect(parseOpenSessions("error: unknown option '--json'")).toBeNull()
  })
})

const session = (state: LiveSession['state'], extra: Partial<LiveSession> = {}): LiveSession => ({
  key: 'a',
  id: 'a',
  title: 'Logo',
  cwd: '/x',
  background: false,
  alive: true,
  state,
  waitingFor: state === 'waiting' ? 'permission prompt' : null,
  ...extra
})

function setup() {
  const o = { answer: [] as LiveSession[] | null, visible: true, notifications: true, names: ['work'] }
  const alerts: AppAlert[] = []
  const changes: ActivityMap[] = []
  const list = vi.fn(async (_name: string) => o.answer)
  const activity = new Activity({
    names: () => o.names,
    list,
    visible: () => o.visible,
    notifications: () => o.notifications,
    onChange: (a) => changes.push(a),
    onAlert: (a) => alerts.push(a)
  })
  let now = 1_000_000
  /** Lets time pass, then looks. */
  const look = async (answer: LiveSession[] | null, seconds = 60): Promise<void> => {
    o.answer = answer
    now += seconds * S
    await activity.tick(now)
  }
  return { o, activity, alerts, changes, list, look }
}

describe('Activity', () => {
  it('asks instances with nothing open less often', async () => {
    const { list, look } = setup()
    await look([])
    expect(list.mock.calls).toEqual([['work']])
    await look([], 30)
    expect(list).toHaveBeenCalledTimes(1)
    await look([session('working')], 30)
    expect(list).toHaveBeenCalledTimes(2)
    await look([session('working')], 10)
    expect(list).toHaveBeenCalledTimes(3)
  })

  it('asks less often with the window hidden, and not at all without notifications then', async () => {
    const { o, list, look } = setup()
    await look([session('working')])
    o.visible = false
    await look([session('working')], 10)
    expect(list).toHaveBeenCalledTimes(1)
    await look([session('working')], 10)
    expect(list).toHaveBeenCalledTimes(2)
    o.notifications = false
    await look([session('working')], 600)
    expect(list).toHaveBeenCalledTimes(2)
  })

  it('looks at once at an instance that just started', async () => {
    const { o, activity, list, look } = setup()
    await look([])
    o.answer = [session('idle')]
    await activity.started(['work'])
    expect(list).toHaveBeenCalledTimes(2)
    expect(activity.get()['work']).toHaveLength(1)
  })

  it('notifies once when a session still waits at the second look', async () => {
    const { alerts, look } = setup()
    await look([session('working')])
    await look([session('waiting')], 10)
    expect(alerts).toEqual([])
    await look([session('waiting')], 10)
    expect(alerts).toEqual([{ kind: 'session', name: 'work', title: 'Logo', waitingFor: 'permission prompt' }])
    await look([session('waiting')], 10)
    expect(alerts).toHaveLength(1)
    // It went on, and asks again.
    await look([session('working')], 10)
    await look([session('waiting')], 10)
    await look([session('waiting')], 10)
    expect(alerts).toHaveLength(2)
  })

  it('says nothing about a question answered at once, one from before the app started, or a dialog the user opened', async () => {
    const quick = setup()
    await quick.look([session('working')])
    await quick.look([session('waiting')], 10)
    await quick.look([session('working')], 10)
    const old = setup()
    const dialog = setup()
    await dialog.look([])
    for (let i = 0; i < 4; i++) {
      await old.look([session('waiting')])
      await dialog.look([session('waiting', { waitingFor: 'dialog open' })])
    }
    expect([...quick.alerts, ...old.alerts, ...dialog.alerts]).toEqual([])
  })

  it('notifies about a background session that waits without a process', async () => {
    const { alerts, look } = setup()
    const blocked = session('waiting', { alive: false, background: true, waitingFor: null })
    await look([session('working')])
    await look([blocked], 10)
    await look([blocked], 10)
    expect(alerts).toHaveLength(1)
  })

  it('stops asking a Claude Code that cannot answer, for a while', async () => {
    const { activity, list, look } = setup()
    await look([session('waiting')])
    await look(null)
    expect(activity.get()).toEqual({})
    await look(null)
    await look(null)
    expect(list).toHaveBeenCalledTimes(4)
    await look([], 300)
    expect(list).toHaveBeenCalledTimes(4)
    await look([], 300)
    expect(list).toHaveBeenCalledTimes(5)
  })

  it('reports changes only, and forgets instances that are gone', async () => {
    const { activity, changes, look } = setup()
    await look([])
    expect(changes).toEqual([])
    await look([session('working')])
    await look([session('working')])
    expect(changes).toHaveLength(1)
    activity.keep(['home'])
    expect(changes).toHaveLength(2)
    expect(activity.get()).toEqual({})
  })
})
