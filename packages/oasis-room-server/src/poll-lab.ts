// Standalone loopback rehearsal only. Never started by the Oasis world or demo server.
import { createHmac, randomBytes, randomInt } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { Server, matchMaker } from '@colyseus/core'
import { WebSocketTransport } from '@colyseus/ws-transport'
import { sameSecret } from './deleted-worlds.js'
import { PresentationRoom, readPlan, runs } from './rooms/PresentationRoom.js'

const origin = process.env.OASIS_POLL_ORIGIN ?? ''
const port = Number(process.env.NEXT_PUBLIC_POLL_PORT)
if (!/^http:\/\/127\.0\.0\.1:\d{2,5}$/.test(origin) || !Number.isInteger(port) ||
    port < 1024 || port > 65535 || process.env.OASIS_MODE === 'hosted') throw Error('Local poll lab only')

const http = createServer()
const allowed = (req: IncomingMessage) =>
  req.headers.origin === origin && req.headers.host === '127.0.0.1:' + port
const server = new Server({
  greet: false,
  transport: new WebSocketTransport({ server: http, verifyClient: ({ req }: { req: IncomingMessage }) => allowed(req) }),
})
server.define('presentation', PresentationRoom)
// This server has exactly one door. In particular there is no create/joinById HTTP route.
http.removeAllListeners('request')
http.on('request', (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  admit(req, res).catch(() => { res.writeHead(400).end() })
})

const key = randomBytes(32)
const sign = (id: string) => createHmac('sha256', key).update(id).digest('hex')
export function browserId(req: IncomingMessage, res?: ServerResponse) {
  const match = /(?:^|; *)pollLab=(\w{48})\.(\w{64})(?:;|$)/.exec(req.headers.cookie || '')
  if (match && sameSecret(match[2], sign(match[1]))) return match[1]
  if (!res) return null
  const id = randomBytes(24).toString('hex')
  res.setHeader('Set-Cookie', 'pollLab=' + id + '.' + sign(id) + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=7200')
  return id
}

// Valid guest joins bypass 3D matchmaking. Bound failed code guesses across all doors,
// even when the caller clears cookies. One bucket for the entire loopback rehearsal.
let failures: number[] = []
export function findRun(code: string, id: string) {
  const now = Date.now()
  failures = failures.filter(time => now - time < 45000)
  const run = runs.get(code)
  if (run && (id === run.owner || run.room.admitted(id))) return run
  if (failures.length >= 240) return
  if (!run) failures.push(now)
  return run
}

let admissions = 0
let creating = false
setInterval(() => { admissions = 0 }, 10000).unref()

async function admit(req: IncomingMessage, res: ServerResponse) {
  if (req.url !== '/seat' || !allowed(req)) return res.writeHead(403).end()
  res.setHeader('Access-Control-Allow-Origin', origin)
  res.setHeader('Access-Control-Allow-Credentials', 'true')
  res.setHeader('Access-Control-Allow-Headers', 'content-type')
  res.setHeader('Access-Control-Allow-Methods', 'POST')
  if (req.method === 'OPTIONS') return res.writeHead(204).end()
  if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') return res.writeHead(405).end()
  if (++admissions > 240) return res.writeHead(429).end()
  let raw = ''
  req.setEncoding('utf8')
  for await (const chunk of req) {
    raw += chunk
    if (raw.length > 16384) return res.writeHead(413).end()
  }
  const { role, code: supplied, poll } = JSON.parse(raw)
  if (role !== 'wall' && role !== 'remote') return res.writeHead(400).end()
  const id = browserId(req, res)!
  let code = supplied
  if (role === 'wall' && !code) {
    const question = readPlan(poll)
    if (!question) return res.writeHead(422).end()
    if (creating || runs.size >= 8) return res.writeHead(409).end()
    creating = true
    try {
      do { code = String(randomInt(100000, 1000000)) } while (runs.has(code))
      await matchMaker.createRoom('presentation', { code, owner: id, poll: question })
    } finally { creating = false }
  }
  const run = findRun(code, id)
  if (!run || (role === 'wall' && id !== run.owner)) return res.writeHead(404).end()
  const room = await matchMaker.getRoomById(run.roomId)
  if (!room || room.locked) return res.writeHead(409).end()
  const seat = await matchMaker.reserveSeatFor(room, {}, { role, id })
  res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
    code, sessionId: seat.sessionId, room: { name: room.name, roomId: room.roomId, processId: room.processId },
  }))
}

await server.listen(port, '127.0.0.1')
console.log('Poll lab ready')
