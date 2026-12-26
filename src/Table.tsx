import { Trans, useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { displayName, turnName } from './labels'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Bot, Clock3, Crown, RotateCcw, Sprout, UserRoundCheck } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { beats, identify, type Card } from '../shared/cards'
import { next, type Board, type Turn, type Action } from '../shared/game'
import { suggestions } from '../shared/moves'
import type { RoomView } from '../shared/protocol'
import { Hand, Spread } from './Cards'
import { Avatar } from './Avatar'
import type { ScreenProps } from './Lobby'
import { TableHeader } from './TableHeader'
import { requiresCall } from '../shared/room-rules'
import { sound } from './audio'
import { signed } from './model'

export function Role({ landlord }: { landlord: boolean }) {
  const { t } = useTranslation()
  return (
    <span className={'role ' + (landlord ? 'landlord' : 'farmer')}>
      {landlord ? <Crown /> : <Sprout />}
      {landlord ? t('common.landlord') : t('common.farmer')}
    </span>
  )
}

function Player({ view, seat, position }: { view: RoomView; seat: number; position: string }) {
  const { t } = useTranslation()
  const p = view.seats[seat]!,
    g = view.board!
  const name = displayName(t, p)
  const current = seat === g.current && !g.result
  const count = g.counts[seat]
  const points = signed(p.score)
  const detail = seat === view.me ? t('common.score', { points }) : t('cards.count', { count })
  const state = !p.online ? t('common.offline') : p.auto ? t('action.auto') : p.bot ? t('common.bot') : ''
  const status = [state, g.doubled[seat] && t('action.double')].filter(Boolean).join(' · ')
  return (
    <div className={'player ' + position + (current ? ' active' : '')}>
      <div className="portrait">
        <Avatar id={p.avatar} />
        {g.landlord !== null ? (
          <Role landlord={g.landlord === seat} />
        ) : (
          g.bidder === seat && <span className="role landlord">{t('table.candidate')}</span>
        )}
      </div>
      <div className="details">
        <strong title={name}>{name}</strong>
        <span
          className={seat === view.me ? 'score' : count <= 2 ? 'remain warn' : 'remain'}
          title={seat === view.me ? detail : t('table.remaining')}
          aria-label={detail}
          data-short={seat === view.me ? points : count}
        >
          <span>{detail}</span>
        </span>
        {status && <small title={status}>{status}</small>}
      </div>
    </div>
  )
}

function Clock({ view, offset }: { view: RoomView; offset: number }) {
  const [now, setNow] = useState(Date.now)
  const seconds = Math.max(0, Math.ceil((view.deadline - (now + offset)) / 1000))
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 200)
    return () => clearInterval(id)
  }, [])
  const mine = view.me === view.board!.current
  useEffect(() => {
    if (seconds > 0 && seconds <= 3 && mine) sound('hurry')
  }, [seconds, mine])
  return (
    <span className={'clock' + (seconds <= 5 ? ' hurry' : '')}>
      <Clock3 />
      {seconds}
    </span>
  )
}

function Recent({ turn, side, leading }: { turn: Turn | null; side: string; leading: boolean }) {
  const { t } = useTranslation()
  if (!turn) return null
  return (
    <motion.div
      key={turn.type + (turn.move?.cards.join() ?? '')}
      initial={{ opacity: 0, scale: 0.78 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.16 }}
      className={'recent ' + side + (leading ? ' lead' : '')}
    >
      {turn.move ? <Spread cards={turn.move.cards} /> : <span>{turnName(t, turn)}</span>}
    </motion.div>
  )
}

function phaseText(t: TFunction, g: Board) {
  if (g.phase === 'over') return t('table.ended')
  if (g.phase === 'double') return t('table.doubling')
  if (g.phase === 'call') return g.redeals ? t('table.redeal') : t('action.call')
  if (g.phase === 'rob') return t('action.rob')
  return g.previous ? t('table.follow') : t('table.lead')
}

function Highlight({ g }: { g: Board }) {
  const { t } = useTranslation()
  const shape = g.history.at(-1)?.move?.shape
  const special = shape && ['bomb', 'rocket', 'plane', 'planeOnes', 'planePairs', 'straight'].includes(shape)
  const [visible, setVisible] = useState(!!special)
  useEffect(() => {
    const id = setTimeout(() => setVisible(false), 950)
    return () => clearTimeout(id)
  }, [])
  return (
    <AnimatePresence>
      {visible && special && (
        <motion.div
          className={'special ' + shape}
          initial={{ opacity: 0, scale: 0.4, rotate: -18 }}
          animate={{ opacity: 1, scale: [0.4, 1.2, 1], rotate: -7 }}
          exit={{ opacity: 0, scale: 1.5 }}
          transition={{ duration: 0.29 }}
        >
          {t(`shape.${shape}`)}
        </motion.div>
      )}
    </AnimatePresence>
  )
}

