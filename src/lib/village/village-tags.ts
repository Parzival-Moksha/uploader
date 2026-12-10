// ░▒▓ VILLAGE TAGS — what stands over an agent's head: its name, its status word, a quest marker ▓▒░
// Pure: which colour a name is, which marker a status gets, where the pieces sit above the head. The drawing
// is components/village/VillageTags.tsx (3D text, no HTML).

/**
 * What stands over an agent's head. Loud, like a quest giver in an MMO, only when it is stopped on the owner: "?"
 * an open permission or question card, "!" an error. Quiet (small, still, dim): `#2` two missions it wrote wait in
 * Mindcraft; "tick" it finished and he has not looked (an hour at most). Nothing while it works or idles.
 */
export type TagMarker = '!' | '?' | `#${number}` | 'tick'

export interface TagMarkerState {
  /** An open decision card (village: hasOpenDecision). */
  decision?: boolean
  /** Open carbon missions it wrote. */
  missions?: number
  /** Finished, not opened yet, asks nothing (finishedQuietly). */
  finished?: boolean
}

export function tagMarker(status: string | null | undefined, state: TagMarkerState = {}): TagMarker | null {
  if (state.decision) return '?'
  if (status === 'error') return '!'
  const missions = Math.max(0, Math.floor(state.missions || 0))
  if (missions > 0) return `#${missions}`
  if (state.finished) return 'tick'
  return null
}

/** The quiet markers: small, still, dim, nothing to chase. */
export function isQuietMarker(marker: TagMarker | null): boolean {
  return marker === 'tick' || (marker !== null && marker.startsWith('#'))
}

function hashString(value: string): number {
  let hash = 2166136261
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16777619) >>> 0
  }
  // Mixed at the end: keys that differ in one last character (s0, s1, s2) must still land far apart in hue.
  hash ^= hash >>> 16
  hash = Math.imul(hash, 0x85ebca6b) >>> 0
  hash ^= hash >>> 13
  hash = Math.imul(hash, 0xc2b2ae35) >>> 0
  hash ^= hash >>> 16
  return hash >>> 0
}

export function hslToHex(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l)
  const channel = (n: number) => {
    const k = (n + h / 30) % 12
    const value = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    return Math.round(value * 255).toString(16).padStart(2, '0')
  }
  return `#${channel(0)}${channel(8)}${channel(4)}`
}

export function hexToHsl(hex: string): { h: number; s: number; l: number } | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!match) return null
  const n = parseInt(match[1], 16)
  const r = ((n >> 16) & 255) / 255
  const g = ((n >> 8) & 255) / 255
  const b = (n & 255) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  if (d < 1e-6) return { h: 0, s: 0, l }
  const s = d / (1 - Math.abs(2 * l - 1))
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  h *= 60
  if (h < 0) h += 360
  return { h, s, l }
}

/**
 * The colour of an agent's name: its own. If the owner gave its chat a colour (its settings menu), the name
 * takes that hue; otherwise a hue from its name, so it is the same every time. Always bright and saturated
 * enough to read on any background (with the black outline the tag draws around it).
 */
export function agentTagColor(name: string, panelColor?: string | null): string {
  const chosen = panelColor ? hexToHsl(panelColor) : null
  // A grey or near-black chat colour says nothing about hue: fall back to the name.
  const hue = chosen && chosen.s > 0.15 ? chosen.h : hashString(name || 'agent') % 360
  return hslToHex(hue, 0.9, 0.66)
}

/** The colour an agent starts with: random in effect (a hue from its key), the same every time. The legacy chat colour's hue wins if it had one. */
export function defaultAccent(key: string, legacyPanelColor?: string | null): string {
  return agentTagColor(key, legacyPanelColor)
}

/** An accent the name can be read in: a dark pick is lifted to a light one with the same hue. */
export function readableAccent(hex: string): string {
  const hsl = hexToHsl(hex)
  if (!hsl) return '#9be7ff'
  return hslToHex(hsl.h, Math.max(hsl.s, 0.6), Math.max(hsl.l, 0.62))
}

