import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { commandLine, formatSize, nameHue, planLabel, relativeTime, shellArg, tildePath, untilTime } from './format'

describe('formatSize', () => {
  it('uses the largest unit that fits', () => {
    expect(formatSize(0)).toBe('0 B')
    expect(formatSize(1023)).toBe('1023 B')
    expect(formatSize(1536)).toBe('1.5 KB')
    expect(formatSize(5 * 1024 ** 2)).toBe('5.0 MB')
    expect(formatSize(2.25 * 1024 ** 3)).toBe('2.3 GB')
  })
})

describe('times', () => {
  const now = new Date('2026-06-15T12:00:00Z').getTime()
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(now)
  })
  afterEach(() => vi.useRealTimers())

  const ago = (ms: number): string => new Date(now - ms).toISOString()
  const ahead = (ms: number): string => new Date(now + ms).toISOString()
  const MIN = 60_000

  it('relativeTime', () => {
    expect(relativeTime(null)).toBe('Never')
    expect(relativeTime(ago(10_000))).toBe('Just now')
    expect(relativeTime(ago(MIN))).toBe('1 minute ago')
    expect(relativeTime(ago(5 * MIN))).toBe('5 minutes ago')
    expect(relativeTime(ago(3 * 60 * MIN))).toBe('3 hours ago')
    expect(relativeTime(ago(2 * 24 * 60 * MIN))).toBe('2 days ago')
    expect(relativeTime(ago(400 * 24 * 60 * MIN))).toBe('1 year ago')
  })

  it('untilTime', () => {
    expect(untilTime(null)).toBe('')
    expect(untilTime(ago(MIN))).toBe('now')
    expect(untilTime(ahead(15 * MIN))).toBe('in 15 min')
    expect(untilTime(ahead(120 * MIN))).toBe('in 2 h')
    expect(untilTime(ahead(135 * MIN))).toBe('in 2 h 15 min')
    expect(untilTime(ahead(3 * 24 * 60 * MIN))).toBe('in 3 days')
  })
})

describe('shellArg / commandLine', () => {
  it('leaves plain words and <placeholders> as they are', () => {
    expect(shellArg('work')).toBe('work')
    expect(shellArg('--copy-config')).toBe('--copy-config')
    expect(shellArg('<name>')).toBe('<name>')
  })

  it('quotes anything else and escapes double quotes', () => {
    expect(shellArg('a b')).toBe('"a b"')
    expect(shellArg('say "hi"')).toBe('"say \\"hi\\""')
  })

  it('prefixes the command', () => {
    expect(commandLine(['run', 'work', '-p', 'hello world'])).toBe('claude-instances run work -p "hello world"')
  })
})

describe('tildePath', () => {
  it('shortens paths under home, ignoring case', () => {
    expect(tildePath('C:\\Users\\Me\\.claude-instances\\work', 'c:\\users\\me')).toBe('~\\.claude-instances\\work')
    expect(tildePath('/home/me/.claude', '/home/me')).toBe('~/.claude')
    expect(tildePath('/opt/x', '/home/me')).toBe('/opt/x')
    expect(tildePath('/opt/x', undefined)).toBe('/opt/x')
  })
})

describe('nameHue / planLabel', () => {
  it('nameHue is stable and in range', () => {
    expect(nameHue('work')).toBe(nameHue('work'))
    for (const n of ['a', 'work', 'personal', 'client-a']) {
      expect(nameHue(n)).toBeGreaterThanOrEqual(0)
      expect(nameHue(n)).toBeLessThan(360)
    }
  })

  it('planLabel title-cases plan ids', () => {
    expect(planLabel(null)).toBeNull()
    expect(planLabel('pro')).toBe('Pro')
    expect(planLabel('max_20x')).toBe('Max 20x')
  })
})
