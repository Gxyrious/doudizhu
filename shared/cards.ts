export type Card = number
export const suits = ['♠', '♥', '♣', '♦']
export const ranks = ['', '', '', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2']
export const rank = (c: Card) => (c < 52 ? 3 + Math.floor(c / 4) : c - 36)
export const sortCards = (hand: Card[]) => [...hand].sort((a, b) => rank(b) - rank(a) || a - b)
export const deck = () => Array.from({ length: 54 }, (_, i) => i)

export function shuffle(random = Math.random) {
  const cards = deck()
  for (let i = 53; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[cards[i], cards[j]] = [cards[j], cards[i]]
  }
  return cards
}

export type Shape =
  | 'single'
  | 'pair'
  | 'triple'
  | 'tripleOne'
  | 'triplePair'
  | 'straight'
  | 'pairs'
  | 'plane'
  | 'planeOnes'
  | 'planePairs'
  | 'fourOnes'
  | 'fourPairs'
  | 'bomb'
  | 'rocket'
export type Move = { shape: Shape; top: number; cards: Card[] }

export function bins(cards: Card[]) {
  const groups: Card[][] = Array.from({ length: 18 }, () => [])
  for (const card of cards) groups[rank(card)].push(card)
  return groups
}

export function identify(cards: Card[]): Move | null {
  const n = cards.length
  if (
    n === 0 ||
    n > 20 ||
    new Set(cards).size !== n ||
    cards.some((c) => !Number.isInteger(c) || c < 0 || c > 53)
  )
    return null
  const groups = bins(cards)
  const byCount: number[][] = [[], [], [], [], []]
  for (let r = 3; r <= 17; r++) byCount[groups[r].length].push(r)
  const [, ones, twos, threes, fours] = byCount
  const as = (shape: Shape, main: number[]): Move => ({
    shape,
    top: main[main.length - 1],
    cards: [...main]
      .reverse()
      .flatMap((r) => groups[r])
      .concat(sortCards(cards.filter((c) => !main.includes(rank(c))))),
  })
  const run = (rs: number[]) => rs[rs.length - 1] <= 14 && rs[rs.length - 1] - rs[0] === rs.length - 1
  if (n === 1) return as('single', ones)
  if (n === 2 && ones[0] === 16 && ones[1] === 17) return as('rocket', ones)
  if (n === 2 && twos.length) return as('pair', twos)
  if (n === 3 && threes.length) return as('triple', threes)
  if (n === 4 && threes.length) return as('tripleOne', threes)
  if (n === 5 && threes.length && twos.length) return as('triplePair', threes)
  if (fours.length === 1) {
    if (n === 4) return as('bomb', fours)
    if (n === 6) return as('fourOnes', fours)
    if (n === 8 && twos.length === 2) return as('fourPairs', fours)
  }
  if (n >= 5 && ones.length === n && run(ones)) return as('straight', ones)
  if (n >= 6 && twos.length * 2 === n && run(twos)) return as('pairs', twos)
  if (threes.length >= 2 && run(threes) && !fours.length) {
    if (3 * threes.length === n) return as('plane', threes)
    if (4 * threes.length === n) return as('planeOnes', threes)
    if (5 * threes.length === n && twos.length === threes.length) return as('planePairs', threes)
  }
  return null
}

export function beats(move: Move, previous: Move | null) {
  if (!previous) return true
  if (move.shape === previous.shape)
    return move.cards.length === previous.cards.length && move.top > previous.top
  return move.shape === 'rocket' || (move.shape === 'bomb' && previous.shape !== 'rocket')
}
