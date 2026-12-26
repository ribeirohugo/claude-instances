import { isRtl } from '../../shared/languages'
import { dateLocale, isolate, language, relative, t, tm } from './i18n'

function sizeText(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes} B`
}

export function formatSize(bytes: number): string {
  // Starts with a number, which has no direction of its own: the mark says left to right.
  return isRtl(language()) ? isolate(`\u200e${sizeText(bytes)}`) : sizeText(bytes)
}

/** `inline`: for the middle of a sentence. */
export function relativeTime(iso: string | null, inline = false): string {
  if (!iso) return t('Never')
  const diff = Date.now() - new Date(iso).getTime()
  const sec = Math.round(diff / 1000)
  if (sec < 45) return inline ? t('just now') : t('Just now')
  const min = Math.round(sec / 60)
  if (min < 60) return relative(-min, 'minute')
  const hours = Math.round(min / 60)
  if (hours < 24) return relative(-hours, 'hour')
  const days = Math.round(hours / 24)
  if (days < 30) return relative(-days, 'day')
  const months = Math.round(days / 30)
  if (months < 12) return relative(-months, 'month')
  const years = Math.round(days / 365)
  return relative(-years, 'year')
}

export function absoluteTime(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString(dateLocale()) : t('Never used')
}

/** Day and time of something planned, e.g. "Mon, 5 Jan, 14:30". */
export function dayTime(ms: number): string {
  return new Date(ms).toLocaleString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

/** The value of a date and time field, which is in local time. */
export function dateTimeInput(ms: number): string {
  const d = new Date(ms)
  const two = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`
}

export function clockTime(ms: number): string {
  return new Date(ms).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })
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
  if (min <= 0) return t('now')
  if (min < 60) return t('in {min} min', { min })
  const hours = Math.floor(min / 60)
  if (hours < 24) return min % 60 ? t('in {hours} h {min} min', { hours, min: min % 60 }) : t('in {hours} h', { hours })
  const days = Math.round(hours / 24)
  return relative(days, 'day')
}

/** Plan names as Claude shows them: pro -> Pro, max -> Max. */
export function planLabel(plan: string | null): string | null {
  if (!plan) return null
  return plan.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

/** An error in the language of the app, without Electron's "Error invoking remote method" in front. */
export function cleanError(err: unknown): string {
  return tm(String((err as Error)?.message ?? err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
}
