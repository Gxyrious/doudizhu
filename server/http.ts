import { accountApi } from './api.js'
import type { Accounts } from './accounts.js'
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'

const types: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
}

export function gameHttp(accounts: Accounts, root = resolve('dist/web')) {
  const api = accountApi(accounts)
  return createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'same-origin')
    if (req.url?.startsWith('/api/')) {
      await api(req, res, new URL(req.url, 'http://local'))
      return
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end()
      return
    }
    try {
      const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://local').pathname)
      if (pathname === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
        res.end('{"ok":true}')
        return
      }
      const alias = pathname === '/' ? '/index.html' : pathname
      const file = resolve(root, '.' + alias)
      const mime = types[extname(file)]
      if (!file.startsWith(root + sep) || !mime || /[\\:\0]/.test(pathname)) throw Error()
      const info = await stat(file)
      if (!info.isFile()) throw Error()
      const tag = '"' + info.mtimeMs + '-' + info.size + '"'
      res.setHeader('ETag', tag)
      res.setHeader(
        'Cache-Control',
        alias.startsWith('/assets/') ? 'public,max-age=31536000,immutable' : 'no-cache',
      )
      if (req.headers['if-none-match'] === tag) {
        res.writeHead(304).end()
        return
      }
      const body = await readFile(file)
      res.writeHead(200, {
        'Content-Type': mime + (mime.startsWith('text/') ? '; charset=utf-8' : ''),
        'Content-Length': body.byteLength,
      })
      res.end(req.method === 'HEAD' ? undefined : body)
    } catch {
      res.writeHead(404).end('Not found')
    }
  })
}
