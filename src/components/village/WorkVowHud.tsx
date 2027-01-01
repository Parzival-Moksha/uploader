'use client'

// ░▒▓ WORK VOW HUD — today's time toward three hours, what is being counted, the week of the vow ▓▒░
// Plain DOM, bottom left, always there in the village. It re-renders when the shown second changes
// (work-vow-client ticks once a second), never per frame. A click opens the detail.

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { KitCloseButton, useKitStyle } from '@/components/ui-kit'
import { useMindcraftLook } from './mindcraft-look'
import { MindcraftCounter } from './MindcraftCounter'
import { layerZ } from '../../lib/ui-kit/layers'
import { formatClock, timeToGo, WORK_VALOR, type WorkSnapshot } from '../../lib/village/work-vow'
import { GAME_HUD_TEXT } from '../forge/GameKeycap'
import { useOasisStore } from '../../store/oasisStore'
import { getMissionState, subscribeMissions } from './village-mission-store'
import { MindcraftWindow, clearBand, openMindcraft, overlayObstacles } from './MindcraftView'
import { CommitDueBar, RunningMission, runningClock, TimeUpBar, type AlertPlace } from './OwnMissionPanel'
import { useLiveWork, useSiliconNet } from './useLiveWork'
import { MindcraftDailyPanel, statsPopupGeometry } from './MindcraftDailyPanel'
import { MindcraftStatsPanel } from './MindcraftStatsPanel'
import { StatsAgentOpened } from './StatsAgentName'
import { addVillageKeyYield } from './village-actions'
import type { EndedSplit } from './MindcraftChart'
import { nowChanged } from './NowMissions'
import { getWorkVowState, setWorkFocus, startWorkVow, subscribeWorkVow } from './work-vow-client'


/** Between an agent's key and its name in the focus selector's string. */
const SEP = String.fromCharCode(1)
const GREEN = '#34d399'
const AMBER = '#fbbf24'
const RED = '#f87171'

function Ring({ share, color, size = 32, track = 'rgba(255,255,255,0.14)' }: { share: number; color: string; size?: number; track?: string }) {
  const radius = size / 2 - 4
  const length = 2 * Math.PI * radius
  return (
    <svg width={size} height={size} className="shrink-0 -rotate-90">
      <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={track} strokeWidth={4} />
      <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={color} strokeWidth={4} strokeLinecap="round" strokeDasharray={`${length * Math.min(1, share)} ${length}`} />
    </svg>
  )
}

