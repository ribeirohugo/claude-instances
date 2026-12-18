export function formatSize(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes} B`
}

export function relativeTime(iso: string | null): string {
  if (!iso) return 'Never'
  const diff = Date.now() - new Date(iso).getTime()
  const sec = Math.round(diff / 1000)
  if (sec < 45) return 'Just now'
  const min = Math.round(sec / 60)
  if (min < 60) return `${min} minute${min === 1 ? '' : 's'} ago`
  const hours = Math.round(min / 60)
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`
  const days = Math.round(hours / 24)
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`
  const months = Math.round(days / 30)
  if (months < 12) return `${months} month${months === 1 ? '' : 's'} ago`
  const years = Math.round(days / 365)
  return `${years} year${years === 1 ? '' : 's'} ago`
}

export function absoluteTime(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString() : 'Never used'
}

export function clockTime(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

/** A stable colour for an instance's avatar. */
export function nameHue(name: string): number {
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360
  return h
}

/** Quotes a CLI argument for display only. */
export function shellArg(arg: string): string {
  // <name> style placeholders are shown as they are.
  return /^[\w@%+=:,./-]+$/.test(arg) || /^<[\w-]+>$/.test(arg) ? arg : `"${arg.replace(/"/g, '\\"')}"`
}

export function commandLine(args: string[]): string {
  return ['claude-instances', ...args.map(shellArg)].join(' ')
}

/** "~/.claude-work" style paths for display. */
export function tildePath(path: string, home: string | undefined): string {
  if (home && path.toLowerCase().startsWith(home.toLowerCase())) return '~' + path.slice(home.length)
  return path
}

/** "in 2 h 15 min" style time until a future date. */
export function untilTime(iso: string | null): string {
  if (!iso) return ''
  const min = Math.round((new Date(iso).getTime() - Date.now()) / 60000)
  if (min <= 0) return 'now'
  if (min < 60) return `in ${min} min`
  const hours = Math.floor(min / 60)
  if (hours < 24) return min % 60 ? `in ${hours} h ${min % 60} min` : `in ${hours} h`
  const days = Math.round(hours / 24)
  return `in ${days} day${days === 1 ? '' : 's'}`
}

/** Plan names as Claude shows them: pro -> Pro, max -> Max. */
export function planLabel(plan: string | null): string | null {
  if (!plan) return null
  return plan.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

/** Removes Electron's "Error invoking remote method" prefix from IPC errors. */
export function cleanError(err: unknown): string {
  return String((err as Error)?.message ?? err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}
