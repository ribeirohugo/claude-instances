// Keeps an eye on logins and plan usage while the app runs, with or without
// its window: for notifications, and for the numbers in the tray menu. It
// sees every check the app makes, and checks on its own only what is old.

import type { AppAlert, AppSettings, LoginStatus, PlanUsage } from '../shared/types'
import { Alerts } from './alerts'

const MINUTE = 60 * 1000
const LOGIN_EVERY_MS = 10 * MINUTE
const USAGE_EVERY_MS = 5 * MINUTE
const NAMES_EVERY_MS = 10 * MINUTE

export interface MonitorOptions {
  settings: () => AppSettings
  /** The instances that can be started, main included, as last listed. */
  names: () => string[]
  /** Lists them again. */
  refreshNames: () => Promise<void>
  checkLogin: (name: string) => Promise<LoginStatus>
  /** Reads usage, as far as the settings allow. The result comes back through observeUsage too. */
  readUsage: (name: string) => Promise<PlanUsage>
  online: () => boolean
  onAlert: (alert: AppAlert) => void
  /** New numbers, for the tray. */
  onUsage: () => void
}

export class Monitor {
  private readonly alerts = new Alerts()
  private readonly logins = new Map<string, LoginStatus>()
  private readonly usages = new Map<string, PlanUsage>()
  private namesAt = Date.now()
  private timer: NodeJS.Timeout | undefined
  private busy = false

  constructor(private readonly o: MonitorOptions) {}

  start(): void {
    this.timer ??= setInterval(() => void this.tick(), MINUTE)
  }

  stop(): void {
    clearInterval(this.timer)
    this.timer = undefined
  }

  observeLogin(name: string, status: LoginStatus): void {
    this.logins.set(name, status)
    this.emit(this.alerts.login(name, status.state))
  }

  observeUsage(name: string, u: PlanUsage): void {
    // A failed check keeps the last numbers.
    if (u.error === null || !this.usages.has(name)) this.usages.set(name, u)
    this.emit(this.alerts.usage(name, u))
    this.o.onUsage()
  }

  /** The last numbers of an instance, when there are any. */
  usage(name: string): PlanUsage | undefined {
    return this.usages.get(name)
  }

  /** Forgets the numbers: checking plan usage was turned off. */
  clearUsage(): void {
    this.usages.clear()
    this.o.onUsage()
  }

  /** Forgets instances that are gone. */
  keep(names: string[]): void {
    for (const n of [...this.logins.keys(), ...this.usages.keys()]) {
      if (!names.includes(n)) {
        this.logins.delete(n)
        this.usages.delete(n)
        this.alerts.forget(n)
      }
    }
    this.namesAt = Date.now()
  }

  async tick(now = Date.now()): Promise<void> {
    this.emit(this.alerts.due(now))
    const s = this.o.settings()
    if ((!s.notifications && !s.closeToTray) || this.busy || !this.o.online()) return
    this.busy = true
    try {
      if (now - this.namesAt > NAMES_EVERY_MS) await this.o.refreshNames().catch(() => undefined)
      for (const name of this.o.names()) {
        let login = this.logins.get(name)
        if (!login || now - login.checkedAt > LOGIN_EVERY_MS) {
          login = await this.o.checkLogin(name).catch(() => undefined)
          if (login) this.observeLogin(name, login)
        }
        const u = this.usages.get(name)
        if (s.checkUsage && login?.state === 'logged-in' && (!u || now - u.checkedAt > USAGE_EVERY_MS)) {
          await this.o.readUsage(name).catch(() => undefined)
        }
      }
    } finally {
      this.busy = false
    }
  }

  private emit(alerts: AppAlert[]): void {
    if (!this.o.settings().notifications) return
    for (const a of alerts) this.o.onAlert(a)
  }
}
