import { once } from 'node:events'
import { createServer } from 'node:http'
import { io, type Socket } from 'socket.io-client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Accounts } from '../server/accounts.js'
import type { Action } from '../shared/game.js'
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
    nextRoundMs: 460,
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
  await waitFor(() => clients.every((p) => p.view.board?.phase === 'bid'))
  expect(new Set(clients.flatMap((p) => p.view.hand)).size).toBe(51)
  for (const p of clients) {
    const body = JSON.stringify(p.view)
    expect(p.view.hand).toHaveLength(17)
    expect(p.view.board?.bottom).toEqual([])
    expect(p.view.board).not.toHaveProperty('hands')
    for (const s of sessions) expect(body).not.toContain(s.key)
  }
  const index = clients[0].view.board!.current
  const action: Command = { type: 'action', round: 1, step: 0, action: { type: 'bid', score: 1 } }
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
  expect(p.view.hand).toEqual(expect.arrayContaining(hand))
  expect(p.view.hand).toHaveLength(p.view.board?.landlord === turn ? 20 : 17)
  const second = await connect(p)
  await second.send({ type: 'resume', session })
  await waitFor(() => p.replaced)
  expect((await p.send({ type: 'leave' })).error).toBeTruthy()
  expect(second.view.seats[turn]?.online).toBe(true)
})

