import { randomBytes, randomInt } from 'node:crypto'
import type { Server as HttpServer } from 'node:http'
import { Server, type Socket } from 'socket.io'
import { act, deal, multiplier, next, publicBoard, type Game } from '../shared/game.js'
import type { MessageCode } from '../shared/messages.js'
import { sameOrigin } from './api.js'
import type { Accounts } from './accounts.js'
import { decide } from '../shared/bot.js'
import {
  defaults as defaultOptions,
  validOptions,
  remainingCards,
  requiresDouble,
  votesNeeded,
  voteStatus,
  type RoomRules,
  type Dissolution,
} from '../shared/room-rules.js'
import {
  avatars,
  type ClientEvents,
  type MatchReport,
  type Command,
  type Player,
  type Profile,
  type Reply,
  type RoomView,
  type ServerEvents,
} from '../shared/protocol.js'

type Link = Socket<ClientEvents, ServerEvents>
type Seat = Player & {
  userId: number | null
  key: string
  link: Link | null
  away: number
  results: number[]
}
type Room = {
  matchId: string
  code: string
  solo: boolean
  host: number
  seats: (Seat | null)[]
  game: Game | null
  round: number
  deadline: number
  timer?: NodeJS.Timeout
  rules: RoomRules
  last: MatchReport['last']
  vote: Dissolution | null
  voteNumber: number
  voteTimer?: NodeJS.Timeout
  pausedTime: number
}

const defaults = {
  choiceMs: 12000,
  nextRoundMs: 6000,
  botMs: 1050,
  graceMs: 6000,
  waitMs: 60000,
  idleMs: 300000,
  voteMs: 30000,
}
const error = (message: MessageCode): Reply => ({ error: message })
const playing = (room: Room) => !!room.game && room.game.phase !== 'over'
const full = (room: Room) => room.seats.every((p) => p?.online)
const publicPlayer = (p: Seat | null): Player | null => {
  if (!p) return null
  const { name, avatar, score, bot, auto, online } = p
  return { name, avatar, score, bot, auto, online }
}
function participant(profile: Profile, link: Link | null, userId: number | null = null): Seat {
  return {
    name: profile.name,
    avatar: profile.avatar,
    userId,
    key: link ? randomBytes(24).toString('hex') : '',
    link,
    away: 0,
    bot: !link,
    online: true,
    auto: false,
    score: 0,
    results: [],
  }
}
function robot(room: Room) {
  const avatar = [1, 2, 3, 4, 5, 0].find((a) => room.seats.every((s) => s?.avatar !== a))!
  return participant({ name: avatars[avatar], avatar }, null)
}

