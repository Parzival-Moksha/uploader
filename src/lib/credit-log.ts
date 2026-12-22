// The changes in a visitor's credits that this page has seen on the deployed Oasis (Hipster, 14 Dec, the owner's phone playtest: "a credit spend log").
// The doorman keeps only each visitor's total for the day, so the page keeps its own list: every read that finds a different number of credits than the read
// before it (the same day) writes one line: when, how many fewer (or more: the doorman gives credits back when a spell fails), how many are left. It does NOT say which spell took them: two spells can finish
// inside one read, a second tab of the same visitor spends too, and a refund moves the number back (Merge Kid's read). A line is an observed change in
// the balance, nothing more. Kept on this device only, the last 40 lines. Plain functions.

export interface CreditLogEntry {
  /** ms since 1970 */
  at: number
  /** How many credits fewer than the read before (negative: more, a refund). */
  spent: number
  /** What the read said was left. */
  left: number
}

export const CREDIT_LOG_KEY = 'oasis-credit-log'
export const CREDIT_LOG_MAX = 40

export function parseCreditLog(raw: string | null | undefined): CreditLogEntry[] {
  if (!raw) return []
  try {
    const list = JSON.parse(raw)
    if (!Array.isArray(list)) return []
    return list
      .filter(e => !!e && typeof e.at === 'number' && Number.isFinite(e.spent) && Number.isFinite(e.left))
      .map((e): CreditLogEntry => ({ at: e.at, spent: e.spent, left: e.left }))
      .slice(-CREDIT_LOG_MAX)
  } catch { return [] }
}

/** The log with one more line if the credits went down since the last read (refillAt unchanged: a new day starts from the full amount, not a spend). */
export function withSpend(
  log: CreditLogEntry[],
  before: { creditsLeft: number; refillAt?: string },
  after: { creditsLeft: number; refillAt?: string },
  now = Date.now(),
): CreditLogEntry[] {
  if (before.refillAt !== after.refillAt) return log
  const spent = before.creditsLeft - after.creditsLeft
  if (!Number.isFinite(spent) || spent === 0) return log
  return [...log, { at: now, spent, left: after.creditsLeft }].slice(-CREDIT_LOG_MAX)
}

/** Newest first, as the list reads. */
export function creditLogNewestFirst(log: CreditLogEntry[]): CreditLogEntry[] {
  return [...log].sort((a, b) => b.at - a.at)
}

// ─── the price list ───────────────────────────────────────────────────────

const PICTURE_LABELS: Record<string, string> = {
  riverflow: 'Riverflow v2',
  'flux-klein': 'FLUX Klein',
  seedream: 'Seedream 4.5',
  'gpt-image-2.6': 'GPT Image 2.6 Flare',
  'nano-banana-2': 'Nano Banana 2',
  'openai/gpt-image-2.5-sunburst': 'GPT Image 2.5 Sunburst',
  'google/gemini-nano-banana-3': 'Nano Banana 3',
}

const CRAFT_LABELS: Record<string, string> = {
  'anthropic/claude-opus-5.6': 'Claude Opus 5.6',
  'anthropic/claude-opus-5.5': 'Claude Opus 5.5',
  'openai/gpt-6.3-astra': 'GPT-6.3 Astra',
}

export interface PriceRow { id: string; group: 'Text to Pic' | 'Craft'; label: string; credits: number }

function prettyKey(key: string): string {
  const last = key.split('/').pop() || key
  return last.replace(/[-_.]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
}

/** The doorman's real prices as rows: pictures first, then Craft, each cheapest first. */
export function priceRows(prices: { craft: number; craftModels?: Record<string, number>; pictures: Record<string, number> }): PriceRow[] {
  const pictures = Object.entries(prices.pictures).map(([id, credits]): PriceRow => ({ id, group: 'Text to Pic', label: PICTURE_LABELS[id] ?? prettyKey(id), credits }))
  const craftModels = prices.craftModels && Object.keys(prices.craftModels).length > 0 ? prices.craftModels : null
  const craft = craftModels
    ? Object.entries(craftModels).map(([id, credits]): PriceRow => ({ id, group: 'Craft', label: CRAFT_LABELS[id] ?? 'Craft (quick model)', credits }))
    : prices.craft > 0 ? [{ id: 'craft', group: 'Craft' as const, label: 'Craft', credits: prices.craft }] : []
  const byPrice = (a: PriceRow, b: PriceRow) => a.credits - b.credits || a.label.localeCompare(b.label)
  return [...pictures.sort(byPrice), ...craft.sort(byPrice)]
}

// ─── several tabs of one visitor ─────────────────────────────────────────

/** The UTC day an observation belongs to: the doorman refills every UTC midnight. */
const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10)

/**
 * Whether `entry` is the same observation as one already in `kept` (chronological), seen by two tabs. The same pair (it was X, it became Y) twice
 * is NOT enough: the doorman refunds, so 100 to 92, back to 100, then 100 to 92 again is two drops (Merge Kid's read). It is the same observation
 * only if the pair is already there and the balance has not come back up to where this one started since.
 */
function alreadyKept(kept: CreditLogEntry[], entry: CreditLogEntry): boolean {
  const from = entry.left + entry.spent
  for (let i = kept.length - 1; i >= 0; i--) {
    const k = kept[i]
    if (dayOf(k.at) !== dayOf(entry.at) || k.left !== entry.left || k.spent !== entry.spent) continue
    // the last time this pair was written: nothing after it may have brought the balance back up to where this one started
    return !kept.slice(i + 1).some(later => dayOf(later.at) === dayOf(entry.at) && later.left >= from)
  }
  return false
}

/** Two lists merged into one, oldest first, the last 40. An observation two tabs both saw is kept once; nothing already stored is lost. */
export function mergeCreditLogs(a: CreditLogEntry[], b: CreditLogEntry[]): CreditLogEntry[] {
  const kept: CreditLogEntry[] = []
  for (const entry of [...a, ...b].sort((x, y) => x.at - y.at)) if (!alreadyKept(kept, entry)) kept.push(entry)
  return kept.slice(-CREDIT_LOG_MAX)
}

/**
 * What to store after this tab read the credits: the list as it is stored NOW (another tab may have written since this one loaded) merged with
 * this tab's own, plus this observation if the credits changed. A stale tab can therefore add to the list but never replace it with less.
 */
export function recordObservation(
  storedNow: CreditLogEntry[],
  mine: CreditLogEntry[],
  before: { creditsLeft: number; refillAt?: string },
  after: { creditsLeft: number; refillAt?: string },
  now = Date.now(),
): CreditLogEntry[] {
  const base = mergeCreditLogs(storedNow, mine)
  return mergeCreditLogs(base, withSpend(base, before, after, now))
}
