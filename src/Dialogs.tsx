import { useTranslation } from 'react-i18next'
import type { MessageCode } from '../shared/messages'
import { displayName, roundName } from './labels'
import { LanguagePicker } from './LanguagePicker'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Crown, LogOut, Sparkles, Trophy, Volume2, X } from 'lucide-react'
import { motion } from 'motion/react'
import { QRCodeSVG } from 'qrcode.react'
import { avatars, type Account, type Totals, type HistoryPage, type RoomView } from '../shared/protocol'
import { multiplier, stake } from '../shared/game'
import { Avatar } from './Avatar'
import { CreateRoom, Dissolve, Vote } from './RoomTools'
import { localVoice, say, sound } from './audio'
import { joinCode, signed, localArchive, type Open, type Panel, type Settings } from './model'
import { api, requestIssue } from './api'
import type { Send } from './useRoom'

type DialogProps = {
  panel: NonNullable<Panel>
  offset: number
  open: Open
  view: RoomView | null
  profile: Account
  updateProfile: (p: Account) => void
  expired: () => void
  settings: Settings
  updateSettings: (s: Settings) => void
  stats: Totals
  send: Send
}
function Sheet({
  title,
  close,
  children,
  kind,
}: {
  title: string
  close: () => void
  children: ReactNode
  kind: string
}) {
  const { t } = useTranslation()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={'sheet ' + kind}
      aria-labelledby="dialog-title"
      onCancel={(e) => {
        e.preventDefault()
        if (kind !== 'vote') close()
      }}
      onClick={(e) => {
        if (kind !== 'vote' && e.target === ref.current) close()
      }}
    >
      <div className="sheet-inner">
        <header>
          <h2 id="dialog-title">{title}</h2>
          {kind !== 'vote' && (
            <button className="close" aria-label={t('common.close')} onClick={close}>
              <X />
            </button>
          )}
        </header>
        <div className="sheet-content">{children}</div>
      </div>
    </dialog>
  )
}

function Personal({ profile, updateProfile, open, expired }: DialogProps) {
  const { t } = useTranslation()
  const [avatar, setAvatar] = useState(profile.avatar)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<MessageCode | null>(null)
  const save = async (logout: boolean) => {
    if (busy) return
    setBusy(true)
    try {
      if (logout) {
        await api('logout', {})
        expired()
      } else updateProfile(await api<Account>('avatar', { avatar }))
      open(null)
    } catch (error) {
      setError(requestIssue(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        void save(false)
      }}
    >
      <div className="account-row">
        <Avatar id={avatar} />
        <strong>{profile.name}</strong>
      </div>
      <fieldset>
        <legend>{t('auth.avatar')}</legend>
        <div className="picker">
          {avatars.map((a, i) => (
            <button
              type="button"
              key={i}
              aria-label={t(`avatar.${a}`)}
              aria-pressed={avatar === i}
              onClick={() => setAvatar(i)}
            >
              <Avatar id={i} />
              {i === avatar && <Check />}
            </button>
          ))}
        </div>
      </fieldset>
      {error && (
        <p className="form-error" role="alert">
          {t(`message.${error}`)}
        </p>
      )}
      <div className="dialog-actions">
        <button type="button" className="game-btn" disabled={busy} onClick={() => void save(true)}>
          <LogOut />
          {t('auth.signOut')}
        </button>
        <button className="game-btn primary" disabled={busy}>
          {t('common.save')}
        </button>
      </div>
    </form>
  )
}

function Join({ send, open }: DialogProps) {
  const { t } = useTranslation()
  const [code, setCode] = useState(joinCode)
  const [busy, setBusy] = useState(false)
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault()
        if (busy || code.length !== 6) return
        setBusy(true)
        if (await send({ type: 'join', code })) {
          open(null)
        }
        setBusy(false)
      }}
    >
      <label>
        {t('common.code')}
        <input
          autoComplete="off"
          className="code"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          placeholder={t('room.codeHint')}
          inputMode="numeric"
          pattern="[0-9]{6}"
          required
        />
      </label>
      <button className="game-btn primary" disabled={busy || code.length !== 6}>
        {t('dialog.join')}
      </button>
    </form>
  )
}

