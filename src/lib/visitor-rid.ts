// "Do they come back?" on the deployed Oasis (the owner and Anorak, 1 Dec): a random number made in the visitor's own
// browser, kept there for 90 days, tied to nothing (no address, no fingerprint, no account), sent only with the counts.
// After 90 days a new one is made, so no visit is linked to one older than that. The page footer says so in one line.
export const RID_KEY = 'oasis_rid'
export const RID_DAYS = 90
/** 'r' and 21 characters of [A-Za-z0-9_-]: what the hosted analytics allow-list takes as a rid (RID_PATTERN). */
export const RID_PATTERN = /^r[A-Za-z0-9_-]{21}$/

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

export function makeRid(randomBytes: (n: number) => Uint8Array): string {
  const bytes = randomBytes(21)
  let s = 'r'
  for (let i = 0; i < 21; i++) s += ALPHABET[bytes[i] & 63]
  return s
}

interface RidStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }

/** The visitor's rid: the stored one while it is under RID_DAYS old, else a new one, stored. Null when there is no storage. */
export function visitorRid(
  storage: RidStorage | null = typeof window !== 'undefined' ? safeLocalStorage() : null,
  now: number = Date.now(),
  randomBytes: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n)),
): string | null {
  if (!storage) return null
  try {
    const raw = storage.getItem(RID_KEY)
    let kept: { id?: unknown; made?: unknown } | null = null
    try { kept = raw ? JSON.parse(raw) : null } catch { kept = null } // damaged: replaced below
    if (kept && typeof kept === 'object') {
      if (typeof kept.id === 'string' && RID_PATTERN.test(kept.id) && typeof kept.made === 'number' && kept.made <= now && now - kept.made < RID_DAYS * 86_400_000) return kept.id
    }
    const id = makeRid(randomBytes)
    storage.setItem(RID_KEY, JSON.stringify({ id, made: now }))
    return id
  } catch {
    return null
  }
}

function safeLocalStorage(): RidStorage | null {
  try { return window.localStorage } catch { return null }
}
