'use client'

// The deployed Oasis's credits, as the page shows them (Anorak for the owner at the event, 28 Nov: "I don't see my
// credits... is credit implemented?"). The doorman (scripts/demo/demo-server.mjs) answers GET /api/demo/credits itself:
// { open, creditsLeft, perVisitor, refillAt, prices: { craft, pictures: { <model key>: credits } } }. Anywhere else (a
// local Oasis, another hosted one) there is no such answer and nothing about credits is shown. One shared read for
// every reader; after a paid spell ends (cast, refused or failed) the page reads again.
import { useEffect, useSyncExternalStore } from 'react'
import { CREDIT_LOG_KEY, parseCreditLog, recordObservation, type CreditLogEntry } from './credit-log'
import { isHostedBuild } from './hosted-build'
import { isPowerpointSite } from './powerpoint-host'

export interface DemoCredits {
  open: boolean
  creditsLeft: number
  perVisitor: number
  refillAt?: string
  prices: { craft: number; craftModels?: Record<string, number>; pictures: Record<string, number> }
}

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || ''
const HOSTED = isHostedBuild()

type DemoCreditsStatus = 'loading' | 'unavailable' | 'not-demo' | 'ready'
const initialStatus: DemoCreditsStatus = HOSTED ? 'loading' : 'not-demo'
let status: DemoCreditsStatus = initialStatus
let state: DemoCredits | null = null
let inFlight: Promise<void> | null = null
let followUp: Promise<void> | null = null
const listeners = new Set<() => void>()
// The spend log (credit-log.ts): this device's list of what the credits went on. Loaded once, written when a read finds fewer credits.
let creditLog: CreditLogEntry[] | null = null
function loadedLog(): CreditLogEntry[] {
  if (creditLog) return creditLog
  let raw: string | null = null
  try { raw = window.localStorage.getItem(CREDIT_LOG_KEY) } catch { /* private mode: the log lives for this page only */ }
  creditLog = parseCreditLog(raw)
  return creditLog
}
function recordSpend(before: DemoCredits | null, after: DemoCredits) {
  if (!before) return
  // Another tab of this visitor may have written since this one loaded: merge against what is stored now, never replace it with this tab's older list.
  let storedNow: CreditLogEntry[] = []
  try { storedNow = parseCreditLog(window.localStorage.getItem(CREDIT_LOG_KEY)) } catch { /* private mode: this page's own list only */ }
  const next = recordObservation(storedNow, loadedLog(), before, after)
  creditLog = next
  try { window.localStorage.setItem(CREDIT_LOG_KEY, JSON.stringify(next)) } catch { /* not kept */ }
}

export function parseDemoCredits(body: unknown): DemoCredits | null {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  if (typeof b.creditsLeft !== 'number' || typeof b.perVisitor !== 'number') return null
  const p = (b.prices && typeof b.prices === 'object' ? b.prices : {}) as Record<string, unknown>
  const pictures: Record<string, number> = {}
  if (p.pictures && typeof p.pictures === 'object') {
    for (const [k, v] of Object.entries(p.pictures as Record<string, unknown>)) if (typeof v === 'number') pictures[k] = v
  }
  const craftModels = Object.fromEntries(
    Object.entries(p.craftModels && typeof p.craftModels === 'object' ? p.craftModels : {})
      .filter((entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isSafeInteger(entry[1]) && entry[1] > 0),
  )
  return {
    open: b.open === true,
    creditsLeft: b.creditsLeft,
    perVisitor: b.perVisitor,
    refillAt: typeof b.refillAt === 'string' ? b.refillAt : undefined,
    prices: { craft: typeof p.craft === 'number' ? p.craft : 0, ...(Object.keys(craftModels).length > 0 && { craftModels }), pictures },
  }
}

/** Read the credits again (after a paid spell ends). Calls made while a read runs share it. */
export function refreshDemoCredits(): Promise<void> {
  if (!HOSTED || typeof window === 'undefined' || isPowerpointSite()) return Promise.resolve()
  // A read asked for while another runs may have been asked for AFTER a spell the running one started before: it queues one more read, run when
  // the running one is done (Merge Kid, 14 Dec: the joined read kept the old balance with no later read). Every joiner shares that one follow-up.
  if (inFlight) return (followUp ??= inFlight.then(() => { followUp = null; return refreshDemoCredits() }))
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8_000)
  inFlight = fetch(`${BASE}/api/demo/credits`, { cache: 'no-store', signal: controller.signal })
    .then(async response => {
      if (response.status === 404) {
        status = 'not-demo'
        state = null
      } else {
        const next = response.ok ? parseDemoCredits(await response.json()) : null
        status = next ? 'ready' : 'unavailable'
        if (next) { recordSpend(state, next); state = next }
      }
    })
    .catch(() => { status = 'unavailable' })
    .finally(() => {
      clearTimeout(timer)
      inFlight = null
      listeners.forEach(listener => listener())
    })
  return inFlight
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** The credits, or null where this Oasis has none (local, powerpoint host, or not read yet). */
export function useDemoCredits(): DemoCredits | null {
  const pp = isPowerpointSite()
  useEffect(() => { if (!pp && !state) void refreshDemoCredits() }, [pp])
  const current = useSyncExternalStore(subscribe, () => state, () => null)
  return pp ? null : current
}

/** Hosted Craft waits until it knows whether the credits gate applies. */
export function useDemoCreditsStatus(): DemoCreditsStatus {
  const pp = isPowerpointSite()
  const current = useSyncExternalStore(subscribe, () => status, () => initialStatus)
  return pp ? 'not-demo' : current
}

/** "Your credits come back at 01:00" in the visitor's own clock (the doorman refills them every UTC midnight). */
export function creditsComeBackLine(c: Pick<DemoCredits, 'perVisitor' | 'refillAt'>, now = new Date()): string {
  const at = c.refillAt ? new Date(c.refillAt) : null
  if (!at || Number.isNaN(at.getTime())) return `You get ${c.perVisitor} new credits every day. Free spells still work.`
  const time = at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const hours = Math.max(0, Math.ceil((at.getTime() - now.getTime()) / 3_600_000))
  return `Out of credits. ${c.perVisitor} new ones at ${time} (in about ${hours} h). Free spells still work.`
}

/** What the credits went on, newest last (read again after each paid spell). Empty where this Oasis has no credits. */
export function useCreditLog(): CreditLogEntry[] {
  return useSyncExternalStore(subscribe, () => (typeof window === 'undefined' ? EMPTY_LOG : loadedLog()), () => EMPTY_LOG)
}
const EMPTY_LOG: CreditLogEntry[] = []
