import { Accounts } from '../server/accounts.js'
import { gameHttp } from '../server/http.js'
import { attachRooms } from '../server/rooms.js'

const accounts = new Accounts(':memory:')
const server = gameHttp(accounts)
attachRooms(server, accounts, { botMs: 140, graceMs: 200 })
server.listen(4189, '127.0.0.1')
