import { useTranslation } from 'react-i18next'
import { cardName, displayName, rankName, turnName } from './labels'
import { useLayoutEffect, type RefObject } from 'react'
import { rank, suits } from '../shared/cards'
import type { Turn } from '../shared/game'
import type { RoomView } from '../shared/protocol'
import { historyRows } from './roundHistory'

function PlayedHand({ turn }: { turn: Turn | undefined }) {
  const { t } = useTranslation()
  if (!turn) return <td />
  if (!turn.move)
    return (
      <td className="history-pass" aria-label={t('action.pass')}>
        {t('history.pass')}
      </td>
    )
  return (
    <td aria-label={turnName(t, turn) + ' ' + turn.move.cards.map((c) => cardName(t, c)).join(' ')}>
      <span className="history-hand">
        {turn.move.cards.map((card) => (
          <b
            key={card}
            className={card === 53 || (card < 52 && card % 2) ? 'red' : ''}
            aria-label={cardName(t, card)}
          >
            {rankName(t, rank(card), true)}
            {card < 52 && <small>{suits[card % 4]}</small>}
          </b>
        ))}
      </span>
    </td>
  )
}

function markEdges(el: HTMLDivElement) {
  const table = el.querySelector('table')!
  const start = table.rows[0].cells[0].getBoundingClientRect().right
  const end = el.getBoundingClientRect().left + el.clientLeft + el.clientWidth
  const cuts = Array.from(table.rows[0].cells, (cell) => {
    const box = cell.getBoundingClientRect()
    return (
      box.width <= end - start + 1 &&
      ((box.left < start - 1 && box.right > start) || (box.right > end + 1 && box.left < end))
    )
  })
  el.dataset.follow = String(el.scrollLeft + el.clientWidth >= el.scrollWidth - 2)
  el.dataset.earlier = String(el.scrollLeft > 1)
  for (const row of table.rows) {
    for (let i = 1; i < row.cells.length; i++) row.cells[i].toggleAttribute('data-cut', cuts[i])
  }
}

type Props = { view: RoomView; scroller: RefObject<HTMLDivElement | null> }
export function PlayHistory({ view, scroller }: Props) {
  const { t } = useTranslation()
  const rows = historyRows(view.board!)
  const columns = rows[0]?.turns.length ?? 0
  const step = view.board!.step
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    function fit() {
      if (!el) return
      const previous = el.scrollLeft
      const follow = el.dataset.follow !== 'false'
      el.classList.remove('tight', 'compact')
      if (el.scrollWidth > el.clientWidth + 1) el.classList.add('tight')
      if (el.scrollWidth > el.clientWidth + 1) el.classList.add('compact')
      el.scrollLeft = follow ? el.scrollWidth : previous
      markEdges(el)
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [step, scroller, t])
  if (!rows.length) return <p className="history-empty">{t('history.pending')}</p>
  return (
    <div className="play-history" ref={scroller} onScroll={(e) => markEdges(e.currentTarget)}>
      <table aria-label={t('history.title')}>
        <tbody>
          {rows.map(({ seat, position, turns }) => {
            const player = view.seats[seat]!
            const mine = seat === view.me
            const name = displayName(t, player)
            const side = t(
              position === 'landlord'
                ? 'history.landlord'
                : position === 'next'
                  ? 'history.after'
                  : 'history.before',
            )
            return (
              <tr key={seat} data-seat={seat}>
                <th
                  scope="row"
                  title={name}
                  aria-label={side + ' ' + name + (mine ? t('common.selfTag') : '')}
                >
                  <div className="history-player">
                    <span>{t(`history.${position}`)}</span>
                    <bdi>{name}</bdi>
                    {mine && <em>{t('common.me')}</em>}
                  </div>
                </th>
                {Array.from({ length: columns }, (_, col) => (
                  <PlayedHand key={col} turn={turns[col]} />
                ))}
                {columns < 8 && <td className="history-rest" aria-hidden="true" />}
              </tr>
            )
          })}
        </tbody>
      </table>
      {!columns && <span className="history-empty">{t('history.empty')}</span>}
    </div>
  )
}
