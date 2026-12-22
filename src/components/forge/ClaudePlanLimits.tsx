'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { cachedAge, getCachedJson, getCachedStatus, loadCachedJson, persistCachedJson, subscribeCachedJson } from '@/lib/cached-json'
import { useOasisStore } from '@/store/oasisStore'
import { characterLimits, keepPlanReadings, staleLimits, STALE_PLAN_MS, type Reading } from '@/lib/village/character-limits'
import type { PlanUsage } from '@/lib/claude-plan-usage'
import type { PlanLimits } from '@/lib/agent-usage'

const PLAN_URL = '/api/claude-plan'
export const USAGE_URL = '/api/claude-usage'
persistCachedJson(PLAN_URL, keepPlanReadings)
const subscribe = (notify: () => void) => subscribeCachedJson(PLAN_URL, notify)
const read = () => getCachedJson<PlanUsage>(PLAN_URL)
const missing = () => [401, 403, 404].includes(getCachedStatus(PLAN_URL))

function clock(at: number) {
  return new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
}
function resetTime(at: number) {
  return new Date(at).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' })
}

function Meter({ label, reading }: { label: string; reading?: Reading }) {
  const value = reading ? Math.max(0, Math.min(100, reading.percent)) : null
  const fill = value !== null && value >= 90 ? '#ef6262' : value !== null && value >= 75 ? '#fab219' : '#479af3'
  const reset = reading?.resetsAt ? resetTime(reading.resetsAt) : reading?.resetsText
  return (
    <div data-plan-window={label} className="min-w-0">
      <div className="flex items-baseline justify-between gap-1 text-[13px]">
        <span className="font-medium">{label}</span>
        <strong className="tabular-nums text-[15px]">{value === null ? '—' : `${value}%`}</strong>
      </div>
      <div className="mt-1 h-2.5 overflow-hidden rounded-sm bg-black/40 ring-1 ring-inset ring-white/10"
        role={value === null ? undefined : 'meter'} aria-label={value === null ? undefined : label}
        aria-valuenow={value ?? undefined} aria-valuetext={value === null ? undefined : value + '% used'}>
        {value !== null && <div className="h-full" style={{ width: value + '%', backgroundColor: fill }} />}
      </div>
      <div className="mt-1 text-[12px] leading-tight opacity-75">
        {!reading ? 'No reading' : reset ? 'Resets ' + reset : 'Reset unknown'}
      </div>
    </div>
  )
}

const meterGrid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(126px, 100%), 1fr))', gap: '10px 16px' }
type RuntimePlan = { runtime: string; label: string; limits?: PlanLimits; absent?: boolean }

export function ClaudePlanLimits({ runtimes = [] }: { runtimes?: RuntimePlan[] }) {
  const usage = useSyncExternalStore(subscribe, read, () => undefined)
  const hidden = useSyncExternalStore(subscribe, missing, () => false)
  const engine = useOasisStore(s => s.agentEngine.connection.server?.accounts?.accounts)
  const [now, setNow] = useState(() => Date.now())
  const [loading, setLoading] = useState(true)
  const [manual, setManual] = useState(false)
  const inFlight = useRef(false)

  // Keep the last reading on screen. Both requests join any rail warmup or
  // token-index refresh already in flight. Only the button forces a CLI read.
  const refresh = useCallback(async (force = false) => {
    if (inFlight.current) return
    inFlight.current = true
    setNow(Date.now())
    setLoading(true)
    setManual(force)
    const plan = force
      ? fetch(PLAN_URL + '?fresh=1', { cache: 'no-store' }).catch(() => null).then(() => loadCachedJson(PLAN_URL))
      : loadCachedJson(PLAN_URL)
    await Promise.all([plan, loadCachedJson(USAGE_URL)])
    inFlight.current = false
    setNow(Date.now())
    setLoading(false)
  }, [])

  useEffect(() => {
    void refresh()
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && !missing()) void refresh()
    }, 60_000)
    return () => window.clearInterval(timer)
  }, [refresh])

  if (hidden) return null
  const accounts = characterLimits(usage, engine ?? [], now)
  const stale = staleLimits(usage, now, accounts) || cachedAge(USAGE_URL) >= STALE_PLAN_MS
  const oldRuntime = runtimes.some(({ absent, limits }) => !absent && limits?.told && limits.asOf && now - limits.asOf >= STALE_PLAN_MS)
  const spinner = loading && (manual || stale || oldRuntime)
  const failed = !usage?.ok || usage.error || usage.others?.some(u => !u.ok || u.error)
    || getCachedStatus(PLAN_URL) >= 400 || getCachedStatus(USAGE_URL) >= 400
  return (
    <section className="border-y border-white/15 py-2" data-plan-limits aria-label="Plan limits" aria-busy={loading}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="kit-label">Plan limits</h3>
        <div className="flex items-center gap-2">
          <span className="text-[12px] opacity-75">{!loading && failed ? 'Refresh unavailable' : !loading && stale ? 'Last reading' : 'Used'}</span>
          <button type="button" className="grid h-7 w-7 place-items-center rounded border border-current/30 hover:bg-white/10"
            onClick={() => void refresh(true)} disabled={loading} title="Refresh plan limits" aria-label="Refresh plan limits">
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
            <span className="min-w-0 opacity-80">{account.outUntil ? 'Out until ' + resetTime(account.outUntil) : account.plan}</span>
          </div>
          {account.warnings?.map(line => (
            <div key={line} role="alert" data-plan-duplicate className="mb-1.5 text-[12px] leading-snug text-[#fab219] [overflow-wrap:anywhere]">⚠ {line}</div>
          ))}
          <div style={meterGrid}>
            <Meter label="5 hours" reading={account.five_hour} />
            <Meter label="Week" reading={account.seven_day} />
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
              {limits.windows.map(w => <Meter key={w.label} label={w.label}
                reading={w.resetsAt && w.resetsAt <= now ? undefined : { ...w, at: limits.asOf ?? now }} />)}
            </div> : <div className="text-[12px] opacity-75">{limits.why}</div>}
          </div>
        )
      })}
    </section>
  )
}
