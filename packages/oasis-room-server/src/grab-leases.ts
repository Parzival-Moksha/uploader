// ░▒▓ SERVER-AUTHORITATIVE GRAB LEASES — shared by WorldRoom and CollabHub ▓▒░
// The server alone decides who holds an object, keyed by the connection's own
// identity (never a sender-supplied holder field):
// - First grab wins; moves and releases are accepted only from the current holder.
// - One connection holds at most one object at a time (claiming a second releases the first).
// - Leaving, a lost connection, or GRAB_LEASE_MS (~5 s) without a sign frees the object
//   on the server and broadcasts the release to every page.
// - Another connection's object_transformed is refused while held (no jumping back and forth);
//   object_removed clears the lease immediately so every page drops the hold cleanly.

export const GRAB_LEASE_MS = 5_000

export type GrabVec3 = [number, number, number]

export interface SanitizedGrabBody {
  id: string
  active: boolean
  position?: GrabVec3
  rotation?: GrabVec3
  scale?: GrabVec3 | number
}

export interface ReleasedGrab {
  id: string
  holder: string
}

interface GrabEntry {
  id: string
  holder: string
  updatedAt: number
}

function isFiniteVec3(value: unknown, maxAbs = 1e5): value is GrabVec3 {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every(n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= maxAbs)
  )
}

function isPositiveGrabScale(value: unknown): value is number | GrabVec3 {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 && value <= 1000
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every(n => typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= 1000)
  )
}

/** True when a light update payload touches `position` (which conflicts with an active grab hold); unrelated fields like color/intensity stay editable. */
export function lightUpdateTouchesPosition(updates: unknown): boolean {
  if (!updates || typeof updates !== 'object' || Array.isArray(updates)) return false
  return 'position' in updates && (updates as Record<string, unknown>).position !== undefined
}

/** Validates an incoming object_grab / object.grab payload while ignoring any sender-supplied holder field. */
export function sanitizeGrabPayload(raw: unknown): SanitizedGrabBody | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  if (typeof r.id !== 'string') return null
  const id = r.id.trim()
  if (!id || id.length > 160 || /[\u0000-\u001f\u007f]/.test(id)) return null
  if (typeof r.active !== 'boolean') return null

  const out: SanitizedGrabBody = { id, active: r.active }
  if (r.position !== undefined) {
    if (!isFiniteVec3(r.position)) return null
    out.position = [r.position[0], r.position[1], r.position[2]]
  }
  if (r.rotation !== undefined) {
    if (!isFiniteVec3(r.rotation)) return null
    out.rotation = [r.rotation[0], r.rotation[1], r.rotation[2]]
  }
  if (r.scale !== undefined) {
    if (!isPositiveGrabScale(r.scale)) return null
    out.scale = Array.isArray(r.scale) ? [r.scale[0], r.scale[1], r.scale[2]] : r.scale
  }
  return out
}

export class GrabLeaseTable {
  private readonly byObject = new Map<string, GrabEntry>()
  private readonly byHolder = new Map<string, string>()
  private readonly leaseMs: number

  constructor(leaseMs = GRAB_LEASE_MS) {
    this.leaseMs = leaseMs
  }

  get size(): number {
    return this.byObject.size
  }

  sweepExpired(now: number): ReleasedGrab[] {
    if (this.byObject.size === 0) return []
    const released: ReleasedGrab[] = []
    for (const [id, entry] of this.byObject) {
      if (now - entry.updatedAt >= this.leaseMs) {
        this.byObject.delete(id)
        if (this.byHolder.get(entry.holder) === id) this.byHolder.delete(entry.holder)
        released.push({ id, holder: entry.holder })
      }
    }
    return released
  }

  /** Claims a free object or refreshes/moves one already held by `holder`. Enforces first-wins and 1-object-per-holder. */
  claimOrMove(
    id: string,
    holder: string,
    now: number,
  ): { ok: true; holder: string; released: ReleasedGrab[] } | { ok: false; reason: string; holder: string; released: ReleasedGrab[] } {
    const released = this.sweepExpired(now)
    const existing = this.byObject.get(id)
    if (existing && existing.holder !== holder) {
      return { ok: false, reason: 'object is held by another visitor', holder: existing.holder, released }
    }
    if (existing && existing.holder === holder) {
      existing.updatedAt = now
      return { ok: true, holder, released }
    }
    const previousId = this.byHolder.get(holder)
    if (previousId && previousId !== id) {
      this.byObject.delete(previousId)
      released.push({ id: previousId, holder })
    }
    this.byObject.set(id, { id, holder, updatedAt: now })
    this.byHolder.set(holder, id)
    return { ok: true, holder, released }
  }

  /** Releases `id` only if `holder` currently holds it. */
  release(
    id: string,
    holder: string,
    now: number,
  ): { ok: true; holder: string; released: ReleasedGrab[] } | { ok: false; reason: string; released: ReleasedGrab[] } {
    const released = this.sweepExpired(now)
    const existing = this.byObject.get(id)
    if (!existing) {
      return { ok: false, reason: 'object is not held', released }
    }
    if (existing.holder !== holder) {
      return { ok: false, reason: 'only the holder may release this object', released }
    }
    this.byObject.delete(id)
    if (this.byHolder.get(holder) === id) this.byHolder.delete(holder)
    return { ok: true, holder, released }
  }

  /** Frees whatever `holder` currently holds (called on leave, disconnect, or kick). */
  releaseHolder(holder: string, now: number): ReleasedGrab[] {
    const released = this.sweepExpired(now)
    const id = this.byHolder.get(holder)
    if (id) {
      this.byHolder.delete(holder)
      const entry = this.byObject.get(id)
      if (entry && entry.holder === holder) {
        this.byObject.delete(id)
        released.push({ id, holder })
      }
    }
    return released
  }

  /** True when `holder` may transform `id` (either unheld or held by `holder`). */
  canMutate(id: string, holder: string, now: number): { ok: true; released: ReleasedGrab[] } | { ok: false; holder: string; released: ReleasedGrab[] } {
    const released = this.sweepExpired(now)
    const existing = this.byObject.get(id)
    if (existing && existing.holder !== holder) {
      return { ok: false, holder: existing.holder, released }
    }
    return { ok: true, released }
  }

  /** Clears any active grab lease for an object that was deleted so all pages drop it cleanly. */
  onObjectRemoved(id: string, now: number): ReleasedGrab[] {
    const released = this.sweepExpired(now)
    const existing = this.byObject.get(id)
    if (existing) {
      this.byObject.delete(id)
      if (this.byHolder.get(existing.holder) === id) this.byHolder.delete(existing.holder)
      released.push({ id, holder: existing.holder })
    }
    return released
  }

  holderOf(id: string, now: number): string | null {
    this.sweepExpired(now)
    return this.byObject.get(id)?.holder ?? null
  }

  heldBy(holder: string, now: number): string | null {
    this.sweepExpired(now)
    return this.byHolder.get(holder) ?? null
  }

  clear(): void {
    this.byObject.clear()
    this.byHolder.clear()
  }
}