/** The dark chat background that goes with an accent (the panel and the screen): same hue, very dark. */
export function accentBackground(hex: string): string {
  const hsl = hexToHsl(hex)
  if (!hsl) return '#070c18'
  return hslToHex(hsl.h, Math.min(0.55, Math.max(0.3, hsl.s * 0.55)), 0.075)
}

/** Colours to pick from in the agent's settings menu. */
export const ACCENT_SWATCHES = ['#5eead4', '#7dd3fc', '#a5b4fc', '#d8b4fe', '#f9a8d4', '#fda4af', '#fdba74', '#fde047', '#bef264', '#86efac']

/** How much darker the sides of 3D letters are than their faces (the owner, 2026-11-19: "2,6x darker"). */
export const SIDE_DARKER = 2.6

/** A colour with each of its channels (0 to 255, as written in #rrggbb) divided by `by`. */
export function divideColor(hex: string, by: number): string {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!match || !(by > 0)) return '#000000'
  const n = parseInt(match[1], 16)
  const part = (shift: number) => Math.round(((n >> shift) & 255) / by).toString(16).padStart(2, '0')
  return `#${part(16)}${part(8)}${part(0)}`
}

/** A darker shade of a colour (the tag's extruded side). */
export function shadeColor(hex: string, factor = 0.42): string {
  const hsl = hexToHsl(hex)
  if (!hsl) return '#222222'
  return hslToHex(hsl.h, hsl.s, hsl.l * factor)
}

/** Text the tag's font can draw: plain Latin letters, digits and common signs; the rest becomes a near look-alike. */
export function tagText(text: string, max = 28): string {
  const plain = text
    .replace(/[×✕]/g, 'x')
    .replace(/[·•]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/…/g, '...')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\x20-\x7e]/g, '?')
    .replace(/\s+/g, ' ')
    .trim()
  return plain.length > max ? `${plain.slice(0, max - 3).trimEnd()}...` : plain
}

/** Sizes in metres, measured up from the top of the avatar's body. */
export const TAG = {
  nameSize: 0.17,
  statusSize: 0.1,
  /**
   * The T / E / F keys, over the agent the owner is near: a row just above the head (its bottom, and its height).
   * Their slot is always kept, so nothing above moves when they appear.
   */
  keysAt: 0.05,
  keysHeight: 0.2,
  /** The status word's baseline above the head (over the keys). */
  statusAt: 0.35,
  /** The name's baseline above the head (over the status word). */
  nameAt: 0.54,
  /** The marker's centre above the head (over the name). */
  markerAt: 1.22,
  markerSize: 0.5,
  /** Tags further than this from the camera grow, so a name across the plaza is still readable. */
  growFrom: 9,
  growMax: 2.6,
  /** Nearer than this the tag shrinks with the distance, so on screen it never gets bigger than it looks from here. */
  shrinkWithin: 4,
  /** The top of a body that has not been measured yet. */
  defaultTop: 1.75,
} as const

/**
 * How much a tag is scaled. `distance` is how far it is from the camera, `depth` how far it is along the view (what the
 * perspective divides by: a sign off to the side is nearer in depth than in distance). Far signs grow with distance to
 * a cap; near ones shrink with depth, so their letters never get bigger on screen than from `shrinkWithin`, right down
 * to the near plane. `lean` is how much nearer than its foot the top of the sign comes when the camera looks down.
 */
export function tagScale(distance: number, depth: number = distance, lean = 0): number {
  const grow = distance > TAG.growFrom ? Math.min(TAG.growMax, distance / TAG.growFrom) : 1
  const near = depth / (TAG.shrinkWithin + lean)
  // Never zero (a zero scale has no inverse); behind the camera nothing is seen anyway.
  return Number.isFinite(near) ? Math.max(0.001, Math.min(grow, near)) : grow
}
