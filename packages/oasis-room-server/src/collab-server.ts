/**
 * The Collab Room server (Go Online, IMPLOA hackathon 18 Dec). Start: node packages/oasis-room-server/dist/collab-server.js
 *
 * Env: COLLAB_CREATE_SECRET (required, 16+ chars; only someone holding it can open a room), COLLAB_BIND (127.0.0.1),
 * COLLAB_PORT (4802), COLLAB_PUBLIC_ORIGIN (e.g. https://collab.04515.xyz; the page origin guests come from).
 * Voice (8B, optional): COLLAB_LIVEKIT_URL (wss://), COLLAB_LIVEKIT_API_KEY, COLLAB_LIVEKIT_API_SECRET: a LiveKit project
 * of its own, never realtime-call's (the same key turns voice off), only in the 0600 env file on /srv/collab.
 * Online Worlds (Online Oasis v1, optional): COLLAB_DATA_DIR (else DEMO_DATA; none: Online Worlds are off) holds
 * collab-worlds.db and creators.txt; COLLAB_ADMIN_HASHES (the owner's key hashes), COLLAB_CREATOR_HASHES,
 * COLLAB_OPEN_CREATORS=1 (every key may create), COLLAB_SELF_ORIGIN (another origin this server answers to, besides
 * COLLAB_PUBLIC_ORIGIN, that a sign-in assertion may name), COLLAB_VISITOR_LINK=1 (visitors by link: POST /visit-pass;
 * off, and no such route, unless it is exactly 1).
 *
 * It answers: the WebSocket upgrade at /collab (or /rooms/collab, the doorman's public path), GET /health from
 * loopback, and a seat's custom avatar (Hacker's 4B): POST /collab/avatar (raw GLB bytes, the seat token in
 * x-collab-seat) and GET /collab/avatar/<id> (same seat header), also under /rooms/collab/avatar; and a pasted picture
 * (8B): POST /collab/image (JPEG bytes, same header) and GET /collab/image/<id>, also under /rooms/collab/image; and,
 * with Online Worlds on, the REST routes of collab-online.ts (nonce, session, worlds, missions) under both bases.
 * Everything else is a 404: no matchmaking, no monitor. Shared-local-world rooms and avatars live in memory; Online
 * Worlds live in the data folder's SQLite file. It makes no outbound request. Stop it with SIGTERM or SIGINT: every
 * room ends, Online Worlds saved first.
 */
import http from 'node:http'
import type { Duplex } from 'node:stream'
import { pathToFileURL } from 'node:url'
import { shortHash } from './collab-avatar.js'
import { bodyWithin } from './collab-body-clock.js'
import { WORLD_ASSET_LIMITS } from './collab-world-assets.js'
import { CollabHub, COLLAB_DEFAULTS, type CollabOptions, type CollabSeatRef } from './collab-hub.js'
import { CollabVoice, collabVoiceConfigFromEnv } from './collab-voice.js'
import { COLLAB_VOICE_SOCKET, collabVoiceLine } from './collab-voice-line.js'
import { CollabVoiceRuntime } from './collab-voice-runtime.js'
import { CollabOnline, onlineRoute } from './collab-online.js'
import { CreatorList } from './collab-identity.js'
import { CollabStore } from './collab-worlds-db.js'
import nodePath from 'node:path'
import { acceptUpgrade, refuseUpgrade } from './collab-ws.js'

export const COLLAB_WS_PATHS = ['/collab', '/rooms/collab']

const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\]):\d{1,5}$/

/** Origins allowed to open a socket: the public page, and a local Oasis (the host's own page). */
export function originAllowed(origin: string | undefined, publicOrigin: string): boolean {
  if (!origin) return false
  if (publicOrigin && origin === publicOrigin) return true
  return LOCAL_ORIGIN.test(origin)
}

export const COLLAB_AVATAR_PATHS = ['/collab/avatar', '/rooms/collab/avatar']
export const COLLAB_IMAGE_PATHS = ['/collab/image', '/rooms/collab/image']
const FILE_ID = /^[A-Za-z0-9_-]{22}$/

function fileRoute(bases: string[], path: string): { id: string | null } | null {
  for (const base of bases) {
    if (path === base) return { id: null }
    if (path.startsWith(base + '/')) {
      const id = path.slice(base.length + 1)
      return FILE_ID.test(id) ? { id } : null
    }
  }
  return null
}

/** The avatar route a path names: the upload (id null) or one file, or nothing. */
export function avatarRoute(path: string): { id: string | null } | null { return fileRoute(COLLAB_AVATAR_PATHS, path) }