export function attachRooms(http: HttpServer, accounts: Accounts, options: Partial<typeof defaults> = {}) {
  const config = { ...defaults, ...options }
  const io = new Server<ClientEvents, ServerEvents>(http, {
    serveClient: false,
    allowRequest: (req, done) => done(null, sameOrigin(req)),
    maxHttpBufferSize: 8192,
    pingInterval: 10000,
    pingTimeout: 8000,
  })
  const sessions = new Map<Link, NonNullable<ReturnType<Accounts['session']>>>()
  io.use((link, next) => {
    const auth = accounts.session(link.handshake.headers.cookie)
    if (!auth) return next(new Error('signIn'))
    sessions.set(link, auth)
    next()
  })
  function expire(link: Link) {
    link.emit('expired')
    link.disconnect(true)
  }
  accounts.onLogout = (hash) => {
    for (const [link, s] of sessions) if (s.hash === hash) expire(link)
  }
  const rooms = new Map<string, Room>()
  const memberships = new Map<Link, { room: Room; seat: number }>()
  const reports = new Map<string, { report: MatchReport; expires: number; userId: number }>()

  function send(room: Room) {
    const { code, solo, host, round, game, deadline } = room
    const board = game && publicBoard(game)
    const seats = room.seats.map(publicPlayer)
    const serverTime = Date.now()
    room.seats.forEach((p, me) => {
      if (!p?.link) return
      const view: RoomView = {
        code,
        solo,
        rules: room.rules,
        vote: room.vote,
        remaining: game && room.rules.counter ? remainingCards(game.hands[me], game.history) : undefined,
        host,
        round,
        seats,
        board,
        deadline,
        serverTime,
        me,
        hand: game?.hands[me] ?? [],
      }
      p.link.emit('state', view)
    })
  }

  function closeRoom(room: Room) {
    clearTimeout(room.timer)
    clearTimeout(room.voteTimer)
    rooms.delete(room.code)
  }

  function finishMatch(room: Room, reason: MatchReport['reason']) {
    const discarded = playing(room)
    const completed = room.round - Number(discarded)
    const scores = room.seats
      .flatMap((player, seat) => (player ? [{ player, seat }] : []))
      .sort((a, b) => b.player.score - a.player.score)
    for (const [me, player] of room.seats.entries()) {
      if (!player || player.bot) continue
      const report: MatchReport = {
        code: room.code,
        reason,
        discarded,
        completed,
        total: room.rules.rounds!,
        players: scores.map(({ player: p, seat }) => ({
          seat,
          name: p.name,
          avatar: p.avatar,
          bot: p.bot,
          mine: p === player,
          score: p.score,
          rounds: p.results,
        })),
        me,
        last: room.last,
      }
      if (player.link) {
        memberships.delete(player.link)
        player.link.emit('finished', report)
      } else reports.set(player.key, { report, userId: player.userId!, expires: Date.now() + config.idleMs })
    }
    closeRoom(room)
  }

  function resumeAfterVote(room: Room, message: MessageCode) {
    clearTimeout(room.voteTimer)
    room.vote = null
    if (room.deadline) room.deadline = Date.now() + room.pausedTime
    schedule(room)
    send(room)
    for (const p of room.seats) p?.link?.emit('notice', message)
  }

  function resolveVote(room: Room) {
    const result = voteStatus(room.vote!, room.seats)
    if (result === 'passed') finishMatch(room, 'dissolved')
    else if (result === 'failed') resumeAfterVote(room, 'voteFailed')
    else send(room)
  }

  function propose(room: Room, seat: number) {
    if (room.solo) return error('soloLeave')
    if (room.vote) return error('voteActive')
    const now = Date.now()
    clearTimeout(room.timer)
    room.pausedTime = Math.max(0, room.deadline - now)
    const votes: (boolean | null)[] = [null, null, null]
    votes[seat] = true
    room.vote = {
      id: ++room.voteNumber,
      initiator: seat,
      required: votesNeeded(room.seats),
      votes,
      expiresAt: now + config.voteMs,
    }
    room.voteTimer = setTimeout(() => resumeAfterVote(room, 'voteTimeout'), config.voteMs)
    room.voteTimer.unref()
    resolveVote(room)
    return {}
  }

  function advance(room: Room) {
    const g = room.game!
    if (g.result) {
      const result = g.result
      accounts.saveRound(
        room.matchId,
        room.code,
        room.round,
        room.solo,
        room.seats.flatMap((p, i) =>
          p?.userId ? [{ userId: p.userId, landlord: g.landlord === i, points: result.points[i] }] : [],
        ),
      )
      const { name, avatar, bot } = room.seats[result.winner]!
      room.last = {
        multiplier: multiplier(g),
        spring: g.result.spring,
        landlord: g.landlord!,
        winner: { name, avatar, bot },
        landlordWon: g.result.winner === g.landlord,
        base: g.base,
        doubled: g.doubled.map(Boolean),
        bombs: g.bombs,
      }
      room.seats.forEach((p, i) => {
        p!.score += result.points[i]
        if (p?.userId) {
          const totals = accounts.totals(p.userId)
          for (const [link, auth] of sessions) if (auth.user.id === p.userId) link.emit('totals', totals)
        }
        if (!room.solo) p!.results.push(result.points[i])
        p!.auto = false
      })
      room.deadline = !room.solo && room.round < room.rules.rounds! ? Date.now() + config.nextRoundMs : 0
    } else if (g.phase === 'double' && requiresDouble(room.rules)) {
      room.deadline = 0
    } else room.deadline = Date.now() + (g.phase === 'play' ? room.rules.turnSeconds * 1000 : config.choiceMs)
    schedule(room)
    send(room)
    if (g.result && room.round === room.rules.rounds) finishMatch(room, 'completed')
  }

  function schedule(room: Room) {
    clearTimeout(room.timer)
    const game = room.game
    if (!game || room.vote) return
    if (game.result) {
      if (!room.deadline || room.solo) return
      room.timer = setTimeout(() => begin(room), Math.max(0, room.deadline - Date.now()))
      room.timer.unref()
      return
    }
    const index = game.current
    const seat = room.seats[index]!
    const now = Date.now()
    if (!room.deadline && seat.online && !seat.bot && !seat.auto) return
    let delay = room.deadline ? room.deadline - now : Infinity
    if (seat.bot || seat.auto) {
      delay = Math.min(delay, config.botMs * (game.step === 0 ? 1.45 : 1))
    } else if (!seat.online) {
      delay = Math.min(delay, Math.max(config.botMs, seat.away + config.graceMs - now))
    }
    room.timer = setTimeout(
      () => {
        if (seat.online && !seat.bot && !seat.auto) seat.auto = true
        const action = decide(publicBoard(game), game.hands[index], room.rules)
        const issue = act(game, index, action)
        if (issue) {
          const fallback =
            game.phase === 'play'
              ? game.previous
                ? { type: 'pass' as const }
                : { type: 'play' as const, cards: [game.hands[index][0]] }
              : game.phase === 'double'
                ? { type: 'double' as const, yes: true }
                : { type: 'bid' as const, score: 3 as const }
          act(game, index, fallback)
        }
        advance(room)
      },
      Math.max(0, delay),
    )
    room.timer.unref()
  }

  function begin(room: Room) {
    if (room.vote || (room.rules.rounds !== null && room.round >= room.rules.rounds)) return
    const first = room.last ? next(room.last.landlord) : randomInt(3)
    room.game = deal(first, Math.random, room.rules)
    room.round++
    room.seats.forEach((p) => {
      p!.auto = false
    })
    advance(room)
  }

  function remove(room: Room, index: number) {
    const seat = room.seats[index]!
    if (seat.link) memberships.delete(seat.link)
    room.seats[index] = null
    if (!room.seats.some((p) => p && !p.bot)) return closeRoom(room)
    if (room.host === index) {
      room.host = room.seats.findIndex((s) => !!s?.link)
      if (room.host === -1) room.host = room.seats.findIndex((s) => s && !s.bot)
    }
    if (room.vote) resumeAfterVote(room, 'voteCancelled')
    else send(room)
  }

  function reconnect(room: Room, seat: number, link: Link) {
    const p = room.seats[seat]!
    if (p.link) {
      memberships.delete(p.link)
      p.link.emit('replaced')
    }
    p.link = link
    p.online = true
    p.away = 0
    if (room.game?.current === seat) schedule(room)
  }

  function enter(link: Link, cmd: Extract<Command, { type: 'join' | 'resume' | 'create' }>): Reply {
    let room: Room
    let seat: number
    const auth = accounts.session(link.handshake.headers.cookie)
    if (!auth) return error('signIn')
    const profile = auth.user
    if (cmd.type === 'resume') {
      const key = cmd.session?.key
      const previous = reports.get(key)
      if (
        previous &&
        previous.userId === profile.id &&
        previous.expires > Date.now() &&
        previous.report.code === cmd.session?.code
      ) {
        reports.delete(key)
        return { report: previous.report }
      }
      const found = rooms.get(cmd.session?.code)
      if (
        !key ||
        !found ||
        (seat = found.seats.findIndex((p) => p?.key === key && p.userId === profile.id)) < 0
      )
        return error('roomExpired')
      room = found
      reconnect(room, seat, link)
    } else {
      if (cmd.type === 'create') {
        const opts = cmd.options === undefined ? defaultOptions : cmd.options
        if (typeof cmd.solo !== 'boolean' || !validOptions(opts)) return error('invalidRules')
        if (rooms.size >= 512) return error('serverFull')
        let code: string
        do code = String(randomInt(100000, 1000000))
        while (rooms.has(code))
        room = {
          matchId: randomBytes(16).toString('hex'),
          code,
          solo: cmd.solo,
          rules: cmd.solo
            ? { ...defaultOptions, rounds: null }
            : {
                rounds: opts.rounds,
                counter: opts.counter,
                forceCall: opts.forceCall,
                turnSeconds: opts.turnSeconds,
                doubling: opts.doubling,
              },
          last: null,
          vote: null,
          voteNumber: 0,
          pausedTime: 0,
          host: 0,
          seats: [null, null, null],
          round: 0,
          game: null,
          deadline: 0,
        }
        rooms.set(code, room)
        seat = 0
      } else {
        const found = rooms.get(cmd.code)
        if (!found || found.solo) return error('notFound')
        room = found
        seat = room.seats.findIndex((s) => s?.userId === profile.id)
        if (seat >= 0) {
          const player = room.seats[seat]!
          if (player.online || !room.game) return error('alreadyJoined')
          player.key = randomBytes(24).toString('hex')
          reconnect(room, seat, link)
        } else {
          if (room.vote) return error('joinAfterVote')
          seat = room.seats.indexOf(null)
          if (seat === -1 || room.game) return error('roomFull')
        }
      }
      room.seats[seat] ??= participant(profile, link, profile.id)
    }
    memberships.set(link, { room, seat })
    if (cmd.type === 'create' && room.solo) {
      room.seats[1] = robot(room)
      room.seats[2] = robot(room)
      begin(room)
    } else send(room)
    return { session: { code: room.code, key: room.seats[seat]!.key } }
  }

  function processCommand(link: Link, cmd: Command): Reply {
    if (!cmd || typeof cmd !== 'object') return error('invalidRequest')
    const membership = memberships.get(link)
    if (cmd.type === 'join' || cmd.type === 'create' || cmd.type === 'resume') {
      if (membership) return error('leaveFirst')
      return enter(link, cmd)
    }
    if (!membership) return error('joinFirst')
    const { room, seat } = membership
    const player = room.seats[seat]!
    const game = room.game
    if (room.vote && cmd.type !== 'vote' && cmd.type !== 'leave') return error('voteFirst')
    switch (cmd.type) {
      case 'dissolve':
        return propose(room, seat)
      case 'vote': {
        const vote = room.vote
        if (!vote || cmd.id !== vote.id || Date.now() >= vote.expiresAt) return error('voteExpired')
        if (typeof cmd.agree !== 'boolean' || vote.votes[seat] !== null) return error('alreadyVoted')
        vote.votes[seat] = cmd.agree
        resolveVote(room)
        break
      }
      case 'leave':
        if (game && !room.solo) return error('finishMatch')
        remove(room, seat)
        break
      case 'bot':
        if (seat !== room.host || game || ![0, 1, 2].includes(cmd.seat)) return error('hostOnly')
        if (cmd.add === true && !room.seats[cmd.seat]) room.seats[cmd.seat] = robot(room)
        else if (cmd.add === false && room.seats[cmd.seat]?.bot) room.seats[cmd.seat] = null
        else return error('seatChanged')
        send(room)
        break
      case 'start':
        if (game || seat !== room.host || !full(room)) return error('hostStarts')
        begin(room)
        break
      case 'again':
        if (!room.solo) return error('finishMatch')
        if (!game?.result) return error('notOver')
        begin(room)
        break
      case 'auto':
        if (!playing(room) || typeof cmd.enabled !== 'boolean') return error('startFirst')
        if (player.auto !== cmd.enabled) {
          player.auto = cmd.enabled
          if (game!.current === seat) schedule(room)
          send(room)
        }
        break
      case 'action': {
        if (!game || game.step !== cmd.step || room.round !== cmd.round) return error('staleTurn')
        if (player.auto) return error('disableAuto')
        const action = cmd.action
        if (!action || (action.type === 'play' && !Array.isArray(action.cards)))
          return error('invalidRequest')
        const reason = act(game, seat, action)
        if (reason) return error(reason)
        advance(room)
        break
      }
      default:
        return error('unknownAction')
    }
    return {}
  }

  io.on('connection', (link) => {
    link.emit('totals', accounts.totals(sessions.get(link)!.user.id))
    let budget = 40,
      previous = Date.now()
    link.on('command', (cmd, done) => {
      if (typeof done !== 'function') return
      const now = Date.now()
      if ((sessions.get(link)?.expires ?? 0) <= now) return expire(link)
      budget = Math.min(40, budget + (now - previous) / 100)
      previous = now
      if (budget < 1) return done(error('tooFast'))
      budget--
      done(processCommand(link, cmd))
    })
    link.on('disconnect', () => {
      sessions.delete(link)
      const membership = memberships.get(link)
      if (!membership) return
      memberships.delete(link)
      const { room, seat } = membership
      const p = room.seats[seat]!
      p.link = null
      p.online = false
      p.away = Date.now()
      if (room.game?.current === seat) schedule(room)
      send(room)
    })
  })

  const sweep = setInterval(
    () => {
      const now = Date.now()
      for (const [link, s] of sessions) if (s.expires <= now) expire(link)
      for (const [key, data] of reports) if (data.expires <= now) reports.delete(key)
      for (const room of rooms.values()) {
        if (room.game && (!room.solo || playing(room))) continue
        room.seats.forEach((p, i) => {
          const ttl = room.game ? config.idleMs : config.waitMs
          if (p?.away && now - p.away >= ttl) remove(room, i)
        })
      }
    },
    Math.min(10000, config.waitMs),
  )
  sweep.unref()
  return async () => {
    clearInterval(sweep)
    accounts.onLogout = undefined
    for (const room of rooms.values()) closeRoom(room)
    memberships.clear()
    reports.clear()
    await io.close()
  }
}
