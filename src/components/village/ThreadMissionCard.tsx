'use client'

// ░▒▓ THREAD MISSION CARD — universal clickable Mindcraft mission card inside agent threads ▓▒░
// Works identically across every agent harness (Claude, Gemini, Codex, Grok, Hermes, OpenCode) via
// ThreadMarkdown. Renders live Mindcraft metadata (lane, state, multiplier, est. minutes, score,
// who/by, short recap) across all 4 UI-kit styles (Forged, Terminal, Parchment, Glass) on desktop & 390px phone.
// Clicking anywhere on the card jumps straight to that exact mission in Mindcraft. Never displays `predict`.

import type { CSSProperties } from 'react'
import { useKitStyle } from '@/components/ui-kit'
import type { MenuStyleId } from '@/lib/ui-kit/menu-look'
import {
  formatMissionMultiplier,
  humanizeMissionFile,
  type MissionLane,
  type MissionLinkRef,
} from '@/lib/village/thread-mission-links'
import { openMindcraft } from './MindcraftView'

interface CardPalette {
  surface: string
  border: string
  shadow: string
  title: string
  recap: string
  meta: string
  arrow: string
  laneBg: string
  laneText: string
  laneBorder: string
  multBg: string
  multText: string
  multBorder: string
  pillBg: string
  pillText: string
  pillBorder: string
  focusRing: string
  backdropFilter?: string
}

function cardPalette(style: MenuStyleId, lane: MissionLane): CardPalette {
  const isCarbon = lane === 'carbon'
  if (style === 'parchment') {
    return {
      surface: isCarbon
        ? 'linear-gradient(180deg, #f8edd4 0%, #ebd7ac 100%)'
        : 'linear-gradient(180deg, #f3ebf8 0%, #e5d8f0 100%)',
      border: isCarbon ? '#7c5527' : '#5e4587',
      shadow: 'inset 0 1px 0 rgba(255,250,234,0.85), 0 2px 6px rgba(60,35,10,0.18)',
      title: '#2b1a09',
      recap: '#4b3318',
      meta: '#5d4020',
      arrow: '#6b4218',
      laneBg: isCarbon ? 'rgba(146,64,14,0.14)' : 'rgba(91,33,182,0.13)',
      laneText: isCarbon ? '#78350f' : '#4c1d95',
      laneBorder: isCarbon ? 'rgba(120,53,15,0.38)' : 'rgba(76,29,149,0.35)',
      multBg: 'rgba(154,52,18,0.15)',
      multText: '#7c2d12',
      multBorder: 'rgba(154,52,18,0.42)',
      pillBg: 'rgba(63,39,12,0.09)',
      pillText: '#3f270c',
      pillBorder: 'rgba(63,39,12,0.28)',
      focusRing: 'focus-visible:ring-[#8b3a16] focus-visible:ring-offset-[#f3e4c2]',
    }
  }
  if (style === 'glass') {
    return {
      surface: isCarbon
        ? 'linear-gradient(180deg, rgba(22,30,44,0.82) 0%, rgba(12,18,30,0.88) 100%)'
        : 'linear-gradient(180deg, rgba(24,24,46,0.82) 0%, rgba(14,15,32,0.88) 100%)',
      border: isCarbon ? 'rgba(251,191,36,0.46)' : 'rgba(167,139,250,0.48)',
      shadow: 'inset 0 1px 0 rgba(255,255,255,0.16), 0 6px 18px rgba(0,0,0,0.36)',
      backdropFilter: 'blur(8px)',
      title: '#f8fafc',
      recap: 'rgba(226,232,240,0.86)',
      meta: 'rgba(203,213,225,0.82)',
      arrow: isCarbon ? '#fde68a' : '#ddd6fe',
      laneBg: isCarbon ? 'rgba(251,191,36,0.16)' : 'rgba(167,139,250,0.18)',
      laneText: isCarbon ? '#fde68a' : '#e9d5ff',
      laneBorder: isCarbon ? 'rgba(251,191,36,0.42)' : 'rgba(167,139,250,0.44)',
      multBg: 'rgba(245,158,11,0.22)',
      multText: '#fef08a',
      multBorder: 'rgba(251,191,36,0.52)',
      pillBg: 'rgba(255,255,255,0.09)',
      pillText: '#e2e8f0',
      pillBorder: 'rgba(255,255,255,0.22)',
      focusRing: 'focus-visible:ring-[#8fd3ff] focus-visible:ring-offset-[#0b1220]',
    }
  }
  if (style === 'terminal') {
    return {
      surface: isCarbon
        ? 'linear-gradient(180deg, #07140c 0%, #040a06 100%)'
        : 'linear-gradient(180deg, #0c140a 0%, #050a06 100%)',
      border: isCarbon ? '#22c55e' : '#fbbf24',
      shadow: 'inset 0 0 0 1px rgba(34,197,94,0.2), 0 4px 12px rgba(0,0,0,0.6)',
      title: '#dcfce7',
      recap: '#b8f8c8',
      meta: '#86efac',
      arrow: '#fbbf24',
      laneBg: isCarbon ? 'rgba(34,197,94,0.16)' : 'rgba(251,191,36,0.16)',
      laneText: isCarbon ? '#86efac' : '#fde68a',
      laneBorder: isCarbon ? 'rgba(34,197,94,0.52)' : 'rgba(251,191,36,0.52)',
      multBg: 'rgba(251,191,36,0.18)',
      multText: '#fde68a',
      multBorder: 'rgba(251,191,36,0.55)',
      pillBg: 'rgba(34,197,94,0.12)',
      pillText: '#b8f8c8',
      pillBorder: 'rgba(34,197,94,0.38)',
      focusRing: 'focus-visible:ring-[#fbbf24] focus-visible:ring-offset-[#050b07]',
    }
  }
  // forged (default dark amber / violet plate)
  return {
    surface: isCarbon
      ? 'linear-gradient(180deg, rgba(46,37,24,0.88) 0%, rgba(20,16,12,0.94) 100%)'
      : 'linear-gradient(180deg, rgba(34,27,49,0.88) 0%, rgba(16,13,24,0.94) 100%)',
    border: isCarbon ? 'rgba(217,168,78,0.52)' : 'rgba(167,139,250,0.48)',
    shadow: 'inset 0 1px 0 rgba(255,225,160,0.16), 0 4px 12px rgba(0,0,0,0.45)',
    title: '#f8f2e4',
    recap: 'rgba(237,228,210,0.84)',
    meta: 'rgba(219,205,179,0.8)',
    arrow: isCarbon ? '#f5d282' : '#d8b4fe',
    laneBg: isCarbon ? 'rgba(245,180,66,0.16)' : 'rgba(167,139,250,0.18)',
    laneText: isCarbon ? '#fde68a' : '#e9d5ff',
    laneBorder: isCarbon ? 'rgba(245,180,66,0.42)' : 'rgba(167,139,250,0.45)',
    multBg: 'rgba(245,158,11,0.22)',
    multText: '#fef08a',
    multBorder: 'rgba(251,191,36,0.5)',
    pillBg: 'rgba(255,255,255,0.08)',
    pillText: '#efe6d2',
    pillBorder: 'rgba(255,255,255,0.2)',
    focusRing: 'focus-visible:ring-[#f5c96a] focus-visible:ring-offset-[#14110e]',
  }
}

