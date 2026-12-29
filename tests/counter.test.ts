import { expect, it } from 'vitest'
import { act, deal, publicBoard } from '../shared/game.js'
import { decide } from '../shared/bot.js'
import { bins, deck } from '../shared/cards.js'
import { defaults, counterRanks, remainingCards, votesNeeded, validOptions } from '../shared/room-rules.js'

it('subtracts the hand and public plays while distinguishing both jokers', () => {
  const hand = [0, 2, 52, 51]
  const cards = remainingCards(hand, [
    { seat: 2, type: 'play', move: { shape: 'pair', top: 3, cards: [1, 3] } },
    { seat: 0, type: 'pass' },
  ])
  expect(cards).toEqual([1, 0, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 0])
  expect(remainingCards(deck(), [])).toEqual(Array(15).fill(0))
})
it('counts unseen cards for every seat after redeals and on every turn', () => {
  const game = deal(1)
  for (let i = 0; i < 9; i++) {
    expect(act(game, game.current, { type: 'bid', score: 0 })).toBeNull()
    for (let seat = 0; seat < 3; seat++) {
      const unseen = game.hands
        .filter((_, i) => i !== seat)
        .flat()
        .concat(game.landlord === null ? game.bottom : [])
      const groups = bins(unseen)
      expect(remainingCards(game.hands[seat], game.history)).toEqual(
        counterRanks.map((r) => groups[r].length),
      )
    }
  }
  expect(game.redeals).toBe(2)
  for (let n = 0; game.phase !== 'over' && n < 180; n++) {
    expect(act(game, game.current, decide(publicBoard(game), game.hands[game.current]))).toBeNull()
    for (let seat = 0; seat < 3; seat++) {
      const others = game.hands.filter((_, i) => i !== seat).flat()
      const groups = bins(others)
      expect(remainingCards(game.hands[seat], game.history)).toEqual(
        counterRanks.map((r) => groups[r].length),
      )
    }
  }
  expect(game.phase).toBe('over')
})
it('requires whole rounds and counts all human seats including disconnected players', () => {
  expect(validOptions({ ...defaults, rounds: 99, counter: false })).toBe(true)
  for (const rounds of [NaN, 1.4, -1, 100, '2', null, 0])
    expect(validOptions({ ...defaults, rounds, counter: true })).toBe(false)
  expect(validOptions({ ...defaults, rounds: 1, counter: 'yes' })).toBe(false)
  const human = { bot: false },
    bot = { bot: true }
  expect(votesNeeded([human, human, human])).toBe(2)
  expect(votesNeeded([human, human, bot])).toBe(1)
  const offline = { bot: false, online: false }
  expect(votesNeeded([human, human, offline])).toBe(2)
  expect(votesNeeded([human, null, offline])).toBe(1)
})
