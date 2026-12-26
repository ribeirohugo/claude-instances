// The projects of the Projects page and their tasks, and finding Git
// repositories in the folders the instances trust.
//
// The list is JSON in Electron's userData folder. It is never exported with
// the settings: the paths belong to this computer, and tasks can be private.
// The folders themselves are only read.

import { randomUUID } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { EFFORTS, MAX_TASK, MODELS } from '../shared/launch'
import { isInstanceOrMain } from '../shared/names'
import { normalizeFolder } from '../shared/projects'
import { SCHEDULE_WHEN } from '../shared/schedule'
import type {
  FoundProject,
  GitInfo,
  Project,
  ProjectChange,
  ProjectInfo,
  ProjectLaunch,
  ProjectScan,
  ProjectSchedule,
  ProjectTask,
  ScheduleRequest,
  ScheduleRun
} from '../shared/types'
import { home } from './paths'
import { pathRisk, within } from './trust'

const MAX_PROJECTS = 500
const MAX_TASKS = 500
const MAX_SCHEDULES = 100
const MAX_NAME = 100
const MAX_PATH = 1000

const keyOf = (path: string): string => normalizeFolder(path, home, process.platform)
const nameOf = (path: string): string => basename(path) || path

// ---- the list --------------------------------------------------------------------

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim() !== '' && v.length <= max

/** Only a model and an effort of the lists: they become arguments. */
export function readLaunch(v: unknown): ProjectLaunch | null {
  if (!isObject(v) || typeof v.instance !== 'string' || !isInstanceOrMain(v.instance)) return null
  return { instance: v.instance, model: MODELS.find((m) => m === v.model) ?? '', effort: EFFORTS.find((e) => e === v.effort) ?? '' }
}

function readTask(v: unknown): ProjectTask | null {
  if (!isObject(v) || !isText(v.id, 100) || !isText(v.text, MAX_TASK)) return null
  const s = v.started
  const started = isObject(s) && typeof s.at === 'number' && typeof s.instance === 'string' && isInstanceOrMain(s.instance) ? { at: s.at, instance: s.instance } : null
  return { id: v.id, text: v.text, done: v.done === true, createdAt: typeof v.createdAt === 'number' ? v.createdAt : 0, started }
}

/** The options the dialog makes. Nothing in them means something to a shell. */
const isArgs = (v: unknown): v is string => typeof v === 'string' && /^[\w .=-]{0,300}$/.test(v)

function readRun(v: unknown): ScheduleRun | null {
  if (!isObject(v) || typeof v.at !== 'number') return null
  const outcome = (['started', 'failed', 'missed'] as const).find((o) => o === v.outcome) ?? 'started'
  return { at: v.at, outcome, error: typeof v.error === 'string' ? v.error : null }
}

function readSchedule(v: unknown): ProjectSchedule | null {
  if (!isObject(v) || !isText(v.id, 100) || !isText(v.text, MAX_TASK) || typeof v.at !== 'number' || !isArgs(v.args)) return null
  const launch = readLaunch(v.launch)
  const when = SCHEDULE_WHEN.find((w) => w === v.when)
  if (!launch || !when) return null
  return {
    id: v.id,
    text: v.text,
    task: typeof v.task === 'string' ? v.task : null,
    launch,
    args: v.args,
    when,
    at: v.at,
    createdAt: typeof v.createdAt === 'number' ? v.createdAt : 0,
    // Only null waits: with anything else it may have been started already.
    run: v.run === null ? null : (readRun(v.run) ?? { at: v.at, outcome: 'missed', error: null })
  }
}

function readProject(v: unknown): Project | null {
  if (!isObject(v) || !isText(v.id, 100) || !isText(v.path, MAX_PATH)) return null
  return {
    id: v.id,
    path: v.path,
    name: isText(v.name, MAX_NAME) ? v.name : nameOf(v.path),
    addedAt: typeof v.addedAt === 'number' ? v.addedAt : 0,
    launch: readLaunch(v.launch),
    tasks: (Array.isArray(v.tasks) ? v.tasks : []).map(readTask).filter((t) => t !== null),
    schedules: (Array.isArray(v.schedules) ? v.schedules : []).map(readSchedule).filter((s) => s !== null)
  }
}

function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

export class ProjectsStore {
  private list: Project[] = []

  constructor(private readonly file: string) {
    let text: string
    try {
      text = readFileSync(file, 'utf8')
    } catch {
      return // First run.
    }
    try {
      const stored: unknown = JSON.parse(text)
      if (!Array.isArray(stored)) throw new Error('not a list')
      this.list = stored.map(readProject).filter((p) => p !== null)
    } catch {
      // The next change writes the file again: keep what the user had.
      try {
        copyFileSync(file, `${file}.bad`)
      } catch {
        // Nothing more to do.
      }
    }
  }