function stateBadgeLabel(mission: MissionLinkRef): string | null {
  const s = (mission.state || '').trim().toLowerCase()
  if (s) {
    if (s === 'parked') return 'waiting'
    return s
  }
  if (mission.column) return mission.column
  return null
}

function stateBadgeColors(stateLabel: string, style: MenuStyleId): { bg: string; text: string; border: string } | null {
  const s = stateLabel.toLowerCase()
  const isParchment = style === 'parchment'
  if (s === 'done' || s === 'shipped' || s === 'verified' || s === 'answered') {
    return isParchment
      ? { bg: 'rgba(22,101,52,0.13)', text: '#14532d', border: 'rgba(22,101,52,0.36)' }
      : { bg: 'rgba(52,211,153,0.16)', text: '#6ee7b7', border: 'rgba(52,211,153,0.42)' }
  }
  if (s === 'doing' || s === 'open') {
    return isParchment
      ? { bg: 'rgba(180,83,9,0.13)', text: '#78350f', border: 'rgba(180,83,9,0.36)' }
      : { bg: 'rgba(251,191,36,0.16)', text: '#fde68a', border: 'rgba(251,191,36,0.4)' }
  }
  return null
}

export function ThreadMissionCardView({
  mission,
  fallbackLabel,
  style,
}: {
  mission: MissionLinkRef
  fallbackLabel?: string
  style: MenuStyleId
}) {
  const palette = cardPalette(style, mission.lane)
  const isCarbon = mission.lane === 'carbon'
  const laneWord = isCarbon ? 'Carbon' : 'Silicon'
  const title = (mission.title || fallbackLabel || humanizeMissionFile(mission.file)).trim()
  const multLabel = formatMissionMultiplier(mission.multiplier)
  const minutesLabel = typeof mission.minutes === 'number' && Number.isFinite(mission.minutes) && mission.minutes > 0
    ? `${Math.round(mission.minutes)} min`
    : null
  const stateLabel = stateBadgeLabel(mission)
  const stateTone = stateLabel ? stateBadgeColors(stateLabel, style) : null
  const hasScore = typeof mission.ease === 'number'
    && typeof mission.impact === 'number'
    && typeof mission.urgency === 'number'
  const scoreText = hasScore ? `E${mission.ease} · I${mission.impact} · U${mission.urgency}` : null
  const whoText = mission.who ? (isCarbon ? `by ${mission.who}` : `who: ${mission.who}`) : null
  const showBlocks = Boolean(mission.blocks && mission.blocks !== mission.recap)

  const ariaBits = [laneWord, stateLabel, multLabel, minutesLabel].filter(Boolean).join(', ')
  const cardStyle: CSSProperties = {
    background: palette.surface,
    borderColor: palette.border,
    boxShadow: palette.shadow,
    ...(palette.backdropFilter ? { backdropFilter: palette.backdropFilter, WebkitBackdropFilter: palette.backdropFilter } : {}),
  }

  return (
    <button
      type="button"
      data-mission-card={`${mission.lane}:${mission.file}`}
      data-mission-lane={mission.lane}
      data-kit-style={style}
      onClick={event => {
        event.stopPropagation()
        openMindcraft(mission.file, mission.lane)
      }}
      title={`Open in Mindcraft (${laneWord} · ${mission.file})`}
      aria-label={`Open Mindcraft mission: ${title}${ariaBits ? ` (${ariaBits})` : ''}`}
      style={cardStyle}
      className={`my-1.5 block w-full max-w-full cursor-pointer overflow-hidden rounded-lg border px-3 py-2 text-left transition-[filter,transform] duration-150 hover:brightness-110 active:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 ${palette.focusRing}`}
    >
      {/* Top row: lane, state, multiplier, est. time, open hint */}
      <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[10.5px] font-semibold leading-none">
        <span
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 uppercase tracking-[0.06em]"
          style={{ background: palette.laneBg, color: palette.laneText, border: `1px solid ${palette.laneBorder}` }}
        >
          <span aria-hidden>{isCarbon ? '✦' : '◆'}</span>
          {laneWord}
        </span>

        {stateLabel && (
          <span
            className="inline-flex items-center rounded px-1.5 py-0.5 lowercase"
            style={{
              background: stateTone?.bg ?? palette.pillBg,
              color: stateTone?.text ?? palette.pillText,
              border: `1px solid ${stateTone?.border ?? palette.pillBorder}`,
            }}
          >
            {stateLabel}
          </span>
        )}

        {multLabel && (
          <span
            data-mission-multiplier=""
            className="inline-flex items-center rounded px-1.5 py-0.5 font-bold tabular-nums"
            style={{ background: palette.multBg, color: palette.multText, border: `1px solid ${palette.multBorder}` }}
          >
            {multLabel}
          </span>
        )}

        {minutesLabel && (
          <span
            data-mission-minutes=""
            className="inline-flex items-center rounded px-1.5 py-0.5 tabular-nums"
            style={{ background: palette.pillBg, color: palette.pillText, border: `1px solid ${palette.pillBorder}` }}
          >
            {minutesLabel}
          </span>
        )}

        <span
          aria-hidden
          className="ml-auto shrink-0 text-[11px] font-bold"
          style={{ color: palette.arrow }}
        >
          Open ↗
        </span>
      </div>

      {/* Title */}
      <div
        data-mission-title=""
        className="mt-1.5 line-clamp-2 min-w-0 break-words text-[13.5px] font-bold leading-snug"
        style={{ color: palette.title }}
      >
        {title}
      </div>

      {/* Short 1-2 line recap */}
      {mission.recap && (
        <div
          data-mission-recap=""
          className="mt-1 line-clamp-2 min-w-0 break-words text-[12px] leading-snug"
          style={{ color: palette.recap }}
        >
          {mission.recap}
        </div>
      )}

      {/* Bottom stat strip */}
      {(scoreText || mission.group || whoText || showBlocks) && (
        <div
          data-mission-stats=""
          className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] leading-tight"
          style={{ color: palette.meta }}
        >
          {scoreText && <span className="font-semibold tabular-nums">{scoreText}</span>}
          {mission.group && <span>{mission.group}</span>}
          {whoText && <span className="truncate max-w-full">{whoText}</span>}
          {showBlocks && (
            <span className="min-w-0 truncate max-w-full">Blocks: {mission.blocks}</span>
          )}
        </div>
      )}
    </button>
  )
}

export function ThreadMissionCard({
  mission,
  fallbackLabel,
}: {
  mission: MissionLinkRef
  fallbackLabel?: string
}) {
  const style = useKitStyle()
  return <ThreadMissionCardView mission={mission} fallbackLabel={fallbackLabel} style={style} />
}
