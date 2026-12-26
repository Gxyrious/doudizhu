import { once } from 'node:events'
import { createServer } from 'node:http'
import { io, type Socket } from 'socket.io-client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Accounts } from '../server/accounts.js'
import { defaults, type Options } from '../shared/room-rules.js'
import { attachRooms } from '../server/rooms.js'
import type {
  ClientEvents,
  Command,
  Reply,
  RoomView,
  ServerEvents,
  Session,
  MatchReport,
} from '../shared/protocol.js'

type Client = Socket<ServerEvents, ClientEvents>
type Peer = {
  cookie: string
  userId: number
  link: Client
  view: RoomView
  replaced: boolean
  report?: MatchReport
  send: (cmd: Command) => Promise<Reply>
}
let url: string
let stop: () => Promise<void>
const peers: Peer[] = []
let accounts: Accounts
let sequence = 0
const make = (solo = false): Command => ({ type: 'create', solo })
const waitFor = async (check: () => boolean, timeout = 3000) => {
  await vi.waitFor(() => expect(check()).toBe(true), { timeout, interval: 10 })
}
async function connect(existing?: Peer): Promise<Peer> {
  const cookie =
    existing?.cookie ??
    (await accounts.identify('register', 'test-user-' + ++sequence, '1')).cookie.split(';')[0]
  const link: Client = io(url, {
    forceNew: true,
    transports: ['websocket'],
    extraHeaders: { Cookie: cookie },
  })
  const peer: Peer = {
    link,
    cookie,
    userId: accounts.session(cookie)!.user.id,
    view: undefined as unknown as RoomView,
    replaced: false,
    send: (cmd) => link.timeout(2000).emitWithAck('command', cmd),
  }
  link.on('state', (v) => {
    peer.view = v
  })
  link.on('finished', (r) => {
    peer.report = r
  })
  link.on('replaced', () => {
    peer.replaced = true
  })
  peers.push(peer)
  await new Promise<void>((r, reject) => link.once('connect', r).once('connect_error', reject))
  return peer
}
async function room(overrides: Partial<Options> = {}) {
  const options = { ...defaults, ...overrides }
  const clients = await Promise.all([connect(), connect(), connect()])
  const session = (await clients[0].send({ type: 'create', solo: false, options })).session!
  const sessions = [session]
  for (const p of clients.slice(1))
    sessions.push((await p.send({ type: 'join', code: session.code })).session!)
  return { clients, sessions }
}
beforeEach(async () => {
  const http = createServer()
  accounts = new Accounts(':memory:')
  stop = attachRooms(http, accounts, {
    botMs: 9,
    choiceMs: 650,
    graceMs: 40,
    waitMs: 220,
    idleMs: 1200,
    voteMs: 240,
  })
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  const address = http.address()
  if (!address || typeof address === 'string') throw Error()
  url = 'http://127.0.0.1:' + address.port
})
afterEach(async () => {
  for (const peer of peers.splice(0)) peer.link.close()
  await stop()
  accounts.close()
})

it('validates seats and host controls when adding bots and transferring ownership', async () => {
  const [host, friend] = await Promise.all([connect(), connect()])
  const { code } = (
    await host.send({ ...make(), profile: { name: 'spoofed', avatar: 4 } } as unknown as Command)
  ).session!
  expect(host.view.seats[0]?.name).toBe(accounts.session(host.cookie)!.user.name)
  expect(code).toMatch(/^\d{6}$/)
  expect((await host.send({ type: 'start' })).error).toBeTruthy()
  await friend.send({ type: 'join', code })
  expect((await friend.send({ type: 'bot', seat: 2, add: true })).error).toBeTruthy()
  await host.send({ type: 'bot', seat: 2, add: true })
  expect(host.view.seats[2]?.bot).toBe(true)
  await host.send({ type: 'bot', seat: 2, add: false })
  expect(host.view.seats[2]).toBeNull()
  await host.send({ type: 'leave' })
  await waitFor(() => friend.view.host === 1)
  await friend.send({ type: 'bot', seat: 2, add: true })
  await friend.send({ type: 'bot', seat: 0, add: true })
  expect(await friend.send({ type: 'start' })).toEqual({})
  expect(friend.view.hand).toHaveLength(17)
})

