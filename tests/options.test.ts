import { it, expect } from 'vitest'
import { act, deal, publicBoard } from '../shared/game.js'
import { decide } from '../shared/bot.js'
import { defaults, requiresCall, validOptions } from '../shared/room-rules.js'

it('requires both jokers or all four twos for a mandatory bid', () => {
  const rules = { ...defaults, forceCall: true }
  expect(requiresCall([52, 53], rules)).toBe(true)
  expect(requiresCall([48, 49, 50, 51], rules)).toBe(true)
  expect(requiresCall([52, 48, 49, 50, 44, 45, 46, 47], rules)).toBe(false)
  expect(requiresCall([52, 53, 48, 49, 50, 51], defaults)).toBe(false)
  const g = simultaneousDeal(0)
  expect(act(g, 0, { type: 'bid', yes: false })).toBe('mustCall')
  expect(g.step).toBe(0)
  expect(decide(publicBoard(g), g.hands[0], rules)).toEqual({ type: 'bid', yes: true })
  expect(act(g, 0, { type: 'bid', yes: true })).toBeNull()
  expect(act(g, 1, { type: 'bid', yes: false })).toBeNull()
})
function simultaneousDeal(first: number) {
  const draws = [0, 1 / 53, 17 / 52, 18 / 51, 19 / 50, 20 / 49]
  return deal(first, () => draws.shift() ?? 0.9999, { ...defaults, forceCall: true })
}
it('resolves two mandatory bidders in seat order and ignores the kitty', () => {
  for (const [first, required] of [
    [0, 0],
    [1, 1],
    [2, 0],
  ]) {
    const g = simultaneousDeal(first)
    expect(g.hands[0].slice(0, 2)).toEqual([53, 52])
    expect(g.hands[1].filter((c) => c >= 48 && c <= 51)).toHaveLength(4)
    expect(new Set([...g.hands.flat(), ...g.bottom]).size).toBe(54)
    expect(g.current).toBe(required)
    expect(act(g, required, { type: 'bid', yes: false })).toBe('mustCall')
    expect(act(g, required, { type: 'bid', yes: true })).toBeNull()
  }
  const g = deal(2, () => 0.9999, { ...defaults, forceCall: true })
  expect(g.bottom).toContain(53)
  expect(act(g, g.current, { type: 'bid', yes: false })).toBeNull()
})

it('preserves mandatory bids across redeals without forcing raises', () => {
  let state = 223
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32
  const rules = { ...defaults, forceCall: true, doubling: 'forced' as const }
  let checks = 0
  for (let i = 0; i < 300; i++) {
    const g = deal(i % 3, random, rules)
    for (let d = 0; d < 3; d++) {
      if (g.hands.some((h) => requiresCall(h, rules))) {
        checks++
        expect(requiresCall(g.hands[g.current], rules)).toBe(true)
        expect(act(g, g.current, { type: 'bid', yes: false })).toBe('mustCall')
        break
      }
      for (let b = 0; b < 3; b++) expect(act(g, g.current, { type: 'bid', yes: false }, random)).toBeNull()
    }
    expect(g.rules).toEqual(rules)
    if (g.phase === 'call') {
      for (const yes of [true, true, false, false]) expect(act(g, g.current, { type: 'bid', yes })).toBeNull()
    }
    while (g.phase === 'double') {
      const choice = decide(publicBoard(g), g.hands[g.current], rules)
      expect(choice).toEqual({ type: 'double', yes: true })
      expect(act(g, g.current, choice)).toBeNull()
    }
  }
  expect(checks).toBeGreaterThan(100)
})
it('accepts supported rules with integer turn timers from 5 to 20 seconds', () => {
  for (const turnSeconds of [5, 11, 20]) expect(validOptions({ ...defaults, turnSeconds })).toBe(true)
  for (const turnSeconds of [0, 4, 5.5, '20', 21, Infinity])
    expect(validOptions({ ...defaults, turnSeconds })).toBe(false)
  expect(validOptions({ ...defaults, doubling: 'auto' })).toBe(false)
  expect(validOptions({ ...defaults, forceCall: 1 })).toBe(false)
})
