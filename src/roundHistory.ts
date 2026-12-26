import { next, type Board } from '../shared/game'

export function historyRows({ landlord, history }: Pick<Board, 'landlord' | 'history'>) {
  if (landlord === null) return []
  const first = history.findIndex((turn) => turn.move !== undefined)
  const plays = first < 0 ? [] : history.slice(first)
  const labels = ['landlord', 'next', 'previous'] as const
  return [landlord, next(landlord), next(next(landlord))].map((seat, index) => ({
    seat,
    position: labels[index],
    turns: plays.filter((turn) => turn.seat === seat),
  }))
}
