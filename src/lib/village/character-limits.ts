import type { EngineAccount } from '../agent-engine-types'
import type { PlanUsage, PlanWindow } from '../claude-plan-usage'

export const STALE_PLAN_MS = 3 * 60_000
/** Stop the UI spinner after 15 s while the server keeps waiting up to 45 s for a slow reply under load. */
export const PLAN_WAIT_LIMIT_MS = 15_000

export function planStatusText({
  loading,
  slow,
  planUnreachable,
  usageFailed,
  ageLabel,
}: {
  loading: boolean
  slow: boolean
  planUnreachable: boolean
  usageFailed: boolean
  ageLabel: string | null
}): string {
  if (loading && slow) {
    return ageLabel ? `${ageLabel} · Claude is slow to answer` : 'Claude is slow to answer'
  }
  if (planUnreachable) {
    return ageLabel ? `${ageLabel} · Claude could not be reached` : 'Claude could not be reached'
  }
  if (usageFailed) {
    return ageLabel ? `${ageLabel} · Refresh unavailable` : 'Refresh unavailable'
  }
  return ageLabel ?? 'Used'
}

/** Plain relative age for cached plan readings, e.g. "from 10 min ago". */
export function formatPlanAge(at: number | null | undefined, now = Date.now()): string | null {
  if (!at || !Number.isFinite(at)) return null
  const diffMs = Math.max(0, now - at)
  if (diffMs < 60_000) return 'from just now'
  const mins = Math.floor(diffMs / 60_000)
  if (mins < 60) return `from ${mins} min ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `from ${hrs} hr ago`
  const days = Math.floor(hrs / 24)
  return `from ${days} d ago`
}

/** Oldest displayed Claude bar sample time (or checkedAt when readings exist), so age stays honest across partial refreshes. */
export function planReadingTimestamp(accounts: readonly AccountLimits[], usage?: PlanUsage): number | null {
  let oldest = Infinity
  for (const a of accounts) {
    if (a.five_hour?.at && a.five_hour.at < oldest) oldest = a.five_hour.at
    if (a.seven_day?.at && a.seven_day.at < oldest) oldest = a.seven_day.at
  }
  if (Number.isFinite(oldest)) return oldest
  if (usage && usage.windows.length > 0 && Number.isFinite(usage.checkedAt) && usage.checkedAt > 0) return usage.checkedAt
  return null
}

export function staleLimits(usage: PlanUsage | undefined, now: number, accounts: AccountLimits[] = []): boolean {
  const old = (at?: number) => !at || now - at >= STALE_PLAN_MS
  return !usage || [usage, ...(usage.others || [])].some(u => old(u.checkedAt))
    || accounts.some(a => (a.five_hour && old(a.five_hour.at)) || (a.seven_day && old(a.seven_day.at)))
}

type Period = 'five_hour' | 'seven_day'
export type Reading = { percent: number; resetsAt: number | null; resetsText?: string | null; at: number }
type AccountLimits = { id: string; name: string; plan: string | null; outUntil?: number; warnings?: string[] } & Partial<Record<Period, Reading>>

/** An account signed in to another one here (Anorakdev, 21 Dec: the Yahoo folder was on the main Gmail): one bar, and
 *  this line saying which folder to sign in again. */
export function duplicateWarning(source: Pick<EngineAccount, 'label' | 'email' | 'declaredEmail'>): string {
  return `${source.label}: signed in as ${source.email || 'another account'}, the same account. Sign that folder in to ${source.declaredEmail || source.label} again.`
}

const emailKey = (email?: string | null) => email?.trim().toLowerCase()
type CachedWindow = PlanWindow & { sampledAt?: number }

function periodOf({ key }: PlanWindow): Period | null {
  if (/^(session|five_hour|5 hours?)$/i.test(key.trim())) return 'five_hour'
  if (/^(week(\s*\(all models\))?|seven_day)$/i.test(key.trim())) return 'seven_day'
  return null
}

/** /usage failures are HTTP 200, independently for each login. Retain the
 * original sample time so a newer engine event can still win. Never carry
 * identity across a switch of logins or rely on config directory or order. */
export function keepPlanReadings(previous: PlanUsage | undefined, next: PlanUsage): PlanUsage {
  if (!previous) return next
  const before = [previous, ...(previous.others || [])]
  function keep(data: PlanUsage) {
    const email = emailKey(data.account?.email)
    if (!email || data.windows.length || data.subscription === false || (data.ok && !data.error)) return data
    const saved = new Map<Period, CachedWindow>()
    for (const prior of before) {
      if (emailKey(prior.account?.email) !== email) continue
      for (const w of prior.windows as CachedWindow[]) {
        const period = periodOf(w)
        const sampledAt = w.sampledAt ?? prior.checkedAt
        if (!period || !Number.isFinite(w.percent) || !w.resetsAt || w.resetsAt <= data.checkedAt) continue
        if (sampledAt >= (saved.get(period)?.sampledAt ?? 0)) saved.set(period, { ...w, sampledAt })
      }
    }
    return { ...data, windows: [...saved.values()] }
  }
  return { ...keep(next), others: next.others?.map(keep) }
}

function record(account: AccountLimits, period: Period, reading: Reading, now: number) {
  if (!Number.isFinite(reading.percent) || (reading.resetsAt != null && reading.resetsAt <= now)) return
  const previous = account[period]
  if (!previous || previous.at <= reading.at) account[period] = reading
}

/** The engine can see an allowance even for an account without a separate CLI login.
 * Keep the newest valid reading per period. Never infer identity from display order. */
export function characterLimits(usage: PlanUsage | undefined, engine: EngineAccount[], now: number): AccountLimits[] {
  const groups = new Map<string, AccountLimits>()
  const byEmail = new Map<string, string>()
  let cli: { id: string; email?: string } | undefined
  for (const source of engine) {
    const owner = (source.sameAs && engine.find(a => a.id === source.sameAs)) || source
    const id = emailKey(owner.email) || 'engine-' + owner.id
    const email = emailKey(source.email)
    if (email) byEmail.set(email, id)
    if (source.cli) cli = { id, email: emailKey(owner.email) || email }
    const account: AccountLimits = groups.get(id) ?? { id, name: owner.email || owner.label, plan: owner.plan }
    if (source.duplicateOf) account.warnings = [...(account.warnings || []), duplicateWarning(source)]
    if (source.exhaustedUntil && source.exhaustedUntil > now) account.outUntil = source.exhaustedUntil
    for (const period of ['five_hour', 'seven_day'] as const) {
      const w = source.windows?.[period]
      if (typeof w?.utilization !== 'number') continue
      record(account, period, { percent: Math.round(w.utilization * 100), resetsAt: w.resetsAt, at: w.at }, now)
    }
    groups.set(id, account)
  }
  for (const data of usage ? [usage, ...(usage.others || [])] : []) {
    const email = emailKey(data.account?.email)
    if (!email && !data.windows.length && groups.size) continue
    // The top-level response is the CLI login. A second config directory
    // doesn't carry that guarantee, and two distinct emails never match.
    const primary = data === usage && cli && (!email || !cli.email) ? cli.id : undefined
    const id = (email && byEmail.get(email)) || primary || email || data.account?.configDir || 'default'
    const account = groups.get(id) ?? { id, name: data.account?.email || data.account?.name || 'Claude Code', plan: null }
    if (primary && email) {
      account.name = email
      byEmail.set(email, id)
    }
    account.plan = data.subscription === false ? 'API key' : data.account?.plan || account.plan
    for (const w of data.windows as CachedWindow[]) {
      const period = periodOf(w)
      if (period) record(account, period, { percent: w.percent, resetsAt: w.resetsAt, resetsText: w.resetsText, at: w.sampledAt ?? data.checkedAt }, now)
    }
    groups.set(id, account)
  }
  return [...groups.values()]
}