it('keeps each hand private and rejects repeated or out-of-order requests', async () => {
  const { clients, sessions } = await room()
  const fourth = await connect()
  expect((await fourth.send({ type: 'join', code: sessions[0].code })).error).toBeTruthy()
  expect((await clients[1].send({ type: 'start' })).error).toBeTruthy()
  await clients[0].send({ type: 'start' })
  await waitFor(() => clients.every((p) => p.view.board?.phase === 'call'))
  expect(new Set(clients.flatMap((p) => p.view.hand)).size).toBe(51)
  for (const p of clients) {
    const body = JSON.stringify(p.view)
    expect(p.view.hand).toHaveLength(17)
    expect(p.view.board?.bottom).toEqual([])
    expect(p.view.board).not.toHaveProperty('hands')
    for (const s of sessions) expect(body).not.toContain(s.key)
  }
  const index = clients[0].view.board!.current
  const action: Command = { type: 'action', round: 1, step: 0, action: { type: 'bid', yes: true } }
  expect((await clients[(index + 1) % 3].send(action)).error).toBeTruthy()
  expect(
    (await clients[index].send({ ...action, action: { type: 'play', cards: null as unknown as number[] } }))
      .error,
  ).toBeTruthy()
  expect(await clients[index].send(action)).toEqual({})
  expect((await clients[index].send(action)).error).toBeTruthy()
  await waitFor(() => clients.every((p) => p.view.board?.step === 1))
})

it('recovers a disconnected hand and replaces an earlier session for the same seat', async () => {
  const { clients, sessions } = await room()
  await clients[0].send({ type: 'start' })
  await waitFor(() => clients.every((p) => p.view.hand.length === 17))
  const turn = clients[0].view.board!.current
  const observer = clients[(turn + 1) % 3]
  const session = sessions[turn]
  const hand = clients[turn].view.hand
  clients[turn].link.close()
  await waitFor(() => observer.view.board?.step === 1 && !observer.view.seats[turn]?.online)
  const p = await connect(clients[turn])
  expect((await p.send({ type: 'resume', session: { ...session, key: '' } })).error).toBeTruthy()
  await p.send({ type: 'resume', session })
  expect(p.view.me).toBe(turn)
  expect(p.view.hand).toEqual(hand)
  const second = await connect(p)
  await second.send({ type: 'resume', session })
  await waitFor(() => p.replaced)
  expect((await p.send({ type: 'leave' })).error).toBeTruthy()
  expect(second.view.seats[turn]?.online).toBe(true)
})

it('settles a round and starts the next round after all players agree', async () => {
  const { clients } = await room()
  await clients[0].send({ type: 'start' })
  await Promise.all(clients.map((p) => p.send({ type: 'auto', enabled: true })))
  await waitFor(() => clients.every((p) => p.view.board?.phase === 'over'))
  const scores = clients[0].view.seats.map((p) => p!.score)
  for (const { view } of clients) {
    expect(view.board!.result!.points).toEqual(scores)
    expect(view.seats.every((p) => p && !p.auto)).toBe(true)
  }
  await Promise.all(clients.map((p) => p.send({ type: 'ready' })))
  await waitFor(() => clients.every((p) => p.view.round === 2))
  expect(clients[2].view.seats.map((p) => p!.score)).toEqual(scores)
  await clients[0].send({ type: 'leave' })
  await waitFor(() => clients[1].view.host === 1 && !!clients[1].view.seats[0]?.bot)
})

it('supports timed auto-play and cancellation in private practice', async () => {
  const [p, stranger] = await Promise.all([connect(), connect()])
  const session: Session = (await p.send(make(true))).session!
  expect((await stranger.send({ type: 'join', code: session.code })).error).toBeTruthy()
  await waitFor(() => !!p.view.seats[0]?.auto)
  await p.send({ type: 'auto', enabled: false })
  expect(p.view.seats[0]?.auto).toBe(false)
  await p.send({ type: 'leave' })
  expect((await p.send({ type: 'resume', session })).error).toBeTruthy()
})

it('releases expired seats while waiting', async () => {
  const { clients, sessions } = await room()
  clients[2].link.close()
  await waitFor(() => clients[0].view.seats[2] === null)
  const p = await connect()
  expect((await p.send({ type: 'resume', session: sessions[2] })).error).toBeTruthy()
})

