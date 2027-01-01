'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { cachedAge, getCachedJson, getCachedStatus, loadCachedJson, setCachedJsonMerge, subscribeCachedJson } from '@/lib/cached-json'
import { useOasisStore } from '@/store/oasisStore'
import {
  characterLimits,
  formatPlanAge,
  keepPlanReadings,
  PLAN_WAIT_LIMIT_MS,
  planReadingTimestamp,
  planStatusText,
  staleLimits,
  STALE_PLAN_MS,
  type Reading,
} from '@/lib/village/character-limits'
import type { PlanUsage } from '@/lib/claude-plan-usage'
import type { PlanLimits } from '@/lib/agent-usage'
import type { AgyPlanUsage } from '@/lib/agy-plan-usage'
import { PlanLimitMeter, formatPlanResetTime } from './PlanLimitMeter'

const PLAN_URL = '/api/claude-plan'
export const USAGE_URL = '/api/claude-usage'
setCachedJsonMerge(PLAN_URL, keepPlanReadings)
const subscribe = (notify: () => void) => subscribeCachedJson(PLAN_URL, notify)
const read = () => getCachedJson<PlanUsage>(PLAN_URL)
const missing = () => [401, 403, 404].includes(getCachedStatus(PLAN_URL))
export function useAgyPlanLimits(): AgyPlanUsage | undefined { return undefined }

function clock(at: number) {
  return new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
}

const meterGrid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(130px, 100%), 1fr))', gap: '10px 14px' }
type RuntimePlan = { runtime: string; label: string; limits?: PlanLimits; absent?: boolean }

