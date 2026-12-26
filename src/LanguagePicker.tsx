import { Languages } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { changeLocale } from './i18n'
import { locales, resources } from './locales'

export function LanguagePicker({ setting = false }: { setting?: boolean }) {
  const { t, i18n } = useTranslation()
  return (
    <label className={setting ? 'language toggle' : 'language'} title={t('common.language')}>
      <Languages aria-hidden />
      {setting && <span>{t('common.language')}</span>}
      <select
        aria-label={t('common.language')}
        value={i18n.language}
        onChange={(event) => changeLocale(event.target.value)}
      >
        {locales.map((locale) => (
          <option key={locale} value={locale} lang={locale}>
            {resources[locale].translation.common.native}
          </option>
        ))}
      </select>
    </label>
  )
}
