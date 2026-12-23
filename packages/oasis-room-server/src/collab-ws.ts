/**
 * A small WebSocket endpoint (RFC 6455) for the Collab Room, on node:http's 'upgrade' alone: text frames only, no
 * extensions, client frames must be masked, every message capped (maxPayload) BEFORE it is buffered, slow readers
 * dropped. No library, so the room server package needs no new dependency and nothing but this answers on the socket.
 */
import { createHash } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
const MAX_BUFFERED_OUT = 2 * 1024 * 1024
const utf8 = new TextDecoder('utf-8', { fatal: true })

export interface CollabSocket {
  send(text: string): boolean
  close(code?: number, reason?: string): void
  /** Ends it now: one last text and a close if the reader has kept up, else what still waits for a slow reader is thrown
   *  away with the connection. */
  cut(text: string, code: number, reason: string): void
  readonly closed: boolean
  readonly ip: string
  /** Bytes written but not yet taken by the network (a slow reader's backlog). */
  readonly buffered: number
}

export interface CollabSocketHandlers {
  onMessage(text: string): void
  onClose(): void
}

/** The answer to an upgrade we refuse: a plain HTTP status, then the socket ends. */
export function refuseUpgrade(socket: Duplex, status = 404, text = 'Not Found'): void {
  try { socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`) } catch { /* gone */ }
}

/** Frames one text (or control) message, server to client, unmasked. */
export function encodeFrame(opcode: number, payload: Buffer): Buffer {
  const len = payload.length
  let header: Buffer
  if (len < 126) {
    header = Buffer.from([0x80 | opcode, len])
  } else if (len < 65536) {
    header = Buffer.alloc(4)
    header[0] = 0x80 | opcode
    header[1] = 126
    header.writeUInt16BE(len, 2)
  } else {
    header = Buffer.alloc(10)
    header[0] = 0x80 | opcode
    header[1] = 127
    header.writeBigUInt64BE(BigInt(len), 2)
  }
  return Buffer.concat([header, payload])
}

export interface FrameParserEvents {
  text(message: string): void
  ping(payload: Buffer): void
  pong(): void
  close(code: number): void
  /** A protocol breach or an over-size message: the caller closes with this code. */
  fail(code: number): void
}

/** Incremental parser for client frames. Never holds more than maxPayload (+ one header) in memory. */
export function createFrameParser(maxPayload: number, events: FrameParserEvents): (chunk: Buffer) => void {
  let buffer: Buffer = Buffer.alloc(0)
  let fragments: Buffer[] = []
  let fragmentBytes = 0
  let failed = false
  const fail = (code: number) => { if (!failed) { failed = true; buffer = Buffer.alloc(0); fragments = []; events.fail(code) } }

  return chunk => {
    if (failed) return
    buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk
    while (!failed) {
      if (buffer.length < 2) return
      const b0 = buffer[0]
      const b1 = buffer[1]
      const fin = (b0 & 0x80) !== 0
      const rsv = b0 & 0x70
      const opcode = b0 & 0x0f
      const masked = (b1 & 0x80) !== 0
      let len = b1 & 0x7f
      let offset = 2
      if (rsv !== 0 || !masked) { fail(1002); return }
      if (len === 126) {
        if (buffer.length < 4) return
        len = buffer.readUInt16BE(2)
        offset = 4
      } else if (len === 127) {
        if (buffer.length < 10) return
        const big = buffer.readBigUInt64BE(2)
        if (big > BigInt(maxPayload)) { fail(1009); return }
        len = Number(big)
        offset = 10
      }
      const isControl = opcode >= 0x8
      if (isControl && (len > 125 || !fin)) { fail(1002); return }
      if (!isControl && fragmentBytes + len > maxPayload) { fail(1009); return }
      if (buffer.length > offset + 4 + maxPayload + 16) { fail(1009); return }
      if (buffer.length < offset + 4 + len) return
      const mask = buffer.subarray(offset, offset + 4)
      const payload = Buffer.from(buffer.subarray(offset + 4, offset + 4 + len))
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3]
      buffer = buffer.subarray(offset + 4 + len)

      if (opcode === 0x8) {
        events.close(payload.length >= 2 ? payload.readUInt16BE(0) : 1005)
        failed = true
        return
      }
      if (opcode === 0x9) { events.ping(payload); continue }
      if (opcode === 0xa) { events.pong(); continue }
      if (opcode === 0x2) { fail(1003); return } // binary: not spoken here
      if (opcode === 0x1) {
        if (fragments.length) { fail(1002); return }
        if (fin) {
          let text: string
          try { text = utf8.decode(payload) } catch { fail(1007); return }
          events.text(text)
        } else {
          fragments = [payload]
          fragmentBytes = payload.length
        }
        continue
      }
      if (opcode === 0x0) {
        if (!fragments.length) { fail(1002); return }
        fragments.push(payload)
        fragmentBytes += payload.length
        if (fin) {
          const whole = Buffer.concat(fragments)
          fragments = []
          fragmentBytes = 0
          let text: string
          try { text = utf8.decode(whole) } catch { fail(1007); return }
          events.text(text)
        }
        continue
      }
      fail(1002)
      return
    }
  }
}

/** Completes the handshake on an upgrade request already judged acceptable, and wires the frame parser. */
export function acceptUpgrade(
  req: IncomingMessage,
  socket: Duplex,
  head: Buffer,
  options: { maxPayload: number; ip: string; idleMs?: number },
  open: (socket: CollabSocket) => CollabSocketHandlers,
): CollabSocket | null {
  const key = req.headers['sec-websocket-key']
  const version = req.headers['sec-websocket-version']
  if (typeof key !== 'string' || !/^[A-Za-z0-9+/]{22}==$/.test(key) || version !== '13') {
    refuseUpgrade(socket, 400, 'Bad Request')
    return null
  }
  const accept = createHash('sha1').update(key + GUID).digest('base64')
  socket.write([
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Accept: ${accept}`,
    '', '',
  ].join('\r\n'))

  let closed = false
  let lastSeen = Date.now()
  let heartbeat: ReturnType<typeof setInterval> | undefined
  let handlers: CollabSocketHandlers = { onMessage() {}, onClose() {} }
  const idleMs = options.idleMs ?? 60_000
  const write = (frame: Buffer): boolean => {
    if (closed) return false
    const stream = socket as Duplex & { writableLength?: number }
    if ((stream.writableLength ?? 0) > MAX_BUFFERED_OUT) { shut(1008); return false }
    socket.write(frame)
    return true
  }
  const finish = () => {
    if (closed) return
    closed = true
    if (heartbeat) clearInterval(heartbeat)
    try { socket.destroy() } catch { /* gone */ }
    handlers.onClose()
  }
  const shut = (code = 1000, reason = '') => {
    if (closed) return
    const body = Buffer.alloc(2 + Buffer.byteLength(reason.slice(0, 100)))
    body.writeUInt16BE(code, 0)
    body.write(reason.slice(0, 100), 2)
    try { socket.write(encodeFrame(0x8, body)) } catch { /* gone */ }
    try { socket.end() } catch { /* gone */ }
    setTimeout(() => { try { socket.destroy() } catch { /* gone */ } }, 250).unref?.()
    closed = true
    if (heartbeat) clearInterval(heartbeat)
    handlers.onClose()
  }
  const ws: CollabSocket = {
    send: text => write(encodeFrame(0x1, Buffer.from(text, 'utf8'))),
    close: (code, reason) => shut(code, reason),
    cut: (text, code, reason) => {
      if ((socket as Duplex & { writableLength?: number }).writableLength) { finish(); return }
      write(encodeFrame(0x1, Buffer.from(text, 'utf8')))
      shut(code, reason)
    },
    get closed() { return closed },
    get buffered() { return (socket as Duplex & { writableLength?: number }).writableLength ?? 0 },
    ip: options.ip,
  }
  handlers = open(ws)
  const parse = createFrameParser(options.maxPayload, {
    text: message => { lastSeen = Date.now(); if (!closed) handlers.onMessage(message) },
    ping: payload => { lastSeen = Date.now(); write(encodeFrame(0xa, payload)) },
    pong: () => { lastSeen = Date.now() },
    close: () => shut(1000),
    fail: code => shut(code),
  })
  heartbeat = setInterval(() => {
    if (Date.now() - lastSeen > idleMs) { shut(1001, 'idle'); return }
    write(encodeFrame(0x9, Buffer.alloc(0)))
  }, Math.max(1000, Math.floor(idleMs / 3)))
  heartbeat.unref?.()
  if (closed) clearInterval(heartbeat)

  socket.on('data', (chunk: Buffer) => parse(chunk))
  socket.on('error', () => finish())
  socket.on('close', () => finish())
  socket.on('end', () => finish())
  if (head && head.length) parse(head)
  return ws
}
