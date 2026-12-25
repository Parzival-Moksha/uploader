import { resolveAgentEngineUrl } from './agent-engine-url'
import { isLoopbackHost } from './local-token'

/** Server calls must respect a disabled page, even when the launcher supplied
 * private defaults. Never derive a destination for local credentials from a
 * remote public WebSocket. Management routes always target a local service. */
export function engineHttpBase(target: 'engine' | 'management' | 'local' = 'engine'): string | null {
  const socket = resolveAgentEngineUrl()
  if (!socket) return null
  const port = process.env.OASIS_PORT?.trim()
  const explicit = process.env.OASIS_ENGINE_URL?.trim() || process.env.OASIS_ENGINE_HTTP_URL?.trim()
  if (target === 'management' && port) {
    return /^\d+$/.test(port) && Number(port) > 0 && Number(port) <= 65535 ? 'http://127.0.0.1:' + port : null
  }
  if (target !== 'management' && explicit) {
    try {
      const http = new URL(explicit)
      if (!['http:', 'https:'].includes(http.protocol) || http.username || http.password || http.search || http.hash) return null
      // Mindcraft and Studio read private credentials from this machine.
      if (target === 'local' && !isLoopbackHost(http.host)) return null
      return http.href.replace(/\/+$/, '')
    } catch { return null }
  }
  const base = new URL(socket)
  if (!isLoopbackHost(base.host)) return null
  base.protocol = base.protocol === 'wss:' ? 'https:' : 'http:'
  return base.origin
}