it('retains departing scores, revokes their session and allows new players', async () => {
  const { clients, sessions } = await room()
  await clients[0].send({ type: 'start' })
  await Promise.all(clients.map((p) => p.send({ type: 'auto', enabled: true })))
  await waitFor(() => clients.every((p) => p.view.board?.phase === 'over'))
  const result = clients[1].view.board?.result
  await clients[0].send({ type: 'leave' })
  await waitFor(() => clients[1].view.seats[0]?.left === true)
  expect(clients[1].view.host).toBe(1)
  expect(clients[1].view.board?.result).toEqual(result)
  expect((await clients[0].send({ type: 'resume', session: sessions[0] })).error).toBeTruthy()
  expect((await clients[2].send({ type: 'ready' })).error).toBeTruthy()
  await clients[2].send({ type: 'waiting' })
  await waitFor(() => clients[1].view.seats[0] === null)
  expect(clients[1].view.board).toBeNull()
  await clients[1].send({ type: 'bot', seat: 0, add: true })
  await clients[1].send({ type: 'start' })
  expect(clients[1].view.round).toBe(2)
})

async function autoplay(clients: Peer[]) {
  await Promise.all(clients.map((p) => p.send({ type: 'auto', enabled: true })))
  await waitFor(() => clients.every((p) => p.view.board?.phase === 'over'), 5000)
}

