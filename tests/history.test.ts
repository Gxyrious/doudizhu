import { expect, it } from 'vitest'
import { historyRows } from '../src/roundHistory'
import { act, deal, publicBoard, type Turn } from '../shared/game'
import { decide } from '../shared/bot'
import { identify } from '../shared/cards'

it('keeps all rows empty before the first play and hides them until a bid wins', () => {
  const history: Turn[] = [
    { seat: 0, type: 'call' },
    { seat: 1, type: 'rob' },
    { seat: 2, type: 'skipRob' },
    { seat: 0, type: 'skipRob' },
    { seat: 1, type: 'double' },
  ]
  expect(historyRows({ landlord: null, history })).toEqual([])
  expect(historyRows({ landlord: 1, history })).toEqual([
    { seat: 1, position: 'landlord', turns: [] },
    { seat: 2, position: 'next', turns: [] },
    { seat: 0, position: 'previous', turns: [] },
  ])
})

it('aligns plays and passes in landlord order across tricks', () => {
  for (const landlord of [0, 1, 2]) {
    const lower = (landlord + 1) % 3,
      upper = (landlord + 2) % 3
    const plays: Turn[] = [
      { seat: landlord, type: 'play', move: identify([0, 1])! },
      { seat: lower, type: 'pass' },
      { seat: upper, type: 'play', move: identify([40, 41])! },
      { seat: landlord, type: 'pass' },
      { seat: lower, type: 'pass' },
      { seat: upper, type: 'play', move: identify([4, 8, 12, 16, 20])! },
      { seat: landlord, type: 'play', move: identify([52, 53])! },
    ]
    const history: Turn[] = [
      { seat: landlord, type: 'call' },
      { seat: lower, type: 'double' },
      { seat: upper, type: 'skipDouble' },
      ...plays,
    ]
    const rows = historyRows({ landlord, history })
    expect(rows.map((r) => r.seat)).toEqual([landlord, lower, upper])
    expect(rows.map((r) => r.turns)).toEqual([
      [plays[0], plays[3], plays[6]],
      [plays[1], plays[4]],
      [plays[2], plays[5]],
    ])
    expect(rows[0].turns[2].move?.cards).toEqual([53, 52])
    expect(history).toHaveLength(10)
  }
})

it('clears redeals and reconstructs the full play sequence', () => {
  let state = 521
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32
  const g = deal(0, random)
  for (let i = 0; i < 9; i++) {
    expect(act(g, g.current, { type: 'bid', yes: false }, random)).toBeNull()
    expect(historyRows(g).flatMap((row) => row.turns)).toEqual([])
  }
  const log: Turn[] = []
  for (let i = 0; i < 170 && g.phase !== 'over'; i++) {
    const playing = g.phase === 'play'
    const action = decide(publicBoard(g), g.hands[g.current])
    expect(act(g, g.current, action, random)).toBeNull()
    if (playing) log.push(g.history.at(-1)!)
    const rows = historyRows(publicBoard(g))
    expect(rows.flatMap((row) => row.turns)).toHaveLength(log.length)
    log.forEach((turn, idx) => expect(rows[idx % 3].turns[Math.floor(idx / 3)]).toBe(turn))
  }
  expect(g.phase).toBe('over')
  expect(historyRows(deal(1, random))).toEqual([])
})
