// ░▒▓ ANY MODEL — the summon half (the owner, 6 Dec ~18:05: "not just a Claude Code, Codex, Hermes or Grok or soon
// Gemini, but also an Ollama endpoint... or just a custom endpoint"; Anorak 19:12; Hipster's words; Hermes builder's
// engine half, runtime 'pi') ▓▒░
// What the form needs besides the engine: where an address sends the agent's words (decided from the address itself,
// Anorak: one plain line under it), the quick picks, and the name a key is kept under. Pure: tested.

export type EndpointReach = 'machine' | 'network' | 'internet' | 'bad'

export interface EndpointPick { id: string; label: string; baseUrl: string; api: 'openai' | 'anthropic'; needsKey: boolean }

/** Hipster's hints, as picks that fill the address (Ollama's and LM Studio's OpenAI-style paths end in /v1). */
export const ENDPOINT_PICKS: EndpointPick[] = [
  { id: 'ollama', label: 'Ollama', baseUrl: 'http://localhost:11434/v1', api: 'openai', needsKey: false },
  { id: 'lmstudio', label: 'LM Studio', baseUrl: 'http://localhost:1234/v1', api: 'openai', needsKey: false },
  { id: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', api: 'openai', needsKey: true },
]

function parse(address: string): URL | null {
  try {
    const url = new URL(address.trim())
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    if (url.username || url.password) return null // the engine refuses user:pass@ addresses too
    return url
  } catch { return null }
}

/** This machine (localhost, 127.x, ::1), the home or office network (10.x, 192.168.x, 172.16-31.x, *.local), else the internet. */
export function endpointReach(address: string): EndpointReach {
  const url = parse(address)
  if (!url) return 'bad'
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::1' || /^127\./.test(host) || host === '0.0.0.0') return 'machine'
  if (/^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || /^169\.254\./.test(host) || host.endsWith('.local') || /^f[cd][0-9a-f]{2}:/.test(host) || /^fe80:/.test(host)) return 'network'
  return 'internet'
}

/** The one plain line under the address. */
export function endpointLine(address: string): string {
  if (!address.trim()) return ''
  switch (endpointReach(address)) {
    case 'machine': return 'A local address: nothing leaves this machine.'
    case 'network': return 'An address on your own network: what the agent reads goes to that computer, not to the internet.'
    case 'internet': return 'This address is on the internet: what the agent reads goes there.'
    default: return 'Not an address the Oasis can use: it starts with http:// or https://, with no name or password in it.'
  }
}

/** The name its key is kept under: one per address (the engine binds a kept key to its address; two agents on OpenRouter share one key). */
export function endpointKeyName(address: string): string {
  const url = parse(address)
  return url ? `model-${(url.host + url.pathname).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`.slice(0, 64) : ''
}

/** A pick when the address is one of them (so the key line knows if a key is usual there). */
export function endpointPick(address: string): EndpointPick | null {
  const a = address.trim().replace(/\/+$/, '')
  return ENDPOINT_PICKS.find(pick => pick.baseUrl === a) || null
}