it('validates rules across host changes and omits disabled counters on reconnect', async () => {
  const a = await connect()
  expect(
    (await a.send({ type: 'create', solo: false, options: { ...defaults, rounds: 0, counter: false } }))
      .error,
  ).toBeTruthy()
  const { clients, sessions } = await room({ rounds: 7, counter: false })
  await clients[0].send({ type: 'leave' })
  await waitFor(() => clients[1].view.host === 1)
  await clients[1].send({ type: 'bot', seat: 0, add: true })
  await clients[1].send({ type: 'start' })
  const b = await connect(clients[2])
  await b.send({ type: 'resume', session: sessions[2] })
  for (const p of [b, clients[1]]) {
    expect(p.view.rules).toEqual({ ...defaults, rounds: 7, counter: false })
    expect(p.view).not.toHaveProperty('remaining')
  }
})
it('closes a room and sends final scores at the round limit', async () => {
  const { clients, sessions } = await room({ rounds: 2, counter: true })
  await clients[0].send({ type: 'start' })
  await waitFor(() => clients.every((c) => c.view.remaining?.length === 15))
  const totals = () => clients.map((p) => p.view.remaining!.reduce((a, b) => a + b))
  expect(totals()).toEqual([37, 37, 37])
  const first = clients[0].view.board!.current
  const bid = async (i: number, yes: boolean) =>
    clients[(i + first) % 3].send({ type: 'action', action: { type: 'bid', yes }, round: 1, step: i })
  await bid(0, false)
  await bid(1, false)
  await bid(2, false)
  await waitFor(() => clients.every((p) => p.view.board!.redeals === 1))
  expect(clients[0].view.round).toBe(1)
  for (let i = 3; i < 6; i++)
    await clients[(i + first + 1) % 3].send({
      type: 'action',
      action: { type: 'bid', yes: i === 3 },
      round: 1,
      step: i,
    })
  await waitFor(() => clients.every((p) => p.view.board?.phase === 'double'))
  expect(totals().sort()).toEqual([34, 37, 37])
  await autoplay(clients)
  const firstScores = clients[0].view.board!.result!.points
  expect(clients[0].report).toBeUndefined()
  await Promise.all(clients.map((p) => p.send({ type: 'ready' })))
  await waitFor(() => clients.every((c) => c.view.round === 2))
  expect(totals()).toEqual([37, 37, 37])
  await autoplay(clients)
  await waitFor(() => clients.every((c) => !!c.report))
  for (const [i, p] of clients.entries()) {
    const lastScore = p.view.board!.result!.points[i]
    const report = p.report!
    expect(report).toMatchObject({ completed: 2, total: 2, reason: 'completed', discarded: false })
    expect(report.players.reduce((s, r) => s + r.score, 0)).toBe(0)
    expect(report.players.find((r) => r.mine)).toMatchObject({
      score: firstScores[i] + lastScore,
      rounds: [firstScores[i], lastScore],
    })
    expect((await p.send({ type: 'ready' })).error).toBeTruthy()
  }
  expect((await clients[0].send({ type: 'join', code: sessions[0].code })).error).toBeTruthy()
})
it('pauses and resumes a vote and rejects duplicate or stale votes', async () => {
  const { clients } = await room()
  const [a, b, c] = clients
  await a.send({ type: 'start' })
  await a.send({ type: 'dissolve' })
  const vote = a.view.vote!
  expect(vote.required).toBe(2)
  expect(vote.votes).toEqual([true, null, null])
  const no: Command = { type: 'vote', id: vote.id, agree: false }
  expect((await a.send(no)).error).toBeTruthy()
  expect((await b.send({ type: 'auto', enabled: true })).error).toBeTruthy()
  await b.send(no)
  expect(b.view.vote).not.toBeNull()
  expect((await b.send({ ...no, agree: true })).error).toBeTruthy()
  await c.send(no)
  await waitFor(() => clients.every((p) => !p.view.vote))
  const deadline = c.view.deadline
  await b.send({ type: 'dissolve' })
  expect((await c.send(no)).error).toBeTruthy()
  await waitFor(() => clients.every((p) => !p.view.vote))
  expect(b.view.board!.step).toBe(0)
  expect(b.view.deadline).toBeGreaterThanOrEqual(deadline + 200)
  expect(b.report).toBeUndefined()
})
it('ends play after two votes and retains only completed rounds after reconnect', async () => {
  const { clients, sessions } = await room()
  const [a, b, c] = clients
  await a.send({ type: 'start' })
  await autoplay(clients)
  const points = a.view.board!.result!.points
  await Promise.all(clients.map((p) => p.send({ type: 'ready' })))
  await waitFor(() => clients.every((p) => p.view.round === 2))
  await b.send({ type: 'dissolve' })
  const id = b.view.vote!.id
  c.link.close()
  const fresh = await connect(clients[2])
  await fresh.send({ type: 'resume', session: sessions[2] })
  expect(fresh.view.vote?.id).toBe(id)
  a.link.close()
  await waitFor(() => !fresh.view.seats[0]?.online)
  expect(fresh.view.vote!.required).toBe(2)
  await fresh.send({ type: 'vote', id, agree: true })
  await waitFor(() => !!b.report && !!fresh.report)
  expect(b.report).toMatchObject({ reason: 'dissolved', discarded: true, completed: 1, total: 8 })
  expect(fresh.report!.players.find((p) => p.mine)?.score).toBe(points[2])
  const recovery = await connect(a)
  const reply = await recovery.send({ type: 'resume', session: sessions[0] })
  expect(reply.report?.players.find((p) => p.mine)?.score).toBe(points[0])
  expect(reply.session).toBeUndefined()
  expect((await recovery.send({ type: 'start' })).error).toBeTruthy()
  expect((await b.send(make())).session).toBeDefined()
})
it('blocks membership changes during a vote and closes the room on approval', async () => {
  const { clients, sessions } = await room()
  const [a, b, c] = clients
  await c.send({ type: 'dissolve' })
  expect((await a.send({ type: 'start' })).error).toBeTruthy()
  expect((await a.send({ type: 'bot', seat: 2, add: true })).error).toBeTruthy()
  await b.send({ type: 'vote', id: c.view.vote!.id, agree: true })
  await waitFor(() => clients.every((p) => !!p.report))
  expect(a.report).toMatchObject({ completed: 0, discarded: false, reason: 'dissolved' })
  expect((await a.send({ type: 'resume', session: sessions[0] })).error).toBeTruthy()
})
it('ignores bots for a two-player vote and rejects votes in practice', async () => {
  const [a, b] = await Promise.all([connect(), connect()])
  const code = (await a.send(make())).session!.code
  await b.send({ type: 'join', code })
  await a.send({ type: 'bot', seat: 2, add: true })
  await a.send({ type: 'start' })
  await b.send({ type: 'dissolve' })
  await waitFor(() => !!a.report)
  expect(a.report!.discarded).toBe(true)
  await a.send(make(true))
  expect((await a.send({ type: 'dissolve' })).error).toBeTruthy()
})
it('keeps scores with the original players when seats are reused', async () => {
  const { clients } = await room()
  await clients[0].send({ type: 'start' })
  await autoplay(clients)
  const firstScores = clients[0].view.board!.result!.points
  await clients[2].send({ type: 'leave' })
  await clients[0].send({ type: 'waiting' })
  await clients[0].send({ type: 'bot', seat: 2, add: true })
  await clients[0].send({ type: 'start' })
  expect(clients[0].view.seats[2]?.score).toBe(0)
  await autoplay(clients.slice(0, 2))
  await clients[1].send({ type: 'dissolve' })
  await waitFor(() => !!clients[0].report)
  const report = clients[0].report!
  expect(report.completed).toBe(2)
  expect(report.players).toHaveLength(4)
  expect(report.players.some((r) => r.rounds[0] === firstScores[2] && r.rounds[1] === null)).toBe(true)
  expect(report.players.find((r) => r.bot)?.rounds[0]).toBe(null)
  expect(report.players.reduce((sum, r) => sum + r.score, 0)).toBe(0)
})

