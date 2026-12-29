import { beats, identify, type Card, type Move } from '../shared/cards'
import { legalMoves, suggestions } from '../shared/moves'

function span(move: Move) {
  if (move.shape === 'straight') return move.cards.length
  if (move.shape === 'pairs') return move.cards.length / 2
  if (move.shape === 'plane') return move.cards.length / 3
  return 0
}

export function selectRange(cards: Card[], previous: Move | null) {
  const exact = identify(cards)
  if (exact && beats(exact, previous)) return cards
  if (previous) {
    const reply = suggestions(cards, previous).find((move) => move.shape === previous.shape)
    if (reply) return reply.cards
  }
  if (exact || cards.length < 5) return cards
  let best: Move | undefined
  for (const move of legalMoves(cards, null)) {
    const length = span(move)
    if (!length) continue
    if (!best || length > span(best) || (length === span(best) && move.cards.length > best.cards.length))
      best = move
  }
  return best?.cards ?? cards
}
