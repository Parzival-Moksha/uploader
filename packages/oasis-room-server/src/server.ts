import { Server, matchMaker } from '@colyseus/core'
import { WebSocketTransport } from '@colyseus/ws-transport'
import http from 'node:http'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import { WorldRoom, resolveInternalCommandSecret } from './rooms/WorldRoom.js'
import { markWorldDeleted, sameSecret } from './deleted-worlds.js'
import { getRosterStats, getWorldPlayers, getWorldRoomMetrics, rosterHasSession } from './world-roster.js'
import { isLocalAsk, worldCounts } from './commons-copies.js'
import { worldRoomsFromListings } from './room-numbers.js'

// 4519 NOT 4517: the OpenClaw/Hermes WSS relay sidecar
// (scripts/openclaw-relay.mjs, ecosystem.openclaw.config.cjs) already binds
// 4517. The Colyseus room sidecar must not collide with it on hosted PM2.
const PORT = Number(process.env.OASIS_ROOM_PORT) || 4519
const eventLoopDelay = monitorEventLoopDelay({ resolution: 20 })
eventLoopDelay.enable()

function processSnapshot() {
  const memory = process.memoryUsage()
  const cpu = process.cpuUsage()
  return {
    pid: process.pid,
    uptimeSec: Math.round(process.uptime()),
    memory: {
      rssMb: Math.round(memory.rss / 1024 / 1024),
      heapUsedMb: Math.round(memory.heapUsed / 1024 / 1024),
      heapTotalMb: Math.round(memory.heapTotal / 1024 / 1024),
      externalMb: Math.round(memory.external / 1024 / 1024),
    },
    cpu: {
      userMs: Math.round(cpu.user / 1000),
      systemMs: Math.round(cpu.system / 1000),
    },
    eventLoopDelayMs: {
      mean: Number.isFinite(eventLoopDelay.mean) ? Math.round(eventLoopDelay.mean / 1e6) : 0,
      p95: Math.round(eventLoopDelay.percentile(95) / 1e6),
      max: Math.round(eventLoopDelay.max / 1e6),
    },
  }
}

