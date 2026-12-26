import { networkInterfaces } from 'node:os'
import { createServer, connect } from 'node:net'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'

function selectInterface(name) {
  const rows = Object.entries(networkInterfaces()).flatMap(([device, list]) =>
    list
      .filter(
        (n) =>
          n.family === 'IPv4' &&
          !n.internal &&
          /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address),
      )
      .map((n) => ({ ...n, device })),
  )
  const found = name
    ? rows.find((n) => n.address === name)
    : rows.find((n) => !/vEthernet|docker|virtual|vmware|hyper-v|bridge|^(tun|tap|br-)/i.test(n.device))
  if (!found) throw Error('No private IPv4 address found. Connect to the local network or set LAN_HOST.')
  return found
}
function inSubnet(ip, network) {
  if (!ip) return false
  const address = network.address.split('.')
  const mask = network.netmask.split('.')
  return ip.split('.').every((byte, i) => ((Number(byte) ^ Number(address[i])) & Number(mask[i])) === 0)
}

export async function openLan() {
  const network = selectInterface(process.env.LAN_HOST)
  const port = Number(process.env.GAME_PORT || 3088)
  const local = 'http://127.0.0.1:' + port
  const isGame = async () => {
    try {
      const res = await fetch(local, { signal: AbortSignal.timeout(2500), redirect: 'error' })
      return res.ok && (await res.text()).includes('name="application-name" content="Doudizhu"')
    } catch {
      return false
    }
  }
  if (!(await isGame())) throw Error('Game unavailable. Check GAME_PORT and the container status.')
  const peers = new Set()
  const server = createServer((client) => {
    if (!inSubnet(client.remoteAddress, network)) return client.destroy()
    const upstream = connect({ host: '127.0.0.1', port })
    peers.add(client)
    const close = () => {
      peers.delete(client)
      client.destroy()
      upstream.destroy()
    }
    client.on('error', close).on('close', close)
    upstream.on('error', close).on('close', close)
    client.pipe(upstream).pipe(client)
  })
  const stop = () => {
    clearInterval(check)
    for (const peer of peers) peer.destroy()
    server.close()
  }
  const listenPort = Number(process.env.LAN_PORT || 3089)
  server.listen(listenPort, network.address)
  await once(server, 'listening')
  const check = setInterval(async () => {
    if (!(await isGame())) {
      console.log('Game stopped. The LAN listener is closed.')
      stop()
    }
  }, 15000)
  const origin = 'http://' + network.address + ':' + listenPort
  return { origin, stop }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { origin, stop } = await openLan()
    console.log('Open this URL on the local network ' + origin)
    console.log('Press Ctrl+C to stop the LAN listener and keep the game running.')
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
  } catch (cause) {
    console.error(cause.code === 'EADDRINUSE' ? 'Port in use. Set LAN_PORT to a free port.' : cause.message)
    process.exitCode = 1
  }
}
