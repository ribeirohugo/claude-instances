// Starts the prompts scheduled in the projects when their time comes, while
// the app runs. Each one starts once: it is marked before its terminal opens.

import { LATE_MS, nextStart, type ScheduleWhen } from '../shared/schedule'
import { commandFor } from '../shared/names'
import type { AppAlert, PlanUsage, Project, ProjectSchedule } from '../shared/types'
import type { ProjectsStore } from './projects'

const TICK_MS = 15 * 1000
const MAX_AHEAD_MS = 366 * 24 * 60 * 60 * 1000

/** The time a new schedule starts at. Throws when it cannot be told. */
export async function scheduleTime(when: ScheduleWhen, at: unknown, readUsage: () => Promise<PlanUsage>, now = Date.now()): Promise<number> {
  if (when === 'time') {
    if (typeof at !== 'number' || !(at > now) || at > now + MAX_AHEAD_MS) throw new Error('Pick a time in the future, within a year')
    return at
  }
  const usage = await readUsage()
  const start = nextStart(usage, when)
  if (start === null) {
    const reason = usage.error ?? 'The server did not say when the limit resets.'
    throw new Error(`It is not known when that starts: ${reason}`)
  }
  return start
}

export interface SchedulesOptions {
  projects: ProjectsStore
  /** The instances and originals that can be started; empty until they are first listed. */
  names: () => string[]
  online: () => boolean
  /** Opens the terminal. */
  open: (project: Project, schedule: ProjectSchedule) => Promise<void>
  onAlert: (alert: AppAlert) => void
  /** A schedule changed on its own. */
  onChange: () => void
}

export class Schedules {
  private timer: NodeJS.Timeout | undefined
  private busy = false

  constructor(private readonly o: SchedulesOptions) {}

  start(): void {
    this.timer ??= setInterval(() => void this.tick(), TICK_MS)
  }

  stop(): void {
    clearInterval(this.timer)
    this.timer = undefined
  }

  async tick(now = Date.now()): Promise<void> {
    // Offline Claude could not answer, and right after the computer wakes up it often is.
    if (this.busy || this.o.names().length === 0 || !this.o.online()) return
    this.busy = true
    try {
      for (const p of this.o.projects.get()) {
        for (const s of p.schedules) {
          if (s.run !== null || s.at > now) continue
          try {
            if (s.when === 'time' && now - s.at > LATE_MS) this.miss(p, s, now)
            else await this.run(p.id, s.id, true)
          } catch {
            // Its failure is kept and told in run(). One that could not even be
            // marked (removed meanwhile, a full disk) must not hold the others.
          }
        }
      }
    } finally {
      this.busy = false
    }
  }

  /** Starts one now. Throws when it could not, after keeping why. `auto`: not asked for now, so it notifies. */
  async run(projectId: string, id: string, auto = false): Promise<void> {
    const { projects, names, open, onAlert, onChange } = this.o
    const project = projects.find(projectId)
    const schedule = project.schedules.find((s) => s.id === id)
    if (!schedule) throw new Error('This scheduled prompt is no longer on the list')
    if (schedule.run?.outcome === 'started') throw new Error('This prompt was started already')
    const name = schedule.launch.instance
    // First, so that nothing can start it twice.
    projects.scheduleRan(projectId, id, { at: Date.now(), outcome: 'started', error: null })
    try {
      if (!names().includes(name)) throw new Error(`Instance not found: ${commandFor(name)}`)
      await open(project, schedule)
      if (auto) onAlert({ kind: 'schedule', name, project: project.name, outcome: 'started', error: null })
    } catch (err) {
      const error = (err as Error).message
      projects.scheduleRan(projectId, id, { at: Date.now(), outcome: 'failed', error })
      if (auto) onAlert({ kind: 'schedule', name, project: project.name, outcome: 'failed', error })
      throw err
    } finally {
      onChange()
    }
  }

  private miss(p: Project, s: ProjectSchedule, now: number): void {
    this.o.projects.scheduleRan(p.id, s.id, { at: now, outcome: 'missed', error: null })
    this.o.onAlert({ kind: 'schedule', name: s.launch.instance, project: p.name, outcome: 'missed', error: null })
    this.o.onChange()
  }
}