/** The picture route a path names (8B): the upload (id null) or one picture, or nothing. */
export function imageRoute(path: string): { id: string | null } | null { return fileRoute(COLLAB_IMAGE_PATHS, path) }

type Upload = { status: 403 | 409 | 429 } | { status: 0; seat: CollabSeatRef }
type Finished = { status: 200; id: string } | { status: 403 | 409 | 413 | 422; error: string }
type Read = { status: 403 | 404 | 429 } | { status: 200; bytes: Uint8Array }

/** One kind of file a seat uploads and its room downloads: an avatar (4B) or a pasted picture (8B). */
interface FileKind {
  name: 'avatar' | 'image'
  maxBytes: number
  begin(token: unknown, ip: string): Upload
  finish(seat: CollabSeatRef, bytes: Uint8Array | null): Finished
  read(token: unknown, ip: string, id: string): Read
  /** The GET's own headers (with nosniff and no-store, which every file gets). */
  headers: Record<string, string>
}

const isLoopback = (address: string | undefined) => !!address && (address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1')

export interface CollabServerOptions extends Partial<CollabOptions> {
  createSecret: string
  bind?: string
  port?: number
  /** How long a request's body may take. An avatar is up to 16 MiB: 60 s is about 2.3 Mbit/s, a slow venue Wi-Fi. */
  bodyMs?: number
  publicOrigin?: string
  /** 8B voice; none: nobody is offered voice. */
  voice?: CollabVoice | null
  voiceDataDir?: string
  voiceMinuteLimit?: number
  voiceRequest?: typeof fetch
  now?: () => number
  /** Online Worlds; none: the REST routes are 404 and every 'enter' is denied. */
  online?: CollabOnline | null
}

export async function startCollabServer(options: CollabServerOptions): Promise<{ server: http.Server; hub: CollabHub; port: number; stop(): Promise<void> }> {
  const { voiceDataDir, voiceMinuteLimit, voiceRequest, now, ...hubOptions } = options
  let voiceRuntime: CollabVoiceRuntime | null = null
  if (options.voice && voiceDataDir) {
    try { voiceRuntime = new CollabVoiceRuntime(options.voice.config, { dir: voiceDataDir, limit: voiceMinuteLimit, request: voiceRequest, now }) }
    catch { console.warn('[collab] voice off: cannot open the voice ledger') }
  }
  const hub = new CollabHub({ ...hubOptions, voiceRuntime }, now)
  const publicOrigin = (options.publicOrigin || '').replace(/\/+$/, '')
  const maxPayload = hub.options.maxPayload

  /** The visitor's address: the doorman's x-collab-ip when the request came over loopback, else the peer's own. */
  const visitorIp = (req: http.IncomingMessage): string => {
    const peer = req.socket.remoteAddress
    const forwarded = typeof req.headers['x-collab-ip'] === 'string' ? req.headers['x-collab-ip'].trim().slice(0, 64) : ''
    return isLoopback(peer) && forwarded ? forwarded : (peer || 'unknown')
  }

  const bodyMs = options.bodyMs ?? 60_000
  const server = http.createServer((req, res) => {
    bodyWithin(req, res, bodyMs)
    const path = (req.url || '/').split('?')[0]
    if (path === '/health' && req.method === 'GET' && isLoopback(req.socket.remoteAddress)) {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      res.end(JSON.stringify({ ok: true, ...hub.stats(), openCreators: options.online?.creators.open ?? false, voice: hub.voiceAvailable, visitorLink: options.online?.visitorLink ?? false }))
      return
    }
    const avatar = avatarRoute(path)
    const image = avatar ? null : imageRoute(path)
    const route = avatar || image
    if (route) {
      const kind = avatar ? AVATAR : IMAGE
      // Nothing an upload or a download meets may reach the process: a throw answers 500, every room stays up.
      try { handleFile(req, res, route.id, kind) } catch { failed(req, res, kind, 'handler') }
      return
    }
    const rest = options.online ? onlineRoute(path) : null
    if (rest && options.online) {
      try {
        options.online.handle(req, res, rest, visitorIp(req))
      } catch (error) {
        console.log(`[collab] online: handler threw (${error instanceof Error ? error.name : 'error'})`)
        if (!res.headersSent) { res.writeHead(500, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end('{"error":"busy"}') }
        req.resume()
      }
      return
    }
    res.writeHead(404, { 'content-type': 'text/plain', 'cache-control': 'no-store' })
    res.end('Not Found')
  })

  const AVATAR: FileKind = {
    name: 'avatar',
    maxBytes: hub.avatars.limits.maxFileBytes,
    begin: (token, ip) => hub.beginAvatarUpload(token, ip),
    finish: (seat, bytes) => hub.finishAvatarUpload(seat, bytes),
    read: (token, ip, id) => hub.readAvatar(token, ip, id),
    headers: { 'content-type': 'model/gltf-binary', 'content-disposition': 'attachment' },
  }
  // 8B (Hacker, 19 Dec): the picture's URL opened on its own is inert; the page shows it only through its own blob: URL.
  const IMAGE: FileKind = {
    name: 'image',
    maxBytes: hub.images.limits.maxFileBytes,
    begin: (token, ip) => hub.beginImageUpload(token, ip),
    finish: (seat, bytes) => hub.finishImageUpload(seat, bytes),
    read: (token, ip, id) => hub.readImage(token, ip, id),
    headers: { 'content-type': 'image/jpeg', 'content-security-policy': "default-src 'none'; sandbox", 'cross-origin-resource-policy': 'same-site' },
  }

  /** 4B and 8B. CORS for the pages that may hold a seat (the public page, a local Oasis); a request with no Origin is not
   *  a browser page and needs its seat token like everyone else. Any other Origin: 403. */
  function handleFile(req: http.IncomingMessage, res: http.ServerResponse, id: string | null, kind: FileKind): void {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined
    const cors: Record<string, string> = { vary: 'Origin' }
    if (origin !== undefined) {
      if (!originAllowed(origin, publicOrigin)) { answer(res, 403, cors, 'Forbidden', true); drop(req, res); return }
      cors['access-control-allow-origin'] = origin
    }
    const method = id ? 'GET' : 'POST'
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { ...cors, 'access-control-allow-methods': method, 'access-control-allow-headers': id ? 'x-collab-seat' : 'x-collab-seat, content-type', 'access-control-max-age': '600', 'cache-control': 'no-store' })
      res.end()
      return
    }
    if (req.method !== method) { answer(res, 405, { ...cors, allow: method }, 'Method Not Allowed', true); drop(req, res); return }
    const token = req.headers['x-collab-seat']
    const ip = visitorIp(req)
    if (id) {
      const got = kind.read(token, ip, id)
      if (got.status !== 200) { answer(res, got.status, cors, got.status === 403 ? 'Forbidden' : got.status === 429 ? 'Too Many Requests' : 'Not Found'); return }
      res.writeHead(200, {
        ...cors,
        ...kind.headers,
        'content-length': String(got.bytes.length),
        'x-content-type-options': 'nosniff',
        'cache-control': 'no-store',
      })
      res.end(Buffer.from(got.bytes.buffer, got.bytes.byteOffset, got.bytes.byteLength))
      return
    }
    // The upload: the seat (403), the limits (429), the size (413, before and while the body comes), the caps and
    // the checks (413 / 422), in that order.
    const begun = kind.begin(token, ip)
    if (begun.status !== 0) { answer(res, begun.status, cors, begun.status === 403 ? 'Forbidden' : begun.status === 409 ? 'Conflict' : 'Too Many Requests', true); drop(req, res); return }
    const seat = begun.seat
    const max = kind.maxBytes
    const declared = Number(req.headers['content-length'])
    let done = false
    const finish = (bytes: Uint8Array | null) => {
      if (done) return
      done = true
      let result: Finished
      try { result = kind.finish(seat, bytes) } catch { failed(req, res, kind, 'finish', bytes); return }
      if (result.status === 200) {
        res.writeHead(200, { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
        res.end(JSON.stringify({ id: result.id }))
      } else answer(res, result.status, cors, result.error, result.status === 413)
    }
    if (Number.isFinite(declared) && declared > max) { finish(null); drop(req, res); return }
    const parts: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      if (done) return
      size += chunk.length
      if (size > max) { finish(null); parts.length = 0; drop(req, res); return }
      parts.push(chunk)
    })
    // These run outside handleFile's own call: each one keeps its throws to itself.
    const release = () => { if (!done) { done = true; try { kind.finish(seat, null) } catch { failed(req, res, kind, 'release') } } }
    req.on('end', () => { try { finish(new Uint8Array(Buffer.concat(parts, size))) } catch { failed(req, res, kind, 'end') } })
    req.on('error', release)
    req.on('close', release)
  }

  /** A throw inside a file route: 500 and the socket closed. The log names only the kind, where, and the body's size and hash prefix. */
  function failed(req: http.IncomingMessage, res: http.ServerResponse, kind: FileKind, where: string, bytes?: Uint8Array | null): void {
    try {
      console.log(`[collab] ${kind.name} route threw (${where})${bytes ? ` ${bytes.length} ${shortHash(bytes)}` : ''}`)
      answer(res, 500, {}, 'Internal Server Error', true)
      drop(req, res)
    } catch { /* the socket is gone already */ }
  }

  /** Reads no more of this request: the socket closes once the answer is written (never a body drained to its end). */
  function drop(req: http.IncomingMessage, res: http.ServerResponse): void {
    req.pause()
    if (res.writableFinished) req.destroy()
    else res.once('finish', () => req.destroy())
  }

  function answer(res: http.ServerResponse, status: number, headers: Record<string, string>, text: string, close = false): void {
    if (res.headersSent) return
    res.writeHead(status, { ...headers, 'content-type': 'text/plain', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...(close ? { connection: 'close' } : {}) })
    res.end(text)
  }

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
    const ip = visitorIp(req)
    if (!hub.admitSocket(ip)) { refuseUpgrade(socket, 429, 'Too Many Requests'); return }
    acceptUpgrade(req, socket, head, { maxPayload, ip }, ws => hub.connect(ws))
  })
  server.headersTimeout = 10_000
  // Only behind bodyWithin, which holds every request to its own time: past the longest one, a model's.
  server.requestTimeout = WORLD_ASSET_LIMITS.uploadMaxMs + 60_000
  server.maxHeadersCount = 60

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(options.port ?? 4802, options.bind || '127.0.0.1', () => {
      server.off('error', reject)
      hub.cleanVoiceAtStartup()
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : options.port ?? 4802
      resolve({
        server,
        hub,
        port,
        stop: async () => {
          const closed = new Promise<void>(done => server.close(() => done()))
          if (options.online) await options.online.stop()
          hub.stop()
          server.closeAllConnections?.()
          await voiceRuntime?.stop()
          await closed
        },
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
  const voiceSetup = collabVoiceConfigFromEnv(process.env)
  const publicOrigin = (process.env.COLLAB_PUBLIC_ORIGIN || '').replace(/\/+$/, '')
  const dataDir = (process.env.COLLAB_DATA_DIR || process.env.DEMO_DATA || '').trim()
  const voice = 'config' in voiceSetup && dataDir ? new CollabVoice(voiceSetup.config) : null
  if (!voice) console.log(`[collab] voice off: ${'off' in voiceSetup ? voiceSetup.off : 'no data folder for the voice ledger'}`)
  let store: CollabStore | null = null
  let online: CollabOnline | null = null
  if (dataDir) {
    store = new CollabStore({ dir: dataDir })
    online = new CollabOnline({
      store,
      selfOrigins: [publicOrigin, (process.env.COLLAB_SELF_ORIGIN || '').trim()],
      creators: new CreatorList({
        envHashes: process.env.COLLAB_CREATOR_HASHES || '',
        adminHashes: process.env.COLLAB_ADMIN_HASHES || '',
        file: nodePath.join(dataDir, 'creators.txt'),
        open: process.env.COLLAB_OPEN_CREATORS === '1',
      }),
      originAllowed: origin => originAllowed(origin, publicOrigin),
      visitorLink: process.env.COLLAB_VISITOR_LINK === '1',
    })
    console.log(`[collab] online worlds on, data folder ${nodePath.resolve(dataDir)}${process.env.COLLAB_OPEN_CREATORS === '1' ? ' (creation open to every key)' : ''}${online.visitorLink ? ' (visitors by link)' : ''}`)
  } else {
    console.log('[collab] online worlds off: no COLLAB_DATA_DIR or DEMO_DATA')
  }
  // On the live machine (the doorman always hands down its public https address) LiveKit is reached by the line only.
  const voiceRequest = publicOrigin.startsWith('https://') ? collabVoiceLine(COLLAB_VOICE_SOCKET, null) : undefined
  const { stop } = await startCollabServer({ createSecret, bind, port, publicOrigin, voice, voiceDataDir: dataDir, voiceRequest, online })
  console.log(`[collab] listening on ${bind}:${port} (rooms ${COLLAB_DEFAULTS.maxRooms}, people ${COLLAB_DEFAULTS.maxPeople}, payload ${COLLAB_DEFAULTS.maxPayload})`)
  const quit = () => { void stop().finally(() => { store?.close(); process.exit(0) }) }
  process.on('SIGTERM', quit)
  process.on('SIGINT', quit)
}

const entry = process.argv[1] ? pathToFileURL(process.argv[1]).href : ''
if (entry === import.meta.url) {
  main().catch(error => { console.error('[collab] failed to start:', error instanceof Error ? error.message : error); process.exit(1) })
}
