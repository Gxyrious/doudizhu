import { expect, it } from 'vitest'
import { act, deal, multiplier, publicBoard, type Action, type Game } from '../shared/game.js'
import { identify } from '../shared/cards.js'
import { decide } from '../shared/bot.js'

const yes: Action = { type: 'bid', yes: true }
const no: Action = { type: 'bid', yes: false }
const pass: Action = { type: 'pass' }
const play = (...cards: number[]): Action => ({ type: 'play', cards })
const double = (yes: boolean): Action => ({ type: 'double', yes })
function run(g: Game, ...actions: Action[]) {
  for (const a of actions) expect(act(g, g.current, a)).toBeNull()
}
function playing() {
  const g = deal(0)
  run(g, yes, no, no, double(false), double(false), double(false))
  return g
}
it('hides the kitty until the landlord is chosen and allows a final raise', () => {
  const g = deal(1)
  const view = publicBoard(g)
  expect(view).not.toHaveProperty('hands')
  expect(view.bottom).toEqual([])
  expect(g.hands.map((h) => h.length)).toEqual([17, 17, 17])
  run(g, yes, yes, yes)
  expect(g.current).toBe(1)
  run(g, yes)
  expect(multiplier(g)).toBe(8)
  expect(g.landlord).toBe(1)
  expect(publicBoard(g).bottom).toHaveLength(3)
  expect(g.counts).toEqual([17, 20, 17])
  expect(new Set(g.hands.flat()).size).toBe(54)
})
it('redeals up to twice and only lets the first bidder raise again', () => {
  const g = deal(0)
  run(g, no, yes, yes)
  expect(g.current).toBe(1)
  run(g, no)
  expect(g.landlord).toBe(2)
  const h = deal(0)
  run(h, no, no, no)
  expect(h.redeals).toBe(1)
  expect(h.current).toBe(1)
  run(h, no, no, no, no, no, no)
  expect(h.phase).toBe('double')
  expect(h.landlord).toBe(2)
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
    const g = deal(i % 3, random)
    while (g.phase !== 'over') {
      const action = decide(publicBoard(g), g.hands[g.current])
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
    expect(g.counts[g.result!.winner]).toBe(0)
    expect(g.result!.points.reduce((a, b) => a + b)).toBe(0)
  }
}, 60000)
