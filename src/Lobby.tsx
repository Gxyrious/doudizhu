import { useTranslation } from 'react-i18next'
import { displayName } from './labels'
import { LanguagePicker } from './LanguagePicker'
import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  BookOpen,
  Check,
  Copy,
  DoorOpen,
  Expand,
  History,
  Minimize,
  Pencil,
  Play,
  Plus,
  Settings,
  Share2,
  UsersRound,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { motion } from 'motion/react'
import type { Profile, RoomView, Totals } from '../shared/protocol'
import type { Open } from './model'
import type { Notify, Send } from './useRoom'
import { Avatar } from './Avatar'
import { Face } from './Cards'

type Controls = { open: Open; muted: boolean; mute: () => void; notify: Notify }

export function Utilities({ open, muted, mute, notify }: Controls) {
  const { t } = useTranslation()
  const [full, setFull] = useState(!!document.fullscreenElement)
  useEffect(() => {
    const change = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', change)
    return () => document.removeEventListener('fullscreenchange', change)
  }, [])
  async function expand() {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen()
      else await document.exitFullscreen()
    } catch {
      notify('noFullscreen')
    }
  }
  return (
    <div className="controls">
      <button
        className="round"
        aria-label={t('dialog.rules')}
        title={t('dialog.rules')}
        onClick={() => open('rules')}
      >
        <BookOpen />
      </button>
      <button
        className="round"
        aria-label={muted ? t('settings.unmute') : t('settings.mute')}
        title={muted ? t('settings.unmute') : t('settings.mute')}
        onClick={mute}
      >
        {muted ? <VolumeX /> : <Volume2 />}
      </button>
      <button
        className="round"
        aria-label={t('settings.open')}
        title={t('settings.open')}
        onClick={() => open('sound')}
      >
        <Settings />
      </button>
      {document.fullscreenEnabled && (
        <button
          className="round fullscreen"
          onClick={expand}
          title={t('settings.fullscreen')}
          aria-label={t('settings.fullscreen')}
        >
          {full ? <Minimize /> : <Expand />}
        </button>
      )}
    </div>
  )
}

export function CardFan() {
  return (
    <div className="fan" aria-hidden>
      <div className="fan-card ace-hearts">
        <Face card={45} />
      </div>
      <div className="fan-card ace-diamonds">
        <Face card={47} />
      </div>
      <div className="fan-card ace-spades">
        <Face card={44} />
      </div>
    </div>
  )
}

type LobbyProps = Controls & {
  profile: Profile
  stats: Totals
  online: boolean
  send: Send
}
export function Lobby({ profile, stats, online, send, ...controls }: LobbyProps) {
  const { t, i18n } = useTranslation()
  const { open } = controls
  const [busy, setBusy] = useState(false)
  async function start() {
    setBusy(true)
    await send({ type: 'create', solo: true })
    setBusy(false)
  }
  return (
    <motion.main className="lobby" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <div className="topbar">
        <button
          className="profile"
          aria-label={t('lobby.account')}
          title={t('lobby.account')}
          onClick={() => open('profile')}
        >
          <Avatar id={profile.avatar} />
          <span className="identity">
            <strong>
              <bdi title={profile.name}>{profile.name}</bdi>
              <Pencil />
            </strong>
            <span title={t('lobby.allPoints')}>
              {t('common.score', { points: stats.points.toLocaleString(i18n.language) })}
            </span>
          </span>
        </button>
        <div className="tools">
          <button className="mini records-link" onClick={() => open('records')}>
            <History />
            {t('dialog.records')}
          </button>
          <Utilities {...controls} />
        </div>
      </div>
      <div className="stage">
        <CardFan />
        <section className="menu">
          <h1>{t('common.app')}</h1>
          <div className="menu-actions">
            <button
              className="game-btn primary quick"
              disabled={busy}
              onClick={() => void start()}
              aria-label={t('lobby.play')}
              title={t('lobby.practiceHint')}
            >
              <Play fill="currentColor" />
              {t('lobby.play')}
            </button>
            <div className="social">
              <button className="game-btn" disabled={busy} onClick={() => open('create')}>
                <Plus />
                {t('dialog.create')}
              </button>
              <button className="game-btn" disabled={busy} onClick={() => open('join')}>
                <DoorOpen />
                {t('dialog.join')}
              </button>
            </div>
          </div>
        </section>
      </div>
      <div className="lobby-foot">
        <LanguagePicker />
        <span className={'network' + (online ? '' : ' offline')}>
          {online ? t('common.connected') : t('common.connecting')}
        </span>
      </div>
    </motion.main>
  )
}

