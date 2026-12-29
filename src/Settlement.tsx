import { useTranslation } from 'react-i18next'
import {
  Bomb,
  ChevronDown,
  Crown,
  Flag,
  Layers,
  ListOrdered,
  Sparkles,
  Sprout,
  Timer,
  Trophy,
  X,
  Zap,
} from 'lucide-react'
import { multiplier, next } from '../shared/game'
import type { MatchReport, Player, RoomView } from '../shared/protocol'
import { Avatar } from './Avatar'
import { displayName, roundName } from './labels'
import { signed, type Open } from './model'
import type { Send } from './useRoom'
import { useSeconds } from './useSeconds'

type RoundStats = Pick<NonNullable<MatchReport['last']>, 'base' | 'bombs' | 'spring' | 'multiplier'>
type ScoreRow = Pick<Player, 'name' | 'avatar' | 'bot' | 'score'> & {
  seat: number
  mine: boolean
  points: number | null
}

function ScoreHeader({
  title,
  subtitle,
  points,
  close,
}: {
  title: string
  subtitle: string
  points: number | null
  close?: () => void
}) {
  const { t } = useTranslation()
  const Heading = close ? 'h2' : 'h1'
  const positive = points !== null && points > 0
  const Icon = !close ? ListOrdered : positive ? Trophy : Flag
  return (
    <div className={'score-header' + (positive ? ' positive' : '')}>
      <span className="score-emblem" aria-hidden>
        <Icon />
      </span>
      <div className="score-title">
        <span>{subtitle}</span>
        <Heading id="dialog-title">{title}</Heading>
      </div>
      {points !== null && (
        <div className="score-focus">
          <span>{t(close ? 'score.mine' : 'common.total')}</span>
          <strong>{signed(points)}</strong>
        </div>
      )}
      {close && (
        <button className="close" aria-label={t('common.close')} onClick={close}>
          <X />
        </button>
      )}
    </div>
  )
}

function Factors({ base, bombs, spring, multiplier }: RoundStats) {
  const { t } = useTranslation()
  return (
    <div className="score-factors">
      <span>
        <Layers />
        {t('common.base')}
        <strong>{base ?? 1}</strong>
      </span>
      <span>
        <Bomb />
        {t('score.bombs')}
        <strong>{bombs}</strong>
      </span>
      {spring && (
        <span className="spring">
          <Sparkles />
          {t(`score.${spring}`)}
          <strong>×2</strong>
        </span>
      )}
      <span>
        <Zap />
        {t('score.multiplier')}
        <strong>×{multiplier}</strong>
      </span>
    </div>
  )
}

function Scores({
  rows,
  landlord,
  doubled,
  round,
}: {
  rows: ScoreRow[]
  landlord: number
  doubled: (boolean | null)[]
  round?: number
}) {
  const { t } = useTranslation()
  return (
    <div className={'score-grid ' + (round ? 'standings' : 'scoreboard')}>
      <div className="score-labels">
        <span>{t('common.player')}</span>
        <span>{t('action.double')}</span>
        <span>{round ? t('common.round', { round }) : t('score.current')}</span>
        <span>{t('score.total')}</span>
      </div>
      {rows.map((p, i) => {
        const name = displayName(t, p)
        const role = p.seat == null ? null : p.seat === landlord ? 'landlord' : 'farmer'
        const delta = p.points == null ? '—' : signed(p.points)
        const Current = round ? 'span' : 'b'
        const Total = round ? 'b' : 'span'
        return (
          <div
            key={p.seat ?? i}
            data-seat={p.seat}
            data-role={role}
            className={'score-row' + (p.mine ? ' is-me' : '')}
          >
            <div className="score-player">
              <Avatar id={p.avatar} />
              <div>
                <div className="score-name">
                  <bdi title={name}>{name}</bdi>
                  {p.mine && <span>{t('common.me')}</span>}
                </div>
                {role && (
                  <span className="score-role">
                    {role === 'landlord' ? <Crown /> : <Sprout />}
                    {t(`common.${role}`)}
                  </span>
                )}
              </div>
            </div>
            <span>{doubled?.[p.seat] ? <span className="double-chip">×2</span> : '—'}</span>
            <Current className={p.points && p.points > 0 ? 'up' : 'down'}>{delta}</Current>
            <Total className={round && p.score > 0 ? 'up' : ''}>{signed(p.score)}</Total>
          </div>
        )
      })}
    </div>
  )
}

