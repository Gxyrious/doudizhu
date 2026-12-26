import en from '../locales/en.json' with { type: 'json' }
import ja from '../locales/ja.json' with { type: 'json' }
import zhCN from '../locales/zh-CN.json' with { type: 'json' }
import zhTW from '../locales/zh-TW.json' with { type: 'json' }

export const resources = {
  'zh-CN': { translation: zhCN },
  'zh-TW': { translation: zhTW },
  en: { translation: en },
  ja: { translation: ja },
} satisfies Record<string, { translation: typeof en }>

export type Locale = keyof typeof resources
export const locales = Object.keys(resources) as Locale[]

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && Object.hasOwn(resources, value)
}

function matchLocale(tag: string): Locale | undefined {
  const [language, ...parts] = tag.toLowerCase().replaceAll('_', '-').split('-')
  if (language === 'zh' || language === 'cmn') {
    if (parts.includes('hans')) return 'zh-CN'
    return parts.some((part) => ['hant', 'tw', 'hk', 'mo'].includes(part)) ? 'zh-TW' : 'zh-CN'
  }
  return isLocale(language) ? language : undefined
}

export function preferredLocale(saved: unknown, preferences: readonly string[]): Locale {
  if (isLocale(saved)) return saved
  for (const tag of preferences) {
    const match = matchLocale(tag)
    if (match) return match
  }
  return 'en'
}

export function selectVoice<T extends Pick<SpeechSynthesisVoice, 'lang' | 'localService'>>(
  language: string,
  voices: readonly T[],
): T | undefined {
  const locale = matchLocale(language)
  if (!locale) return
  let alternative: T | undefined
  for (const voice of voices) {
    if (!voice.localService) continue
    const match = matchLocale(voice.lang)
    if (match === locale) return voice
    if (locale.startsWith('zh-') && match?.startsWith('zh-')) alternative ??= voice
  }
  return alternative
}

declare module 'i18next' {
  interface CustomTypeOptions {
    resources: { translation: typeof en }
    strictKeyChecks: true
  }
}