export type ScreenProps = Controls & { view: RoomView; send: Send }
export function Waiting({ view, send, ...controls }: ScreenProps) {
  const { t } = useTranslation()
  const { seats, code, me, host } = view
  const owner = me === host
  const canStart = seats.every((s) => s?.online)
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      if (navigator.clipboard) await navigator.clipboard.writeText(code)
      else {
        const input = document.createElement('input')
        input.value = code
        document.body.appendChild(input)
        input.select()
        const success = document.execCommand('copy')
        input.remove()
        if (!success) throw Error()
      }
      setCopied(true)
      setTimeout(() => setCopied(false), 2200)
      controls.notify('copied')
    } catch {
      controls.notify('shareCode', code)
    }
  }
  return (
    <main className="waiting">
      <div className="topbar">
        <button className="mini leave" onClick={() => void send({ type: 'leave' })}>
          <ArrowLeft />
          {t('lobby.leave')}
        </button>
        <div className="tools">
          <button className="mini disband" onClick={() => controls.open('dissolve')}>
            {t('dialog.dissolve')}
          </button>
          <Utilities {...controls} />
        </div>
      </div>
      <section className="room-box">
        <h1>{t('common.room')}</h1>
        <div className="room-rules">
          <span>{t('lobby.rounds', { count: view.rules.rounds! })}</span>
          {view.round > 0 && <span>{t('lobby.finished', { count: view.round })}</span>}
          <span>{t('lobby.turnTime', { seconds: view.rules.turnSeconds })}</span>
          <span>{view.rules.doubling === 'forced' ? t('lobby.forced') : t('lobby.free')}</span>
          <span>{t(view.rules.counter ? 'lobby.counterOn' : 'lobby.counterOff')}</span>
          {view.rules.forceCall && <span>{t('lobby.mustBid')}</span>}
        </div>
        <div className="invite-row">
          <button className="room-code" onClick={copy} aria-label={t('lobby.copyCode')}>
            {t('common.code')} <strong data-testid="room-code">{code}</strong>
            {copied ? <Check /> : <Copy />}
          </button>
          <button className="invite-open" onClick={() => controls.open('invite')}>
            <Share2 />
            {t('dialog.invite')}
          </button>
        </div>
        <div className="seats">
          {seats.map((player, i) =>
            player ? (
              <div key={i} className={'seat' + (i === me ? ' own' : '')}>
                {owner && player.bot && (
                  <button
                    className="remove-bot"
                    aria-label={t('lobby.removeBot')}
                    onClick={() => void send({ type: 'bot', seat: i, add: false })}
                  >
                    <X />
                  </button>
                )}
                <Avatar id={player.avatar} />
                <strong title={displayName(t, player)}>{displayName(t, player)}</strong>
                <small>
                  {!player.online
                    ? t('lobby.reconnecting')
                    : player.bot
                      ? t('common.bot')
                      : i === host
                        ? t('lobby.host')
                        : t('lobby.friend')}
                  {i === me && ' · ' + t('common.me')}
                </small>
              </div>
            ) : (
              <button
                key={i}
                className="seat empty"
                disabled={!owner}
                aria-label={owner ? t('lobby.addBot') : t('lobby.waiting')}
                onClick={() => void send({ type: 'bot', seat: i, add: true })}
              >
                {owner ? <Plus /> : <UsersRound />}
                <strong>{owner ? t('lobby.addBot') : t('lobby.waiting')}</strong>
                <small>{owner ? t('lobby.orWait') : ''}</small>
              </button>
            ),
          )}
        </div>
        {owner ? (
          <button
            className="game-btn primary"
            disabled={!canStart}
            onClick={() => void send({ type: 'start' })}
          >
            {canStart ? t('lobby.start') : t('lobby.needPlayers')}
          </button>
        ) : (
          <strong className="waiting-note">{t('lobby.waitHost')}</strong>
        )}
      </section>
    </main>
  )
}
