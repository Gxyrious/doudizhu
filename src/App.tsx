import { useTranslation } from 'react-i18next'
import { LanguagePicker } from './LanguagePicker'
import type { MessageCode } from '../shared/messages'
import { useCallback, useEffect, useRef, useState } from 'react'
import { MotionConfig } from 'motion/react'
import { getSettings, joinCode, save, type Panel, type Settings } from './model'
import type { Account } from '../shared/protocol'
import { SignIn } from './Account'
import { api } from './api'
import { useRoom } from './useRoom'
import { useSound } from './audio'
import { Lobby, Waiting } from './Lobby'
import { Table } from './Table'
import { Dialogs } from './Dialogs'
import { FinalScores } from './Settlement'

export default function App() {
  const { t } = useTranslation()
  const [account, setAccount] = useState<Account | null>()
  const [retry, setRetry] = useState(0)
  const [error, setError] = useState(false)
  const expired = useCallback(() => setAccount(null), [])
  useEffect(() => {
    let current = true
    setError(false)
    api<Account | null>('me')
      .then((data) => {
        if (current) setAccount(data)
      })
      .catch(() => {
        if (current) setError(true)
      })
    return () => {
      current = false
    }
  }, [retry])
  if (account === undefined)
    return (
      <main className="connection-page" role="status">
        {error && <LanguagePicker />}
        {error ? (
          <>
            <p>{t('common.connectError')}</p>
            <button className="game-btn" onClick={() => setRetry((n) => n + 1)}>
              {t('common.retry')}
            </button>
          </>
        ) : (
          t('common.connecting')
        )}
      </main>
    )
  if (!account) return <SignIn onSuccess={setAccount} />
  return <GameClient key={account.id} profile={account} updateProfile={setAccount} expired={expired} />
}
function GameClient({
  profile,
  updateProfile,
  expired,
}: {
  profile: Account
  updateProfile: (p: Account) => void
  expired: () => void
}) {
  const { t } = useTranslation()
  const [settings, setSettings] = useState(getSettings)
  const [alert, setAlert] = useState<{ message: MessageCode; code?: string } | null>(null)
  const notice = alert ? t(`message.${alert.message}`, { code: alert.code }) : ''
  const [panel, open] = useState<Panel>(joinCode() ? 'join' : null)
  const timer = useRef<number>(0)
  const notify = useCallback((message: MessageCode, code?: string) => {
    setAlert({ message, code })
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setAlert(null), 2500)
  }, [])
  const { view, online, restoring, send, offset, stats, report, dismissReport } = useRoom(
    notify,
    profile,
    expired,
  )
  useSound(settings, view)
  const updateSettings = (s: Settings) => {
    setSettings(s)
    save('settings', s)
  }
  const controls = {
    open,
    muted: settings.muted,
    mute: () => updateSettings({ ...settings, muted: !settings.muted }),
    notify,
    send,
  }
  const activePanel = report ? null : view?.vote ? 'vote' : panel
  const scene = report
    ? 'final'
    : view?.vote
      ? 'vote'
      : !view
        ? 'lobby'
        : !view.board
          ? 'room'
          : view.board.result
            ? 'result'
            : 'table'
  useEffect(() => {
    open(scene === 'lobby' && joinCode() ? 'join' : null)
    if (scene === 'result') {
      const timer = setTimeout(() => open('result'), 220)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [scene])
  useEffect(() => {
    if ((view || (!report && panel !== 'join')) && joinCode())
      history.replaceState(null, '', location.pathname)
  }, [panel, view, report])
  return (
    <MotionConfig reducedMotion={settings.reduced ? 'always' : 'never'}>
      <div className={'app' + (settings.reduced ? ' reduced' : '')}>
        {report ? (
          <FinalScores
            report={report}
            dismiss={() => {
              dismissReport()
              if (joinCode()) open('join')
            }}
          />
        ) : !view ? (
          <Lobby {...controls} profile={profile} online={online} stats={stats} />
        ) : view.board ? (
          <Table
            {...controls}
            blocked={!!activePanel || !online || restoring}
            key={view.code + '-' + view.round}
            view={view}
            offset={offset}
          />
        ) : (
          <Waiting {...controls} view={view} />
        )}
        {activePanel && (
          <Dialogs
            key={activePanel}
            panel={activePanel}
            offset={offset}
            {...{
              open,
              view,
              profile,
              updateProfile,
              expired,
              settings,
              updateSettings,
              stats,
              send,
              notice,
            }}
          />
        )}
        {notice && !activePanel && (
          <div role="status" className="toast">
            {notice}
          </div>
        )}
        {((view && !online) || restoring) && (
          <div role="status" className="connecting">
            <div>{t('common.restoring')}</div>
          </div>
        )}
      </div>
    </MotionConfig>
  )
}
