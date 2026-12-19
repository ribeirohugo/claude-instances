// Languages of the app. Adding one takes an entry here and its texts in
// src/renderer/src/locales/<code>.json (a test checks that none is missing).

/** Each language by its own name, as the settings show them. */
export const LANGUAGES = {
  en: 'English',
  da: 'Dansk',
  de: 'Deutsch',
  es: 'Español',
  fr: 'Français',
  is: 'Íslenska',
  it: 'Italiano',
  nl: 'Nederlands',
  nb: 'Norsk (bokmål)',
  pl: 'Polski',
  'pt-BR': 'Português (Brasil)',
  'pt-PT': 'Português (Portugal)',
  ro: 'Română',
  fi: 'Suomi',
  sv: 'Svenska',
  ar: 'العربية',
  'zh-CN': '简体中文',
  ja: '日本語'
} as const

export type Language = keyof typeof LANGUAGES
export const LANGUAGE_IDS = Object.keys(LANGUAGES) as Language[]

/** Written from right to left: the whole window is mirrored. */
export function isRtl(language: Language): boolean {
  return language === 'ar'
}

/** system: the language of the computer, or English when the app does not have it. */
export type LanguageSetting = Language | 'system'

/** The language to show, from the setting and the computer's languages, best first. */
export function resolveLanguage(setting: LanguageSetting, preferred: readonly string[]): Language {
  if (setting !== 'system') return setting
  for (const wanted of preferred) {
    const tag = wanted.toLowerCase()
    const exact = LANGUAGE_IDS.find((l) => l.toLowerCase() === tag)
    if (exact) return exact
    const base = tag.split('-')[0]
    if (base === 'pt') return 'pt-PT'
    if (base === 'no' || base === 'nn') return 'nb'
    // Only Simplified Chinese: not for Taiwan, Hong Kong and Macau, which write Traditional.
    if (base === 'zh' && !/-(hant|tw|hk|mo)\b/.test(tag)) return 'zh-CN'
    const same = LANGUAGE_IDS.find((l) => l === base)
    if (same) return same
  }
  return 'en'
}