const httpServer = http.createServer((req, res) => {
  // Match both /health and /rooms/health: locally we serve on root, but on
  // hosted nginx routes /rooms/* here so /rooms/health is the public URL.
  // Nginx is configured to rewrite /rooms away, so by the time the request
  // lands we typically see /health. Match both for resilience.
  const url = req.url || ''
  if (url === '/health' || url === '/rooms/health') {
    matchMaker.stats.fetchAll()
      .then(stats => {
        const totalRooms = stats.reduce((sum, node) => sum + node.roomCount, 0)
        const totalConns = stats.reduce((sum, node) => sum + node.ccu, 0)
        const rosterStats = getRosterStats()
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({
          ok: true,
          generatedAt: new Date().toISOString(),
          rooms: totalRooms,
          connections: totalConns,
          roster: rosterStats,
          worldMetrics: getWorldRoomMetrics(),
          process: processSnapshot(),
        }))
      })
      .catch(error => {
        res.writeHead(500, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: false, error: String(error?.message || error) }))
      })
    return
  }
  // /world-players?worldId=X — players currently connected to that world.
  // Also matches /rooms/world-players?worldId=X for the nginx-hosted path.
  if (url.startsWith('/world-players') || url.startsWith('/rooms/world-players')) {
    try {
      const u = new URL(url, 'http://internal')
      const worldId = (u.searchParams.get('worldId') || '').trim().replace(/[^a-zA-Z0-9_:.-]/g, '').slice(0, 96)
      const players = worldId ? getWorldPlayers(worldId) : []
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true, worldId, players }))
    } catch (error) {
      res.writeHead(500, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: false, error: String((error as Error)?.message || error) }))
    }
    return
  }
  // /world-rooms?worldId=X — this world's rooms: number, people here, seats (the room chip lists them so two friends
  // in different rooms can meet; the owner, 28 Nov). No names, no ids beyond the room's own.
  if (url.startsWith('/world-rooms') || url.startsWith('/rooms/world-rooms')) {
    const u = new URL(url, 'http://internal')
    const worldId = (u.searchParams.get('worldId') || '').trim().replace(/[^a-zA-Z0-9_:.-]/g, '').slice(0, 96)
    // Only for a world the asker is in right now: its own live session must be on that world's roster (Merge Goat,
    // 28 Nov: otherwise any world id, private ones included, answered with its rooms and head counts).
    const sessionId = (u.searchParams.get('sessionId') || '').trim().slice(0, 64)
    if (!rosterHasSession(worldId, sessionId)) {
      res.writeHead(403, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: false, error: 'Only for the world you are in.' }))
      return
    }
    matchMaker.query({ name: 'world' })
      .then(listings => {
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        res.end(JSON.stringify({ ok: true, worldId, rooms: worldId ? worldRoomsFromListings(listings, worldId) : [] }))
      })
      .catch(error => {
        res.writeHead(500, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: false, error: String(error?.message || error) }))
      })
    return
  }
  // /world-counts?worlds=a,b,... — people per world over all its rooms, for the doorman's router on this machine
  // (it sends a newcomer to the first commons copy with a seat). Loopback only, never through a proxy; no names.
  if (url.startsWith('/world-counts?') || url === '/world-counts') {
    if (!isLocalAsk(req.socket.remoteAddress, req.headers)) {
      res.writeHead(404, { 'content-type': 'text/plain' })
      res.end('oasis-room-server')
      return
    }
    const u = new URL(url, 'http://internal')
    const worldIds = (u.searchParams.get('worlds') || '').split(',')
      .map(id => id.trim()).filter(id => /^[A-Za-z0-9_:.-]{1,96}$/.test(id)).slice(0, 128)
    matchMaker.query({ name: 'world' })
      .then(listings => {
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        res.end(JSON.stringify({ ok: true, counts: worldCounts(listings, worldIds) }))
      })
      .catch(error => {
        res.writeHead(500, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: false, error: String(error?.message || error) }))
      })
    return
  }
  // POST /world-deleted?worldId=X: the page server says that a world's maker deleted it; its rooms end without saving.
  // This machine only, never through a proxy, with the secret both servers share.
  if (url.startsWith('/world-deleted')) {
    const worldId = new URL(url, 'http://internal').searchParams.get('worldId') || ''
    let trusted = false
    try { trusted = isLocalAsk(req.socket.remoteAddress, req.headers) && sameSecret(req.headers['x-oasis-room-secret'], resolveInternalCommandSecret()) } catch { /* no secret set: nobody is trusted */ }
    if (req.method !== 'POST' || !trusted || !/^[A-Za-z0-9_:.-]{1,96}$/.test(worldId)) {
      res.writeHead(404, { 'content-type': 'text/plain' })
      res.end('oasis-room-server')
      return
    }
    markWorldDeleted(worldId)
    matchMaker.query({ name: 'world' })
      .then(listings => Promise.allSettled(listings
        .filter(listing => (listing.metadata as { worldId?: string } | undefined)?.worldId === worldId)
        .map(listing => matchMaker.remoteRoomCall(listing.roomId, 'endDeleted'))))
      .then(rooms => {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: true, rooms: rooms.length }))
      })
      .catch(error => {
        res.writeHead(500, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: false, error: String(error?.message || error) }))
      })
    return
  }
  // /room-metrics?worldId=X — command/mutation counters for stress calibration.
  if (url.startsWith('/room-metrics') || url.startsWith('/rooms/room-metrics')) {
    try {
      const u = new URL(url, 'http://internal')
      const worldId = (u.searchParams.get('worldId') || '').trim().replace(/[^a-zA-Z0-9_:.-]/g, '').slice(0, 96)
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true, metrics: getWorldRoomMetrics(worldId || undefined) }))
    } catch (error) {
      res.writeHead(500, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: false, error: String((error as Error)?.message || error) }))
    }
    return
  }
  res.writeHead(404, { 'content-type': 'text/plain' })
  res.end('oasis-room-server')
})

const gameServer = new Server({
  transport: new WebSocketTransport({
    server: httpServer,
    // Set the ws-transport payload ceiling slightly above the app-level
    // MUTATION_MAX_BYTES (16 KiB) so our silent app-level drop fires first.
    // Default ws@8 maxPayload is lower than 16 KiB once Colyseus's own
    // overhead is accounted for, so oversize mutations were tripping the
    // transport's RangeError and writing stack traces to room.err.log
    // instead of being silently rejected by our handler. 32 KiB headroom
    // catches legitimate large room state ops while still bounding abuse.
    maxPayload: 32 * 1024,
  }),
})

gameServer.define('world', WorldRoom)
  .filterBy(['worldId'])

// OASIS_ROOM_HOST (unset by default: every interface, as before) pins the listener, e.g. 127.0.0.1 behind
// the LAN party proxy (scripts/party-server.mjs), so the room is reachable only through it.
const HOST = process.env.OASIS_ROOM_HOST?.trim() || undefined
gameServer.listen(PORT, HOST).then(() => {
  console.log(`[oasis-room-server] listening on ${HOST || ''}:${PORT}`)
})

process.on('SIGINT', () => { void gameServer.gracefullyShutdown().then(() => process.exit(0)) })
process.on('SIGTERM', () => { void gameServer.gracefullyShutdown().then(() => process.exit(0)) })
