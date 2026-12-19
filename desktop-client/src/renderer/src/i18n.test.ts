/// <reference types="node" />

import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { ACTION_GROUPS, ACTIONS } from '../../shared/actions'
import { LANGUAGE_IDS, resolveLanguage, type Language } from '../../shared/languages'
import { formatSize, relativeTime, untilTime } from './format'
import { CATALOGS, setLanguage, t, tm, tn } from './i18n'
import { MESSAGES } from './messages'

const here = dirname(fileURLToPath(import.meta.url))
const src = join(here, '..', '..')

function read(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.') && !/^i18n\.ts$/.test(f))
    .map((f) => readFileSync(join(dir, f), 'utf8'))
}

/** The text of a literal as it is in the code. */
const unquote = (literal: string): string => literal.slice(1, -1).replace(/\\(.)/g, '$1')
const STRING = `'(?:[^'\\\\\\n]|\\\\.)*'|"(?:[^"\\\\\\n]|\\\\.)*"`

/** Every English text the app can show, and whether it has forms for a number. */
function usedTexts(): Map<string, 'text' | 'number'> {
  const used = new Map<string, 'text' | 'number'>()
  for (const code of read(here)) {
    for (const [, literal] of code.matchAll(new RegExp(`(?<![\\w.$])(?:t|msg|rich)\\(\\s*(${STRING})`, 'g'))) used.set(unquote(literal), 'text')
    for (const [, plural] of code.matchAll(new RegExp(`(?<![\\w.$])tn\\([^'"]*(?:${STRING}),\\s*(${STRING})`, 'g'))) used.set(unquote(plural), 'number')
  }
  // Texts of src/shared, which the UI translates when it shows them.
  const shared = [
    ...MESSAGES,
    ...ACTION_GROUPS,
    ...ACTIONS.flatMap((a) => [a.label, a.description, a.confirm ?? '', a.done ?? ''])
  ]
  for (const text of shared) if (text) used.set(text, 'text')
  return used
}

const placeholders = (text: string): string[] => [...new Set(text.match(/\{\w+\}/g) ?? [])].sort()

afterEach(() => setLanguage('en'))

