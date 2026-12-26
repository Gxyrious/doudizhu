import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { Accounts } from './accounts.js'
import { gameHttp } from './http.js'
import { attachRooms } from './rooms.js'

const folder = resolve(process.env.DATA_DIR ?? 'data')
mkdirSync(folder, { recursive: true })
const accounts = new Accounts(resolve(folder, 'game.db'))
const server = gameHttp(accounts)
const stop = attachRooms(server, accounts)
async function close() {
  await stop()
  accounts.close()
}
process.once('SIGTERM', () => void close())
process.once('SIGINT', () => void close())
const port = Number(process.env.PORT ?? 3088)
server.listen(port, '0.0.0.0', () => console.log('Listening on port ' + port))
