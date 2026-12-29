import { rank, type Card } from './cards.js'
import type { Turn } from './game.js'

export const maxRounds = 99
export const minTurnSeconds = 5
export const maxTurnSeconds = 20
export const doublingModes = ['free', 'forced', 'forcedThree'] as const
export type BiddingRules = Readonly<{ forceCall: boolean; doubling: (typeof doublingModes)[number] }>
export const requiresDouble = (rules: BiddingRules) => rules.doubling !== 'free'
export type Options = BiddingRules & Readonly<{ rounds: number; counter: boolean; turnSeconds: number }>
export const defaults: Options = {
  rounds: 8,
  counter: true,
  forceCall: false,
  turnSeconds: 20,
  doubling: 'free',
}
export type RoomRules = Omit<Options, 'rounds'> & { readonly rounds: number | null }

export function requiresCall(cards: Card[], rules: BiddingRules) {
  return (
    rules.forceCall &&
    ((cards.includes(52) && cards.includes(53)) || cards.filter((c) => rank(c) === 15).length === 4)
  )
}

export function validTurnSeconds(value: unknown): value is number {
  return (
    typeof value === 'number' && Number.isInteger(value) && value >= minTurnSeconds && value <= maxTurnSeconds
  )
}

export function validOptions(value: unknown): value is Options {
  if (!value || typeof value !== 'object') return false
  const { rounds, counter, forceCall, turnSeconds, doubling } = value as Partial<Options>
  return (
    typeof rounds === 'number' &&
    Number.isInteger(rounds) &&
    rounds >= 1 &&
    rounds <= maxRounds &&
    typeof counter === 'boolean' &&
    typeof forceCall === 'boolean' &&
    validTurnSeconds(turnSeconds) &&
    doublingModes.some((mode) => mode === doubling)
  )
}

export const counterRanks = [17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3]

export function remainingCards(hand: Card[], history: Turn[]) {
  const counts = counterRanks.map((r) => (r >= 16 ? 1 : 4))
  const subtract = (card: Card) => {
    counts[17 - rank(card)]--
  }
  hand.forEach(subtract)
  for (const entry of history) entry.move?.cards.forEach(subtract)
  return counts
}

export type Voter = { bot: boolean } | null
export const canVote = (seat: Voter) => !!seat && !seat.bot
export const votesNeeded = (seats: Voter[]) => Math.ceil(seats.filter(canVote).length / 2)

export type Dissolution = {
  id: number
  initiator: number
  required: number
  votes: (boolean | null)[]
  expiresAt: number
}
export function voteStatus(vote: Dissolution, seats: Voter[]) {
  const yes = vote.votes.filter((v) => v === true).length
  const pending = seats.filter((s, i) => canVote(s) && vote.votes[i] === null).length
  if (yes >= vote.required) return 'passed'
  return yes + pending < vote.required ? 'failed' : 'pending'
}
