import type { Action, Board, Result, BidScore } from './game.js'
import type { Card } from './cards.js'
import type { Dissolution, Options, RoomRules } from './room-rules.js'

import type { MessageCode } from './messages.js'

export const avatars = ['default', 'spade', 'heart', 'club', 'diamond', 'star'] as const
export type Role = 'landlord' | 'farmer'
export type Profile = { name: string; avatar: number }
export type User = Profile & { id: number }
export type Totals = { games: number; wins: number; points: number }
export type Account = User & { stats: Totals }
export type RecordItem = {
  id: number
  time: number
  code: string
  round: number
  points: number
  role: Role
  solo: boolean
}
export type HistoryPage = { stats: Totals; records: RecordItem[]; before: number | null }
export type Player = Profile & {
  bot: boolean
  online: boolean
  auto: boolean
  score: number
}
export type Session = { code: string; key: string }
export type FinalScore = Profile & {
  seat: number
  bot: boolean
  mine: boolean
  score: number
  rounds: (number | null)[]
}
export type MatchReport = {
  code: string
  reason: 'completed' | 'dissolved'
  completed: number
  total: number
  discarded: boolean
  players: FinalScore[]
  me: number
  last: {
    multiplier: number
    spring: Result['spring']
    landlord: number
    winner: Profile & { bot: boolean }
    landlordWon: boolean
    base: BidScore
    doubled: boolean[]
    bombs: number
  } | null
}
export type RoomView = {
  rules: RoomRules
  remaining?: number[]
  vote: Dissolution | null
  code: string
  solo: boolean
  host: number
  me: number
  seats: (Player | null)[]
  round: number
  board: Board | null
  hand: Card[]
  serverTime: number
  deadline: number
}
export type Command =
  | { type: 'create'; solo: boolean; options?: Options }
  | { type: 'dissolve' }
  | { type: 'vote'; id: number; agree: boolean }
  | { type: 'join'; code: string }
  | { type: 'resume'; session: Session }
  | { type: 'bot'; seat: number; add: boolean }
  | { type: 'start' | 'leave' | 'again' }
  | { type: 'auto'; enabled: boolean }
  | { type: 'action'; action: Action; round: number; step: number }

export type Reply = { error?: MessageCode; session?: Session; report?: MatchReport }
export interface ServerEvents {
  state: (data: RoomView) => void
  replaced: () => void
  expired: () => void
  totals: (stats: Totals) => void
  finished: (report: MatchReport) => void
  notice: (message: MessageCode) => void
}
export interface ClientEvents {
  command: (command: Command, done: (reply: Reply) => void) => void
}
