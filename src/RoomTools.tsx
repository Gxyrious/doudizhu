import { useTranslation } from 'react-i18next'
import { displayName } from './labels'
import { useEffect, useState } from 'react'
import { ChevronDown, Check, X, Clock3 } from 'lucide-react'
import type { RoomView, MatchReport } from '../shared/protocol'
import {
  canVote,
  defaults,
  maxRounds,
  minTurnSeconds,
  maxTurnSeconds,
  type Options,
  validOptions,
  votesNeeded,
} from '../shared/room-rules'
import { signed } from './model'
import { Avatar } from './Avatar'
import type { Send } from './useRoom'

export function CreateRoom({ send }: { send: Send }) {
  const { t } = useTranslation()
  const [rounds, setRounds] = useState(String(defaults.rounds))
  const [custom, setCustom] = useState(false)
  const [counter, setCounter] = useState(defaults.counter)
  const [forceCall, setForceCall] = useState(defaults.forceCall)
  const [doubling, setDoubling] = useState<Options['doubling']>(defaults.doubling)
  const [turnSeconds, setSeconds] = useState(defaults.turnSeconds)
  const [busy, setBusy] = useState(false)
  const options = { rounds: Number(rounds), counter, forceCall, turnSeconds, doubling }
  return (
    <form
      className="stack room-form"
      onSubmit={async (e) => {
        e.preventDefault()
        if (busy || !validOptions(options)) return
        setBusy(true)
        await send({ type: 'create', solo: false, options })
        setBusy(false)
      }}
    >
      <fieldset>
        <legend>{t('room.rounds')}</legend>
        <div className="presets">
          {[1, 4, 8, 12].map((n) => (
            <button
              type="button"
              key={n}
              aria-pressed={!custom && options.rounds === n}
              onClick={() => {
                setCustom(false)
                setRounds(String(n))
              }}
            >
              {t('room.preset', { rounds: n })}
            </button>
          ))}
          <label className={'custom-rounds' + (custom ? ' active' : '')}>
            <input
              aria-label={t('room.customRounds')}
              inputMode="numeric"
              value={custom ? rounds : ''}
              onFocus={(e) => e.target.select()}
              placeholder={t('room.custom')}
              onChange={(e) => {
                setCustom(true)
                setRounds(e.target.value.replace(/\D/g, '').slice(0, 3))
              }}
            />
            {custom && rounds && t('room.preset', { rounds: '' }).trim()}
          </label>
        </div>
        {!validOptions(options) && (
          <p className="hint invalid">{t('room.invalidRounds', { max: maxRounds })}</p>
        )}
      </fieldset>
      <label className="toggle time-limit">
        {t('room.turnTime')}
        <select
          aria-label={t('room.turnTime')}
          value={turnSeconds}
          onChange={(e) => setSeconds(Number(e.target.value))}
        >
          {Array.from({ length: maxTurnSeconds - minTurnSeconds + 1 }, (_, i) => i + minTurnSeconds).map(
            (n) => (
              <option key={n} value={n}>
                {t('common.seconds', { seconds: n })}
              </option>
            ),
          )}
        </select>
      </label>
      <div className="room-setting">
        <span>{t('room.doubling')}</span>
        <div className="switch-row" role="group" aria-label={t('room.doubling')}>
          <button type="button" aria-pressed={doubling === 'free'} onClick={() => setDoubling('free')}>
            {t('room.free')}
          </button>
          <button type="button" aria-pressed={doubling === 'forced'} onClick={() => setDoubling('forced')}>
            {t('room.forced')}
          </button>
        </div>
      </div>
      <label className="toggle">
        {t('room.mustBid')}
        <input type="checkbox" checked={forceCall} onChange={(e) => setForceCall(e.target.checked)} />
      </label>
      <label className="toggle">
        {t('common.counter')}
        <input type="checkbox" checked={counter} onChange={(e) => setCounter(e.target.checked)} />
      </label>
      <button className="game-btn primary" disabled={busy || !validOptions(options)}>
        {t('room.create')}
      </button>
    </form>
  )
}

function Consequence({ view }: { view: RoomView }) {
  const { t } = useTranslation()
  const active = view.board && !view.board.result
  const played = view.round - Number(!!active)
  return (
    <p>
      {active && t('vote.discard') + ' '}
      {played > 0 ? t('vote.keep', { count: played }) : t('vote.noPoints')}
    </p>
  )
}

type RoomAction = { view: RoomView; send: Send }
export function Dissolve({ view, send, cancel }: RoomAction & { cancel: () => void }) {
  const { t } = useTranslation()
  const required = votesNeeded(view.seats)
  return (
    <div className="stack dissolve-body">
      <Consequence view={view} />
      <p className="help">
        {t('vote.threshold')} {t(required === 1 ? 'vote.alone' : 'vote.two')}
      </p>
      <div className="dialog-actions">
        <button className="game-btn" onClick={cancel}>
          {t('common.cancel')}
        </button>
        <button className="game-btn danger" onClick={() => void send({ type: 'dissolve' })}>
          {required === 1 ? t('vote.confirm') : t('vote.start')}
        </button>
      </div>
    </div>
  )
}

