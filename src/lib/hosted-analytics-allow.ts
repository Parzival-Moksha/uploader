// What the hosted Oasis's analytics route keeps (Anorak and Merge Goat, 29 Nov: "only event names from a fixed list
// and only the fields each one is allowed, with fixed sets of values; anything else is dropped, and no free text from a
// visitor is stored there"). Pure; the route calls it on the hosted Oasis only. Feedback is the one place for free
// text, and on the hosted Oasis it goes to the doorman, not here.
import { SPELL_DEFS } from './spellbook'

const MODES = ['hosted', 'local'] as const
const ROLES = ['hosted-user', 'hosted-admin', 'local'] as const
const DEVICES = ['phone', 'tablet', 'desktop'] as const
const BROWSERS = ['safari', 'chrome', 'firefox', 'samsung', 'edge', 'opera', 'other'] as const
const IN_APPS = ['instagram', 'facebook', 'whatsapp', 'telegram', 'line', 'linkedin', 'twitter', 'snapchat', 'tiktok', 'other-webview'] as const

type FieldRule = readonly (string | null)[]
const ALLOWED: Record<string, Record<string, FieldRule>> = {
  session_start: { mode: MODES, role: ROLES, device: DEVICES, browser: BROWSERS, inApp: [...IN_APPS, null] },
  session_end: { mode: MODES, role: ROLES },
  world_visit: { mode: MODES, role: ROLES },
  spell_panel_open: { spellId: Object.keys(SPELL_DEFS) },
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
    if ((typeof value === 'string' || value === null) && values.includes(value)) kept[field] = value
  }
  return { eventType, worldId: typeof worldId === 'string' && WORLD_ID.test(worldId) ? worldId : null, metadata: kept }
}
