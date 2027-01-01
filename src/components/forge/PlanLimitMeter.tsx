'use client'

// ░▒▓ PLAN LIMIT METER — usage bar with time-progress pace line ▓▒░
// Shared by every account & runtime window in the Character menu's Plan limits (Claude Code, Codex,
// Gemini in Antigravity, Claude in Antigravity). Always displays "% used" so remaining vs used never mix.
// Adapts marker & track contrast cleanly across all four UI-kit themes (Glass, Forged, Parchment, Rune).

import { useKitStyle } from '@/components/ui-kit'
import type { Reading } from '@/lib/village/character-limits'
import { computeWindowPace, isAheadOfPace, isUsageOverPace } from '@/lib/village/plan-pace'

export function formatPlanResetTime(at: number): string {
  return new Date(at).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' })
}

export function PlanLimitMeter({
  label,
  reading,
  now,
}: {
  label: string
  reading?: Reading
  now: number
}) {
  const style = useKitStyle()
  const isParchment = style === 'parchment'
  const value = reading ? Math.max(0, Math.min(100, Math.round(reading.percent))) : null
  const pace = reading ? computeWindowPace(label, reading.resetsAt, now) : null
  const aheadOfPace = value !== null && isAheadOfPace(value, pace)
  const overPace = value !== null && isUsageOverPace(value, pace)
  const fill = overPace
    ? (isParchment ? '#b91c1c' : '#ef6262')
    : (isParchment ? '#1d4ed8' : '#479af3')
  const trackBg = isParchment ? 'rgba(63, 39, 12, 0.18)' : 'rgba(0, 0, 0, 0.42)'
  const trackRing = isParchment ? 'rgba(63, 39, 12, 0.28)' : 'rgba(255, 255, 255, 0.12)'
  const markerBg = isParchment ? '#2b1908' : '#ffffff'
  const markerHalo = isParchment
    ? '0 0 0 1px rgba(255, 248, 226, 0.85)'
    : '0 0 0 1px rgba(0, 0, 0, 0.65)'
  const reset = reading?.resetsAt ? formatPlanResetTime(reading.resetsAt) : reading?.resetsText
  const statusSuffix = aheadOfPace ? ', ahead of pace' : (value !== null && value > 90 ? ', near limit' : '')
  const valueText = value === null
    ? undefined
    : `${value}% used${pace ? ` (${pace.caption})` : ''}${statusSuffix}`

  return (
    <div
      data-plan-window={label}
      data-plan-over-pace={overPace ? '1' : '0'}
      className="min-w-0"
    >
      <div className="flex items-baseline justify-between gap-1.5 text-[13px]">
        <span className="font-medium">{label}</span>
        <strong
          className="shrink-0 tabular-nums text-[14px]"
          style={overPace ? { color: isParchment ? '#991b1b' : '#f87171' } : undefined}
        >
          {value === null ? '—' : `${value}% used`}
        </strong>
      </div>

      {/* Outer track wrapper keeps overflow visible so the upright pace marker rises slightly above & below the bar */}
      <div className="relative mt-1.5 h-2.5">
        <div
          className="h-full w-full overflow-hidden rounded-sm"
          style={{ backgroundColor: trackBg, boxShadow: `inset 0 0 0 1px ${trackRing}` }}
          role={value === null ? undefined : 'meter'}
          aria-label={value === null ? undefined : label}
          aria-valuenow={value ?? undefined}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuetext={valueText}
        >
          {value !== null && (
            <div
              className="h-full transition-[width] duration-300"
              style={{ width: `${value}%`, backgroundColor: fill }}
            />
          )}
        </div>

        {pace && (
          <div
            data-plan-pace-line=""
            data-plan-pace-pct={pace.percent.toFixed(1)}
            aria-hidden="true"
            title={pace.caption}
            className="pointer-events-none absolute -top-[3px] -bottom-[3px] w-[2px] -translate-x-1/2 rounded-full"
            style={{
              left: `${Math.max(1, Math.min(99, pace.percent))}%`,
              backgroundColor: markerBg,
              boxShadow: markerHalo,
            }}
          />
        )}
      </div>

      {pace && (
        <div
          data-plan-pace-caption=""
          className="mt-1 text-[11.5px] leading-tight opacity-80"
        >
          {pace.caption}
        </div>
      )}

      <div className="mt-0.5 text-[12px] leading-tight opacity-75">
        {!reading ? 'No reading' : reset ? `Resets ${reset}` : 'Reset unknown'}
      </div>
    </div>
  )
}
