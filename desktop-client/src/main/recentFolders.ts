// Folders instances were opened in from the app, offered again when opening
// one. Kept as JSON in Electron's userData folder; never exported with the
// settings, as the paths belong to this computer.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { isInstanceOrMain } from '../shared/names'
import type { RecentFolder } from '../shared/types'

const MAX = 40

function isRecent(v: unknown): v is RecentFolder {
  const r = v as RecentFolder
  return typeof r?.path === 'string' && r.path.length > 0 && typeof r.instance === 'string' && isInstanceOrMain(r.instance) && typeof r.at === 'number'
}

export class RecentFolders {
  private list: RecentFolder[] = []

  constructor(private readonly file: string) {
    try {
      const stored: unknown = JSON.parse(readFileSync(file, 'utf8'))
      if (Array.isArray(stored)) this.list = stored.filter(isRecent).slice(0, MAX)
    } catch {
      // First run, or an unreadable file: start empty.
    }
  }

  /** Newest first. */
  get(): RecentFolder[] {
    return this.list.map((r) => ({ ...r }))
  }

  add(path: string, instance: string, at = Date.now()): void {
    this.list = [{ path, instance, at }, ...this.list.filter((r) => !(r.path === path && r.instance === instance))].slice(0, MAX)
    this.save()
  }

  rename(from: string, to: string): void {
    if (!this.list.some((r) => r.instance === from)) return
    this.list = this.list.map((r) => (r.instance === from ? { ...r, instance: to } : r))
    this.save()
  }

  clear(): void {
    this.list = []
    this.save()
  }

  private save(): void {
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      writeFileSync(this.file, JSON.stringify(this.list, null, 2) + '\n', 'utf8')
    } catch {
      // Not worth failing the action that opened the folder.
    }
  }
}
