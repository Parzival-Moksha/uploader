/**
 * The Collab Room server (Go Online, IMPLOA hackathon 18 Dec). Start: node packages/oasis-room-server/dist/collab-server.js
 *
 * Env: COLLAB_CREATE_SECRET (required, 16+ chars; only someone holding it can open a room), COLLAB_BIND (127.0.0.1),
 * COLLAB_PORT (4802), COLLAB_PUBLIC_ORIGIN (e.g. https://collab.04515.xyz; the page origin guests come from).
 *
 * It answers exactly two things: the WebSocket upgrade at /collab (or /rooms/collab, the doorman's public path) and
 * GET /health from loopback. Everything else is a 404: no list, no matchmaking, no monitor. It keeps rooms in memory,
 * reads no file, opens no database and makes no outbound request. Stop it with SIGTERM or SIGINT (every room ends).
 */
import http from 'node:http'
import type { Duplex } from 'node:stream'
import { pathToFileURL } from 'node:url'
import { CollabHub, COLLAB_DEFAULTS, type CollabOptions } from './collab-hub.js'
import { acceptUpgrade, refuseUpgrade } from './collab-ws.js'

export const COLLAB_WS_PATHS = ['/collab', '/rooms/collab']

const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\]):\d{1,5}$/

/** Origins allowed to open a socket: the public page, and a local Oasis (the host's own page). */
export function originAllowed(origin: string | undefined, publicOrigin: string): boolean {
  if (!origin) return false
  if (publicOrigin && origin === publicOrigin) return true
  return LOCAL_ORIGIN.test(origin)
}

const isLoopback = (address: string | undefined) => !!address && (address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1')

export interface CollabServerOptions extends Partial<CollabOptions> {
  createSecret: string
  bind?: string
  port?: number
  publicOrigin?: string
}

export function startCollabServer(options: CollabServerOptions): Promise<{ server: http.Server; hub: CollabHub; port: number; stop(): Promise<void> }> {
  const hub = new CollabHub(options)
  const publicOrigin = (options.publicOrigin || '').replace(/\/+$/, '')
  const maxPayload = hub.options.maxPayload

  const server = http.createServer((req, res) => {
    const path = (req.url || '/').split('?')[0]
    if (path === '/health' && req.method === 'GET' && isLoopback(req.socket.remoteAddress)) {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      res.end(JSON.stringify({ ok: true, ...hub.stats() }))
      return
    }
    res.writeHead(404, { 'content-type': 'text/plain', 'cache-control': 'no-store' })
    res.end('Not Found')
  })

  server.on('upgrade', (req: http.IncomingMessage, socket: Duplex, head: Buffer) => {
    socket.on('error', () => { /* a dropped socket is not a crash */ })
    const path = req.url || '/'
    if (!COLLAB_WS_PATHS.includes(path) || req.method !== 'GET') { refuseUpgrade(socket, 404, 'Not Found'); return }
    if (String(req.headers.upgrade || '').toLowerCase() !== 'websocket') { refuseUpgrade(socket, 400, 'Bad Request'); return }
    if (!originAllowed(typeof req.headers.origin === 'string' ? req.headers.origin : undefined, publicOrigin)) {
      refuseUpgrade(socket, 403, 'Forbidden')
      return
    }
    // The doorman (the only thing in front of this loopback port) names the visitor's address; nothing else is trusted.
    const peer = req.socket.remoteAddress
    const forwarded = typeof req.headers['x-collab-ip'] === 'string' ? req.headers['x-collab-ip'].trim().slice(0, 64) : ''
    const ip = isLoopback(peer) && forwarded ? forwarded : (peer || 'unknown')
    if (!hub.admitSocket(ip)) { refuseUpgrade(socket, 429, 'Too Many Requests'); return }
    acceptUpgrade(req, socket, head, { maxPayload, ip }, ws => hub.connect(ws))
  })
  server.headersTimeout = 10_000
  server.requestTimeout = 15_000
  server.maxHeadersCount = 60

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(options.port ?? 4802, options.bind || '127.0.0.1', () => {
      server.off('error', reject)
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : options.port ?? 4802
      resolve({
        server,
        hub,
        port,
        stop: () => new Promise<void>(done => { hub.stop(); server.close(() => done()); server.closeAllConnections?.() }),
      })
    })
  })
}

async function main(): Promise<void> {
  const createSecret = process.env.COLLAB_CREATE_SECRET || ''
  if (createSecret.length < 16) {
    console.error('[collab] COLLAB_CREATE_SECRET is missing or shorter than 16 characters; not starting')
    process.exit(1)
  }
  const port = Number(process.env.COLLAB_PORT || 4802)
  const bind = process.env.COLLAB_BIND || '127.0.0.1'
  const { stop } = await startCollabServer({ createSecret, bind, port, publicOrigin: process.env.COLLAB_PUBLIC_ORIGIN || '' })
  console.log(`[collab] listening on ${bind}:${port} (rooms ${COLLAB_DEFAULTS.maxRooms}, people ${COLLAB_DEFAULTS.maxPeople}, payload ${COLLAB_DEFAULTS.maxPayload})`)
  const quit = () => { void stop().finally(() => process.exit(0)) }
  process.on('SIGTERM', quit)
  process.on('SIGINT', quit)
}

const entry = process.argv[1] ? pathToFileURL(process.argv[1]).href : ''
if (entry === import.meta.url) {
  main().catch(error => { console.error('[collab] failed to start:', error instanceof Error ? error.message : error); process.exit(1) })
}
