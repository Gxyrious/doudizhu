import { beats, identify, shuffle, sortCards, type Card, type Move } from './cards.js'

import { defaults, requiresCall, requiresDouble, type BiddingRules } from './room-rules.js'
import type { MessageCode } from './messages.js'

export const bidScores = [0, 1, 2, 3] as const
export type BidScore = (typeof bidScores)[number]
export type Action =
  | { type: 'bid'; score: BidScore }
  | { type: 'double'; yes: boolean }
  | { type: 'play'; cards: Card[] }
  | { type: 'pass' }
export type Phase = 'bid' | 'double' | 'play' | 'over'
export type Turn = { seat: number } & (
  | { type: 'bid'; score: BidScore; move?: never }
  | { type: 'double' | 'skipDouble' | 'pass'; move?: never }
  | { type: 'play'; move: Move }
)
export type Result = {
  winner: number
  spring: 'spring' | 'counterSpring' | null
  points: number[]
}
export type Board = {
  phase: Phase
  current: number
  landlord: number | null
  bidder: number | null
  bottom: Card[]
  base: BidScore
  bombs: number
  doubled: (boolean | null)[]
  previous: Turn | null
  recent: (Turn | null)[]
  history: Turn[]
  result: Result | null
  counts: number[]
  redeals: number
  step: number
}
export type Game = Board & {
  hands: Card[][]
  rules: BiddingRules
  first: number
  bids: number
  plays: number[]
}

export const next = (seat: number) => (seat + 1) % 3

export function deal(first: number, random = Math.random, rules: BiddingRules = defaults): Game {
  const cards = shuffle(random)
  const hands = [0, 1, 2].map((i) => sortCards(cards.slice(i * 17, i * 17 + 17)))
  return {
    hands,
    rules,
    bottom: sortCards(cards.slice(51)),
    counts: [17, 17, 17],
    plays: [0, 0, 0],
    doubled: [null, null, null],
    first,
    current: first,
    phase: 'bid',
    bids: 0,
    bidder: null,
    landlord: null,
    base: 0,
    bombs: 0,
    redeals: 0,
    step: 0,
    previous: null,
    recent: [null, null, null],
    history: [],
    result: null,
  }
}

export function publicBoard(g: Game): Board {
  const {
    phase,
    current,
    landlord,
    bidder,
    base,
    bombs,
    doubled,
    previous,
    recent,
    history,
    result,
    counts,
    redeals,
    step,
  } = g
  return {
    phase,
    current,
    landlord,
    bidder,
    base,
    bombs,
    doubled,
    previous,
    recent,
    history,
    result,
    counts,
    redeals,
    step,
    bottom: landlord === null ? [] : g.bottom,
  }
}

function log(g: Game, turn: Turn) {
  g.recent[turn.seat] = turn
  g.history.push(turn)
}

export function allowedBids(base: BidScore, hand: Card[], rules: BiddingRules) {
  const mandatory = requiresCall(hand, rules)
  return bidScores.filter((score) =>
    score === 0 ? !mandatory : score > base && (rules.doubling !== 'forcedThree' || score === 3),
  )
}

function setLandlord(g: Game, seat: number) {
  g.landlord = g.bidder = seat
  g.hands[seat] = sortCards(g.hands[seat].concat(g.bottom))
  g.counts[seat] = 20
  g.phase = 'double'
  g.current = seat
  g.recent = [null, null, null]
}

function bid(g: Game, score: BidScore, random: () => number) {
  const seat = g.current
  log(g, { seat, type: 'bid', score })
  if (score > 0) {
    g.bidder = seat
    g.base = score
  }
  g.bids++
  if (score === 3) {
    setLandlord(g, seat)
  } else if (g.bids < 3) {
    g.current = next(seat)
  } else if (g.bidder !== null) {
    setLandlord(g, g.bidder)
  } else if (g.redeals === 2) {
    g.base = g.rules.doubling === 'forcedThree' ? 3 : 1
    setLandlord(g, g.first)
  } else {
    const { step, redeals } = g
    Object.assign(g, deal(next(g.first), random, g.rules), { step, redeals: redeals + 1 })
  }
}

export function multiplier(g: Pick<Board, 'bombs' | 'result'>) {
  return 2 ** (g.bombs + Number(Boolean(g.result?.spring)))
}

export function stake(board: Board, farmer: number) {
  return (
    board.base *
    multiplier(board) *
    (board.doubled[board.landlord!] ? 2 : 1) *
    (board.doubled[farmer] ? 2 : 1)
  )
}

function finish(g: Game) {
  const landlord = g.landlord!
  const won = g.current === landlord
  const spring = won ? g.plays.every((v, i) => i === landlord || v === 0) : g.plays[landlord] === 1
  const points = [0, 0, 0]
  g.result = { winner: g.current, spring: spring ? (won ? 'spring' : 'counterSpring') : null, points }
  for (let i = 0; i < 3; i++) {
    if (i === landlord) continue
    points[i] = stake(g, i) * (won ? -1 : 1)
    points[landlord] -= points[i]
  }
  g.phase = 'over'
}

export function act(g: Game, seat: number, action: Action, random = Math.random): MessageCode | null {
  if (g.phase === 'over') return 'roundOver'
  if (g.current !== seat) return 'notYourTurn'
  if (g.phase === 'bid' && action.type === 'bid') {
    if (!allowedBids(g.base, g.hands[seat], g.rules).includes(action.score))
      return action.score === 0 ? 'mustCall' : 'invalidBid'
    bid(g, action.score, random)
  } else if (g.phase === 'double' && action.type === 'double' && typeof action.yes === 'boolean') {
    if (!action.yes && requiresDouble(g.rules)) return 'mustDouble'
    log(g, { seat, type: action.yes ? 'double' : 'skipDouble' })
    g.doubled[seat] = action.yes
    g.current = next(seat)
    if (g.current === g.landlord) {
      g.phase = 'play'
      g.recent = [null, null, null]
    }
  } else if (g.phase === 'play' && action.type === 'pass') {
    if (!g.previous) return 'mustLead'
    log(g, { seat, type: 'pass' })
    g.current = next(seat)
    if (g.current === g.previous.seat) {
      g.previous = null
      g.recent = [null, null, null]
    } else g.recent[g.current] = null
  } else if (g.phase === 'play' && action.type === 'play') {
    const move = identify(action.cards)
    if (!move) return 'invalidHand'
    const hand = g.hands[seat]
    if (!move.cards.every((c) => hand.includes(c))) return 'missingCards'
    if (!beats(move, g.previous?.move ?? null)) return 'beatLast'
    g.hands[seat] = hand.filter((c) => !move.cards.includes(c))
    g.counts[seat] = g.hands[seat].length
    g.plays[seat]++
    if (move.shape === 'bomb' || move.shape === 'rocket') g.bombs++
    log(g, { seat, type: 'play', move })
    g.previous = g.recent[seat]
    if (!g.counts[seat]) finish(g)
    else {
      g.current = next(seat)
      g.recent[g.current] = null
    }
  } else return 'wrongPhase'
  g.step++
  return null
}
