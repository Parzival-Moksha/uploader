// ░▒▓ LEVEL WATCH — when does a level-up banner show? (Hipster, 14 Dec: the owner's phone playtest: "LEVEL UP, 2 seconds, once") ▓▒░
// One rule, no backend event: the banner shows when a level is seen that is higher than the highest one seen before,
// after the first read of the profile (the baseline). Every source feeds the same watch (the profile, an XP award, a
// quest's XP, the vitals), so one level reached from three sides is still one banner and one chime, and a stale read
// of a lower level never shows one later.
// Two kinds of sighting: a CONFIRMED level-up (an award or a quest's XP that says leveledUp: it just happened, in this
// page) shows at once whenever it comes, before the first profile read or after it, even when the profile already
// shows the new level (Merge Kid, 278d8a8f: the read came back at level 2 and swallowed the award that made it); a
// passive sighting (the profile, the vitals) only shows a step above what the page already knew.

export interface LevelWatch {
  /** A level read from the profile. The first valid one is the baseline; later ones count like any other sighting. Returns the level to celebrate, or null. */
  fromProfile(level: unknown): number | null
  /** A level carried by an event (an award, a quest, the vitals). Before the baseline it is only remembered. Returns the level to celebrate, or null. */
  seen(level: unknown): number | null
  /** A level-up an event confirms (leveledUp: true): shows when it is above every level already celebrated, in any order with the profile read. */
  confirmed(level: unknown): number | null
  /** True once the baseline is known. */
  ready(): boolean
}

function validLevel(level: unknown): level is number {
  return typeof level === 'number' && Number.isFinite(level) && level >= 1
}

export function createLevelWatch(): LevelWatch {
  let known: number | null = null
  let pending = 0
  // The highest level already celebrated (a confirmed level-up, or a passive step).
  let celebrated = 0
  const show = (value: number) => { celebrated = Math.max(celebrated, value); known = known === null ? known : Math.max(known, value); return value }
  return {
    fromProfile(level) {
      if (!validLevel(level)) return null
      const value = Math.floor(level)
      if (known === null) {
        // The baseline. A level an event reported while the read was out, and the read does not yet show, is a real step.
        const base = Math.max(value, celebrated)
        const celebrate = pending > base ? pending : null
        known = Math.max(base, pending)
        if (celebrate !== null) celebrated = celebrate
        pending = 0
        return celebrate
      }
      if (value > known) return show(value)
      return null
    },
    confirmed(level) {
      if (!validLevel(level)) return null
      const value = Math.floor(level)
      if (value <= celebrated) return null
      if (known === null) { celebrated = value; return value }
      // The profile already moved past it (two awards seen out of order): the later one showed.
      if (value < known) return null
      return show(value)
    },
    seen(level) {
      if (!validLevel(level)) return null
      const value = Math.floor(level)
      if (known === null) { pending = Math.max(pending, value); return null }
      if (value > known) return show(value)
      return null
    },
    ready: () => known !== null,
  }
}

/** The level a CONFIRMED level-up event carries (an object with `level` and leveledUp or levelUp true), or null. */
export function confirmedLevelOfDetail(detail: unknown): number | null {
  if (!detail || typeof detail !== 'object') return null
  const d = detail as { leveledUp?: unknown; levelUp?: unknown }
  return d.leveledUp === true || d.levelUp === true ? levelOfDetail(detail) : null
}

/** The level an event detail carries (an object with `level`), or null (a bare number, nothing: ask the profile). */
export function levelOfDetail(detail: unknown): number | null {
  if (!detail || typeof detail !== 'object') return null
  const level = (detail as { level?: unknown }).level
  return validLevel(level) ? Math.floor(level) : null
}

/** How long the banner stays on the screen. */
export const LEVEL_UP_MS = 2000
