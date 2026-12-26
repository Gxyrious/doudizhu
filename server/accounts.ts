import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { avatars, type Account, type User, type Totals, type HistoryPage } from '../shared/protocol.js'

import { recordRole } from '../shared/records.js'
import type { MessageCode } from '../shared/messages.js'

const sessionSeconds = 30 * 24 * 3600
export const sessionCookie = 'ddz_session'
export class AccountError extends Error {
  constructor(
    message: MessageCode,
    readonly status = 400,
  ) {
    super(message)
  }
}

function accountName(input: unknown) {
  if (typeof input !== 'string') throw new AccountError('enterName')
  const name = input.normalize('NFC').trim()
  if (
    !name ||
    [...name].length > 20 ||
    /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/.test(name)
  ) {
    throw new AccountError('invalidName')
  }
  return name
}

function derive(password: unknown, salt: string) {
  if (typeof password !== 'string' || password.length === 0) throw new AccountError('enterPassword')
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  )
}

function digest(token: string) {
  return createHash('sha256').update(token).digest('hex')
}
function cookieHash(header?: string) {
  const value = header?.match(/(?:^|;\s*)ddz_session=([a-f0-9]{64})(?:;|$)/)?.[1]
  return value && digest(value)
}

type Entry = { userId: number; points: number; landlord: boolean }
const pageSize = 25

export class Accounts {
  private readonly db: DatabaseSync
  onLogout?: (session: string) => void

  constructor(file: string) {
    this.db = new DatabaseSync(file)
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA foreign_keys=ON;
      PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE,
        avatar INTEGER NOT NULL DEFAULT 0, salt TEXT NOT NULL, verifier BLOB NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS sessions (
        hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
      CREATE TABLE IF NOT EXISTS records (
        id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
        match_id TEXT NOT NULL, code TEXT NOT NULL, round INTEGER NOT NULL, solo INTEGER NOT NULL,
        role TEXT NOT NULL, points INTEGER NOT NULL, time INTEGER NOT NULL,
        UNIQUE (match_id, round, user_id)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS records_user ON records(user_id,id DESC);
    `)
  }

  async identify(mode: 'register' | 'login', username: unknown, password: unknown) {
    const name = accountName(username)
    const row = this.db.prepare('SELECT id,avatar,salt,verifier FROM users WHERE name=?').get(name)
    let user: User
    if (mode === 'register') {
      const salt = randomBytes(16).toString('hex')
      const verifier = await derive(password, salt)
      const insert = this.db
        .prepare('INSERT INTO users(name,salt,verifier) VALUES(?,?,?) ON CONFLICT(name) DO NOTHING')
        .run(name, salt, verifier)
      if (!insert.changes) throw new AccountError('nameTaken', 409)
      user = { id: Number(insert.lastInsertRowid), name, avatar: 0 }
    } else {
      const key = await derive(password, row ? String(row.salt) : randomBytes(16).toString('hex'))
      if (!row || !timingSafeEqual(key, row.verifier as Uint8Array))
        throw new AccountError('wrongCredentials', 401)
      user = { id: Number(row.id), name, avatar: Number(row.avatar) }
    }
    this.db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now())
    const token = randomBytes(32).toString('hex')
    this.db
      .prepare('INSERT INTO sessions(hash,user_id,expires) VALUES(?,?,?)')
      .run(digest(token), user.id, Date.now() + sessionSeconds * 1000)
    return {
      account: this.account(user),
      cookie: sessionCookie + '=' + token + '; Max-Age=' + sessionSeconds,
    }
  }

  session(header?: string) {
    const hash = cookieHash(header)
    if (!hash) return null
    const row = this.db
      .prepare(
        'SELECT users.id,name,avatar,expires FROM sessions JOIN users ON users.id=user_id WHERE hash=? AND expires>?',
      )
      .get(hash, Date.now())
    if (!row) return null
    const user: User = { id: Number(row.id), name: String(row.name), avatar: Number(row.avatar) }
    return { user, hash, expires: Number(row.expires) }
  }

  logout(header?: string) {
    const hash = cookieHash(header)
    if (!hash) return
    this.db.prepare('DELETE FROM sessions WHERE hash=?').run(hash)
    this.onLogout?.(hash)
  }

  account(user: User): Account {
    return { ...user, stats: this.totals(user.id) }
  }

  avatar(user: User, id: unknown) {
    if (typeof id !== 'number' || !Number.isInteger(id) || !avatars[id])
      throw new AccountError('chooseAvatar')
    this.db.prepare('UPDATE users SET avatar=? WHERE id=?').run(id, user.id)
    return this.account({ ...user, avatar: id })
  }

  saveRound(match: string, code: string, round: number, solo: boolean, entries: Entry[]) {
    const now = Date.now()
    const statement = this.db.prepare(`
      INSERT INTO records (user_id,match_id,code,round,solo,role,points,time)
      VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(match_id,round,user_id) DO NOTHING
    `)
    this.db.exec('BEGIN IMMEDIATE')
    try {
      for (const { userId, landlord, points } of entries) {
        statement.run(userId, match, code, round, Number(solo), landlord ? 'landlord' : 'farmer', points, now)
      }
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  totals(userId: number): Totals {
    const row = this.db
      .prepare(
        'SELECT count(*) games, coalesce(sum(points>0),0) wins, coalesce(sum(points),0) points FROM records WHERE user_id=?',
      )
      .get(userId)!
    return { games: Number(row.games), wins: Number(row.wins), points: Number(row.points) }
  }

  records(userId: number, before = Number.MAX_SAFE_INTEGER): HistoryPage {
    if (!Number.isSafeInteger(before) || before <= 0) throw new AccountError('invalidCursor')
    const rows = this.db
      .prepare(
        'SELECT id,code,round,solo,role,points,time FROM records WHERE user_id=? AND id<? ORDER BY id DESC LIMIT ?',
      )
      .all(userId, before, pageSize + 1)
    const records = rows.slice(0, pageSize).map((r) => ({
      id: Number(r.id),
      time: Number(r.time),
      code: String(r.code),
      round: Number(r.round),
      solo: Boolean(r.solo),
      role: recordRole(r.role),
      points: Number(r.points),
    }))
    return { stats: this.totals(userId), records, before: rows.length > pageSize ? records.at(-1)!.id : null }
  }

  close() {
    this.db.close()
  }
}
