import type { IncomingMessage, ServerResponse } from 'node:http'
import { Accounts, AccountError, sessionCookie } from './accounts.js'

export function sameOrigin(req: IncomingMessage) {
  if (!req.headers.origin) return req.headers['sec-fetch-site'] !== 'cross-site'
  try {
    const origin = new URL(req.headers.origin)
    return ['http:', 'https:'].includes(origin.protocol) && origin.host === req.headers.host
  } catch {
    return false
  }
}

async function jsonBody(req: IncomingMessage) {
  if (req.headers['content-type']?.split(';')[0]?.trim() !== 'application/json')
    throw new AccountError('invalidRequest', 415)
  let size = 0
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > 1024 * 1024) throw new AccountError('tooLarge', 413)
    chunks.push(chunk)
  }
  let value: unknown
  try {
    value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new AccountError('invalidRequest')
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AccountError('invalidRequest')
  return value as Record<string, unknown>
}

export function accountApi(accounts: Accounts) {
  const attempts = new Map<string, { remaining: number; until: number }>()
  let busy = 0
  function limit(key: string) {
    const now = Date.now()
    let a = attempts.get(key)
    if (!a || a.until <= now) {
      for (const [ip, x] of attempts) if (x.until <= now) attempts.delete(ip)
      a = { remaining: 40, until: now + 60000 }
      attempts.set(key, a)
    }
    if (busy >= 6 || a.remaining-- <= 0) throw new AccountError('rateLimit', 429)
  }
  return async (req: IncomingMessage, res: ServerResponse, url: URL) => {
    const respond = (data: unknown, status = 200) => {
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      })
      res.end(JSON.stringify(data))
    }
    const setCookie = (value: string) => {
      const secure = req.headers.origin?.startsWith('https://')
      res.setHeader('Set-Cookie', value + '; Path=/; HttpOnly; SameSite=Lax' + (secure ? '; Secure' : ''))
    }
    const cookie = req.headers.cookie
    try {
      if (!sameOrigin(req)) throw new AccountError('wrongOrigin', 403)
      if (req.method === 'GET') {
        const current = accounts.session(cookie)
        if (url.pathname === '/api/me') return respond(current ? accounts.account(current.user) : null)
        if (!current) throw new AccountError('signIn', 401)
        if (url.pathname === '/api/records') {
          const cursor = url.searchParams.get('before')
          return respond(accounts.records(current.user.id, cursor === null ? undefined : Number(cursor)))
        }
      } else if (req.method === 'POST') {
        const body = await jsonBody(req)
        if (url.pathname === '/api/login' || url.pathname === '/api/register') {
          limit(req.socket.remoteAddress || '')
          busy++
          try {
            const result = await accounts.identify(
              url.pathname === '/api/login' ? 'login' : 'register',
              body.username,
              body.password,
            )
            accounts.logout(cookie)
            setCookie(result.cookie)
            return respond(result.account)
          } finally {
            busy--
          }
        }
        if (url.pathname === '/api/logout') {
          accounts.logout(cookie)
          setCookie(sessionCookie + '=; Max-Age=0')
          return respond(null)
        }
        if (url.pathname === '/api/avatar') {
          const current = accounts.session(cookie)
          if (!current) throw new AccountError('signIn', 401)
          return respond(accounts.avatar(current.user, body.avatar))
        }
      }
      respond({ error: 'noRoute' }, 404)
    } catch (error) {
      if (error instanceof AccountError) return respond({ error: error.message }, error.status)
      respond({ error: 'unavailable' }, 500)
    }
  }
}