export function Vote({ view, send, offset }: RoomAction & { offset: number }) {
  const { t } = useTranslation()
  const vote = view.vote!
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.max(0, Math.ceil((vote.expiresAt - now - offset) / 1000))
  const mine = vote.votes[view.me]
  const cast = (agree: boolean) => void send({ type: 'vote', id: vote.id, agree })
  return (
    <div className="stack vote-body">
      <div>
        <p>{t('vote.proposal', { name: view.seats[vote.initiator]!.name })}</p>
        <Consequence view={view} />
      </div>
      <div className="voters">
        {view.seats.map(
          (p, i) =>
            p &&
            canVote(p) && (
              <div key={i}>
                <Avatar id={p.avatar} />
                <span>
                  {p.name}
                  {view.me === i && t('common.selfTag')}
                </span>
                {vote.votes[i] === true ? (
                  <b>
                    <Check />
                    {t('vote.yes')}
                  </b>
                ) : vote.votes[i] === false ? (
                  <b>
                    <X />
                    {t('vote.no')}
                  </b>
                ) : (
                  <small>{p.online ? t('vote.pending') : t('common.offline')}</small>
                )}
              </div>
            ),
        )}
      </div>
      <div className="quorum">
        <span>{t('vote.count', { yes: vote.votes.filter(Boolean).length, required: vote.required })}</span>
        <span>
          <Clock3 />
          {t('common.seconds', { seconds })}
        </span>
      </div>
      {mine === null ? (
        <div className="dialog-actions">
          <button className="game-btn" onClick={() => cast(false)}>
            {t('vote.no')}
          </button>
          <button className="game-btn danger" onClick={() => cast(true)}>
            {t('vote.agree')}
          </button>
        </div>
      ) : (
        <p className="help" role="status">
          {t('vote.waiting')}
        </p>
      )}
    </div>
  )
}

export function FinalScores({ report, dismiss }: { report: MatchReport; dismiss: () => void }) {
  const { t } = useTranslation()
  const { players, last, completed, total, discarded, reason } = report
  return (
    <main className="final-screen">
      <section className="final-card">
        <p className="final-meta">{t('common.roomNumber', { code: report.code })}</p>
        <h1>{reason === 'completed' ? t('score.final') : t('score.closed')}</h1>
        <p>
          {t('score.complete', { round: completed, total })}
          {discarded && ' · ' + t('score.discarded')}
        </p>
        {!!completed && (
          <>
            <div className="standings">
              <div>
                <span>{t('common.player')}</span>
                <span>{t('common.round', { round: completed })}</span>
                <span>{t('common.total')}</span>
              </div>
              {players.map((p, i) => {
                const points = p.rounds[completed - 1]
                return (
                  <div key={i} className={p.mine ? 'is-me' : ''}>
                    <span>
                      <Avatar id={p.avatar} />
                      {displayName(t, p)}
                      {p.mine ? t('common.selfTag') : p.bot ? t('common.botTag') : ''}
                    </span>
                    <span>{points == null ? '—' : signed(points)}</span>
                    <b className={p.score > 0 ? 'up' : 'down'}>{signed(p.score)}</b>
                  </div>
                )
              })}
            </div>
            {last && (
              <p className="help final-notes">
                {t('common.round', { round: completed })} ·{' '}
                {t('score.first', { name: displayName(t, last.winner) })} ·{' '}
                {t(last.landlordWon ? 'score.landlordWin' : 'score.farmerWin')}
                <br />
                {t('score.grabs', { value: last.grabs })} · {t('score.bombs', { value: last.bombs })}
                {last.spring && ' · ' + t(`score.${last.spring}`)} ·{' '}
                {t('score.multiplier', { value: last.multiplier })}
              </p>
            )}
            {completed > 1 && (
              <details>
                <summary>
                  {t('score.details')} <ChevronDown />
                </summary>
                <div className="breakdown">
                  <table>
                    <thead>
                      <tr>
                        <th>{t('score.rounds')}</th>
                        {players.map((p, i) => (
                          <th key={i}>
                            {displayName(t, p)}
                            {p.mine ? t('common.selfTag') : ''}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {Array.from({ length: completed }, (_, n) => (
                        <tr key={n}>
                          <th>{t('common.round', { round: n + 1 })}</th>
                          {players.map((p, i) => (
                            <td key={i}>{p.rounds[n] == null ? '—' : signed(p.rounds[n])}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            )}
          </>
        )}
        <button className="game-btn primary" onClick={dismiss}>
          {t('common.lobby')}
        </button>
      </section>
    </main>
  )
}