export function WorkVowDetail({
  snapshot,
  liveSeconds,
  liveAgents,
  liveAgentsByHour,
  liveAgentsRunning,
  liveAgentsEnded,
  onClose,
  initialTab = 'stats',
}: {
  snapshot: WorkSnapshot
  liveSeconds: number
  liveAgents: number
  /** The agents' running time not booked yet, by clock hour, so the 24 h chart puts it in the hours it ran. */
  liveAgentsByHour?: Record<string, number>
  /** The part of liveAgents still running (not booked yet). */
  liveAgentsRunning?: number
  /** Runs that just ended, by clock hour, newest first: their time stays in its hours until the chart's book holds it. */
  liveAgentsEnded?: EndedSplit[]
  onClose: () => void
  initialTab?: 'stats' | 'daily'
}) {
  const kit = useKitStyle()
  // Clicking the bottom-left timer opens Stats directly with the chart greeting him first.
  // Today and Past are merged into the second tab ("Daily"); top & width stay fixed so tabs never jump.
  const [panelTab, setPanelTab] = useState<'stats' | 'daily'>(initialTab)
  // An agent may already be open. Enter here must press the focused button, never send its draft or approve a card.
  useEffect(() => addVillageKeyYield(event =>
    (event.key === 'Enter' || event.key === ' ') && event.target instanceof Element &&
    Boolean(event.target.closest('[data-work-detail] button')),
  ), [])
  // Beside the game rail, never under it (the owner, 2026-11-19 and 20): measured from the page.
  const [left, setLeft] = useState(12)
  const [viewportWidth, setViewportWidth] = useState(1280)
  useLayoutEffect(() => {
    const measure = () => {
      const band = clearBand(window.innerWidth, overlayObstacles(layerZ('hud', 49), '[data-ui-panel="village-work-vow"]'))
      setLeft(band.left > 0 ? Math.round(band.left + 12) : 12)
      setViewportWidth(window.innerWidth)
    }
    measure()
    const late = window.setTimeout(measure, 300)
    window.addEventListener('resize', measure)
    return () => {
      window.clearTimeout(late)
      window.removeEventListener('resize', measure)
    }
  }, [])
  const geometry = statsPopupGeometry(viewportWidth, left)
  return (
    <div
      data-ui-panel="village-work-vow"
      data-work-detail={panelTab}
      data-kit-style={kit}
      onKeyDown={event => {
        if ((event.key === 'Enter' || event.key === ' ') && event.target instanceof HTMLButtonElement) event.stopPropagation()
      }}
      data-work-anchor="top"
      style={{
        left,
        top: geometry.top,
        width: geometry.width,
        maxHeight: geometry.maxHeight,
      }}
      className="kit-panel fixed z-[var(--z-place)] overflow-hidden"
    >
      <div className="mc-scope mc-stats-type min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-3 text-white">
        <div className="mc-work-head sticky -top-3 z-10 -mx-3 -mt-3 mb-2 px-3 pb-2 pt-3 backdrop-blur">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="mc-title mc-work-title text-[17px]">Mindcraft · Stats</div>
              {snapshot.vow && snapshot.targetSeconds !== null && (
                <div className="mc-eyebrow">
                  {formatClock(snapshot.targetSeconds).replace(/:00$/, '')} hours a day, {snapshot.vow.from.slice(5)} to {snapshot.vow.to.slice(5)}
                </div>
              )}
            </div>
            <div className="ml-auto flex items-center gap-1.5">
              <button
                type="button"
                data-work-open="full"
                onClick={() => { onClose(); openMindcraft() }}
                className="mc-work-open"
              >
                Open Mindcraft
              </button>
              <KitCloseButton onClick={onClose} title="Close Stats" />
            </div>
          </div>
          {/* Running own mission stays visible on top regardless of tab so he never loses its controls. */}
          {snapshot.active?.run && <div className="mt-1.5"><RunningMission snapshot={snapshot} /></div>}
          <div className="mc-work-tabs mt-2 grid grid-cols-2 gap-1.5" role="tablist" aria-label="Stats window sections">
            <button
              type="button"
              role="tab"
              data-work-tab="stats"
              aria-selected={panelTab === 'stats'}
              data-on={panelTab === 'stats' ? '1' : '0'}
              onClick={() => setPanelTab('stats')}
              className="mc-chip"
            >
              Stats
            </button>
            <button
              type="button"
              role="tab"
              data-work-tab="daily"
              aria-selected={panelTab === 'daily'}
              data-on={panelTab === 'daily' ? '1' : '0'}
              onClick={() => setPanelTab('daily')}
              className="mc-chip"
            >
              Daily
            </button>
          </div>
        </div>
        <StatsAgentOpened.Provider value={onClose}>
          {panelTab === 'stats' ? (
            <MindcraftStatsPanel snapshot={snapshot} today={snapshot.date} liveToday={{ carbon: liveSeconds, silicon: liveAgents, siliconByHour: liveAgentsByHour, siliconRunning: liveAgentsRunning, siliconEnded: liveAgentsEnded }} />
          ) : (
            <MindcraftDailyPanel snapshot={snapshot} liveSeconds={liveSeconds} />
          )}
        </StatsAgentOpened.Provider>
      </div>
    </div>
  )
}


/** Where the time's-up and due-now bars stand: 8 px above the counter plate when it is drawn. On a phone or touch screen the plates are not
 *  shown (mindcraft-look.tsx), the anchor has no box, and the bar takes a free gap, measured against what stands there now (Merge Kid, 13 Dec):
 *  right of the left rail's widest button (a tablet's desktop-size rail ends at 158 px, a phone's at 104 px), between the top controls (the vitals,
 *  the fullscreen chip, the object hotbar, a Three spells bar and its row of skies) and the bottom ones (the joystick and the Focus/Mana/primary/Dash
 *  stack), never above the 84 px floor. The first gap that holds the whole bar wins; else the first one that holds the compact bar (no side note,
 *  a short title); else the biggest gap, compact. */
export const PHONE_ALERT_TOP = 84
/** A compact bar's height before it has been measured (title line + buttons, wrapped; 112-156 px depending on the width): the optimistic guess
 *  that lets it be drawn once and measured at the width it really has. */