  get(): Project[] {
    return structuredClone(this.list)
  }

  find(id: string): Project {
    const p = this.list.find((x) => x.id === id)
    if (!p) throw new Error('This project is no longer on the list')
    return structuredClone(p)
  }

  /** Applies a change that comes from the UI, checked here. */
  change(change: ProjectChange): void {
    const c: Json = isObject(change) ? change : {}
    if (c.kind === 'add') return this.add(Array.isArray(c.paths) ? c.paths : [])
    const id = String(c.id)
    this.find(id)
    switch (c.kind) {
      case 'rename': {
        if (!isText(c.name, MAX_NAME)) throw new Error('Enter a name')
        const name = c.name.trim()
        return this.edit(id, (p) => ({ ...p, name }))
      }
      case 'remove':
        return this.save(this.list.filter((p) => p.id !== id))
      case 'add-task': {
        const task: ProjectTask = { id: randomUUID(), text: taskText(c.text), done: false, createdAt: Date.now(), started: null }
        return this.edit(id, (p) => {
          if (p.tasks.length >= MAX_TASKS) throw new Error('This project has too many tasks')
          return { ...p, tasks: [...p.tasks, task] }
        })
      }
      case 'edit-task': {
        const text = taskText(c.text)
        return this.editTask(id, c.task, (t) => ({ ...t, text }))
      }
      case 'done-task':
        return this.editTask(id, c.task, (t) => ({ ...t, done: c.done === true }))
      case 'remove-task':
        return this.edit(id, (p) => ({ ...p, tasks: p.tasks.filter((t) => t.id !== c.task) }))
      case 'remove-schedule':
        return this.edit(id, (p) => ({ ...p, schedules: p.schedules.filter((s) => s.id !== c.schedule) }))
      default:
        throw new Error(`Unknown change: ${String(c.kind)}`)
    }
  }

  /** A project was opened: remembers with what, and in its task. */
  opened(id: string, launch: ProjectLaunch, task?: string, at = Date.now()): void {
    this.edit(id, (p) => ({
      ...p,
      launch: readLaunch(launch),
      tasks: p.tasks.map((t) => (t.id === task ? { ...t, started: { at, instance: launch.instance } } : t))
    }))
  }

  /** Adds a prompt that starts at this time, checked here: it comes from the UI. */
  schedule(id: string, request: ScheduleRequest, at: number): void {
    this.find(id)
    const r: Json = isObject(request) ? request : {}
    const text = taskText(r.text)
    const launch = readLaunch(r)
    const when = SCHEDULE_WHEN.find((w) => w === r.when)
    const { args } = r
    if (!launch || !when || !isArgs(args)) throw new Error('Not a valid schedule')
    const schedule: ProjectSchedule = { id: randomUUID(), text, task: typeof r.task === 'string' ? r.task : null, launch, args, when, at, createdAt: Date.now(), run: null }
    this.edit(id, (p) => {
      if (p.schedules.length >= MAX_SCHEDULES) throw new Error('This project has too many scheduled prompts')
      return { ...p, schedules: [...p.schedules, schedule] }
    })
  }

  /** A scheduled prompt was started, or could not be. */
  scheduleRan(id: string, schedule: string, run: ScheduleRun): void {
    this.edit(id, (p) => ({ ...p, schedules: p.schedules.map((s) => (s.id === schedule ? { ...s, run } : s)) }))
  }

  renameInstance(from: string, to: string): void {
    const swap = <T extends { instance: string }>(v: T | null): T | null => (v?.instance === from ? { ...v, instance: to } : v)
    this.save(
      this.list.map((p) => ({
        ...p,
        launch: swap(p.launch),
        tasks: p.tasks.map((t) => ({ ...t, started: swap(t.started) })),
        schedules: p.schedules.map((s) => ({ ...s, launch: swap(s.launch) ?? s.launch }))
      }))
    )
  }

  private add(paths: unknown[]): void {
    const known = new Set(this.list.map((p) => keyOf(p.path)))
    const added: Project[] = []
    for (const path of paths) {
      if (!isText(path, MAX_PATH) || !isAbsolute(path) || !isDir(path)) throw new Error(`Folder not found: ${String(path)}`)
      const full = resolve(path)
      if (known.has(keyOf(full))) continue
      known.add(keyOf(full))
      added.push({ id: randomUUID(), path: full, name: nameOf(full).slice(0, MAX_NAME), addedAt: Date.now(), launch: null, tasks: [], schedules: [] })
    }
    if (this.list.length + added.length > MAX_PROJECTS) throw new Error('There are too many projects on the list')
    if (added.length > 0) this.save([...this.list, ...added])
  }

