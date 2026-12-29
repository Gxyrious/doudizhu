import type { TFunction } from 'i18next'
import { rank, ranks, type Card } from '../shared/cards'
import { avatars, type Profile, type RoomView } from '../shared/protocol'
import type { Turn } from '../shared/game'

export function displayName(t: TFunction, player: Profile & { bot: boolean }) {
  return player.bot ? t(`avatar.${avatars[player.avatar]}`) : player.name
}

export function rankName(t: TFunction, value: number, compact = false) {
  if (value === 17) return compact ? t('cards.highMark') : t('cards.high')
  if (value === 16) return compact ? t('cards.lowMark') : t('cards.low')
  return ranks[value]
}

export function cardName(t: TFunction, card: Card) {
  const value = rankName(t, rank(card))
  if (card >= 52) return value
  return t('cards.name', { rank: value, suit: t(`avatar.${avatars[(card % 4) + 1]}`) })
}

export function turnName(t: TFunction, turn: Turn, spoken = false) {
  if (turn.type === 'bid') return turn.score ? t('action.bid', { score: turn.score }) : t('action.skipCall')
  if (!turn.move) return t(`action.${turn.type}`)
  const { shape, top } = turn.move
  if (!spoken || !['single', 'pair', 'triple'].includes(shape)) return t(`shape.${shape}`)
  const value = rankName(t, top)
  const spokenRank = (['A', 'J', 'Q', 'K', '2', '10'] as const).find((r) => r === value)
  const rank = spokenRank ? t(`voice.${spokenRank}`) : value
  if (shape === 'single') return rank
  return shape === 'pair' ? t('voice.pair', { rank }) : t('voice.triple', { rank })
}

export function roundName(t: TFunction, { round, rules }: RoomView) {
  return rules.rounds === null
    ? t('common.round', { round })
    : t('common.roundOf', { round, total: rules.rounds })
}
