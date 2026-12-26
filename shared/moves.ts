import { bins, rank, sortCards, type Card, type Move, type Shape } from './cards.js'

export function legalMoves(hand: Card[], last: Move | null): Move[] {
  if (last?.shape === 'rocket') return []
  const groups = bins(hand)
  const result: Move[] = []
  const want = (shape: Shape, n: number, top: number) =>
    !last ||
    (shape === last.shape && n === last.cards.length && top > last.top) ||
    (shape === 'bomb' && last.shape !== 'bomb')
  const add = (shape: Shape, cards: Card[], top: number) => result.push({ shape, cards, top })
  const attach = (shape: Shape, body: Card[], lo: number, hi: number, count: number, paired: boolean) => {
    if (!want(shape, body.length + (paired ? 2 : 1) * count, hi)) return
    const search = (from: number, left: number, wings: Card[]) => {
      if (!left) {
        add(shape, body.concat(sortCards(wings)), hi)
        return
      }
      for (let r = from; r < 18; r++) {
        if (r >= lo && r <= hi) continue
        const g = groups[r]
        if (paired) {
          if (g.length >= 2) search(r + 1, left - 1, wings.concat(g[0], g[1]))
        } else {
          if (g.length) search(r + 1, left - 1, wings.concat(g[0]))
          if (left >= 2 && g.length >= 2) search(r + 1, left - 2, wings.concat(g[0], g[1]))
        }
      }
    }
    search(3, count, [])
  }
  for (let r = 3; r <= 17; r++) {
    const g = groups[r]
    if (!g.length) continue
    if (want('single', 1, r)) add('single', [g[0]], r)
    if (g.length >= 2 && want('pair', 2, r)) add('pair', g.slice(0, 2), r)
    if (g.length >= 3) {
      const three = g.slice(0, 3)
      if (want('triple', 3, r)) add('triple', three, r)
      attach('tripleOne', three, r, r, 1, false)
      attach('triplePair', three, r, r, 1, true)
    }
    if (g.length === 4) {
      if (want('bomb', 4, r)) add('bomb', g, r)
      attach('fourOnes', g, r, r, 2, false)
      attach('fourPairs', g, r, r, 2, true)
    }
    for (let width = 1; width <= 3; width++) {
      const cards: Card[] = []
      for (let high = r; high <= 14 && groups[high].length >= width; high++) {
        cards.unshift(...groups[high].slice(0, width))
        const len = high - r + 1
        if (len < [0, 5, 3, 2][width]) continue
        const type = (['', 'straight', 'pairs', 'plane'] as const)[width]
        if (type && want(type, cards.length, high)) add(type, [...cards], high)
        if (width === 3) {
          if (len * 4 <= hand.length) attach('planeOnes', cards, r, high, len, false)
          if (len * 5 <= hand.length) attach('planePairs', cards, r, high, len, true)
        }
      }
    }
  }
  if (groups[16].length && groups[17].length) add('rocket', [53, 52], 17)
  return result
}

export function suggestions(hand: Card[], last: Move | null) {
  const groups = bins(hand)
  function cost(move: Move) {
    if (move.cards.length === hand.length) return -10000
    let value = move.top * 1.4 - (last ? 0 : move.cards.length * 5)
    if (move.shape === 'bomb') value += 140
    if (move.shape === 'rocket') value += 170
    const used = Array<number>(18).fill(0)
    for (const c of move.cards) used[rank(c)]++
    for (let i = 3; i < 18; i++) {
      if (!used[i]) continue
      if (groups[i].length === 4 && move.shape !== 'bomb') value += 92
      else if (groups[i].length > used[i]) value += 10
      if (i >= 15) value += 12
      value += i / 20
    }
    if (groups[16].length && groups[17].length && (used[16] || used[17]) && move.shape !== 'rocket')
      value += 80
    return value
  }
  return legalMoves(hand, last)
    .map((move) => ({ move, value: cost(move) }))
    .sort((a, b) => a.value - b.value)
    .map((p) => p.move)
}
