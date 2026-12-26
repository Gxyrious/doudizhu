import type { Totals, RecordItem, MatchReport } from '../shared/protocol'
import { recordRole } from '../shared/records'
import legacy from '../locales/legacy/zh-CN.json' with { type: 'json' }

export type Panel =
  | 'profile'
  | 'create'
  | 'dissolve'
  | 'vote'
  | 'join'
  | 'invite'
  | 'sound'
  | 'rules'
  | 'records'
  | 'exit'
  | 'result'
  | null
export type Open = (panel: Panel) => void
export type Settings = {
  effects: number
  voice: number
  muted: boolean
  reduced: boolean
}
export type LocalArchive = Totals & { recent: (Omit<RecordItem, 'id'> & { id: string })[] }

const prefix = 'doudizhu.'
const oldPrefix = 'orange.'

export function read<T>(key: string, fallback: T, session = false): T {
  try {
    const storage = session ? sessionStorage : localStorage
    const current = storage.getItem(prefix + key)
    const value = JSON.parse(current ?? storage.getItem(oldPrefix + key) ?? 'null')
    if (current === null && value !== null) save(key, value, session)
    return value ?? fallback
  } catch {
    return fallback
  }
}

export function save(key: string, value: unknown, session = false) {
  try {
    const storage = session ? sessionStorage : localStorage
    if (value === null) storage.removeItem(prefix + key)
    else storage.setItem(prefix + key, JSON.stringify(value))
    storage.removeItem(oldPrefix + key)
  } catch {
    return
  }
}

export function localArchive() {
  const archive = read<LocalArchive | null>('stats', null)
  if (!archive || !Array.isArray(archive.recent)) return null
  return {
    ...archive,
    recent: archive.recent.map((r) => ({ ...r, role: recordRole(r.role) })),
  }
}

export function savedReport(key: string) {
  const report = read<MatchReport | null>(key, null, true)
  const last = report?.last
  if (report && last && typeof last.winner === 'string') {
    const name = last.winner
    const winner = report.players.find((p) => p.name === name)
    last.winner = winner ?? { name, bot: false, avatar: 0 }
    if (last.spring === legacy.spring) last.spring = 'spring'
    if (last.spring === legacy.counterSpring) last.spring = 'counterSpring'
  }
  return report
}

export const getSettings = () =>
  read<Settings>('settings', {
    effects: 65,
    voice: 70,
    muted: false,
    reduced: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  })
export const signed = (score: number) => (score > 0 ? '+' : '') + score
export const joinCode = () => new URLSearchParams(location.search).get('room')?.match(/^\d{6}$/)?.[0] ?? ''