async function turn(clients: Peer[], action: Action) {
  const { board, round } = clients[0].view
  const { current, step } = board!
  const reply = await clients[current].send({ type: 'action', round, step, action })
  if (!reply.error) await waitFor(() => clients.every((p) => p.view.board?.step === step + 1))
  return reply
}
it('keeps a fixed roster and opens the next round after the last landlord without any ready commands', async () => {
  const { clients } = await room()
  const [host, second, third] = clients
  await host.send({ type: 'start' })
  const first = host.view.board!.current
  expect(await turn(clients, { type: 'bid', score: 1 })).toEqual({})
  expect(await turn(clients, { type: 'bid', score: 3 })).toEqual({})
  const landlord = host.view.board!.landlord!
  expect(landlord).toBe((first + 1) % 3)
  expect((await host.send({ type: 'leave' })).error).toBe('finishMatch')
  await autoplay(clients)
  const scores = host.view.seats.map((p) => p!.score)
  const deadline = host.view.deadline
  expect(deadline).toBeGreaterThan(host.view.serverTime)
  for (const { view } of clients) {
    expect(view.board!.result!.points).toEqual(scores)
    expect(view.seats.every((p) => p && !p.auto)).toBe(true)
    expect(view.deadline).toBe(deadline)
  }
  expect((await second.send({ type: 'leave' })).error).toBe('finishMatch')
  expect((await third.send({ type: 'again' })).error).toBe('finishMatch')
  for (const type of ['waiting', 'ready', 'start'])
    expect((await host.send({ type } as Command)).error).toBeTruthy()
  await waitFor(() => clients.every((p) => p.view.round === 2))
  for (const { view } of clients) {
    expect(view.board).toMatchObject({ phase: 'bid', current: (landlord + 1) % 3, base: 0, step: 0 })
    expect(view.seats.map((p) => p!.score)).toEqual(scores)
    expect(view.host).toBe(0)
    expect(view.serverTime).toBeGreaterThanOrEqual(deadline - 2)
  }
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

it('reserves a disconnected seat across rounds and restores it to the same account by room code', async () => {
  const { clients, sessions } = await room()
  const [host, guest] = clients
  await host.send({ type: 'start' })
  await autoplay(clients)
  const score = guest.view.seats[1]!.score
  guest.link.close()
  await waitFor(() => host.view.round === 2 && !host.view.seats[1]?.online)
  const stranger = await connect()
  const join = { type: 'join' as const, code: sessions[1].code }
  expect((await stranger.send(join)).error).toBe('roomFull')
  const restored = await connect(guest)
  const session = (await restored.send(join)).session!
  expect(session.key).not.toBe(sessions[1].key)
  expect(restored.view).toMatchObject({ round: 2, me: 1 })
  expect(restored.view.seats[1]).toMatchObject({ score, online: true, bot: false })
  const old = await connect(guest)
  expect((await old.send({ type: 'resume', session: sessions[1] })).error).toBe('roomExpired')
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
  for (let i = 0; i < 3; i++) expect(await turn(clients, { type: 'bid', score: 0 })).toEqual({})
  await waitFor(() => clients.every((p) => p.view.board!.redeals === 1))
  expect(clients[0].view.round).toBe(1)
  for (const score of [2, 0, 0] as const) expect(await turn(clients, { type: 'bid', score })).toEqual({})
  await waitFor(() => clients.every((p) => p.view.board?.phase === 'double'))
  expect(totals().sort()).toEqual([34, 37, 37])
  await autoplay(clients)
  const firstScores = clients[0].view.board!.result!.points
  expect(clients[0].report).toBeUndefined()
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
    expect(report.last?.base).toBe(p.view.board!.base)
    expect(report.last?.doubled).toEqual(p.view.board!.doubled)
    expect(report.players.find((r) => r.mine)?.seat).toBe(i)
    expect((await p.send({ type: 'again' })).error).toBeTruthy()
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
it('pauses the automatic next deal for a vote and resumes its remaining delay on timeout', async () => {
  const { clients } = await room()
  const [host] = clients
  await host.send({ type: 'start' })
  await autoplay(clients)
  const { deadline, board } = host.view
  await host.send({ type: 'dissolve' })
  expect(host.view.vote).toBeTruthy()
  await waitFor(() => !host.view.vote)
  expect(host.view.board?.result).toEqual(board!.result)
  expect(host.view.deadline).toBeGreaterThanOrEqual(deadline + 200)
  await waitFor(() => host.view.round === 2)
  expect(host.view.board?.current).toBe((board!.landlord! + 1) % 3)
  expect(accounts.totals(host.userId).games).toBe(1)
})

it('cancels a scheduled deal on dissolution and retains the settled round exactly once', async () => {
  const { clients } = await room()
  const [host, b] = clients
  await host.send({ type: 'start' })
  await autoplay(clients)
  const scores = host.view.board!.result!.points
  await host.send({ type: 'dissolve' })
  await b.send({ type: 'vote', id: host.view.vote!.id, agree: true })
  await waitFor(() => clients.every((p) => !!p.report))
  for (const [seat, p] of clients.entries()) {
    expect(p.report).toMatchObject({ reason: 'dissolved', completed: 1, discarded: false })
    expect(p.report!.players.find((s) => s.mine)).toMatchObject({
      seat,
      score: scores[seat],
      rounds: [scores[seat]],
    })
    expect(accounts.records(p.userId).records).toHaveLength(1)
  }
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
  for (const score of [1, 0, 0] as const) expect(await turn(clients, { type: 'bid', score })).toEqual({})
  const step = clients[0].view.board!.step
  expect(clients[0].view.board?.phase).toBe('double')
  expect(clients[0].view.deadline).toBe(0)
  expect((await turn(clients, { type: 'double', yes: false })).error).toBe('mustDouble')
  await new Promise((r) => setTimeout(r, 740))
  expect(clients[0].view.board?.step).toBe(step)
  for (let i = 0; i < 3; i++) expect(await turn(clients, { type: 'double', yes: true })).toEqual({})
  const v = clients[0].view
  expect(v.board?.doubled).toEqual([true, true, true])
  expect(v.deadline - v.serverTime).toBeGreaterThan(4900)
  expect(v.deadline - v.serverTime).toBeLessThanOrEqual(5000)
  await autoplay(clients)
  for (const p of clients) expect(accounts.records(p.userId).records).toHaveLength(1)
})

it('resumes mandatory doubling after a failed vote and handles offline players', async () => {
  const { clients, sessions } = await room({ doubling: 'forcedThree' })
  const host = clients[0]
  await host.send({ type: 'start' })
  for (const score of [1, 2] as const)
    expect((await turn(clients, { type: 'bid', score })).error).toBe('invalidBid')
  expect(await turn(clients, { type: 'bid', score: 3 })).toEqual({})
  expect((await turn(clients, { type: 'double', yes: false })).error).toBe('mustDouble')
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
