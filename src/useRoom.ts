import { useCallback, useEffect, useState } from 'react'
import { io, type Socket } from 'socket.io-client'
import type {
  Account,
  ClientEvents,
  Command,
  MatchReport,
  Reply,
  RoomView,
  ServerEvents,
  Session,
} from '../shared/protocol'
import type { MessageCode } from '../shared/messages'
import { read, save, savedReport } from './model'

const socket: Socket<ServerEvents, ClientEvents> = io({ autoConnect: false })
export type Send = (cmd: Command) => Promise<boolean>
export type Notify = (message: MessageCode, code?: string) => void

export function useRoom(notify: Notify, account: Account, expired: () => void) {
  const sessionKey = 'session.' + account.id
  const reportKey = 'report.' + account.id
  const session = useCallback(() => read<Session | null>(sessionKey, null, true), [sessionKey])
  const [view, setView] = useState<RoomView | null>(null)
  const [report, setReport] = useState(() => savedReport(reportKey))
  const finish = useCallback(
    (data: MatchReport | null) => {
      save(sessionKey, null, true)
      save(reportKey, data, true)
      setView(null)
      setReport(data)
    },
    [sessionKey, reportKey],
  )
  const [online, setOnline] = useState(false)
  const [restoring, setRestoring] = useState(!!session())
  const [stats, setStats] = useState(account.stats)
  const [offset, setOffset] = useState(0)
  const send = useCallback(
    async (cmd: Command) => {
      if (!socket.connected) {
        notify('connecting')
        socket.connect()
        return false
      }
      try {
        const reply: Reply = await socket.timeout(5000).emitWithAck('command', cmd)
        if (reply.error) {
          if (cmd.type === 'resume') {
            save(sessionKey, null, true)
            setView(null)
          }
          notify(reply.error)
          return false
        }
        if (reply.report) {
          finish(reply.report)
        }
        if (reply.session) save(sessionKey, reply.session, true)
        if (cmd.type === 'leave') {
          save(sessionKey, null, true)
          setView(null)
        }
        return true
      } catch {
        notify('reconnecting')
        if (socket.connected) socket.disconnect().connect()
        return false
      }
    },
    [notify, finish, sessionKey],
  )

  useEffect(() => {
    const onConnect = async () => {
      setOnline(true)
      const token = session()
      if (token) {
        setRestoring(true)
        await send({ type: 'resume', session: token })
      }
      setRestoring(false)
    }
    const onState = (data: RoomView) => {
      setRestoring(false)
      setOffset(data.serverTime - Date.now())
      setView(data)
    }
    const onReplaced = () => {
      save(sessionKey, null, true)
      setView(null)
      setRestoring(false)
      notify('replaced')
    }
    socket.on('connect', onConnect)
    socket.on('disconnect', () => setOnline(false))
    socket.on('connect_error', (error) => {
      setRestoring(false)
      if (error.message === 'signIn') expired()
    })
    socket.on('expired', expired)
    socket.on('totals', setStats)
    socket.on('state', onState)
    socket.on('replaced', onReplaced)
    socket.on('notice', notify)
    socket.on('finished', finish)
    socket.connect()
    return () => {
      socket.removeAllListeners()
      socket.disconnect()
    }
  }, [notify, send, finish, expired, sessionKey, session])

  return { view, online, restoring, send, offset, stats, report, dismissReport: () => finish(null) }
}
