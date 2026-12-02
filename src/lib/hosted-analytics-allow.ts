// What the hosted Oasis's analytics route keeps (Anorak and Merge Goat, 29 Nov: "only event names from a fixed list
// and only the fields each one is allowed, with fixed sets of values; anything else is dropped, and no free text from a
// visitor is stored there"). Pure; the route calls it on the hosted Oasis only. Feedback is the one place for free
// text, and on the hosted Oasis it goes to the doorman, not here.
import { SPELL_DEFS } from './spellbook'
import { THREE_SPELLS_EVENTS, THREE_SPELLS_POOL } from './three-spells'
import { RID_PATTERN } from './visitor-rid'

const MODES = ['hosted', 'local'] as const
const ROLES = ['hosted-user', 'hosted-admin', 'local'] as const
const DEVICES = ['phone', 'tablet', 'desktop'] as const
const BROWSERS = ['safari', 'chrome', 'firefox', 'samsung', 'edge', 'opera', 'other'] as const
const IN_APPS = ['instagram', 'facebook', 'whatsapp', 'telegram', 'line', 'linkedin', 'twitter', 'snapchat', 'tiktok', 'other-webview'] as const

// A field takes one value from a fixed list, or (only the visitor's own random rid) a string matching a fixed pattern.
type FieldRule = readonly (string | null)[] | RegExp
const ALLOWED: Record<string, Record<string, FieldRule>> = {
  // rid: the random number the visitor's own browser keeps for 90 days (visitor-rid.ts; the owner, 1 Dec: do they come
  // back). Only its exact shape passes: 'r' and 21 of [A-Za-z0-9_-], nothing a visitor could type a name into.
  session_start: { mode: MODES, role: ROLES, device: DEVICES, browser: BROWSERS, inApp: [...IN_APPS, null], rid: RID_PATTERN },
  session_end: { mode: MODES, role: ROLES },
  world_visit: { mode: MODES, role: ROLES },
  spell_panel_open: { spellId: Object.keys(SPELL_DEFS) },
  // Three spells to choose from (the owner's answer, 1 Dec; Battlemage's three-spells.ts): offered, chosen, cast, left
  // before choosing, and free play. Values only from the pool; no other field.
  [THREE_SPELLS_EVENTS.offer]: { a: THREE_SPELLS_POOL, b: THREE_SPELLS_POOL, c: THREE_SPELLS_POOL },
  [THREE_SPELLS_EVENTS.choose]: { spellId: THREE_SPELLS_POOL },
  [THREE_SPELLS_EVENTS.cast]: { spellId: THREE_SPELLS_POOL },
  [THREE_SPELLS_EVENTS.leave]: {},
  [THREE_SPELLS_EVENTS.free]: {},
}
const WORLD_ID = /^[A-Za-z0-9_-]{1,80}$/

export interface HostedAnalyticsKept {
  eventType: string
  worldId: string | null
  metadata: Record<string, string | null>
}

/** The event as the hosted Oasis keeps it, or null when it is not kept at all. */
export function keepHostedAnalytics(eventType: unknown, worldId: unknown, metadata: unknown): HostedAnalyticsKept | null {
  if (typeof eventType !== 'string' || !Object.hasOwn(ALLOWED, eventType)) return null
  const rules = ALLOWED[eventType]
  const raw = metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata as Record<string, unknown> : {}
  const kept: Record<string, string | null> = {}
  for (const [field, values] of Object.entries(rules)) {
    if (!Object.hasOwn(raw, field)) continue
    const value = raw[field]
    if (values instanceof RegExp) { if (typeof value === 'string' && value.length <= 64 && values.test(value)) kept[field] = value; continue }
    if ((typeof value === 'string' || value === null) && values.includes(value)) kept[field] = value
  }
  return { eventType, worldId: typeof worldId === 'string' && WORLD_ID.test(worldId) ? worldId : null, metadata: kept }
}
