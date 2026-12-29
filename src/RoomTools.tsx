import { useTranslation } from 'react-i18next'
import { useSeconds } from './useSeconds'
import { useState } from 'react'
import { Check, X, Clock3 } from 'lucide-react'
import type { RoomView } from '../shared/protocol'
import {
  canVote,
  defaults,
  doublingModes,
  maxRounds,
  minTurnSeconds,
  maxTurnSeconds,
  type Options,
  validOptions,
  validTurnSeconds,
  votesNeeded,
} from '../shared/room-rules'
import { Avatar } from './Avatar'
import type { Send } from './useRoom'

export function CreateRoom({ send }: { send: Send }) {
  const { t } = useTranslation()
  const [rounds, setRounds] = useState(String(defaults.rounds))
  const [custom, setCustom] = useState(false)
  const [counter, setCounter] = useState(defaults.counter)
  const [forceCall, setForceCall] = useState(defaults.forceCall)
  const [doubling, setDoubling] = useState<Options['doubling']>(defaults.doubling)
  const [turnSeconds, setSeconds] = useState(String(defaults.turnSeconds))
  const [busy, setBusy] = useState(false)
  const options = { rounds: Number(rounds), counter, forceCall, turnSeconds: Number(turnSeconds), doubling }
  const range = { min: minTurnSeconds, max: maxTurnSeconds }
  const validTime = validTurnSeconds(options.turnSeconds)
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
        {(options.rounds < 1 || options.rounds > maxRounds) && (
          <p className="hint invalid">{t('room.invalidRounds', { max: maxRounds })}</p>
        )}
      </fieldset>
      <div>
        <label className="toggle time-limit">
          <span>
            {t('room.turnTime')} <small>{t('room.timeRange', range)}</small>
          </span>
          <span className="time-value">
            <input
              type="number"
              inputMode="numeric"
              required
              min={range.min}
              max={range.max}
              step={1}
              aria-label={t('room.turnTime')}
              aria-invalid={!validTime}
              aria-describedby={validTime ? undefined : 'time-error'}
              value={turnSeconds}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setSeconds(e.target.value)}
            />
            {t('room.seconds')}
          </span>
        </label>
        {!validTime && (
          <p id="time-error" className="hint invalid">
            {t('room.invalidTime', range)}
          </p>
        )}
      </div>
      <fieldset className="room-setting">
        <legend>{t('room.doubling')}</legend>
        <div className="switch-row">
          {doublingModes.map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={doubling === mode}
              onClick={() => setDoubling(mode)}
            >
              {t(`room.${mode}`)}
            </button>
          ))}
        </div>
      </fieldset>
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
  const seconds = useSeconds(vote.expiresAt, offset)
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
