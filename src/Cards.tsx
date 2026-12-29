import { useTranslation } from 'react-i18next'
import { cardName } from './labels'
import { useEffect, useRef, type CSSProperties, type PointerEvent } from 'react'
import { selectRange } from './selection'
import { rank, ranks, type Card, type Move } from '../shared/cards'
import { sound } from './audio'
const glyphs = [
  'M0-11 C-4-6-10-3-10 2 A5.6 5.6 0 0 0-1 6 Q-1 9-4 11 H4 Q1 9 1 6 A5.6 5.6 0 0 0 10 2 C10-3 4-6 0-11Z',
  'M0 11 C-2 7-10 1-10-4 C-10-11-3-12 0-7 C3-12 10-11 10-4 C10 1 2 7 0 11Z',
  'M-1 6 A5.6 5.6 0 1 1-4-3 A5.5 5.5 0 1 1 4-3 A5.6 5.6 0 1 1 1 6 Q1 9 4 11 H-4 Q-1 9-1 6Z',
  'M0-12 9 0 0 12-9 0Z',
]
function Joker({ big }: { big: boolean }) {
  const { t } = useTranslation()
  return (
    <g className={big ? 'joker king' : 'joker'}>
      <path d="M6 9 12 14 17 6 22 14 28 9 25 20H9Z M9 22H25V24H9Z" />
      <text x="17" y="37" fontSize="17">
        {Array.from('JOKER').map((letter, index) => (
          <tspan key={letter} x="17" dy={index ? 14.5 : 0}>
            {letter}
          </tspan>
        ))}
      </text>
      <text x="17" y="112" fontSize="12">
        {t(big ? 'cards.highMark' : 'cards.lowMark')}
      </text>
    </g>
  )
}

export function Face({ card }: { card: Card }) {
  const joker = card >= 52
  const red = joker ? card === 53 : [1, 3].includes(card % 4)
  const value = rank(card)
  const corner = joker ? (
    <Joker big={card === 53} />
  ) : (
    <>
      <text
        x="17"
        y="27"
        fontSize="30"
        textLength={value === 10 ? 26 : undefined}
        lengthAdjust="spacingAndGlyphs"
      >
        {ranks[value]}
      </text>
      <path transform="translate(17 46) scale(.98)" d={glyphs[card % 4]} />
    </>
  )
  return (
    <svg
      aria-hidden
      viewBox="0 0 100 150"
      className={'face' + (red ? ' red' : '')}
      fill="currentColor"
      textAnchor="middle"
    >
      <g className="index">{corner}</g>
      <g className="index mirror" transform="rotate(180 50 75)">
        {corner}
      </g>
    </svg>
  )
}

export function Spread({ cards, backs = false }: { cards: Card[]; backs?: boolean }) {
  const { t } = useTranslation()
  return (
    <div
      className={'spread' + (backs ? ' bottom-backs' : '')}
      data-count={cards.length}
      style={{ '--gaps': Math.max(0, cards.length - 1) } as CSSProperties}
    >
      {cards.map((card, i) => (
        <div
          className="poker"
          key={card}
          aria-label={backs ? t('cards.back') : cardName(t, card)}
          role="img"
          style={{ '--pos': i / Math.max(1, cards.length - 1) } as CSSProperties}
        >
          {backs ? <span className="back" /> : <Face card={card} />}
        </div>
      ))}
    </div>
  )
}

type HandProps = {
  hand: Card[]
  previous: Move | null
  selected: Card[]
  select: (cards: Card[]) => void
  disabled: boolean
}
type Drag = { id: number; start: number; before: Card[]; end: number }

export function Hand({ hand, previous, selected, select, disabled }: HandProps) {
  const { t } = useTranslation()
  const drag = useRef<Drag | null>(null)
  const area = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = area.current!
    const preventScroll = (event: TouchEvent) => {
      if (event.cancelable) event.preventDefault()
    }
    el.addEventListener('touchstart', preventScroll, { passive: false })
    return () => el.removeEventListener('touchstart', preventScroll)
  }, [])
  const update = (index: number) => {
    const d = drag.current
    if (!d || index === d.end) return
    d.end = index
    const lo = Math.min(d.start, index),
      hi = Math.max(d.start, index)
    select(hand.filter((card, i) => d.before.includes(card) !== (i >= lo && i <= hi)))
    sound('choose')
  }
  function start(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || e.button !== 0 || disabled) return
    const element = (e.target as Element).closest<HTMLButtonElement>('[data-at]')
    if (!element) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const index = Number(element.dataset.at)
    drag.current = { id: e.pointerId, start: index, end: -1, before: selected }
    update(index)
  }
  function slide(e: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== e.pointerId || disabled || hand.length < 2) return
    const el = e.currentTarget
    const { left, top } = el.getBoundingClientRect()
    const x = e.clientX - left
    const y = e.clientY - top
    let index = 0
    for (let i = 0; i < el.children.length; i++) {
      const card = el.children[i] as HTMLElement
      if (card.offsetTop > 0 && y < card.offsetTop) break
      if (
        card.offsetLeft <= x ||
        (el.children[i - 1] as HTMLElement | undefined)?.offsetTop !== card.offsetTop
      )
        index = i
    }
    update(index)
  }
  function finish(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    drag.current = null
    if (disabled) return
    if (e.type !== 'pointerup') {
      select(d.before)
      return
    }
    if (d.start === d.end || d.before.length) return
    const range = hand.slice(Math.min(d.start, d.end), Math.max(d.start, d.end) + 1)
    const adjusted = selectRange(range, previous)
    if (adjusted.length !== range.length) select(adjusted)
  }
  const perRow = hand.length > 10 ? Math.ceil(hand.length / 2) : hand.length
  return (
    <div
      ref={area}
      className={hand.length > 10 ? 'hand split' : 'hand'}
      data-testid="hand"
      style={
        { '--gaps': Math.max(0, hand.length - 1), '--narrow-gaps': Math.max(0, perRow - 1) } as CSSProperties
      }
      onPointerDown={start}
      onPointerMove={slide}
      onPointerUp={finish}
      onLostPointerCapture={finish}
      onPointerCancel={finish}
      onContextMenu={(e) => e.preventDefault()}
    >
      {hand.map((card, i) => (
        <button
          key={card}
          data-at={i}
          className={'poker' + (selected.includes(card) ? ' selected' : '')}
          aria-label={cardName(t, card)}
          title={card >= 52 ? cardName(t, card) : undefined}
          aria-pressed={selected.includes(card)}
          disabled={disabled}
          style={
            {
              '--pos': i / Math.max(1, hand.length - 1),
              '--row': i >= perRow ? 1 : 0,
              '--narrow-pos':
                ((i % perRow) + (i >= perRow && hand.length % 2 ? 0.5 : 0)) / Math.max(1, perRow - 1),
            } as CSSProperties
          }
          onClick={(e) => {
            if (e.detail !== 0) return
            select(selected.includes(card) ? selected.filter((c) => c !== card) : [...selected, card])
            sound('choose')
          }}
        >
          <Face card={card} />
        </button>
      ))}
    </div>
  )
}
