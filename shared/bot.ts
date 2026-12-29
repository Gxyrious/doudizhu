import { bins, rank, type Card } from './cards.js'
import { allowedBids, next, type Action, type Board } from './game.js'
import { suggestions } from './moves.js'

import { defaults, requiresDouble, type BiddingRules } from './room-rules.js'

function strength(hand: Card[]) {
  const high = hand.reduce((s, c) => s + Math.max(0, rank(c) - 13), 0)
  return high + bins(hand).filter((g) => g.length === 4).length * 5
}

export function decide(board: Board, hand: Card[], rules: BiddingRules = defaults): Action {
  const seat = board.current
  if (board.phase === 'bid') {
    const choices = allowedBids(board.base, hand, rules)
    const value = strength(hand)
    const target = value >= 12 ? 3 : value >= 9 ? 2 : value >= 6 ? 1 : 0
    const score = choices.includes(target) ? target : choices[0]
    return { type: 'bid', score }
  }
  if (board.phase === 'double') {
    return {
      type: 'double',
      yes: requiresDouble(rules) || strength(hand) >= (seat === board.landlord ? 12 : 10),
    }
  }
  const last = board.previous
  const options = suggestions(hand, last?.move ?? null)
  if (!options.length) return { type: 'pass' }
  const play = (cards: Card[]): Action => ({ type: 'play', cards })
  const best = options[0]
  if (best.cards.length === hand.length) return play(best.cards)
  const teammate = (i: number) => i !== board.landlord && seat !== board.landlord
  const danger = board.counts.some((count, i) => i !== seat && !teammate(i) && count <= 2)
  if (last) {
    if (teammate(last.seat) && (board.counts[last.seat] <= 3 || !danger || best.top >= 14))
      return { type: 'pass' }
    if (
      (best.shape === 'bomb' || best.shape === 'rocket') &&
      ((!danger && hand.length > 7) || teammate(last.seat))
    ) {
      return { type: 'pass' }
    }
  }
  const after = next(seat)
  if (board.counts[after] === 1 && !teammate(after) && best.shape === 'single') {
    const block = options.find((m) => m.shape !== 'single' && m.shape !== 'bomb' && m.shape !== 'rocket')
    if (block) return play(block.cards)
    return play([hand.reduce((a, b) => (rank(a) > rank(b) ? a : b))])
  }
  return play(best.cards)
}
