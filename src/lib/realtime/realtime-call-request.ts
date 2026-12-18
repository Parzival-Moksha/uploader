/**
 * Asking the one realtime call panel to open. The panel is lazy-loaded, so a request made before its listener
 * is installed (the Real-time spell cast right after the page loads) would be lost as a bare window event.
 * requestRealtimeCall keeps the request until the panel takes it on mount (or its listener handles the event),
 * for a short while only, so a stale request never opens the panel much later.
 */

export const REALTIME_CALL_EVENT = 'oasis:open-realtime-call'
export const REALTIME_CALL_REQUEST_TTL_MS = 30_000

export interface RealtimeCallRequest {
  provider?: string
  mode?: string
  avatarId?: string
}

let pending: { detail: RealtimeCallRequest; at: number } | null = null

export function requestRealtimeCall(detail: RealtimeCallRequest = {}, now: number = Date.now()): void {
  pending = { detail: { ...detail }, at: now }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(REALTIME_CALL_EVENT, { detail: { ...detail } }))
}

/** Takes (and clears) the request made in the last REALTIME_CALL_REQUEST_TTL_MS, else null. */
export function takeRealtimeCallRequest(now: number = Date.now()): RealtimeCallRequest | null {
  const entry = pending
  pending = null
  if (!entry || now - entry.at > REALTIME_CALL_REQUEST_TTL_MS || now < entry.at) return null
  return entry.detail
}