  private edit(id: string, change: (p: Project) => Project): void {
    this.save(this.list.map((p) => (p.id === id ? change(p) : p)))
  }

  private editTask(id: string, task: unknown, change: (t: ProjectTask) => ProjectTask): void {
    this.edit(id, (p) => ({ ...p, tasks: p.tasks.map((t) => (t.id === task ? change(t) : t)) }))
  }

  /** Writes the whole file or nothing, and only then takes the new list. */
  private save(next: Project[]): void {
    mkdirSync(dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 })
    renameSync(tmp, this.file)
    this.list = next
  }
}

function taskText(v: unknown): string {
  if (typeof v !== 'string' || !v.trim()) throw new Error('Write what to do')
  const text = v.trim()
  if (text.length > MAX_TASK) throw new Error('This task is too long')
  return text
}

// ---- Git -------------------------------------------------------------------------

/** Where a remote is, for people: no protocol, no `.git`, and never the login some have in it. */
export function remoteLabel(url: string): string | null {
  // https://user:token@host/path, ssh://git@host:22/path, or git@host:path.
  const m = /^[a-z][a-z0-9+.-]*:\/\/(?:[^/]*@)?([^/:@]+)(?::\d+)?\/([^?#]+)/i.exec(url) ?? /^(?:[^/@]+@)?([^/:@\\]{2,}):(?!\/\/)([^?#]+)$/.exec(url)
  if (!m) return null
  const path = m[2].replace(/^\/+|\/+$/g, '').replace(/\.git$/, '')
  return path ? `${m[1]}/${path}` : null
}

function originUrl(config: string): string | null {
  let inOrigin = false
  for (const line of config.split(/\r?\n/)) {
    if (/^\s*\[/.test(line)) inOrigin = /^\s*\[\s*remote\s+"origin"\s*\]/i.test(line)
    else if (inOrigin) {
      const m = /^\s*url\s*=\s*(.+?)\s*$/i.exec(line)
      if (m) return m[1].replace(/^"(.*)"$/, '$1')
    }
  }
  return null
}

const readText = (path: string): Promise<string | null> => readFile(path, 'utf8').catch(() => null)

/** The Git folder of a repository, or null. In a worktree or submodule, .git is a file that names it. */
async function gitDir(path: string): Promise<string | null> {
  const dotGit = join(path, '.git')
  const s = await stat(dotGit).catch(() => null)
  if (s?.isDirectory()) return dotGit
  const m = s?.isFile() ? /^gitdir:\s*(.+?)\s*$/m.exec((await readText(dotGit)) ?? '') : null
  return m ? resolve(path, m[1]) : null
}

export async function gitInfo(path: string): Promise<GitInfo | null> {
  const dir = await gitDir(path)
  const head = dir && (await readText(join(dir, 'HEAD')))?.trim()
  if (!dir || !head) return null
  // A worktree has its own HEAD, and shares the rest.
  const common = (await readText(join(dir, 'commondir')))?.trim()
  const url = originUrl((await readText(join(common ? resolve(dir, common) : dir, 'config'))) ?? '')
  const ref = /^ref:\s*refs\/heads\/(.+)$/.exec(head)
  return { branch: ref ? ref[1] : /^[0-9a-f]{40,}$/.test(head) ? head.slice(0, 7) : null, remote: url && remoteLabel(url) }
}

/** The projects with what their folders say now. A disk that does not answer must not hold the page. */
export function describeProjects(list: Project[]): Promise<ProjectInfo[]> {
  return Promise.all(
    list.map(async (p) => {
      const exists = await within(3000, stat(p.path).then((s) => s.isDirectory()), false)
      return { ...p, exists, git: exists ? await within(3000, gitInfo(p.path), null) : null }
    })
  )
}

// ---- scanning --------------------------------------------------------------------

const DEPTH = 3
const MAX_DIRS = 5000
const MAX_MS = 20_000
const SKIP = new Set(['node_modules', 'vendor', 'bower_components', '__pycache__', '$recycle.bin', 'system volume information'])
/** Large or private folders of the system. macOS asks for permission to read some of them. */
const SKIP_IN_HOME = new Set(['appdata', 'library', 'applications', 'pictures', 'music', 'movies', 'videos', 'onedrivetemp'])
const SKIP_IN_ROOT = new Set(['windows', 'program files', 'program files (x86)', 'programdata', 'proc', 'sys', 'dev', 'usr', 'etc', 'var', 'lib', 'bin', 'sbin', 'boot', 'run', 'system', 'library', 'private'])

/** The main folder of a repository when `path` is one of its worktrees: they share one project. */
async function mainFolder(path: string): Promise<string> {
  const dir = await gitDir(path)
  const m = dir && /^(.+)[\\/]\.git[\\/]worktrees[\\/][^\\/]+$/.exec(dir)
  return m && (await gitDir(m[1])) ? m[1] : path
}

/**
 * The Git repositories of these folders: the folder itself, the one it is in,
 * or those up to three folders inside it. `roots` tells who trusts each one.
 */
export async function findProjects(roots: readonly { path: string; instance: string | null }[]): Promise<{ found: Map<string, { path: string; instances: Set<string> }>; partial: boolean }> {
  const found = new Map<string, { path: string; instances: Set<string> }>()
  const homeKey = keyOf(home)
  const deadline = Date.now() + MAX_MS
  let dirs = 0
  let partial = false

  // Several instances trust the same folders: look at each one once.
  const byKey = new Map<string, { path: string; instances: Set<string> }>()
  for (const r of roots) {
    const entry = byKey.get(keyOf(r.path)) ?? { path: r.path, instances: new Set<string>() }
    if (r.instance) entry.instances.add(r.instance)
    byKey.set(keyOf(r.path), entry)
  }

  const add = async (repo: string, instances: Set<string>): Promise<void> => {
    const path = await mainFolder(repo)
    const entry = found.get(keyOf(path)) ?? { path, instances: new Set<string>() }
    instances.forEach((i) => entry.instances.add(i))
    found.set(keyOf(path), entry)
  }

  const walk = async (dir: string, depth: number, instances: Set<string>): Promise<void> => {
    if (++dirs > MAX_DIRS || Date.now() > deadline) {
      partial = true
      return
    }
    if (pathRisk(dir, home, process.platform) === 'private') return
    // A home folder kept in Git (dotfiles) holds the projects, it is not one.
    if (keyOf(dir) !== homeKey && (await gitDir(dir))) return add(dir, instances)
    if (depth === 0) return
    const inHome = keyOf(dir) === homeKey
    const inRoot = dirname(dir) === dir
    // Links are not followed: they could lead anywhere, or in circles.
    const entries = await within(3000, readdir(dir, { withFileTypes: true }), [])
    for (const e of entries) {
      const name = e.name.toLowerCase()
      if (!e.isDirectory() || name.startsWith('.') || SKIP.has(name) || (inHome && SKIP_IN_HOME.has(name)) || (inRoot && SKIP_IN_ROOT.has(name))) continue
      await walk(join(dir, e.name), depth - 1, instances)
    }
  }

  for (const { path, instances } of byKey.values()) {
    if (!(await within(3000, stat(path).then((s) => s.isDirectory()), false))) continue
    if (pathRisk(path, home, process.platform) === 'private') continue
    // A folder inside a repository belongs to it.
    let above: string | null = null
    for (let dir = resolve(path); dirname(dir) !== dir && keyOf(dir) !== homeKey; dir = dirname(dir)) {
      if (await gitDir(dir)) {
        above = dir
        break
      }
    }
    if (above) await add(above, instances)
    else await walk(resolve(path), DEPTH, instances)
  }
  return { found, partial }
}

/** Looks in a folder, or in those the instances trust. */
export async function scanProjects(
  folder: string | null,
  names: readonly string[],
  trusted: (name: string) => Promise<string[]>,
  known: readonly Project[]
): Promise<ProjectScan> {
  const roots: { path: string; instance: string | null }[] = folder ? [{ path: folder, instance: null }] : []
  const unreadable: string[] = []
  if (!folder) {
    for (const instance of names) {
      try {
        roots.push(...(await trusted(instance)).filter(isAbsolute).map((path) => ({ path, instance })))
      } catch {
        unreadable.push(instance)
      }
    }
  }
  const { found, partial } = await findProjects(roots)
  const added = new Set(known.map((p) => keyOf(p.path)))
  const projects = await Promise.all(
    [...found].map(async ([key, { path, instances }]): Promise<FoundProject> => ({
      path,
      name: nameOf(path),
      git: (await within(3000, gitInfo(path), null)) ?? { branch: null, remote: null },
      instances: [...instances],
      added: added.has(key)
    }))
  )
  return { projects: projects.sort((a, b) => a.name.localeCompare(b.name)), partial, unreadable }
}