function NextDeal({ view, offset, open }: { view: RoomView; offset: number; open: Open }) {
  const { t } = useTranslation()
  const seconds = useSeconds(view.deadline, offset)
  const name = displayName(t, view.seats[next(view.board!.landlord!)]!)
  return (
    <div className="next-deal">
      <Timer />
      <div>
        <strong role="timer">{t('score.nextRound', { seconds })}</strong>
        <span title={name}>{t('score.nextBid', { name })}</span>
      </div>
      <button onClick={() => open('dissolve')}>{t('dialog.dissolve')}</button>
    </div>
  )
}

export function Summary({
  view,
  send,
  open,
  offset,
}: {
  view: RoomView
  send: Send
  open: Open
  offset: number
}) {
  const { t } = useTranslation()
  const g = view.board!
  const result = g.result!
  const landlord = g.landlord!
  const points = result.points[view.me]
  const title =
    landlord === view.me
      ? t(points > 0 ? 'score.landlordWin' : 'score.landlordLoss')
      : t(points > 0 ? 'score.farmerWin' : 'score.farmerLoss')
  const rows = [landlord, next(landlord), next(next(landlord))].map((seat) => ({
    ...view.seats[seat]!,
    seat,
    mine: seat === view.me,
    points: result.points[seat],
  }))
  return (
    <div className="summary">
      <ScoreHeader title={title} subtitle={roundName(t, view)} points={points} close={() => open(null)} />
      <div className="score-body">
        <Factors base={g.base} bombs={g.bombs} spring={result.spring} multiplier={multiplier(g)} />
        <Scores rows={rows} landlord={landlord} doubled={g.doubled} />
        <p className="finish-line">
          <Flag />
          {t('score.first', { name: displayName(t, view.seats[result.winner]!) })}
        </p>
        {view.solo ? (
          <div className="dialog-actions">
            <button className="game-btn" onClick={() => void send({ type: 'leave' })}>
              {t('common.lobby')}
            </button>
            <button className="game-btn primary" onClick={() => void send({ type: 'again' })}>
              {t('score.again')}
            </button>
          </div>
        ) : (
          <NextDeal view={view} offset={offset} open={open} />
        )}
      </div>
    </div>
  )
}

function Breakdown({ players, completed }: MatchReport) {
  const { t } = useTranslation()
  return (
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
  )
}

export function FinalScores({ report, dismiss }: { report: MatchReport; dismiss: () => void }) {
  const { t } = useTranslation()
  const { players, last, completed, total, discarded, reason } = report
  const rows = players.map((p) => ({ ...p, points: p.rounds[completed - 1] }))
  const subtitle =
    t('common.roomNumber', { code: report.code }) + ' · ' + t('score.complete', { round: completed, total })
  return (
    <main className="final-screen">
      <section className="final-card">
        <ScoreHeader
          title={t(reason === 'completed' ? 'score.final' : 'score.closed')}
          subtitle={subtitle}
          points={completed ? players.find((p) => p.mine)!.score : null}
        />
        <div className="score-body">
          {last && (
            <>
              <div className="last-result">
                <strong>{t('common.round', { round: completed })}</strong>
                <span>{t(last.landlordWon ? 'score.landlordWin' : 'score.farmerWin')}</span>
                <span>{t('score.first', { name: displayName(t, last.winner) })}</span>
              </div>
              <Factors {...last} />
              <Scores rows={rows} landlord={last.landlord} doubled={last.doubled} round={completed} />
            </>
          )}
          {discarded && <p className="finish-line">{t('score.discarded')}</p>}
          {completed > 1 && <Breakdown {...report} />}
          <button className="game-btn primary" onClick={dismiss}>
            {t('common.lobby')}
          </button>
        </div>
      </section>
    </main>
  )
}
