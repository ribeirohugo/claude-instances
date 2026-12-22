// Which instance a project folder belongs to: the folder rules of Settings →
// Projects. Used by the main process and the UI.

import type { FolderRule } from './types'

/** Case does not matter on these file systems (by default). */
const ignoresCase = (platform: string): boolean => platform === 'win32' || platform === 'darwin'

/** A folder as compared: ~ expanded, / as separator, no / at the end, lower case where case does not matter. */
export function normalizeFolder(path: string, home: string, platform: string): string {
  let p = path.trim()
  if (p === '~' || p.startsWith('~/') || p.startsWith('~\\')) p = home + p.slice(1)
  p = p.replace(/\\/g, '/')
  // Repeated separators, except at the start of a network path (//server/share).
  p = p.slice(0, 2) + p.slice(2).replace(/\/{2,}/g, '/')
  if (p.length > 1 && p.endsWith('/') && !/^[A-Za-z]:\/$/.test(p)) p = p.slice(0, -1)
  return ignoresCase(platform) ? p.toLowerCase() : p
}

const hasWildcard = (pattern: string): boolean => /[*?]/.test(pattern)

/** A pattern as a regular expression that matches a folder and everything in it. */
function patternRegex(pattern: string): RegExp {
  let re = ''
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]
    if (c === '*' && pattern[i + 1] === '*') {
      re += '.*'
      i++
    } else if (c === '*') re += '[^/]*'
    else if (c === '?') re += '[^/]'
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${re}(?:/.*)?$`)
}

/** How precise a pattern is: the longest wins when several match. */
const precision = (pattern: string): number => pattern.replace(/[*?]/g, '').length

/** The rule for folder: the most precise one that matches, or null. */
export function ruleFor(folder: string, rules: readonly FolderRule[], home: string, platform: string): FolderRule | null {
  const f = normalizeFolder(folder, home, platform)
  let best: FolderRule | null = null
  let bestPrecision = -1
  for (const rule of rules) {
    if (!rule.pattern.trim()) continue
    const p = normalizeFolder(rule.pattern, home, platform)
    const matches = hasWildcard(p) ? patternRegex(p).test(f) : f === p || f.startsWith(p.endsWith('/') ? p : p + '/')
    if (matches && precision(p) > bestPrecision) {
      best = rule
      bestPrecision = precision(p)
    }
  }
  return best
}

/** The instance the rules link folder to, when it is not `name`; otherwise null. */
export function otherInstanceFor(folder: string, name: string, rules: readonly FolderRule[], home: string, platform: string): string | null {
  const rule = ruleFor(folder, rules, home, platform)
  return rule && rule.instance !== name ? rule.instance : null
}

/** The folder an instance starts in when none is given: its own, the default, or the home folder. */
export function startFolder(name: string, settings: { instanceFolders: Record<string, string>; defaultCwd: string }, home: string): string {
  return settings.instanceFolders[name] || settings.defaultCwd || home
}

/** The settings after renaming an instance: its folder and rules follow it. */
export function renameInSettings(
  settings: { instanceFolders: Record<string, string>; folderRules: FolderRule[] },
  from: string,
  to: string
): { instanceFolders: Record<string, string>; folderRules: FolderRule[] } {
  const instanceFolders = Object.fromEntries(Object.entries(settings.instanceFolders).map(([n, f]) => [n === from ? to : n, f]))
  const folderRules = settings.folderRules.map((r) => (r.instance === from ? { ...r, instance: to } : r))
  return { instanceFolders, folderRules }
}