function Invite({ code }: { code: string }) {
  const { t } = useTranslation()
  const url = location.origin + '/?room=' + code
  const local = /^(localhost|127\..*|\[::1\]|0\.0\.0\.0)$/.test(location.hostname)
  const link = useRef<HTMLInputElement>(null)
  const [text, setText] = useState<'copy' | 'copied' | 'copyManually'>('copy')
  async function copy() {
    try {
      link.current?.select()
      if (navigator.clipboard) await navigator.clipboard.writeText(url)
      else if (!document.execCommand('copy')) throw Error()
      setText('copied')
    } catch {
      setText('copyManually')
    }
  }
  return (
    <div className="invitation">
      <strong>{t('room.codeNumber', { code })}</strong>
      {local ? (
        <p>{t('room.localInvite')}</p>
      ) : (
        <>
          <QRCodeSVG title={t('room.scan')} value={url} level="M" marginSize={4} size={192} />
          <p>{t('room.share')}</p>
          <input
            readOnly
            aria-label={t('room.link')}
            value={url}
            ref={link}
            onFocus={(e) => e.target.select()}
          />
          <button className="game-btn primary" onClick={copy}>
            {t(`room.${text}`)}
          </button>
        </>
      )}
    </div>
  )
}

function Preferences({ settings: s, updateSettings: set }: DialogProps) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const [hasVoice, setHasVoice] = useState(() => !!localVoice(language))
  useEffect(() => {
    const update = () => setHasVoice(!!localVoice(language))
    update()
    window.speechSynthesis?.addEventListener('voiceschanged', update)
    return () => window.speechSynthesis?.removeEventListener('voiceschanged', update)
  }, [language])
  const sliders = [
    ['effects', t('settings.effects')],
    ['voice', t('settings.voice')],
  ] as const
  return (
    <div className="stack prefs">
      <LanguagePicker setting />
      {sliders.map(([key, name]) => (
        <label className="slider" key={key}>
          <Volume2 />
          {name}
          <input
            type="range"
            min="0"
            max="100"
            aria-label={name}
            value={s[key]}
            onChange={(e) => set({ ...s, [key]: Number(e.target.value), muted: false })}
            onPointerUp={() => (key === 'voice' ? say(t('action.call'), language) : sound('click'))}
          />
          <output>{s[key]}</output>
        </label>
      ))}
      {!hasVoice && <p className="help">{t('settings.noVoice')}</p>}
      <label className="toggle">
        {t('settings.muteAll')}
        <input type="checkbox" checked={s.muted} onChange={() => set({ ...s, muted: !s.muted })} />
      </label>
      <label className="toggle">
        {t('settings.reduced')}
        <input type="checkbox" checked={s.reduced} onChange={() => set({ ...s, reduced: !s.reduced })} />
      </label>
    </div>
  )
}

function Rules() {
  const { t } = useTranslation()
  return (
    <div className="reading">
      <h3>{t('rules.bidding')}</h3>
      <p>{t('rules.deal')}</p>
      <p>{t('rules.bid')}</p>
      <p>{t('rules.force')}</p>
      <h3>{t('rules.rooms')}</h3>
      <p>{t('rules.turns')}</p>
      <p>{t('rules.limits')}</p>
      <p>{t('rules.counter')}</p>
      <p>{t('rules.votes')}</p>
      <h3>{t('rules.hands')}</h3>
      <p>{t('rules.order')}</p>
      <dl>
        <dt>{t('rules.basic')}</dt>
        <dd>{t('rules.basicText')}</dd>
        <dt>{t('rules.runs')}</dt>
        <dd>{t('rules.runsText')}</dd>
        <dt>{t('rules.plane')}</dt>
        <dd>{t('rules.planeText')}</dd>
        <dt>{t('rules.four')}</dt>
        <dd>{t('rules.fourText')}</dd>
        <dt>{t('rules.bomb')}</dt>
        <dd>{t('rules.bombText')}</dd>
      </dl>
      <h3>{t('rules.points')}</h3>
      <p>{t('rules.pointsText')}</p>
      <p>{t('rules.spring')}</p>
      <h3>{t('rules.controls')}</h3>
      <p>{t('rules.play')}</p>
      <p>{t('rules.history')}</p>
    </div>
  )
}

