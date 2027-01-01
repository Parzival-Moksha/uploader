export const DEFAULT_AGENT_ENGINE_URL = 'ws://127.0.0.1:4530/ws'
export const INVALID_ENGINE_URL = 'NEXT_PUBLIC_AGENT_ENGINE_URL must be a valid ws:// or wss:// address. Clear it to use the default engine.'

/** Null means explicitly misconfigured. Only a missing or blank value selects the live default. */
export function resolveAgentEngineUrl(value = process.env.NEXT_PUBLIC_AGENT_ENGINE_URL): string | null {
  const raw = value?.trim()
  if (!raw) return DEFAULT_AGENT_ENGINE_URL
  // URL alone repairs missing hosts, backslashes and extra slashes. WebSocket also
  // accepts HTTP in some browsers. Require the exact form before either can do so.
  const authority = /^wss?:\/\/([^/?#]+)/i.exec(raw)?.[1]
  if (!authority || /[\s\p{Cc}\\#]/u.test(raw) || authority.includes('@') || authority.endsWith(':')) return null
  try {
    const url = new URL(raw)
    return url.hostname && url.port !== '0' ? raw : null
  } catch {
    return null
  }
}

/**
 * A test copy of the Oasis that is kept off the agent engine on purpose: every such copy is built with the address
 * ws://127.0.0.1:9/ws, where nothing ever listens (port 9 is the "discard" port). No Oasis in use has that address.
 */
export function isCutOffEngineUrl(value = process.env.NEXT_PUBLIC_AGENT_ENGINE_URL): boolean {
  const raw = resolveAgentEngineUrl(value)
  if (!raw) return false
  const { hostname, port } = new URL(raw)
  return port === '9' && ['127.0.0.1', 'localhost', '[::1]'].includes(hostname)
}
