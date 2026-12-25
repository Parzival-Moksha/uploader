/**
 * The way the room server's four LiveKit calls leave the live machine.
 *
 * The collab service may not reach the network at all (its unit denies every address and its user has no way out), so
 * a small service of its own forwards exactly these calls to the one LiveKit project and answers on a local socket
 * (24 Dec 2026: they had never got out, seen only once the ledger held a room). Behind a public https address that is
 * the only way. Elsewhere (a test, a local run) LiveKit is called directly when no such socket exists, as before. A
 * socket that is there but refuses is a failure everywhere: voice stays off, nothing goes round it.
 */
import { request as httpRequest } from 'node:http'

export const COLLAB_VOICE_SOCKET = '/run/oasis-collab-voice.sock'
/** A list of every participant of a full room is far below this. */
const MAX_ANSWER_BYTES = 1024 * 1024
/** Answers that carry no body by definition; Response refuses one for them. */
const NO_BODY = new Set([204, 205, 304])

function throughSocket(socketPath: string, url: URL, init: RequestInit): Promise<Response> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({
      socketPath,
      method: init.method,
      path: url.pathname,
      // The project's own name, so the line can refuse a call meant for another one.
      headers: { ...init.headers as Record<string, string>, Host: url.host, 'Content-Length': Buffer.byteLength(init.body as string), Connection: 'close' },
      agent: false,
      signal: init.signal ?? undefined,
    }, res => {
      const parts: Buffer[] = []
      let size = 0
      res.on('data', (part: Buffer) => {
        size += part.length
        if (size > MAX_ANSWER_BYTES) return void res.destroy(new Error('answer too large'))
        parts.push(part)
      })
      res.on('error', reject)
      res.on('end', () => {
        const status = res.statusCode ?? 0
        // Never followed: a redirect is an answer the line must not give.
        if (status < 200 || (status >= 300 && status < 400)) return reject(new Error(`unexpected answer ${status}`))
        resolve(new Response(NO_BODY.has(status) ? null : Buffer.concat(parts), { status }))
      })
    })
    req.on('error', reject)
    req.end(init.body as string)
  })
}

/** `fetch` for CollabVoiceRoomApi: by the socket for a real project; `direct` where there is no socket, null for never. */
export function collabVoiceLine(socketPath = COLLAB_VOICE_SOCKET, direct: typeof fetch | null = fetch): typeof fetch {
  return async (input, init = {}) => {
    const url = new URL(String(input))
    if (url.protocol !== 'https:') return (direct ?? fetch)(input, init) // the probe's fake on this machine
    try { return await throughSocket(socketPath, url, init) } catch (error) {
      if (direct && (error as NodeJS.ErrnoException).code === 'ENOENT') return direct(input, init)
      throw error
    }
  }
}
