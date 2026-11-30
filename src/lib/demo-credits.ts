'use client'

// The deployed Oasis's credits, as the page shows them (Anorak for the owner at the event, 28 Nov: "I don't see my
// credits... is credit implemented?"). The doorman (scripts/demo/demo-server.mjs) answers GET /api/demo/credits itself:
// { open, creditsLeft, perVisitor, refillAt, prices: { craft, pictures: { <model key>: credits } } }. Anywhere else (a
// local Oasis, another hosted one) there is no such answer and nothing about credits is shown. One shared read for
// every reader; after a paid spell ends (cast, refused or failed) the page reads again.
import { useEffect, useSyncExternalStore } from 'react'

export interface DemoCredits {
  open: boolean
  creditsLeft: number
  perVisitor: number
  refillAt?: string
  prices: { craft: number; pictures: Record<string, number> }
}

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || ''
const HOSTED = process.env.NEXT_PUBLIC_OASIS_MODE === 'hosted'

let state: DemoCredits | null = null
let inFlight: Promise<void> | null = null
const listeners = new Set<() => void>()

export function parseDemoCredits(body: unknown): DemoCredits | null {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  if (typeof b.creditsLeft !== 'number' || typeof b.perVisitor !== 'number') return null
  const p = (b.prices && typeof b.prices === 'object' ? b.prices : {}) as Record<string, unknown>
  const pictures: Record<string, number> = {}
  if (p.pictures && typeof p.pictures === 'object') {
    for (const [k, v] of Object.entries(p.pictures as Record<string, unknown>)) if (typeof v === 'number') pictures[k] = v
  }
  return {
    open: b.open === true,
    creditsLeft: b.creditsLeft,
    perVisitor: b.perVisitor,
    refillAt: typeof b.refillAt === 'string' ? b.refillAt : undefined,
    prices: { craft: typeof p.craft === 'number' ? p.craft : 0, pictures },
  }
}

/** Read the credits again (after a paid spell ends). Calls made while a read runs share it. */
export function refreshDemoCredits(): Promise<void> {
  if (!HOSTED || typeof window === 'undefined') return Promise.resolve()
  if (inFlight) return inFlight
  inFlight = fetch(`${BASE}/api/demo/credits`, { cache: 'no-store' })
    .then(r => (r.ok ? r.json() : null))
    .then(body => {
      const next = parseDemoCredits(body)
      if (next) { state = next; listeners.forEach(l => l()) }
    })
    .catch(() => { /* stays as it was */ })
    .finally(() => { inFlight = null })
  return inFlight
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** The credits, or null where this Oasis has none (local, or not read yet). */
export function useDemoCredits(): DemoCredits | null {
  useEffect(() => { if (!state) void refreshDemoCredits() }, [])
  return useSyncExternalStore(subscribe, () => state, () => null)
}

/** "Your credits come back at 01:00" in the visitor's own clock (the doorman refills them every UTC midnight). */
export function creditsComeBackLine(c: Pick<DemoCredits, 'perVisitor' | 'refillAt'>, now = new Date()): string {
  const at = c.refillAt ? new Date(c.refillAt) : null
  if (!at || Number.isNaN(at.getTime())) return `You get ${c.perVisitor} new credits every day. Free spells still work.`
  const time = at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const hours = Math.max(0, Math.ceil((at.getTime() - now.getTime()) / 3_600_000))
  return `Out of credits. ${c.perVisitor} new ones at ${time} (in about ${hours} h). Free spells still work.`
}
