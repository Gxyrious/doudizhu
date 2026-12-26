import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import { isLocale, locales, preferredLocale, resources } from './locales'
import { read, save } from './model'

const locale = preferredLocale(read('locale', null), navigator.languages)

i18n.on('languageChanged', (language) => {
  if (!isLocale(language)) return
  document.documentElement.lang = language
  document.title = resources[language].translation.common.page
})

void i18n.use(initReactI18next).init({
  resources,
  lng: locale,
  supportedLngs: locales,
  fallbackLng: 'en',
  load: 'currentOnly',
  initAsync: false,
  interpolation: { escapeValue: false },
})

export function changeLocale(language: string) {
  if (!isLocale(language)) return
  save('locale', language)
  void i18n.changeLanguage(language)
}
