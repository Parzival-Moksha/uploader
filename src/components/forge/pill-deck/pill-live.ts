// ░▒▓ THE 3D PILL DECK — which cards are live pages, and the deck's own settings ▓▒░
// Thirty HtmlInScene pages painting at once is the cost to avoid: only the nearest few are live, the ones in front of the
// camera first; a live card stays live a little further out than it took to become live, so walking along the edge of
// the radius does not flicker pages on and off.

export interface PillSettings { color: string; opacity: number; liveCount: number }

export const PILL_LIVE_RADIUS = 11
export const PILL_KEEP_RADIUS = 14
const BEHIND_PENALTY = 6
const KEY = 'oasis-pill-deck-settings'
export const PILL_DEFAULT_SETTINGS: PillSettings = { color: '#10131c', opacity: 0.78, liveCount: 6 }

export function choosePillLive(
  places: Array<{ id: string; position: [number, number, number]; yaw: number }>,
  eye: [number, number],
  look: [number, number],
  count: number,
  current: ReadonlySet<string> = new Set(),
): Set<string> {
  // The slider at its top (every card): no radius, near or far (the stress case the deck was measured with). A card
  // seen from behind is never live, even then: the fallback overlay (drei Html) has no back face (Merge Kid, 12 Dec).
  const everyCard = count >= places.length
  const ll = Math.hypot(look[0], look[1]) || 1
  const lx = look[0] / ll, lz = look[1] / ll
  const scored: Array<{ id: string; score: number }> = []
  for (const p of places) {
    const dx = p.position[0] - eye[0], dz = p.position[2] - eye[1]
    const d = Math.hypot(dx, dz)
    // its face looks along (sin yaw, cos yaw); from behind it shows the frosted plate, no page needed
    const facing = Math.sin(p.yaw) * -dx + Math.cos(p.yaw) * -dz
    if (facing <= 0) continue
    const limit = everyCard ? Infinity : current.has(p.id) ? PILL_KEEP_RADIUS : PILL_LIVE_RADIUS
    if (d > limit) continue
    const ahead = d < 1e-6 ? 1 : (dx * lx + dz * lz) / d
    scored.push({ id: p.id, score: d + (ahead < 0 ? BEHIND_PENALTY : 0) - (current.has(p.id) ? 1.5 : 0) })
  }
  scored.sort((a, b) => a.score - b.score)
  return new Set(scored.slice(0, Math.max(0, Math.floor(count))).map(s => s.id))
}

export function cleanPillSettings(raw: unknown): PillSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof PillSettings, unknown>>
  const color = typeof r.color === 'string' && /^#[0-9a-f]{6}$/i.test(r.color) ? r.color : PILL_DEFAULT_SETTINGS.color
  const opacity = typeof r.opacity === 'number' && Number.isFinite(r.opacity) ? Math.max(0, Math.min(1, r.opacity)) : PILL_DEFAULT_SETTINGS.opacity
  const liveCount = typeof r.liveCount === 'number' && Number.isFinite(r.liveCount) ? Math.max(1, Math.min(80, Math.round(r.liveCount))) : PILL_DEFAULT_SETTINGS.liveCount
  return { color, opacity, liveCount }
}

export function readPillSettings(): PillSettings {
  try { return cleanPillSettings(JSON.parse(localStorage.getItem(KEY) || 'null')) } catch { return { ...PILL_DEFAULT_SETTINGS } }
}

export function writePillSettings(s: PillSettings): void {
  try { localStorage.setItem(KEY, JSON.stringify(cleanPillSettings(s))) } catch { /* private mode */ }
}
