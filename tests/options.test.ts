import { it, expect } from 'vitest'
import { act, allowedBids, deal, publicBoard } from '../shared/game.js'
import { decide } from '../shared/bot.js'
import { defaults, requiresCall, validOptions } from '../shared/room-rules.js'

it('requires both jokers or all four twos for a mandatory bid', () => {
  const rules = { ...defaults, forceCall: true }
  expect(requiresCall([52, 53], rules)).toBe(true)
  expect(requiresCall([48, 49, 50, 51], rules)).toBe(true)
  expect(requiresCall([52, 48, 49, 50, 44, 45, 46, 47], rules)).toBe(false)
  expect(requiresCall([52, 53, 48, 49, 50, 51], defaults)).toBe(false)
  const g = simultaneousDeal(0)
  expect(act(g, 0, { type: 'bid', score: 0 })).toBe('mustCall')
  expect(g.step).toBe(0)
  expect(decide(publicBoard(g), g.hands[0], rules)).toMatchObject({ type: 'bid', score: expect.any(Number) })
  expect(act(g, 0, { type: 'bid', score: 1 })).toBeNull()
  expect(act(g, 1, { type: 'bid', score: 0 })).toBe('mustCall')
  expect(allowedBids(g.base, g.hands[1], rules)).toEqual([2, 3])
  expect(act(g, 1, { type: 'bid', score: 2 })).toBeNull()
  expect(act(g, 2, { type: 'bid', score: 0 })).toBeNull()
  expect(g.landlord).toBe(1)
})
function simultaneousDeal(first: number) {
  const draws = [0, 1 / 53, 17 / 52, 18 / 51, 19 / 50, 20 / 49]
  return deal(first, () => draws.shift() ?? 0.9999, { ...defaults, forceCall: true })
}
it('keeps the designated opener even when another player must bid and ignores the kitty', () => {
  for (const first of [0, 1, 2]) {
    const g = simultaneousDeal(first)
    expect(g.hands[0].slice(0, 2)).toEqual([53, 52])
    expect(g.hands[1].filter((c) => c >= 48 && c <= 51)).toHaveLength(4)
    expect(new Set([...g.hands.flat(), ...g.bottom]).size).toBe(54)
    expect(g.current).toBe(first)
    if (first === 2) expect(act(g, 2, { type: 'bid', score: 0 })).toBeNull()
    expect(act(g, g.current, { type: 'bid', score: 0 })).toBe('mustCall')
    expect(act(g, g.current, { type: 'bid', score: 3 })).toBeNull()
  }
  const g = deal(2, () => 0.9999, { ...defaults, forceCall: true })
  expect(g.bottom).toContain(53)
  expect(act(g, g.current, { type: 'bid', score: 0 })).toBeNull()
})

it('limits positive bids to three, enforces mandatory bids and requires each double', () => {
  const rules = { ...defaults, doubling: 'forcedThree' as const, forceCall: true }
  expect(validOptions(rules)).toBe(true)
  expect(allowedBids(0, [52], rules)).toEqual([0, 3])
  expect(allowedBids(0, [52, 53], rules)).toEqual([3])
  expect(allowedBids(0, [48, 49, 50, 51], rules)).toEqual([3])
  const g = deal(0, Math.random, rules)
  g.hands[0] = [0]
  g.hands[1] = [52, 53]
  expect(act(g, 0, { type: 'bid', score: 1 })).toBe('invalidBid')
  expect(act(g, 0, { type: 'bid', score: 2 })).toBe('invalidBid')
  expect(act(g, 0, { type: 'bid', score: 0 })).toBeNull()
  expect(act(g, 1, { type: 'bid', score: 0 })).toBe('mustCall')
  expect(decide(publicBoard(g), g.hands[1], rules)).toEqual({ type: 'bid', score: 3 })
  expect(act(g, 1, { type: 'bid', score: 3 })).toBeNull()
  expect(g).toMatchObject({ base: 3, landlord: 1, current: 1, phase: 'double', doubled: [null, null, null] })
  for (const seat of [1, 2, 0]) {
    expect(act(g, seat, { type: 'double', yes: false })).toBe('mustDouble')
    expect(act(g, seat, { type: 'double', yes: true })).toBeNull()
  }
  expect(g.phase).toBe('play')
})
it('uses a base of three if every player passes in all three deals under three-only rules', () => {
  const rules = { ...defaults, doubling: 'forcedThree' as const }
  const g = deal(2, Math.random, rules)
  for (let b = 0; b < 9; b++) expect(act(g, g.current, { type: 'bid', score: 0 })).toBeNull()
  expect(g).toMatchObject({ redeals: 2, landlord: 1, base: 3, phase: 'double' })
})
it('keeps the mandatory bid rule active on redeals and uses seat order', () => {
  let state = 223
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32
  const rules = { ...defaults, forceCall: true, doubling: 'forced' as const }
  let checks = 0
  for (let i = 0; i < 300; i++) {
    const g = deal(i % 3, random, rules)
    while (g.phase === 'bid') {
      const mandatory = requiresCall(g.hands[g.current], rules)
      const issue = act(g, g.current, { type: 'bid', score: 0 }, random)
      if (mandatory) {
        checks++
        expect(issue).toBe('mustCall')
        const choice = decide(publicBoard(g), g.hands[g.current], rules)
        expect(act(g, g.current, choice, random)).toBeNull()
      } else expect(issue).toBeNull()
      expect(g.step).toBeLessThanOrEqual(9)
    }
    expect(g.rules).toEqual(rules)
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