export const COMPACT_ALERT_HEIGHT = 130
/** The mini bar: one row, a bell and the short buttons (measured 55 px). It is what is left when even the compact bar does not fit anywhere. */
export const MINI_ALERT_HEIGHT = 56
export interface AlertBox { left: number; top: number; right: number; bottom: number; width?: number }
/** `top` and `bottom` are never covered by a bar (the vitals, the chip, the casting bars, the connection cards, the joystick and the button stack);
 *  `soft` (the Three spells chooser's cards and Free play, the Spells nudge's pill) may be stood over by the mini bar when nothing else is free. */
export interface AlertOccupied { rail: AlertBox[]; top: AlertBox[]; bottom?: AlertBox[]; soft?: AlertBox[] }
export function alertAnchor(rect: { top: number; width: number; height: number }, innerWidth: number, innerHeight: number, occupied?: AlertOccupied, fullHeight?: number, compactHeight?: number): AlertPlace {
  if (rect.width === 0 && rect.height === 0) {
    const landscape = innerHeight <= 480 && innerWidth > innerHeight
    let left = landscape ? 136 : 112
    for (const box of occupied?.rail ?? []) if (box.right > box.left && box.top < innerHeight * 0.7) left = Math.max(left, Math.ceil(box.right) + 8)
    const maxWidth = Math.max(160, innerWidth - left - (landscape ? 160 : 12))
    const crosses = (box: AlertBox) => box.right > box.left && box.right > left && box.left < left + maxWidth
    // What is in the way, as vertical spans (with an 8 px margin), merged; the gaps between them are the candidates.
    const gapsAround = (boxes: AlertBox[], margin = 8) => {
      const spans = boxes.filter(crosses).map(box => [Math.floor(box.top) - margin, Math.ceil(box.bottom) + margin] as [number, number]).sort((a, b) => a[0] - b[0])
      const found: Array<[number, number]> = []
      let cursor = PHONE_ALERT_TOP
      for (const [from, to] of spans) {
        if (from > cursor) found.push([cursor, from])
        cursor = Math.max(cursor, to)
      }
      if (innerHeight - margin > cursor) found.push([cursor, innerHeight - margin])
      return found
    }
    const hard = [...(occupied?.top ?? []), ...(occupied?.bottom ?? [])]
    const gaps = gapsAround([...hard, ...(occupied?.soft ?? [])])
    const size = (gap: [number, number]) => gap[1] - gap[0]
    const biggestOf = (list: Array<[number, number]>) => list.length ? list.reduce((best, gap) => size(gap) > size(best) ? gap : best) : undefined
    // Before the bar has been measured it is drawn in the first gap (or the top lane) to be measured there.
    if (fullHeight === undefined) return { top: gaps[0]?.[0] ?? PHONE_ALERT_TOP, left, maxWidth }
    const whole = gaps.find(gap => size(gap) >= fullHeight)
    if (whole) return { top: whole[0], left, maxWidth }
    const compactNeeds = compactHeight ?? COMPACT_ALERT_HEIGHT
    const compact = gaps.find(gap => size(gap) >= compactNeeds)
    if (compact) return { top: compact[0], left, maxWidth, compact: true }
    // Not even the compact bar fits anywhere: the mini bar (one row, every action in reach). First in the biggest gap that holds it among everything;
    // else, standing over only the soft things (the chooser's cards), in a gap among the hard ones, with the 8 px margins first, then 2 px, then 0;
    // else (truly no room, not even 56 physical px between the hard things) the bar is deferred: it is not drawn while there is nowhere that leaves
    // the joystick, the button stack and a connection card's Retry all usable; it appears as soon as a gap opens (the poll below re-measures).
    const biggest = biggestOf(gaps)
    if (biggest && size(biggest) >= MINI_ALERT_HEIGHT) return { top: biggest[0], left, maxWidth, compact: true, mini: true }
    for (const margin of [8, 2, 0]) {
      const hardBiggest = biggestOf(gapsAround(hard, margin))
      if (hardBiggest && size(hardBiggest) >= MINI_ALERT_HEIGHT) return { top: hardBiggest[0], left, maxWidth, compact: true, mini: true }
    }
    return { top: PHONE_ALERT_TOP, left, maxWidth, compact: true, mini: true, deferred: true }
  }
  return { bottom: Math.round(innerHeight - rect.top + 8) }
}
const boxOf = (element: Element): AlertBox => { const r = element.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width } }
/** What stands around the phone lane right now. */
export function measureAlertOccupants(): AlertOccupied {
  return {
    rail: [...document.querySelectorAll('.orb, [data-rail-button]')].map(boxOf),
    // What else stands in the top half and must stay readable: the Three spells bars and the chooser's cards, the Spells nudge's "Cast a spell" pill,
    // and the engine-offline / connection cards (Citizens, 13 Dec: the pill and the cards sat over the bar's buttons).
    top: [...document.querySelectorAll('[data-vitals-hud], [data-mobile-fullscreen], [data-mobile-map], [data-mobile-transform-bar], [data-three-spells-bar], [data-connection-warning] [data-warning]')].map(boxOf),
    soft: [...document.querySelectorAll('[data-three-spells-card], [data-three-spells-free], [data-spells-nudge] > div:last-child')].map(boxOf),
    bottom: [...document.querySelectorAll('[data-mobile-joystick], [data-mobile-stack] > *, [data-mobile-stack] button, [data-phone-dock-box]')].map(boxOf),
  }
}
export function WorkVowHud() {
  const state = useSyncExternalStore(subscribeWorkVow, getWorkVowState, getWorkVowState)
  const [open, setOpen] = useState(false)
  const kit = useKitStyle()
  useMindcraftLook() // textures and typefaces: mindcraft-look.tsx (the look is Hipster's, the content is ours)
  useEffect(() => startWorkVow(), [])
  const live = useLiveWork()
  const net = useSiliconNet(!!state.snapshot)
  // No "next mission" starter under the two numbers (the owner, 7 Dec: his next missions sit in the Mindcraft list).
  const endedAt = state.snapshot?.lastRun?.endedAt || 0
  useEffect(() => { if (endedAt) nowChanged() }, [endedAt])
  // The time's-up bar stands just above the counter, whatever its height.
  const counterRef = useRef<HTMLButtonElement>(null)
  const [alertPlace, setAlertPlace] = useState<AlertPlace>({ bottom: 70 })
  const fullHeightRef = useRef<number | undefined>(undefined)
  const compactRef = useRef<{ screenWidth: number; height: number } | undefined>(undefined)
  useLayoutEffect(() => {
    const el = counterRef.current
    if (!el) return
    const measure = () => {
      const rect = el.getBoundingClientRect()
      const phone = rect.width === 0 && rect.height === 0
      // The bar's full height is read while it is shown in full (a compact bar is shorter and would flip the choice back).
      const bar = document.querySelector('[data-own-mission="time-up-bar"], [data-own-mission="commit-due-bar"]')
      if (bar && !bar.hasAttribute('data-compact')) fullHeightRef.current = Math.round(bar.getBoundingClientRect().height)
      // The compact bar's height is its real one at the width it has now (it wraps at 236 px more than at 266), kept per width.
      if (bar && bar.hasAttribute('data-compact') && !bar.hasAttribute('data-mini')) compactRef.current = { screenWidth: window.innerWidth, height: Math.round(bar.getBoundingClientRect().height) }
      const at = alertAnchor(rect, window.innerWidth, window.innerHeight, phone ? measureAlertOccupants() : undefined, phone ? fullHeightRef.current : undefined, phone && compactRef.current?.screenWidth === window.innerWidth ? compactRef.current.height : undefined)
      setAlertPlace(prev => JSON.stringify(prev) === JSON.stringify(at) ? prev : at)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    window.addEventListener('resize', measure)
    // The phone lane follows what stands at the top now (a fullscreen chip, a hotbar and a Three spells bar come and go).
    const poll = window.setInterval(() => { const r = el.getBoundingClientRect(); if (r.width === 0 && r.height === 0) measure() }, 600)
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); window.clearInterval(poll) }
  })
  // What is open decides where the seconds go: an agent, a mission card, or just the Oasis.
  const agentFocus = useOasisStore(s => {
    const agent = s.agentEngine.focusedAgentId ? s.agentEngine.agents[s.agentEngine.focusedAgentId] : null
    return agent ? `${agent.identity || agent.sessionId || agent.id}\u0001${agent.name || agent.id}` : ''
  })
  const missionFocus = useSyncExternalStore(subscribeMissions, () => getMissionState().reader?.file || null, () => null)
  useEffect(() => {
    const [key, name] = agentFocus.split('\u0001')
    setWorkFocus({ agent: key ? { key, name } : null, mission: missionFocus, ...(missionFocus ? { lane: 'silicon' as const } : {}) })
  }, [agentFocus, missionFocus])

  const snapshot = state.snapshot
  // No book yet: say so, in the counter's place. It never just vanishes (it asks again every 5 s).
  if (!snapshot) {
    return (
      <>
      <div className="mc-plates">
      <div data-ui-panel="village-work-vow" data-work-vow="reading" data-kit-style={kit} className="mc-hud-reading fixed bottom-3 left-3 z-[calc(var(--z-hud)_+_10)] rounded-xl border border-white/20 bg-slate-950/80 px-3 py-2 text-[11px] text-white/70 max-[700px]:bottom-auto max-[700px]:left-2 max-[700px]:top-[64px]" style={kit === 'parchment' ? undefined : GAME_HUD_TEXT}>
        work counter: reading the book…
      </div>
      <MindcraftCounter />
      </div>
      </>
    )
  }
  const liveSeconds = snapshot.today.seconds + state.pendingSeconds
  // No vow (a new Oasis): no goal, no countdown; just the time.
  const target = snapshot.targetSeconds
  const done = target !== null && liveSeconds >= target
  // His own mission running: the counter is its clock (a countdown with a ring; open-ended counts up, no ring).
  const run = runningClock(snapshot, Date.now())
  const color = run ? (run.paused ? 'rgba(255,255,255,0.55)' : run.over ? GREEN : AMBER) : done ? GREEN : AMBER
  // The ring only goes round on a countdown: his mission's, or the day's goal while a vow runs (the owner,
  // 2026-11-23: "no circle if we're just counting up").
  const ringShare = run ? run.share : target ? liveSeconds / target : null
  const openMission = missionFocus ? getMissionState().missions.find(mission => mission.file === missionFocus) : null
  // What is being counted right now, and what a minute of it is worth.
  const free = snapshot.settings?.freeValor ?? WORK_VALOR.free
  const [what, rate]: [string, number] = snapshot.active && !snapshot.active.run?.pausedAt
    ? [snapshot.active.title, WORK_VALOR.mission]
    : state.inMindcraft
      ? ['in Mindcraft', WORK_VALOR.mindcraft]
    : openMission
      ? [openMission.title, WORK_VALOR.mission]
      : agentFocus
        ? [`with ${agentFocus.split(SEP)[1]}`, WORK_VALOR.agent]
        : ['in the Oasis', free]
  const hidden = typeof document !== 'undefined' && document.visibilityState !== 'visible'
  const otherSince = state.other?.since ? new Date(state.other.since).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : ''
  const problem = state.automated
    ? 'not counting: this is a test browser'
    : state.unsaved
    ? 'not saved: server unreachable'
    : state.otherTab
      ? `another Oasis tab is counting${state.other?.client ? ` (${state.other.client}${otherSince ? `, since ${otherSince}` : ''})` : ''}`
      : ''
  void rate; void what; void hidden

  return (
    <>
      {/* While the panel is open it shows the same +5 / +15 / done itself; the bar would sit half under it. */}
      {!open && <TimeUpBar snapshot={snapshot} place={alertPlace} />}
      {!open && <CommitDueBar snapshot={snapshot} place={alertPlace} />}
      <div className="mc-plates">
      <button
        ref={counterRef}
        type="button"
        data-ui-panel="village-work-vow"
        data-kit-style={kit}
        onClick={() => setOpen(value => !value)}
        title="Your time and your agents’ net work today. Click for Stats and Daily."
        data-done={done ? '1' : '0'}
        className="mc-hud fixed bottom-3 left-3 z-[calc(var(--z-hud)_+_10)] flex w-max min-w-[236px] items-center gap-2 rounded-xl border bg-slate-950/80 px-2 py-1.5 text-left text-white shadow-[0_10px_30px_rgba(0,0,0,0.45)] backdrop-blur-md transition hover:bg-slate-900/90 max-[700px]:bottom-auto max-[700px]:left-2 max-[700px]:top-[64px]"
        style={{ borderColor: run?.over && !run.paused ? GREEN : `${color}66`, boxShadow: run?.over && !run.paused ? `0 0 26px ${GREEN}aa` : done ? `0 0 22px ${GREEN}44` : undefined }}
      >
        {/* A ring and its icon only while a countdown runs (the owner, 2026-11-25: "no play button unless a countdown"). */}
        {run && ringShare !== null && (
          <span className="relative flex shrink-0 items-center justify-center">
            <Ring share={ringShare} color={kit === 'parchment' ? (run.paused ? 'rgba(63,39,12,0.55)' : run.over ? '#14532d' : '#9a3a0a') : color} track={kit === 'parchment' ? 'rgba(63,39,12,0.22)' : 'rgba(255,255,255,0.14)'} />
            <span className="absolute text-[11px] font-black" style={{ color: kit === 'parchment' ? (run.paused ? 'rgba(63,39,12,0.55)' : run.over ? '#14532d' : '#9a3a0a') : color }}>{run.paused ? '❙❙' : run.over ? '✓' : '▶'}</span>
          </span>
        )}
        {/* Only the clocks set the plate width. Long mission names and warnings truncate inside it. */}
        <span className="flex flex-auto flex-col gap-0.5">
          {run && (
            <span className="flex w-0 min-w-full items-baseline gap-1.5">
              <span className="mc-clock text-[15px] font-bold leading-none tabular-nums" data-work-clock="mission" style={{ color: kit === 'parchment' ? (run.paused ? 'rgba(63,39,12,0.55)' : run.over ? '#14532d' : '#9a3a0a') : color }}>{formatClock(run.seconds)}</span>
              <span className="mc-hud-mission-title min-w-0 truncate text-[12px] font-bold" title={run.title}>{run.title}</span>
            </span>
          )}
          {/* Two numbers, the same size: his (carbon) and the agents' (silicon), running. "Just the numbers." */}
          {/* A carbon half and a silicon half, each centered (the owner, 2026-11-25: "huge gaps"). */}
          <span className="grid grid-cols-[max-content_1px_max-content] items-center justify-center gap-1.5">
            <span className="flex min-w-0 flex-col items-center leading-none" title="Carbon: your time today">
              <span className="mc-hud-label-carbon text-[9px] uppercase tracking-[0.16em]">carbon</span>
              <span className="mc-clock mc-hud-clock-day text-[17px] font-bold tabular-nums" data-work-clock="day">{formatClock(liveSeconds)}</span>
            </span>
            <span className="mc-hud-divider h-7 w-px" />
            <span className="flex min-w-0 flex-col items-center leading-none" title={net.title}>
              <span className="mc-hud-label-silicon text-[9px] uppercase tracking-[0.16em]">silicon</span>
              <span className="flex items-baseline gap-1.5">
                <span data-work-clock="silicon-net" className="mc-clock mc-hud-clock-silicon text-[17px] font-bold tabular-nums">{net.text}</span>
                {/* How many work right now, as big as the time: a count, not a multiplier (the owner, 2026-11-25). */}
                {live.working.length > 0 && (
                  <span data-work-clock="working" className="mc-clock mc-hud-working inline-flex items-center gap-0.5 whitespace-nowrap text-[17px] font-bold tabular-nums" title={`${live.working.length} ${live.working.length === 1 ? 'agent' : 'agents'} working right now`}>
                    {live.working.length}
                    {/* A standing figure drawn as a shape (the owner, 2026-11-25: a number and a person, not an emoji). */}
                    <svg width="11" height="16" viewBox="0 0 11 16" aria-hidden="true" className="shrink-0">
                      <circle cx="5.5" cy="3" r="2.3" fill="currentColor" />
                      <path d="M5.5 6.2c-2.3 0-3.6 1.4-3.6 3.4v2.2h1.5V16h1.4v-3.8h1.4V16h1.4v-4.2h1.5V9.6c0-2-1.3-3.4-3.6-3.4z" fill="currentColor" />
                    </svg>
                  </span>
                )}
              </span>
            </span>
          </span>
          {target !== null && (
            <span className="mc-hud-goal text-[10px] font-bold" title={`The goal is ${formatClock(target)} a day`}>{timeToGo(liveSeconds, target)}</span>
          )}
          {/* Only when something is wrong (not saved, another tab, a test browser): no "counting" line otherwise. */}
          {problem && <span className="mc-status w-0 min-w-full truncate text-[9.5px]" data-unsaved={state.unsaved ? '1' : undefined} style={{ ...GAME_HUD_TEXT, color: state.unsaved ? RED : 'rgba(255,255,255,0.6)' }} title={problem}>{problem}</span>}
        </span>
      </button>
      <MindcraftCounter />
      </div>
      {open && <WorkVowDetail snapshot={snapshot} liveSeconds={liveSeconds} liveAgents={live.agents} liveAgentsByHour={live.agentsByHour} liveAgentsRunning={live.agentsRunning} liveAgentsEnded={live.agentsEnded} onClose={() => setOpen(false)} />}
      <MindcraftWindow />
    </>
  )
}
