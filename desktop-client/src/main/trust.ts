// The folders Claude Code was told to trust: reading them from its state file
// (.claude.json), and taking folders off that list. Nothing here adds one: that
// is for Claude Code to ask, in the folder.
//
// That file holds more than the list, the account included. Only the folders
// leave this module, and a change keeps everything else as it was.

import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { normalizeFolder } from '../shared/projects'
import type { FolderRisk, TrustedFolder } from '../shared/types'
import { saveConfig, versionOf } from './configFiles'
import { keepLastUsed } from './lastUsed'
import { home, isMac, stateFile } from './paths'

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

function parse(text: string): Json {
  const json: unknown = JSON.parse(text)
  if (!isObject(json)) throw new Error('not an object')
  return json
}

const projectsOf = (json: Json): [string, unknown][] => Object.entries(isObject(json.projects) ? json.projects : {})

/** The trusted folders in the text of a state file, as Claude Code wrote them. Throws when it cannot be read. */
export function readTrusted(text: string): string[] {
  if (!text.trim()) return []
  return projectsOf(parse(text))
    .filter(([, p]) => isObject(p) && p.hasTrustDialogAccepted === true)
    .map(([path]) => path)
}

/** The same text without the trust of the folders `drop` accepts. */
export function withoutTrusted(text: string, drop: (path: string) => boolean): string {
  const json = parse(text)
  // The rest of a project's entry (its tools, MCP servers, history) stays.
  for (const [path, p] of projectsOf(json)) {
    if (isObject(p) && p.hasTrustDialogAccepted === true && drop(path)) p.hasTrustDialogAccepted = false
  }
  return JSON.stringify(json, null, 2) + (text.endsWith('\n') ? '\n' : '')
}

// ---- what is known about a folder ------------------------------------------------------

const KEYS = /\/(?:\.ssh|\.aws|\.azure|\.gnupg|\.kube|\.docker|\.mozilla)(?:\/|$)/i
const BROWSERS = /\/(?:appdata\/(?:roaming|local)|\.config|library\/application support)\/(?:mozilla|firefox|google\/chrome|google-chrome|microsoft\/edge|microsoft-edge|bravesoftware|chromium|opera software)(?:\/|$)/i

/** What a path alone says: it holds logins or keys, or it is the home folder or above it. */
export function pathRisk(path: string, homeDir: string, platform: string): FolderRisk | null {
  const p = normalizeFolder(path, homeDir, platform)
  if (KEYS.test(p) || BROWSERS.test(p)) return 'private'
  const h = normalizeFolder(homeDir, homeDir, platform)
  return h === p || h.startsWith(p.endsWith('/') ? p : p + '/') || /^(?:[a-z]:)?\/$/i.test(p) ? 'broad' : null
}

const MAX_ENTRIES = 500

/** A folder that is no project itself, with several in it. */
async function holdsProjects(path: string): Promise<boolean> {
  const isRepo = (dir: string): Promise<boolean> => stat(join(dir, '.git')).then(() => true, () => false)
  if (await isRepo(path)) return false
  const dirs = (await readdir(path, { withFileTypes: true })).filter((e) => e.isDirectory()).slice(0, MAX_ENTRIES)
  const repos = await Promise.all(dirs.map((d) => isRepo(join(path, d.name))))
  return repos.filter(Boolean).length > 1
}

/** A network folder that does not answer must not hold the page. */
export function within<T>(ms: number, work: Promise<T>, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms)
    const done = (v: T): void => {
      clearTimeout(timer)
      resolve(v)
    }
    work.then(done, () => done(fallback))
  })
}

async function describe(path: string): Promise<TrustedFolder> {
  const exists = await within(
    3000,
    stat(path).then(
      (s) => s.isDirectory(),
      (err: NodeJS.ErrnoException) => err.code !== 'ENOENT' && err.code !== 'ENOTDIR'
    ),
    true
  )
  let risk = pathRisk(path, home, process.platform)
  // Not on macOS, where reading some folders makes the system ask for permission.
  if (!risk && exists && !isMac && (await within(3000, holdsProjects(path), false))) risk = 'broad'
  return { path, exists, risk }
}

const keyOf = (path: string): string => normalizeFolder(path, home, process.platform)

/** As the system writes it: Claude Code saves C:/code, and c:/code from some editors. */
function shown(path: string): string {
  return process.platform === 'win32' ? path.replace(/\//g, '\\').replace(/^[a-z]:/, (d) => d.toUpperCase()) : path
}

async function load(name: string): Promise<{ text: string | null; paths: string[] }> {
  const text = await readFile(stateFile(name), 'utf8').catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'ENOENT') return null
    throw new Error('The list of trusted folders could not be read')
  })
  try {
    return { text, paths: text === null ? [] : readTrusted(text) }
  } catch {
    // The reason could quote the file, which holds more than folders.
    throw new Error('The list of trusted folders could not be read')
  }
}

/** The folders an instance trusts, without looking at them. */
export async function trustedPaths(name: string): Promise<string[]> {
  return (await load(name)).paths.map(shown)
}

/** The folders an instance trusts, each one once. */
export async function trustedFolders(name: string): Promise<TrustedFolder[]> {
  const { paths } = await load(name)
  const unique = new Map(paths.map((p) => [keyOf(p), shown(p)]))
  const list = await Promise.all([...unique.values()].map(describe))
  return list.sort((a, b) => a.path.localeCompare(b.path))
}

/**
 * Makes an instance ask again in these folders. Never over a change made
 * meanwhile: it starts again from the new file instead.
 */
export async function untrustFolders(name: string, folders: unknown): Promise<TrustedFolder[]> {
  const list = Array.isArray(folders) ? folders.filter((f): f is string => typeof f === 'string') : []
  const keys = new Set(list.map(keyOf))
  await keepLastUsed(name, async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const { text, paths } = await load(name)
      if (text === null || !paths.some((p) => keys.has(keyOf(p)))) return
      const next = withoutTrusted(text, (p) => keys.has(keyOf(p)))
      if ((await saveConfig(stateFile(name), next, versionOf(text))).saved) return
    }
    throw new Error('The list of trusted folders keeps changing. Try again in a moment')
  })
  return trustedFolders(name)
}
