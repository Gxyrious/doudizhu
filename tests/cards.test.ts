import { describe, expect, it } from 'vitest'
import { beats, identify, rank, shuffle, type Card, type Shape } from '../shared/cards.js'
import { legalMoves, suggestions } from '../shared/moves.js'
import { selectRange } from '../src/selection.js'

const labels = '3456789TJQKA2xy'
function hand(pattern: string) {
  const counts = Array(15).fill(0)
  return [...pattern].map((x) => {
    const i = labels.indexOf(x)
    return i === 14 ? 53 : i * 4 + counts[i]++
  })
}
const move = (s: string) => identify(hand(s))!
const cases: [string, Shape, number][] = [
  ['2', 'single', 15],
  ['y', 'single', 17],
  ['AA', 'pair', 14],
  ['555', 'triple', 5],
  ['KKKx', 'tripleOne', 13],
  ['33344', 'triplePair', 3],
  ['34567', 'straight', 7],
  ['TJQKA', 'straight', 14],
  ['334455', 'pairs', 5],
  ['999TTT', 'plane', 10],
  ['44433355', 'planeOnes', 4],
  ['333444xy', 'planeOnes', 4],
  ['4443336677', 'planePairs', 4],
  ['333444555666', 'plane', 6],
  ['6666AA', 'fourOnes', 6],
  ['JJJJxy', 'fourOnes', 11],
  ['3333AA22', 'fourPairs', 3],
  ['2222', 'bomb', 15],
  ['xy', 'rocket', 17],
]
describe('hand classification and comparison', () => {
  it.each(cases)('recognizes %s as %s', (s, shape, top) => {
    const cards = hand(s).reverse()
    expect(identify(cards)).toMatchObject({ shape, top })
    expect(legalMoves(cards, null).some((m) => m.cards.length === cards.length && m.shape === shape)).toBe(
      true,
    )
  })
  it.each([
    '',
    '34',
    '3456',
    '3344',
    'JQKA2',
    'KKAA22',
    'AAA222',
    '3334444',
    '33334444',
    '3334445567',
    '33344455xy',
    '333555xy',
    '333444666777',
    '33344455566677788899',
  ])('rejects %s', (s) => {
    expect(move(s)).toBeNull()
  })
  it.each([[0, 0], [54], [-1], [0.1], [NaN]])('rejects duplicate or out-of-range cards %s', (...cards) => {
    expect(identify(cards)).toBeNull()
  })
  it('compares equal-length hands, bombs and the rocket', () => {
    expect(beats(move('4443'), move('333y'))).toBe(true)
    expect(beats(move('444y'), move('4443'))).toBe(false)
    expect(beats(move('456789'), move('34567'))).toBe(false)
    expect(beats(move('3333'), move('y'))).toBe(true)
    expect(beats(move('QQQQ'), move('KKKK'))).toBe(false)
    expect(beats(move('xy'), move('2222'))).toBe(true)
    expect(beats(move('2222'), move('xy'))).toBe(false)
    expect(beats(move('222233'), move('A'))).toBe(false)
  })
  it('suggests a legal finish before breaking up the hand', () => {
    const cards = hand('3334445566')
    expect(suggestions(cards, null)[0].cards.length).toBe(cards.length)
    expect(suggestions(cards, move('xy'))).toEqual([])
  })
  it('cross-checks legal plays against all subsets of small hands', () => {
    const signature = (cards: Card[]) =>
      cards
        .map(rank)
        .sort((a, b) => a - b)
        .join('-')
    for (const cards of [
      hand('333344445566'),
      hand('333444555xy'),
      hand('3456789TJQA2'),
      ...Array.from({ length: 8 }, () => shuffle().slice(0, 11)),
    ]) {
      const all = []
      for (let i = 1; i < 1 << cards.length; i++) {
        const m = identify(cards.filter((_, j) => (i >> j) & 1))
        if (m) all.push(m)
      }
      for (const last of [null, move('3'), move('444555'), move('34567'), move('3333'), move('xy')]) {
        const valid = new Set(all.filter((m) => beats(m, last)).map((m) => signature(m.cards)))
        const actual = legalMoves(cards, last)
        expect(new Set(actual.map((m) => signature(m.cards)))).toEqual(valid)
        expect(actual).toHaveLength(valid.size)
      }
    }
  })
})

describe('smart drag selection', () => {
  it.each([
    ['3345677', '34567'],
    ['3445566778', '345678'],
    ['TTJJQKAA2xy', 'TJQKA'],
    ['3334455', '334455'],
    ['3334445555', '333444555'],
    ['3344567899', '3456789'],
  ])('extracts %s as %s in either direction', (dragged, want) => {
    const cards = hand(dragged)
    for (const input of [cards, [...cards].reverse()]) {
      const selected = selectRange(input, null)
      expect(selected.every((c) => input.includes(c))).toBe(true)
      expect(selected.map(rank).sort((a, b) => a - b)).toEqual(hand(want).map(rank))
      expect(identify(selected)?.shape).toBe(move(want).shape)
    }
  })
  it('preserves complete plays and never adds missing ranks to a broken sequence', () => {
    for (const pattern of [...cases.map(([p]) => p), '3344556677', '334677', 'KKA2xy', '3344']) {
      const input = hand(pattern)
      expect(selectRange(input, null)).toEqual(input)
    }
  })
  it('fits a legal response of the same shape and length without spending a bomb automatically', () => {
    const reply = selectRange(hand('45566789'), move('34567'))
    expect(identify(reply)).toMatchObject({ shape: 'straight' })
    expect(reply).toHaveLength(5)
    expect(beats(identify(reply)!, move('34567'))).toBe(true)
    expect(selectRange(hand('444455'), move('33'))).toEqual(hand('55'))
    expect(selectRange(hand('4466788'), move('66'))).toEqual(hand('88'))
    const invalid = hand('44445')
    expect(selectRange(invalid, move('AA'))).toEqual(invalid)
    expect(selectRange(hand('4444'), move('AA'))).toEqual(hand('4444'))
  })
})