export function ClaudePlanLimits({
  runtimes = [],
  agyPlanOverride,
  nowOverride,
}: {
  runtimes?: RuntimePlan[]
  agyPlanOverride?: AgyPlanUsage
  nowOverride?: number
}) {
  const usage = useSyncExternalStore(subscribe, read, () => undefined)
  const hidden = useSyncExternalStore(subscribe, missing, () => false)
  const liveAgyPlan = useAgyPlanLimits()
  const agyPlan = agyPlanOverride ?? liveAgyPlan
  const engine = useOasisStore(s => s.agentEngine.connection.server?.accounts?.accounts)
  const [diskSeed, setDiskSeed] = useState<PlanUsage | undefined>(undefined)
  const [liveNow, setNow] = useState(() => nowOverride ?? Date.now())
  const now = nowOverride ?? liveNow
  const [loading, setLoading] = useState(true)
  const [slow, setSlow] = useState(false)
  const [manual, setManual] = useState(false)
  const inFlight = useRef(false)
  const waitTimerRef = useRef<number | null>(null)
  const reqIdRef = useRef(0)

  const clearWaitTimer = useCallback(() => {
    if (waitTimerRef.current !== null) {
      window.clearTimeout(waitTimerRef.current)
      waitTimerRef.current = null
    }
  }, [])

  // Show disk-cached percentages and reset times immediately on mount (even on a fresh browser
  // or after a server restart) while the live CLI refresh runs behind it.
  useEffect(() => {
    const existing = read()
    if (existing && (existing.windows.length > 0 || existing.others?.some(o => o.windows.length > 0))) return
    let active = true
    void fetch(`${PLAN_URL}?cached=1`, { cache: 'no-store' })
      .then(r => (r.ok ? (r.json() as Promise<PlanUsage>) : null))
      .then(data => {
        if (active && data && (data.windows.length > 0 || data.others?.some(o => o.windows.length > 0))) {
          setDiskSeed(data)
        }
      })
      .catch(() => {})
    return () => { active = false }
  }, [])

  // Keep the last reading on screen. Both requests join any rail warmup or
  // token-index refresh already in flight. Only the button forces a CLI read.
  const refresh = useCallback(async (force = false) => {
    if (inFlight.current) return
    inFlight.current = true
    const myReq = ++reqIdRef.current
    setNow(Date.now())
    setLoading(true)
    setSlow(false)
    setManual(force)
    clearWaitTimer()
    waitTimerRef.current = window.setTimeout(() => {
      if (reqIdRef.current === myReq && inFlight.current) {
        inFlight.current = false
        setSlow(true)
        setNow(Date.now())
      }
    }, PLAN_WAIT_LIMIT_MS)
    const plan = force
      ? fetch(PLAN_URL + '?fresh=1', { cache: 'no-store' }).catch(() => null).then(() => loadCachedJson(PLAN_URL))
      : loadCachedJson(PLAN_URL)
    await Promise.all([plan, loadCachedJson(USAGE_URL)])
    if (reqIdRef.current === myReq) {
      clearWaitTimer()
      inFlight.current = false
      setSlow(false)
      setNow(Date.now())
      setLoading(false)
    }
  }, [clearWaitTimer])

  useEffect(() => {
    void refresh()
    const refreshTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && !missing()) {
        void refresh()
      }
    }, 60_000)
    const clockTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') setNow(Date.now())
    }, 30_000)
    return () => {
      clearWaitTimer()
      window.clearInterval(refreshTimer)
      window.clearInterval(clockTimer)
    }
  }, [refresh, clearWaitTimer])

  if (hidden) return null
  const activeUsage = usage ? (diskSeed ? keepPlanReadings(diskSeed, usage) : usage) : diskSeed
  const accounts = characterLimits(activeUsage, engine ?? [], now)
  const readingAt = planReadingTimestamp(accounts, activeUsage)
  const ageLabel = formatPlanAge(readingAt, now)
  const stale = staleLimits(activeUsage, now, accounts) || cachedAge(USAGE_URL) >= STALE_PLAN_MS
  const oldRuntime = runtimes.some(({ absent, limits }) => !absent && limits?.told && limits.asOf && now - limits.asOf >= STALE_PLAN_MS)
  const spinner = loading && !slow && (manual || stale || oldRuntime)
  const planUnreachable = !loading && (
    !usage?.ok || Boolean(usage?.others?.some(u => !u.ok))
    || getCachedStatus(PLAN_URL) >= 400
  )
  const usageFailed = !loading && !planUnreachable && (
    Boolean(usage?.error) || Boolean(usage?.others?.some(u => u.error)) || getCachedStatus(USAGE_URL) >= 400
  )
  const statusText = planStatusText({ loading, slow, planUnreachable, usageFailed, ageLabel })
  return (
    <section className="border-y border-white/15 py-2" data-plan-limits aria-label="Plan limits" aria-busy={loading && !slow}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="kit-label">Plan limits</h3>
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-right text-[12px] leading-tight opacity-75" data-plan-status>{statusText}</span>
          <button type="button" className="grid h-7 w-7 shrink-0 place-items-center rounded border border-current/30 hover:bg-white/10"
            onClick={() => void refresh(true)} disabled={loading && !slow} title="Refresh plan limits" aria-label="Refresh plan limits">
            {spinner ? <span role="status" aria-label="Refreshing plan limits" className="h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent" />
              : <span aria-hidden="true">↻</span>}
          </button>
        </div>
      </div>
      {accounts.map(account => (
        <div key={account.id} className="mt-2 border-t border-white/10 pt-2" data-plan-account={account.id}
          role="group" aria-label={account.name}>
          <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2 text-[13px] [overflow-wrap:anywhere]">
            <strong className="min-w-0">{account.name}</strong>
            <span className="min-w-0 opacity-80">{account.outUntil ? 'Out until ' + formatPlanResetTime(account.outUntil) : account.plan}</span>
          </div>
          {account.warnings?.map(line => (
            <div key={line} role="alert" data-plan-duplicate className="mb-1.5 text-[12px] leading-snug text-[#fab219] [overflow-wrap:anywhere]">⚠ {line}</div>
          ))}
          <div style={meterGrid}>
            <PlanLimitMeter label="5 hours" reading={account.five_hour} now={now} />
            <PlanLimitMeter label="Week" reading={account.seven_day} now={now} />
          </div>
        </div>
      ))}
      {runtimes.map(({ runtime, label, absent, limits }) => {
        if (absent || !limits || (!limits.told && runtime !== 'codex')) return null
        return (
          <div key={runtime} className="mt-2 border-t border-white/10 pt-2" data-plan-runtime={runtime}
            role="group" aria-label={label}>
            <div className="mb-1 flex items-baseline justify-between gap-2 text-[13px]">
              <strong>{label}</strong>
              {limits.told && limits.asOf && <span className="text-[12px] opacity-75">As of {clock(limits.asOf)}</span>}
            </div>
            {limits.told ? <div style={meterGrid}>
              {limits.windows.map(w => <PlanLimitMeter key={w.label} label={w.label} now={now}
                reading={w.resetsAt && w.resetsAt <= now ? undefined : { ...w, at: limits.asOf ?? now }} />)}
            </div> : <div className="text-[12px] opacity-75">{limits.why}</div>}
          </div>
        )
      })}
      {agyPlan?.told && agyPlan.pools.map(pool => (
        <div
          key={pool.id}
          className="mt-2 border-t pt-2"
          style={{ borderTopColor: 'color-mix(in srgb, currentColor 14%, transparent)' }}
          data-plan-runtime={pool.id}
          role="group"
          aria-label={pool.label}
        >
          <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2 text-[13px] [overflow-wrap:anywhere]">
            <strong className="min-w-0">{pool.label}</strong>
            <span className="text-[12px] opacity-75">As of {clock(agyPlan.asOf)}</span>
          </div>
          <div style={meterGrid}>
            {pool.windows.map(w => (
              <PlanLimitMeter key={w.label} label={w.label} now={now}
                reading={w.resetsAt && w.resetsAt <= now ? undefined : { ...w, at: agyPlan.asOf }} />
            ))}
          </div>
        </div>
      ))}
      {agyPlan && !agyPlan.told && (
        <div
          className="mt-2 border-t pt-2"
          style={{ borderTopColor: 'color-mix(in srgb, currentColor 14%, transparent)' }}
          data-plan-runtime="agy-gemini"
          data-plan-told="false"
          role="group"
          aria-label="Gemini (Antigravity)"
        >
          <div className="mb-0.5 text-[13px]"><strong>Gemini (Antigravity)</strong></div>
          <div className="text-[12px] opacity-75">Allowance not told by Google</div>
        </div>
      )}
    </section>
  )
}
