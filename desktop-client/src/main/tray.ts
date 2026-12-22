// The icon in the tray (the menu bar on macOS) while "keep running in the
// tray" is on: the plan usage of each instance, and a way to open the window
// or an instance.

import { Menu, nativeImage, Tray, type MenuItemConstructorOptions, type NativeImage } from 'electron'
import { commandFor } from '../shared/names'
import type { PlanUsage, TrayLabels } from '../shared/types'
import { isMac } from './paths'

/** Until the UI sends its texts. */
const ENGLISH: TrayLabels = { show: 'Show Claude Instances', open: 'Open in terminal', quit: 'Quit', tooltip: 'Claude Instances', limits: {} }

/** One line of usage: each limit that has not reset, e.g. `Current session 42%, Weekly · all models 10%`. */
function usageLine(u: PlanUsage | undefined, names: Record<string, string>, now = Date.now()): string | null {
  const limits = (u?.limits ?? []).filter((l) => !l.resetsAt || Date.parse(l.resetsAt) > now)
  return limits.length > 0 ? limits.map((l) => `${names[l.label] ?? l.label} ${Math.round(l.percent)}%`).join(', ') : null
}

function trayImage(iconPath: string): NativeImage {
  const src = nativeImage.createFromPath(iconPath)
  const size = isMac ? 18 : 16
  const img = nativeImage.createEmpty()
  for (const scaleFactor of [1, 2]) {
    img.addRepresentation({ scaleFactor, buffer: src.resize({ width: size * scaleFactor, height: size * scaleFactor, quality: 'best' }).toPNG() })
  }
  return img
}

export class AppTray {
  private tray: Tray | null = null
  private labels: TrayLabels = ENGLISH

  constructor(
    private readonly o: {
      iconPath: string
      names: () => string[]
      usage: (name: string) => PlanUsage | undefined
      show: () => void
      open: (name: string) => void
      quit: () => void
    }
  ) {}

  get active(): boolean {
    return this.tray !== null
  }

  /** Shows the icon or takes it away. */
  set(on: boolean): void {
    if (on && !this.tray) {
      this.tray = new Tray(trayImage(this.o.iconPath))
      // On macOS a click opens the menu; elsewhere it shows the window, and a right click opens the menu.
      if (!isMac) this.tray.on('click', () => this.o.show())
      this.update()
    } else if (!on && this.tray) {
      this.tray.destroy()
      this.tray = null
    }
  }

  setLabels(labels: TrayLabels): void {
    this.labels = { ...ENGLISH, ...labels }
    this.update()
  }

  /** Draws the menu again, with the latest numbers. */
  update(): void {
    if (!this.tray) return
    const names = this.o.names()
    const usage = names.flatMap((n) => {
      const line = usageLine(this.o.usage(n), this.labels.limits)
      return line ? [`${commandFor(n)}: ${line}`] : []
    })
    const items: MenuItemConstructorOptions[] = [
      { label: this.labels.show, click: () => this.o.show() },
      ...(usage.length > 0 ? [{ type: 'separator' as const }, ...usage.map((label) => ({ label, enabled: false }))] : []),
      { type: 'separator' },
      { label: this.labels.open, enabled: names.length > 0, submenu: names.map((n) => ({ label: commandFor(n), click: () => this.o.open(n) })) },
      { type: 'separator' },
      { label: this.labels.quit, click: () => this.o.quit() }
    ]
    this.tray.setContextMenu(Menu.buildFromTemplate(items))
    this.tray.setToolTip([this.labels.tooltip, ...usage].join('\n'))
  }
}