function Records({ stats }: { stats: Totals }) {
  const { t, i18n } = useTranslation()
  const [archive] = useState(localArchive)
  const [old, showOld] = useState(false)
  const [pages, setPages] = useState<HistoryPage[]>([])
  const [error, setError] = useState<MessageCode | null>(null)
  const [busy, loading] = useState(true)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let active = true
    loading(true)
    setError(null)
    api<HistoryPage>('records')
      .then((page) => {
        if (active) setPages([page])
      })
      .catch((err) => {
        if (active) setError(requestIssue(err))
      })
      .finally(() => {
        if (active) loading(false)
      })
    return () => {
      active = false
    }
  }, [retry])
  const before = pages.at(-1)?.before
  async function more() {
    if (busy || !before) return
    setError(null)
    loading(true)
    try {
      const page = await api<HistoryPage>('records?before=' + before)
      setPages((rows) => [...rows, page])
    } catch (err) {
      setError(requestIssue(err))
    } finally {
      loading(false)
    }
  }
  const totals = old && archive ? archive : (pages[0]?.stats ?? stats)
  const rows = old && archive ? archive.recent : pages.flatMap((p) => p.records)
  return (
    <div>
      {!!archive?.games && (
        <div className="switch-row">
          <button aria-pressed={!old} onClick={() => showOld(false)}>
            {t('records.account')}
          </button>
          <button aria-pressed={old} onClick={() => showOld(true)}>
            {t('records.archive')}
          </button>
        </div>
      )}
      <div className="totals">
        <span>
          {t('records.games')}
          <b>{totals.games}</b>
        </span>
        <span>
          {t('records.wins')}
          <b>{totals.wins}</b>
        </span>
        <span>
          {t('common.total')}
          <b>{signed(totals.points)}</b>
        </span>
      </div>
      {!rows.length && !busy && !error && (
        <div className="no-record">
          <Trophy />
          <strong>{t('records.empty')}</strong>
        </div>
      )}
      {rows.map((r) => (
        <div className="record match-record" key={r.id}>
          <small>
            {new Date(r.time).toLocaleString(i18n.language, {
              year: 'numeric',
              month: '2-digit',
              day: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </small>
          <span>
            {r.solo ? t('common.practice') : r.code + ' · ' + t('common.round', { round: r.round })} ·{' '}
            {t(`common.${r.role}`)}
          </span>
          <b className={r.points > 0 ? 'up' : 'down'}>{signed(r.points)}</b>
        </div>
      ))}
      {!old && (
        <>
          {error && (
            <p role="alert" className="form-error">
              {t(`message.${error}`)}
            </p>
          )}
          {busy ? (
            <p className="help">{t('records.loading')}</p>
          ) : before || error ? (
            <button
              className="game-btn load-more"
              onClick={() => (before ? void more() : setRetry((n) => n + 1))}
            >
              {error ? t('common.retry') : t('records.more')}
            </button>
          ) : null}
        </>
      )}
    </div>
  )
}

function Summary({ view, send, open }: { view: RoomView; send: Send; open: Open }) {
  const { t } = useTranslation()
  const g = view.board!,
    result = g.result!,
    me = view.seats[view.me]!
  const departed = view.seats.some((p) => p?.left)
  const players = [g.landlord!, (g.landlord! + 1) % 3, (g.landlord! + 2) % 3]
  return (
    <div className="summary">
      <div className="payout">
        <span>{roundName(t, view)}</span>
        {signed(result.points[view.me])}
      </div>
      <div className="reasons">
        <span>{t('common.base')}</span>
        <span>{t('score.grabs', { value: g.grabs })}</span>
        <span>{t('score.bombs', { value: g.bombs })}</span>
        {result.spring && (
          <b>
            <Sparkles />
            {t(`score.${result.spring}`)}
          </b>
        )}
        <strong>{t('score.multiplier', { value: multiplier(g) })}</strong>
      </div>
      <div className="scoreboard">
        <div>
          <span>{t('common.player')}</span>
          <span>{t('action.double')}</span>
          <span>{t('score.current')}</span>
          <span>{t('score.total')}</span>
        </div>
        {players.map((i) => {
          const p = view.seats[i]!
          return (
            <div key={i} className={i === view.me ? 'is-me' : ''}>
              <span>
                {g.landlord === i && <Crown />}
                {displayName(t, p)}
                {i === view.me ? t('common.selfTag') : p.left ? t('common.leftTag') : ''}
              </span>
              <span>{g.doubled[i] ? '×2' : '—'}</span>
              <b className={result.points[i] > 0 ? 'up' : 'down'}>{signed(result.points[i])}</b>
              <span>{signed(p.score)}</span>
            </div>
          )
        })}
      </div>
      <p className="help">
        {t('score.winner', {
          name: displayName(t, view.seats[result.winner]!),
          a: stake(g, players[1]),
          b: stake(g, players[2]),
        })}
      </p>
      {!view.solo && (
        <p className="ready-line">
          {departed
            ? t('score.vacancy')
            : t('score.ready', { count: view.seats.filter((p) => p?.ready).length })}
        </p>
      )}
      <div className="dialog-actions">
        <button className="game-btn" onClick={() => void send({ type: 'leave' })}>
          {t('common.lobby')}
        </button>
        {departed ? (
          <button className="game-btn primary" onClick={() => void send({ type: 'waiting' })}>
            {t('score.back')}
          </button>
        ) : (
          <button className="game-btn primary" onClick={() => void send({ type: 'ready' })}>
            {me.ready ? t('score.unready') : t('score.again')}
          </button>
        )}
      </div>
      <div className="summary-links">
        {!departed && !view.solo && view.host === view.me && (
          <button className="text-btn" onClick={() => void send({ type: 'waiting' })}>
            {t('score.seats')}
          </button>
        )}
        {!view.solo && (
          <button className="text-btn" onClick={() => open('dissolve')}>
            {t('dialog.dissolve')}
          </button>
        )}
      </div>
    </div>
  )
}

export function Dialogs(props: DialogProps & { notice: string }) {
  const { t } = useTranslation()
  const { panel, open, view, send } = props
  const close = () => open(panel === 'dissolve' && view?.board?.result ? 'result' : null)
  const result = panel === 'result' && view?.board?.result
  const won = result && result.points[view.me] > 0
  const title = !result
    ? t(`dialog.${panel}`)
    : view.board!.landlord === view.me
      ? t(won ? 'score.landlordWin' : 'score.landlordLoss')
      : t(won ? 'score.farmerWin' : 'score.farmerLoss')
  const style = result ? (won ? 'result victory' : 'result defeat') : panel
  return (
    <Sheet title={title} close={close} kind={panel === 'profile' ? 'personal' : style}>
      {panel === 'create' && <CreateRoom send={send} />}
      {panel === 'dissolve' && view && <Dissolve send={send} view={view} cancel={close} />}
      {panel === 'vote' && view?.vote && <Vote send={send} view={view} offset={props.offset} />}
      {panel === 'profile' && <Personal {...props} />}
      {panel === 'join' && <Join {...props} />}
      {panel === 'invite' && view && <Invite code={view.code} />}
      {panel === 'sound' && <Preferences {...props} />}
      {panel === 'rules' && <Rules />}
      {panel === 'records' && <Records stats={props.stats} />}
      {panel === 'exit' && (
        <div className="stack">
          <p className="exit-message">{view?.solo ? t('room.leavePractice') : t('room.leaveMatch')}</p>
          <div className="dialog-actions">
            <button className="game-btn" onClick={() => void send({ type: 'leave' })}>
              {t('room.exit')}
            </button>
            <button className="game-btn primary" onClick={close}>
              {t('room.resume')}
            </button>
          </div>
        </div>
      )}
      {result && <Summary view={view} send={send} open={open} />}
      {props.notice && (
        <motion.div role="status" className="toast" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          {props.notice}
        </motion.div>
      )}
    </Sheet>
  )
}
