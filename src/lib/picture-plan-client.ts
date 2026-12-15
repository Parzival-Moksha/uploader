'use client'
// What the picture panels may offer: GET /api/imagine says whether this Oasis, for this page, can make pictures on
// the machine's own ChatGPT plan (src/lib/picture-plan.ts) and which model is the default. Asked once per page load.
// Since 14 Dec also every provider (Antigravity, ChatGPT plan, OpenRouter) with whether this page may use it, for the
// Provider and Model menus (src/components/forge/PicturePicker.tsx, src/lib/picture-providers.ts).

import { useCallback, useEffect, useState } from 'react'
import { ANTIGRAVITY_MODEL_KEY, PICTURE_PROVIDERS, PLAN_MODEL_KEY, type ProviderAvailability } from './picture-providers'

export interface PicturePlanInfo {
  plan: boolean
  planLabel: string
  defaultModel: string
  providers: ProviderAvailability[]
}

export { PLAN_MODEL_KEY }
const PLAN_LABEL = 'ChatGPT plan'
const DEFAULT_MODEL = 'nano-banana-2'

/** The server's provider rows in menu order, or null when the answer does not establish them: every known provider
 *  needs its own row with a true/false `available` (GET /api/imagine always sends all of them). Rows for unknown keys
 *  are ignored. No rows (an older server, {}, a malformed list) is null, never "OpenRouter only" (Merge Kid, 15 Dec):
 *  an answer that does not say OpenRouter is available does not make it so. */
export function readProviders(raw: unknown): ProviderAvailability[] | null {
  if (!Array.isArray(raw)) return null
  const out: ProviderAvailability[] = []
  for (const p of PICTURE_PROVIDERS) {
    const row = raw.find((r: unknown) => !!r && typeof r === 'object' && (r as { key?: unknown }).key === p.key) as { available?: unknown; reason?: unknown } | undefined
    if (!row || typeof row.available !== 'boolean') return null
    out.push({ key: p.key, available: row.available, ...(typeof row.reason === 'string' ? { reason: row.reason } : {}) })
  }
  return out
}

let asked: Promise<PicturePlanInfo> | null = null

/** GET /api/imagine, read once per page load. A failed read (an error status, offline, an answer without a full provider list) rejects and is
 *  not kept: it is never turned into an offer (Merge Kid, 15 Dec: a 503 used to become an enabled OpenRouter pick even
 *  with the ChatGPT plan saved), and the next call (Try again, reopening the panel) asks the server afresh. */
export function fetchPicturePlan(base = process.env.NEXT_PUBLIC_BASE_PATH || ''): Promise<PicturePlanInfo> {
  if (!asked) {
    const read: Promise<PicturePlanInfo> = fetch(`${base}/api/imagine`, { cache: 'no-store' })
      .then(r => {
        if (!r.ok) throw new Error(`GET /api/imagine answered ${r.status}`)
        return r.json()
      })
      .then((d: Partial<PicturePlanInfo> | null) => {
        const providers = d && typeof d === 'object' && !Array.isArray(d) ? readProviders(d.providers) : null
        if (!d || !providers) throw new Error('GET /api/imagine answered no provider list')
        return {
          plan: d.plan === true,
          planLabel: typeof d.planLabel === 'string' ? d.planLabel : PLAN_LABEL,
          defaultModel: typeof d.defaultModel === 'string' ? d.defaultModel : DEFAULT_MODEL,
          providers,
        }
      })
    read.catch(() => { if (asked === read) asked = null })
    asked = read
  }
  return asked
}

/** What the legacy 'gemini-flash' key (the route's default) is called on this page. */
export function defaultModelLabel(info: PicturePlanInfo | null): string {
  if (info?.defaultModel === ANTIGRAVITY_MODEL_KEY) return 'Antigravity (Nano Banana 3)'
  return info?.plan && info.defaultModel === PLAN_MODEL_KEY ? info.planLabel : 'Nano Banana 2'
}

export interface PicturePlanRead {
  /** null until a good answer is in (and while a read failed). */
  info: PicturePlanInfo | null
  /** The last read failed; nothing is offered until a retry succeeds. */
  failed: boolean
  retry: () => void
}

/** The providers answer, with a failed read kept apart from an offer. Mounting (reopening a panel) reads again after
 *  a failure, since failures are not cached; retry() does the same in place. */
export function usePicturePlanRead(): PicturePlanRead {
  const [info, setInfo] = useState<PicturePlanInfo | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let live = true
    setFailed(false)
    fetchPicturePlan().then(
      i => { if (live) { setInfo(i); setFailed(false) } },
      () => { if (live) { setInfo(null); setFailed(true) } },
    )
    return () => { live = false }
  }, [attempt])
  const retry = useCallback(() => setAttempt(n => n + 1), [])
  return { info, failed, retry }
}

/** null until the answer is in, and while the read has failed. */
export function usePicturePlan(): PicturePlanInfo | null {
  return usePicturePlanRead().info
}
