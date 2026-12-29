import { expect, it } from 'vitest'
import { act, deal, multiplier, publicBoard, type Action, type BidScore, type Game } from '../shared/game.js'
import { identify } from '../shared/cards.js'
import { doublingModes } from '../shared/room-rules.js'
import { decide } from '../shared/bot.js'

const bid = (score: BidScore): Action => ({ type: 'bid', score })
const no = bid(0)
const pass: Action = { type: 'pass' }
const play = (...cards: number[]): Action => ({ type: 'play', cards })
const double = (yes: boolean): Action => ({ type: 'double', yes })
function run(g: Game, ...actions: Action[]) {
  for (const a of actions) expect(act(g, g.current, a)).toBeNull()
}
function playing() {
  const g = deal(0)
  run(g, bid(1), no, no, double(false), double(false), double(false))
  return g
}
it('keeps the kitty hidden until the highest of three bids wins', () => {
  const g = deal(1)
  const view = publicBoard(g)
  expect(view).not.toHaveProperty('hands')
  expect(view.bottom).toEqual([])
  expect(g.hands.map((h) => h.length)).toEqual([17, 17, 17])
  run(g, bid(1), bid(2))
  expect(publicBoard(g).bottom).toEqual([])
  expect(g).toMatchObject({ phase: 'bid', current: 0, base: 2, bidder: 2 })
  run(g, no)
  expect(g).toMatchObject({ phase: 'double', current: 2, landlord: 2, base: 2 })
  expect(multiplier(g)).toBe(1)
  expect(publicBoard(g).bottom).toHaveLength(3)
  expect(g.counts).toEqual([17, 17, 20])
  expect(new Set(g.hands.flat()).size).toBe(54)
  run(g, double(false), double(false), double(false))
  g.hands[2] = [0]
  run(g, play(0))
  expect(g.result?.points).toEqual([-4, -4, 8])
})
it('rejects equal, lower, non-integer or malformed bids without changing play', () => {
  const g = deal(2)
  run(g, bid(2))
  const before = structuredClone(g)
  for (const score of [1, 2, -1, 2.5, 4, NaN, '3', true, null, undefined]) {
    expect(act(g, 0, { type: 'bid', score } as Action)).toBe('invalidBid')
    expect(g).toEqual(before)
  }
  run(g, bid(3))
  expect(g).toMatchObject({ phase: 'double', current: 0, landlord: 0, base: 3, step: 2 })
  expect(act(g, 0, no)).toBe('wrongPhase')
})
it('ends bidding on the first three and combines that base with personal doubles and a spring', () => {
  const g = deal(1)
  run(g, bid(3))
  expect(g).toMatchObject({ phase: 'double', current: 1, landlord: 1, base: 3, step: 1 })
  run(g, double(true), double(false), double(true))
  g.hands[1] = [0, 1, 2, 3]
  run(g, play(0, 1, 2, 3))
  expect(multiplier(g)).toBe(4)
  expect(g.result?.points).toEqual([-48, 72, -24])
})
it('rotates on all passes and sets a landlord after two redeals', () => {
  const h = deal(0)
  run(h, no, no, no)
  expect(h.redeals).toBe(1)
  expect(h.current).toBe(1)
  run(h, no, no, no, no, no, no)
  expect(h.phase).toBe('double')
  expect(h.landlord).toBe(2)
  expect(h.base).toBe(1)
})
it('rejects invalid, duplicate, out-of-turn and unowned plays without changing state', () => {
  const g = playing()
  const before = structuredClone(g)
  expect(act(g, 1, pass)).toBeTruthy()
  for (const a of [
    pass,
    no,
    double(true),
    play(),
    play(g.hands[0][0], g.hands[0][0]),
    play(54),
    play(g.hands[1][0]),
  ]) {
    expect(act(g, 0, a)).toBeTruthy()
  }
  expect(g).toEqual(before)
})
it('preserves turns after invalid responses and clears the lead after two passes', () => {
  const g = playing()
  g.hands = [
    [12, 8, 9],
    [4, 5],
    [0, 1],
  ]
  run(g, play(12))
  expect(act(g, 1, play(4))).toBeTruthy()
  expect(act(g, 1, play(4, 5))).toBeTruthy()
  run(g, pass, pass)
  expect(g.previous).toBeNull()
  run(g, play(8, 9))
  expect(g.result).toEqual({ winner: 0, spring: 'spring', points: [4, -2, -2] })
})
it('combines rocket, bomb, doubles and spring in each stake', () => {
  const g = playing()
  g.doubled = [true, true, false]
  g.hands[0] = [0, 1, 2, 3, 52, 53]
  run(g, play(0, 1, 2, 3), pass, pass, play(52, 53))
  expect(g.bombs).toBe(2)
  expect(g.result).toEqual({ winner: 0, spring: 'spring', points: [48, -32, -16] })
  expect(act(g, 1, pass)).toBeTruthy()
})
it('awards a counter-spring when the landlord plays only once', () => {
  const g = playing()
  g.hands = [[0, 4], [5], [8, 9]]
  run(g, play(0), play(5))
  expect(g.result).toEqual({ winner: 1, spring: 'counterSpring', points: [-4, 2, 2] })
})
it('does not award a counter-spring after two landlord plays', () => {
  const g = playing()
  g.hands = [[0, 8, 20], [5, 12], [16]]
  run(g, play(0), play(5), pass, play(8), pass, play(16))
  expect(g.result).toEqual({ winner: 2, spring: null, points: [-2, 1, 1] })
})
it('yields to a farmer teammate unless the bot can go out', () => {
  const g = playing()
  g.hands = [
    [0, 4],
    [5, 6],
    [8, 9],
  ]
  run(g, play(0), play(5))
  expect(decide(publicBoard(g), [8, 9])).toEqual(pass)
  expect(decide(publicBoard(g), [8])).toEqual(play(8))
})
it('conserves cards and points across 1000 deterministic games', () => {
  let seed = 20261214
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
  for (let i = 0; i < 1000; i++) {
    const rules = {
      forceCall: i % 2 === 0,
      doubling: doublingModes[Math.floor(i / 3) % doublingModes.length],
    }
    const g = deal(i % 3, random, rules)
    while (g.phase !== 'over') {
      const action = decide(publicBoard(g), g.hands[g.current], rules)
      if (action.type === 'play' && !identify(action.cards)) throw Error('illegal bot play')
      const err = act(g, g.current, action, random)
      if (err || g.step > 180) throw Error('game ' + i + ': ' + (err ?? 'deadlock'))
      const cards = g.hands.flat().concat(g.landlord === null ? g.bottom : [])
      for (const entry of g.history) if (entry.move) cards.push(...entry.move.cards)
      if (
        cards.length !== 54 ||
        new Set(cards).size !== 54 ||
        g.hands.some((h, s) => h.length !== g.counts[s])
      )
        throw Error('lost cards, game ' + i)
    }
    expect(g.base).toBeGreaterThan(0)
    if (rules.doubling === 'forcedThree') expect(g.base).toBe(3)
    if (rules.doubling !== 'free') expect(g.doubled).toEqual([true, true, true])
    expect(g.counts[g.result!.winner]).toBe(0)
    expect(g.result!.points.reduce((a, b) => a + b)).toBe(0)
  }
}, 60000)
