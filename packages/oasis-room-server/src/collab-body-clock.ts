/**
 * How long the body of one request may take to arrive. Every request gets the short time when it starts; a model of a
 * world gets more, by its size, once its grant, its session and its announced size are checked (Hacker 1668, Merge
 * Goat 4806). Node's own server.requestTimeout is one number for all, so it only stands behind this one.
 */
import type http from 'node:http'

const clocks = new WeakMap<http.IncomingMessage, NodeJS.Timeout>()

/** From now on this body has `ms`; an earlier time for the same request no longer counts. */
export function bodyWithin(req: http.IncomingMessage, res: http.ServerResponse, ms: number): void {
  const before = clocks.get(req)
  if (before) clearTimeout(before)
  else req.once('close', () => { clearTimeout(clocks.get(req)); clocks.delete(req) })
  if (req.complete || req.destroyed) return
  const timer = setTimeout(() => {
    if (req.complete || req.destroyed) return
    req.pause()
    // Whoever reads this body frees what they hold when the request goes ('aborted').
    if (res.headersSent) { req.destroy(); return }
    res.writeHead(408, { connection: 'close', 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    // Whoever is still sending may see only the cut line, not this answer: nothing is read on for them.
    res.end('{"error":"too slow"}', () => req.destroy())
  }, ms)
  timer.unref?.()
  clocks.set(req, timer)
}
