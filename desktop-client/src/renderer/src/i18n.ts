// The language of the UI. Texts are written in English in the code, and that
// English text is the key of its translations in locales/<code>.json:
//
//   t('Opened {name} in a new terminal', { name })
//   tn(n, '{n} session', '{n} sessions')       the form for a number
//   rich('Run {command} first', { command: <Mono>ls</Mono> })
//   msg('Logged in')                           only marks a text, for t(variable) later
//
// i18n.test.ts finds these calls and checks that every language has the texts.

import { createElement, Fragment, type ReactNode } from 'react'
import { isRtl, type Language } from '../../shared/languages'
import ar from './locales/ar.json'
import da from './locales/da.json'
import de from './locales/de.json'
import es from './locales/es.json'
import fi from './locales/fi.json'
import fr from './locales/fr.json'
import is from './locales/is.json'
import it from './locales/it.json'
import ja from './locales/ja.json'
import nb from './locales/nb.json'
import nl from './locales/nl.json'
import pl from './locales/pl.json'
import ptBR from './locales/pt-BR.json'
import ptPT from './locales/pt-PT.json'
import ro from './locales/ro.json'
import sv from './locales/sv.json'
import zhCN from './locales/zh-CN.json'
import { MESSAGES } from './messages'

/** One text, or its forms for a number (the categories of Intl.PluralRules). */
export type Translation = string | Partial<Record<Intl.LDMLPluralRule, string>>
export type Catalog = Record<string, Translation>

export const CATALOGS: Record<Exclude<Language, 'en'>, Catalog> = {
  ar,
  da,
  de,
  es,
  fi,
  fr,
  is,
  it,
  ja,
  nb,
  nl,
  pl,
  'pt-BR': ptBR,
  'pt-PT': ptPT,
  ro,
  sv,
  'zh-CN': zhCN
}

let current: Language = 'en'

/** Called by the store before anything is drawn in that language. */
export function setLanguage(language: Language): void {
  current = language
}

export function language(): Language {
  return current
}

/**
 * For dates and times: the computer's own format when it is in the language of
 * the app. Electron has no Icelandic formats, and would use the computer's.
 */
export function dateLocale(): string {
  if (current === 'is') return 'en-GB'
  const system = typeof navigator === 'undefined' ? '' : navigator.language
  return system.split('-')[0] === current.split('-')[0] ? system : current
}

/** "3 hours ago", and "in 3 days" for a positive number. */
export function relative(n: number, unit: 'minute' | 'hour' | 'day' | 'month' | 'year'): string {
  if (current !== 'is') return new Intl.RelativeTimeFormat(current).format(n, unit)
  const form = new Intl.PluralRules('is').select(Math.abs(n)) === 'one' ? 0 : 1
  if (n > 0) {
    const ahead = { minute: ['mínútu', 'mínútur'], hour: ['klukkustund', 'klukkustundir'], day: ['dag', 'daga'], month: ['mánuð', 'mánuði'], year: ['ár', 'ár'] }
    return `eftir ${n} ${ahead[unit][form]}`
  }
  const ago = { minute: ['mínútu', 'mínútum'], hour: ['klukkustund', 'klukkustundum'], day: ['degi', 'dögum'], month: ['mánuði', 'mánuðum'], year: ['ári', 'árum'] }
  return `fyrir ${-n} ${ago[unit][form]}`
}

/**
 * A name, path or size keeps its own direction inside Arabic text: these
 * invisible characters isolate it.
 */
export function isolate(text: string): string {
  return isRtl(current) ? `\u2068${text}\u2069` : text
}

type Params = Record<string, string | number>

const PLACEHOLDER = /\{(\w+)\}/

function lookup(key: string): Translation | undefined {
  return current === 'en' ? undefined : CATALOGS[current][key]
}

function fill(text: string, params: Params | undefined): string {
  if (!params) return text
  return text.replace(new RegExp(PLACEHOLDER, 'g'), (all, name: string) => (name in params ? isolate(String(params[name])) : all))
}

export function msg(text: string): string {
  return text
}

export function t(text: string, params?: Params): string {
  const found = lookup(text)
  return fill(typeof found === 'string' ? found : text, params)
}

/** The text for a number, which is also the parameter `n`. The plural is the key. */
export function tn(n: number, one: string, other: string, params?: Params): string {
  const found = lookup(other)
  const rule = new Intl.PluralRules(current).select(n)
  const text = typeof found === 'object' ? (found[rule] ?? found.other ?? other) : (found ?? (n === 1 ? one : other))
  return fill(text, { n, ...params })
}

/** A text with elements in it, such as a command in another font. */
export function rich(text: string, params: Record<string, ReactNode>): ReactNode {
  const parts = t(text).split(new RegExp(PLACEHOLDER, 'g'))
  // Every second part is the name of a placeholder.
  return createElement(Fragment, null, ...parts.map((p, i) => (i % 2 === 0 ? p : p in params ? params[p] : `{${p}}`)))
}

// ---- messages of the main process ------------------------------------------------

const PATTERNS = MESSAGES.map((template) => {
  const parts = template.split(new RegExp(PLACEHOLDER, 'g'))
  const names = parts.filter((_p, i) => i % 2 === 1)
  const source = parts.map((p, i) => (i % 2 === 1 ? '([\\s\\S]+)' : p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('')
  return { template, names, pattern: new RegExp(`^${source}$`) }
})

/**
 * Translates a message that arrives in English, such as an error of the main
 * process. What is not in messages.ts (the output of ai-instances and of the
 * AIs, or an error of the system) stays as it is.
 */
export function tm(text: string): string {
  if (current === 'en') return text
  for (const { template, names, pattern } of PATTERNS) {
    const m = pattern.exec(text)
    if (!m) continue
    // The reason inside a message can be one of them too.
    return t(template, Object.fromEntries(names.map((name, i) => [name, name === 'error' ? tm(m[i + 1]) : m[i + 1]])))
  }
  return text
}