it('requires authentication and binds a seat to its account and session', async () => {
  const unauthorized: Client = io(url, { forceNew: true, transports: ['websocket'], reconnection: false })
  const denial = await new Promise<Error>((resolve) => unauthorized.once('connect_error', resolve))
  unauthorized.close()
  expect(denial.message).toBe('signIn')
  const [host, other] = await Promise.all([connect(), connect()])
  const { session } = await host.send(make())
  expect((await other.send({ type: 'resume', session: session! })).error).toBeTruthy()
  const same = await connect(host)
  expect((await same.send({ type: 'join', code: session!.code })).error).toBe('alreadyJoined')
  accounts.logout(host.cookie)
  await waitFor(() => !host.link.connected && !same.link.connected)
})

it('waits for manual doubles and applies the five-second timeout only to play', async () => {
  const { clients } = await room({ doubling: 'forced', turnSeconds: 5 })
  await clients[0].send({ type: 'start' })
  const turn = async (type: 'bid' | 'double', yes: boolean) => {
    const g = clients[0].view.board!
    const result = await clients[g.current].send({
      type: 'action',
      round: 1,
      step: g.step,
      action: { type, yes },
    })
    if (!result.error) await waitFor(() => clients.every((p) => p.view.board!.step === g.step + 1))
    return result
  }
  await turn('bid', true)
  await turn('bid', false)
  await turn('bid', false)
  const step = clients[0].view.board!.step
  expect(clients[0].view.board?.phase).toBe('double')
  expect(clients[0].view.deadline).toBe(0)
  expect((await turn('double', false)).error).toBe('mustDouble')
  await new Promise((r) => setTimeout(r, 740))
  expect(clients[0].view.board?.step).toBe(step)
  for (let i = 0; i < 3; i++) expect(await turn('double', true)).toEqual({})
  const v = clients[0].view
  expect(v.board?.doubled).toEqual([true, true, true])
  expect(v.deadline - v.serverTime).toBeGreaterThan(4900)
  expect(v.deadline - v.serverTime).toBeLessThanOrEqual(5000)
  await autoplay(clients)
  for (const p of clients) expect(accounts.records(p.userId).records).toHaveLength(1)
})

it('resumes mandatory doubling after a failed vote and handles offline players', async () => {
  const { clients, sessions } = await room({ doubling: 'forced' })
  const host = clients[0]
  await host.send({ type: 'start' })
  for (const yes of [true, false, false]) {
    const g = host.view.board!
    const cmd: Command = { type: 'action', round: 1, step: g.step, action: { type: 'bid', yes } }
    expect(await clients[g.current].send(cmd)).toEqual({})
    await waitFor(() => clients.every((p) => p.view.board!.step === g.step + 1))
  }
  const { current, step } = host.view.board!
  const rest = clients.filter((_, i) => i !== current)
  const first = clients[current]
  await first.send({ type: 'dissolve' })
  await waitFor(() => clients.every((p) => p.view.vote != null))
  for (const p of rest) await p.send({ type: 'vote', id: first.view.vote!.id, agree: false })
  await waitFor(() => clients.every((p) => p.view.vote === null))
  expect(first.view.deadline).toBe(0)
  expect(first.view.board?.step).toBe(step)
  first.link.close()
  await waitFor(() => rest.every((p) => p.view.board?.step === step + 1))
  const reconnected = await connect(first)
  await reconnected.send({ type: 'resume', session: sessions[current] })
  expect(reconnected.view.board?.doubled[current]).toBe(true)
  expect(reconnected.view.board?.current).toBe((current + 1) % 3)
  expect(reconnected.view.deadline).toBe(0)
  await autoplay([...rest, reconnected])
  for (const client of clients) expect(accounts.totals(client.userId).games).toBe(1)
})