describe('translations', () => {
  const used = usedTexts()
  const languages = LANGUAGE_IDS.filter((l): l is Exclude<Language, 'en'> => l !== 'en')

  it('finds the texts in the code', () => {
    expect(used.size).toBeGreaterThan(300)
    expect(used.get('Create instance')).toBe('text')
    expect(used.get('{n} instances running')).toBe('number')
  })

  it('leaves no text of the UI outside t()', () => {
    const found = readdirSync(join(here, 'components'), { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.tsx'))
      .flatMap((f) =>
        readFileSync(join(here, 'components', f), 'utf8')
          .split(/\r?\n/)
          // A line of JSX with only words on it, or an attribute with a sentence.
          .filter((line) => /^\s+(?:[A-Z][\w.,’'-]*(?: [\w.,’'-]+)+|[A-Z]{2,})$/.test(line) || /(?:title|label|placeholder|description|hint)="[A-Z]\w* [a-z]/.test(line))
          .map((line) => `${f}: ${line.trim()}`)
      )
    expect(found).toEqual([])
  })

  it.each(languages)('%s has every text, and no other', (language) => {
    const keys = Object.keys(CATALOGS[language])
    expect([...used.keys()].filter((k) => !keys.includes(k))).toEqual([])
    expect(keys.filter((k) => !used.has(k))).toEqual([])
  })

  it.each(languages)('%s keeps the placeholders, and has the forms its numbers need', (language) => {
    const rules = new Intl.PluralRules(language)
    const needed = new Set(['other', ...Array.from({ length: 200 }, (_, n) => rules.select(n))])
    for (const [key, value] of Object.entries(CATALOGS[language])) {
      const isNumber = used.get(key) === 'number'
      expect(typeof value, key).toBe(isNumber ? 'object' : 'string')
      if (typeof value === 'object') expect(new Set(Object.keys(value)), key).toEqual(needed)
      for (const text of typeof value === 'string' ? [value] : Object.values(value)) {
        expect(text.trim(), key).not.toBe('')
        expect(placeholders(text), key).toEqual(placeholders(key))
      }
    }
  })
})

describe('messages of the main process', () => {
  it('are still in the code they come from', () => {
    // `${...}` and {name} both become {}. Braces do not nest inside the ones used here.
    const code = [...read(join(src, 'main')), ...read(join(src, 'shared'))].join('\n').replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, '{}')
    const missing = MESSAGES.filter((m) => !code.includes(m.replace(/\{\w+\}/g, '{}')))
    expect(missing).toEqual([])
  })
})

describe('tm', () => {
  it('translates a message and the values in it', () => {
    setLanguage('pt-PT')
    expect(tm('Enter a name')).toBe(t('Enter a name'))
    expect(tm("'code' is reserved, pick another name")).toContain('code')
    expect(tm('Usage is unavailable right now (HTTP 503).')).toBe(t('Usage is unavailable right now (HTTP {status}).', { status: 503 }))
  })

  it('keeps names and paths in their own direction in Arabic', () => {
    setLanguage('ar')
    expect(tm('Folder not found: C:\\code\\a')).toContain('\u2068C:\\code\\a\u2069')
  })

  it('leaves what it does not know as it is', () => {
    setLanguage('de')
    expect(tm('exit status 3')).toBe('exit status 3')
  })
})

describe('tn', () => {
  const form = (language: Language, n: number): string => {
    setLanguage(language)
    return tn(n, '{n} session.', '{n} sessions.')
  }

  it('picks the form of the language', () => {
    expect([form('en', 1), form('en', 2)]).toEqual(['1 session.', '2 sessions.'])
    expect(new Set([form('pl', 1), form('pl', 2), form('pl', 5)].map((s) => s.replace(/\d+/, ''))).size).toBe(3)
    // French counts 0 as one.
    expect(form('fr', 0).replace('0', '1')).toBe(form('fr', 1))
  })
})

describe('Icelandic', () => {
  it('has its own times and forms, because Electron does not know them', () => {
    setLanguage('is')
    const ago = (minutes: number): string => relativeTime(new Date(Date.now() - minutes * 60_000).toISOString())
    expect(ago(1)).toBe('fyrir 1 mínútu')
    expect(ago(21)).toBe('fyrir 21 mínútu')
    expect(ago(11)).toBe('fyrir 11 mínútum')
    expect(ago(180)).toBe('fyrir 3 klukkustundum')
    expect(untilTime(new Date(Date.now() + 3 * 24 * 60 * 60_000).toISOString())).toBe('eftir 3 daga')
    expect(tn(21, '{n} session.', '{n} sessions.')).toBe('21 lota.')
    expect(tn(11, '{n} session.', '{n} sessions.')).toBe('11 lotur.')
  })
})

describe('Arabic', () => {
  it('keeps the unit of a size after its number', () => {
    setLanguage('ar')
    expect(formatSize(1536)).toBe('\u2068\u200e1.5 KB\u2069')
  })
})

describe('resolveLanguage', () => {
  it('follows the computer, in its order', () => {
    expect(resolveLanguage('system', ['pt-PT', 'en'])).toBe('pt-PT')
    expect(resolveLanguage('system', ['pt-br'])).toBe('pt-BR')
    expect(resolveLanguage('system', ['pt-AO'])).toBe('pt-PT')
    expect(resolveLanguage('system', ['de-AT', 'fr'])).toBe('de')
    expect(resolveLanguage('system', ['ko', 'es-MX'])).toBe('es')
    expect(resolveLanguage('system', ['en-GB', 'fr'])).toBe('en')
    expect(resolveLanguage('system', ['ko'])).toBe('en')
    expect(resolveLanguage('system', ['nn-NO'])).toBe('nb')
    expect(resolveLanguage('system', ['zh-Hans-SG'])).toBe('zh-CN')
    expect(resolveLanguage('system', ['zh'])).toBe('zh-CN')
    expect(resolveLanguage('system', ['zh-TW', 'ja'])).toBe('ja')
  })

  it('a chosen language wins', () => {
    expect(resolveLanguage('ro', ['de'])).toBe('ro')
  })
})
