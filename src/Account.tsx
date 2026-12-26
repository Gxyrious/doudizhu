import { useTranslation } from 'react-i18next'
import { LanguagePicker } from './LanguagePicker'
import type { MessageCode } from '../shared/messages'
import { useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import type { Account } from '../shared/protocol'
import { api, requestIssue } from './api'
import { CardFan } from './Lobby'
import { joinCode } from './model'

export function SignIn({ onSuccess }: { onSuccess: (account: Account) => void }) {
  const { t } = useTranslation()
  const [register, mode] = useState(false)
  const [username, name] = useState('')
  const [password, secret] = useState('')
  const [visible, show] = useState(false)
  const [busy, working] = useState(false)
  const [error, fail] = useState<MessageCode | null>(null)
  const code = joinCode()
  return (
    <main className="auth-page">
      <div className="auth-body">
        <section className="auth-brand">
          <CardFan />
          <h1>{t('common.app')}</h1>
        </section>
        <form
          className="stack auth-form"
          onSubmit={async (e) => {
            e.preventDefault()
            if (busy) return
            fail(null)
            working(true)
            try {
              onSuccess(await api<Account>(register ? 'register' : 'login', { username, password }))
            } catch (error) {
              fail(requestIssue(error))
            } finally {
              working(false)
            }
          }}
        >
          <div className="auth-tabs" role="group" aria-label={t('auth.actions')}>
            {[false, true].map((value) => (
              <button
                type="button"
                key={String(value)}
                disabled={busy}
                aria-pressed={register === value}
                onClick={() => {
                  mode(value)
                  fail(null)
                }}
              >
                {value ? t('auth.register') : t('auth.signIn')}
              </button>
            ))}
            <LanguagePicker />
          </div>
          {code && <p className="join-target">{t('common.roomNumber', { code })}</p>}
          <label>
            {t('auth.username')}
            <input
              name="username"
              autoComplete="username"
              value={username}
              onChange={(e) => name(e.target.value)}
              placeholder={t('auth.usernameHint')}
              required
            />
          </label>
          <div>
            <label htmlFor="password">{t('auth.password')}</label>
            <div className="password-input">
              <input
                id="password"
                name="password"
                type={visible ? 'text' : 'password'}
                autoComplete={register ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => secret(e.target.value)}
                placeholder={t('auth.passwordHint')}
                required
              />
              <button
                type="button"
                aria-label={visible ? t('auth.hide') : t('auth.show')}
                onClick={() => show(!visible)}
              >
                {visible ? <EyeOff /> : <Eye />}
              </button>
            </div>
            {error && (
              <p className="form-error" role="alert">
                {t(`message.${error}`)}
              </p>
            )}
          </div>
          <button className="game-btn primary" disabled={busy || !username.trim() || !password}>
            {busy ? t('auth.busy') : register ? t('auth.create') : t('auth.submit')}
          </button>
        </form>
      </div>
    </main>
  )
}
