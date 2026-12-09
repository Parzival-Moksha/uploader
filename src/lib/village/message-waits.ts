// What the thread says on a message the engine holds back (engine waiting.js; the owner, 8 Dec: "marked as waiting,
// e.g. 'waits for fuel, sends at 21:00'").
import { formatMessageTime } from './message-time'

export function waitsLabel(waits: { why: string; until: number | null } | null | undefined, now: number = Date.now()): string {
  if (!waits) return 'waits, sends when it can'
  if (waits.why === 'offline') return 'waits for the internet, sends when it is back'
  if (waits.why === 'restart') return 'waits for the engine restart, sends right after'
  if (waits.why === 'restore') return 'waits for the agent session, sends when available'
  const at = waits.until && waits.until > now ? formatMessageTime(waits.until, now) : ''
  return at ? `waits for fuel, sends at ${at}` : 'waits for fuel, sends when an account is back'
}