export function Table({
  view,
  offset,
  send,
  blocked,
  ...controls
}: ScreenProps & { offset: number; blocked: boolean }) {
  const { t } = useTranslation()
  const { me, hand, board: boardView, seats, round } = view
  const g = boardView!
  const mePlayer = seats[me]!
  const [selected, select] = useState<Card[]>([])
  const [pending, setPending] = useState(false)
  const sending = useRef(false)
  const seat = g.current
  const mine = me === seat
  const last = g.previous?.move ?? null
  const mandatory =
    (g.phase === 'call' && requiresCall(hand, view.rules)) ||
    (g.phase === 'double' && view.rules.doubling === 'forced')
  const myPlay = mine && g.phase === 'play' && !mePlayer.auto
  const options = useMemo(() => (myPlay ? suggestions(hand, last) : []), [myPlay, hand, last])
  const move = selected.length ? identify(selected) : null
  const canPlay = !!(move && beats(move, last))

  useEffect(() => {
    select([])
  }, [round, g.redeals, g.landlord, mePlayer.auto])
  const lastActor = g.history.at(-1)?.seat
  useEffect(() => {
    if (g.phase === 'play' && lastActor === me) select([])
  }, [g.step, me, lastActor, g.phase])

  async function action(a: Action) {
    if (!mine || sending.current) return
    sending.current = true
    setPending(true)
    const ok = await send({ type: 'action', action: a, round, step: g.step })
    if (ok) select([])
    setPending(false)
    sending.current = false
  }
  function hint() {
    if (!options.length) {
      controls.notify('noMatch')
      return
    }
    const i = options.findIndex(
      (m) => m.cards.length === selected.length && m.cards.every((c) => selected.includes(c)),
    )
    select(options[(i + 1) % options.length].cards)
  }
  const actionRow = () => {
    if (g.result)
      return (
        <button className="game-btn primary" onClick={() => controls.open('result')}>
          {t('table.showResult')}
        </button>
      )
    if (mePlayer.auto)
      return (
        <button className="game-btn primary" onClick={() => void send({ type: 'auto', enabled: false })}>
          <UserRoundCheck />
          {t('action.stop')}
        </button>
      )
    if (!mine) {
      const name = displayName(t, seats[seat]!)
      const message =
        g.phase === 'call'
          ? 'table.waitCall'
          : g.phase === 'rob'
            ? 'table.waitRob'
            : g.phase === 'double'
              ? 'table.waitDouble'
              : 'table.waitPlay'
      return (
        <span className="turn-label">
          <Trans i18nKey={message} components={{ player: <bdi title={name}>{name}</bdi> }} />
        </span>
      )
    }
    if (g.phase === 'play')
      return (
        <>
          {last && (
            <button className="game-btn" disabled={pending} onClick={() => void action({ type: 'pass' })}>
              {options.length ? t('action.pass') : t('action.cantBeat')}
            </button>
          )}
          <button className="game-btn" disabled={!options.length || pending} onClick={hint}>
            {t('action.hint')}
          </button>
          <button
            className="game-btn primary"
            disabled={!canPlay || pending}
            onClick={() => void action({ type: 'play', cards: selected })}
          >
            {t('action.play')}
          </button>
        </>
      )
    const type = g.phase === 'double' ? 'double' : 'bid'
    const label =
      g.phase === 'call'
        ? [t('action.skipCall'), t('action.call')]
        : g.phase === 'rob'
          ? [t('action.skipRob'), t('action.rob')]
          : [t('action.skipDouble'), t('action.double')]
    return (
      <>
        <button
          className="game-btn"
          disabled={pending || mandatory}
          onClick={() => void action({ type, yes: false })}
        >
          {label[0]}
        </button>
        <button
          className="game-btn primary"
          disabled={pending}
          onClick={() => void action({ type, yes: true })}
        >
          {label[1]}
        </button>
      </>
    )
  }
  const tip =
    selected.length && g.phase === 'play'
      ? !move
        ? t('message.invalidHand')
        : mine && !canPlay
          ? t('message.beatLast')
          : t(`shape.${move.shape}`) + ' · ' + t('cards.count', { count: selected.length })
      : mine && g.phase === 'play' && !last
        ? t('table.yourLead')
        : null
  const left = next(next(me)),
    right = next(me)
  return (
    <main className="table" data-step={g.step} data-phase={g.phase} data-current={seat} data-me={me}>
      <TableHeader view={view} {...controls} blocked={blocked} />
      <Player view={view} seat={left} position="left" />
      <Player view={view} seat={right} position="right" />
      <Player view={view} seat={me} position="self" />
      <Recent turn={g.recent[left]} side="left" leading={g.previous?.seat === left} />
      <Recent turn={g.recent[right]} side="right" leading={g.previous?.seat === right} />
      <Recent turn={mine ? null : g.recent[me]} side="self" leading={g.previous?.seat === me} />
      <Highlight key={g.step} g={g} />
      <div className={'action-zone' + (mine || g.result ? ' mine' : '')}>
        <div className="turn-head">
          {view.deadline > 0 && !view.vote && !g.result && !seats[seat]?.auto && !seats[seat]?.bot && (
            <Clock offset={offset} view={view} key={g.step} />
          )}
          {(mine || g.result) && (
            <span>
              {mePlayer.auto
                ? t('table.auto')
                : mandatory
                  ? g.phase === 'double'
                    ? t('table.confirmDouble')
                    : t('table.mustCall')
                  : tip || phaseText(t, g)}
            </span>
          )}
        </div>
        <div className="actions">{actionRow()}</div>
      </div>
      {!g.result && (
        <div className="hand-tools">
          {!!selected.length && (
            <button aria-label={t('action.clear')} onClick={() => select([])}>
              <RotateCcw />
              {t('action.reset')}
            </button>
          )}
          {!mePlayer.auto && (
            <button onClick={() => void send({ type: 'auto', enabled: true })}>
              <Bot />
              {t('action.auto')}
            </button>
          )}
        </div>
      )}
      <Hand
        key={round + '-' + g.redeals}
        hand={hand}
        selected={selected}
        select={select}
        disabled={!!g.result || !!view.vote || mePlayer.auto || pending}
      />
    </main>
  )
}
