import { once } from 'node:events'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, expect } from 'vitest'
import { Accounts } from '../server/accounts.js'
import { gameHttp } from '../server/http.js'
import legacy from '../locales/legacy/zh-CN.json' with { type: 'json' }
import zh from '../locales/zh-CN.json' with { type: 'json' }

it('requires an account, preserves spaces and isolates history across login sessions', async () => {
  const accounts = new Accounts(':memory:')
  const server = gameHttp(accounts)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw Error()
  const request = (path: string, body?: object, cookie = '', origin = '') =>
    fetch('http://127.0.0.1:' + address.port + '/api/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', cookie, ...(origin ? { origin } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
  try {
    expect(await (await request('me')).json()).toBeNull()
    expect((await request('records')).status).toBe(401)
    const info = { username: 'rain', password: ' ' }
    expect((await request('register', info, '', 'https://other.invalid')).status).toBe(403)
    const first = await request('register', info)
    expect(first.ok).toBe(true)
    const cookie = first.headers.get('set-cookie')!
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('SameSite=Lax')
    const header = cookie.split(';')[0]
    const owner = (await first.json()) as { id: number }
    expect(Object.keys(owner).sort()).toEqual(['avatar', 'id', 'name', 'stats'])
    expect((await request('register', info)).status).toBe(409)
    expect((await request('login', { ...info, password: '  ' })).status).toBe(401)
    expect((await request('avatar', { avatar: 66 }, header)).status).toBe(400)
    expect((await request('avatar', { avatar: 3 }, header)).ok).toBe(true)
    accounts.saveRound('unique', '654321', 1, false, [{ userId: owner.id, points: 3, landlord: true }])
    const player = await request('register', { username: 'south', password: '9' })
    expect(
      await (
        await request(
          'records?userId=' + owner.id,
          undefined,
          player.headers.get('set-cookie')!.split(';')[0],
        )
      ).json(),
    ).toMatchObject({ records: [], stats: { games: 0 } })
    expect((await request('logout', {}, header)).ok).toBe(true)
    expect((await request('records', undefined, header)).status).toBe(401)
    const login = await request('login', info)
    expect(await login.json()).toMatchObject({ avatar: 3, stats: { games: 1, points: 3, wins: 1 } })
    expect((await request('records?before=-1', undefined, login.headers.get('set-cookie')!)).status).toBe(400)
  } finally {
    server.close()
    accounts.close()
  }
})

it('persists accounts, sessions and all 83 rounds without gaps or duplicate settlements', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'ddz-db-'))
  const db = join(folder, 'records.db')
  let store = new Accounts(db)
  try {
    const password = ' x '.repeat(2000) + '🔒 '
    const { cookie, account } = await store.identify('register', 'river', password)
    for (let n = 1; n <= 83; n++) {
      for (let j = 0; j < 2; j++)
        store.saveRound('A', '666777', n, false, [
          { userId: account.id, landlord: n % 2 === 0, points: n % 2 ? 1 : -1 },
        ])
    }
    const records = new DatabaseSync(db)
    try {
      expect(records.prepare('SELECT DISTINCT role FROM records ORDER BY role').all()).toEqual([
        { role: 'farmer' },
        { role: 'landlord' },
      ])
      const update = records.prepare('UPDATE records SET role = ? WHERE round = ?')
      update.run(legacy.landlord, 82)
      update.run(zh.common.farmer, 83)
    } finally {
      records.close()
    }
    store.close()
    store = new Accounts(db)
    expect(store.session(cookie)?.user.id).toBe(account.id)
    const { account: login } = await store.identify('login', 'river', password)
    expect(login.stats).toEqual({ games: 83, wins: 42, points: 1 })
    const all: number[] = []
    let before: number | undefined
    do {
      const page = store.records(account.id, before)
      for (const record of page.records) {
        expect(record.role).toBe(record.round % 2 ? 'farmer' : 'landlord')
        all.push(record.round)
      }
      before = page.before ?? undefined
    } while (before)
    expect(all).toEqual(Array.from({ length: 83 }, (_, i) => 83 - i))
  } finally {
    store.close()
    for (const suffix of ['', '-wal', '-shm']) rmSync(db + suffix, { force: true })
    rmdirSync(folder)
  }
})

it('rolls back an entire round if one score fails to save', async () => {
  const store = new Accounts(':memory:')
  try {
    const id = (await store.identify('register', 'summer', '☂')).account.id
    const valid = { userId: id, landlord: true, points: 2 }
    expect(() =>
      store.saveRound('a', '123456', 1, false, [valid, { userId: -1, landlord: false, points: -1 }]),
    ).toThrow()
    expect(store.totals(id)).toEqual({ games: 0, points: 0, wins: 0 })
    store.saveRound('a', '123456', 1, false, [valid])
    expect(store.totals(id)).toEqual({ games: 1, points: 2, wins: 1 })
  } finally {
    store.close()
  }
})
