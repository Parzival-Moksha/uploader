'use client'

// ░▒▓ VILLAGE AGENTS MENU — every agent on the left, in the game rail's style ▓▒░
// The rail opens a themed list of the agents, their bodies, current turns, missions, models and helpers.
// It scrolls, folds up, and stays clear of the talk panel on the right (on a phone, of the bottom sheet).

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { GameMenuButton } from '@/components/forge/GameMenuButton'
import { KitButton, KitChip, KitPanel, useKitStyle } from '../ui-kit'
import { AgentMenuRow, VoiceMenuRows, useFilteredVoiceWindows, useVoiceWindows } from './AgentMenuRow'
import { AgentSearchBar } from './AgentSearchBar'
import { runtimeWord } from '../../lib/agent-engine-types'
import { matchesAgentSearch, normalizeSearchQuery } from '../../lib/village/agents-search'
import { useOasisStore } from '../../store/oasisStore'
import { selectAttentionQueue, type EngineAgentState } from '../../store/slices/agentEngineSlice'
import { getAgentEngineClient } from '../../lib/agent-engine-client'
import { formatElapsed, subagentLook, visibleSubagents, type SubagentLook } from '../../lib/village/village-subagents'
import { focusVillageAgent, focusVillageSubagent, focusVillageVoiceWindow, getSessionPanelGeometry, getVillageScreen, openVillagePicker, subscribeVillageScreen } from './village-actions'
import { VILLAGE_HELPERS_COLOR, cwdLabel, missionsNote, villageAgentLook } from './village-status'
import { wakeLine } from '../../lib/village/village-schedule'
import { CUT_NAME_LENGTH, agentModelLine, fullAgentName, sessionTitles } from './village-agent-labels'
import { SUBAGENT_LOOK_COLOR } from './VillageSubagentMinis'
import { getCouncilVersion, getStageCast, isStageWorldNow, subscribeCouncil } from './village-council'
import { groupAgentsByWorld } from '../../lib/village/village-worlds'
import { useVillageWorldsVersion, villageAgentWorld, villageWorldName } from './village-worlds'
import { currentVillageWorld } from './village-homes'
import { HeldOutsideInbox } from './HeldOutsideInbox'
import { GuideInvite, SummonMoreLine } from './GuideInvite'
import { NoticeLogList, useUnreadNotices } from '../forge/GlobalNotice'
import { FirstRunGreeting } from './FirstRunGreeting'
import { OwnerLogList } from './OwnerLogList'
import { getPlayerAvatarPose } from '../../lib/player-avatar-runtime'
import { questPointsAtAgentsList, selfOpenedPanelShouldClose } from '../../lib/village/self-opened-panel'
import { getFirstQuests } from '../../lib/first-quests/state'
import { setAgentsListState } from '../../lib/village/agents-list-state'

const COLLAPSED_KEY = 'oasis.village.agentsMenu.collapsed'
const MARGIN = 16
const WIDTH = 340
const FALLBACK_TOP = 336
const ACCENT = '#34D399'
/** "Needs you": the amber of the attention badge. */
const ATTENTION = '#fbbf24'
/** Same width as the rail's buttons (GameMenuButton max-w-[142px]) when they can't be measured. */
const FALLBACK_RAIL_WIDTH = 126
/** Desktop: the list opens to the right of the rail, like the other menus (their carets point right). */
const LIST_WIDTH = 344
const LIST_GAP = 10
/** Pulses opacity only (compositor-cheap); reduced motion gets a steady glow. */
const ATTENTION_GLOW_CSS = `@keyframes oasisAttnGlow{0%,100%{opacity:.3}50%{opacity:1}}.oasis-attn-glow{animation:oasisAttnGlow 1.4s ease-in-out infinite}@media (prefers-reduced-motion: reduce){.oasis-attn-glow{animation:none;opacity:.8}}`
const LOOK_WORD: Record<SubagentLook, string> = { running: '', done: 'done', failed: 'failed', stopped: 'stopped' }

interface HelperRow {
  key: string
  look: SubagentLook
  description: string
  startedAt: number
}

interface Row {
  id: string
  name: string
  model: string
  missions: number
  label: string
  color: string
  observed: boolean
  repo: string
  helpers: HelperRow[]
  /** "wakes 14:00" (engine schedule.js), or '' when nothing wakes it. */
  wake: string
  /** Search-only extra terms (title, role, runtime/harness, raw status, build title, full cwd). */
  searchMeta: string
}

function rowKey(agent: EngineAgentState, titles: Map<string, string>, now: number): string {
  const look = villageAgentLook(agent, now)
  const helpers = visibleSubagents(agent, now).map(sub => [sub.key, subagentLook(sub), sub.description, sub.startedAt].join('\u0003')).join('\u0004')
  const note = missionsNote(agent)
  const label = note && look.label.endsWith(note) ? look.label.slice(0, -note.length) : look.label
  const role = (agent as { role?: string | null }).role || ''
  const searchMeta = [
    agent.title || '',
    role,
    agent.runtime || '',
    runtimeWord(agent.runtime),
    agent.model || '',
    agent.resolvedModel || '',
    agent.status || '',
    agent.statusReason || '',
    agent.cwd || '',
    agent.buildBody?.title || '',
    agent.building?.title || '',
  ].filter(Boolean).join(' ')
  return [agent.id, fullAgentName(agent, titles), look.color, label, agent.owned ? '' : '1', cwdLabel(agent.cwd), helpers,
    wakeLine(agent.nextWake, now) || '', agent.openMissions, agentModelLine(agent), searchMeta].join('\u0001')
}

function parseRow(item: string): Row {
  const [id, name, color, label, observed, repo, helpers, wake, missions, model, searchMeta = ''] = item.split('\u0001')
  return {
    id, name, color, label, repo, observed: observed === '1', wake, missions: Number(missions), model, searchMeta,
    helpers: helpers ? helpers.split('\u0004').map(part => {
      const [key, subLook, description, startedAt] = part.split('\u0003')
      return { key, look: subLook as SubagentLook, description, startedAt: Number(startedAt) }
    }) : [],
  }
}

function useViewport() {
  const [size, setSize] = useState({ width: 1280, height: 800 })
  useEffect(() => {
    const onResize = () => setSize({ width: window.innerWidth, height: window.innerHeight })
    onResize()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return size
}

/** Bottom edge of the game rail (Profile … Help), so the menu starts right under it. */
function useRailBottom(): number {
  const [bottom, setBottom] = useState(FALLBACK_TOP - 12)
  useLayoutEffect(() => {
    const rail = document.querySelector('[aria-label="Spells menu"]')?.parentElement
    if (!rail) return
    const measure = () => setBottom(Math.round(rail.getBoundingClientRect().bottom))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(rail)
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [])
  return bottom
}

/** Width of the rail's buttons, so the Agents tab and list line up with Profile … Help. */
function useRailButtonWidth(): number {
  const [width, setWidth] = useState(FALLBACK_RAIL_WIDTH)
  useLayoutEffect(() => {
    const button = document.querySelector('[aria-label="Spells menu"]')
    if (!button) return
    const measure = () => {
      const next = Math.round(button.getBoundingClientRect().width)
      if (next > 0) setWidth(next)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(button)
    return () => observer.disconnect()
  }, [])
  return width
}

/** Returns [collapsed, set, chosen]: `chosen` is false while the person has never opened or closed it themselves. */
function useCollapsed(defaultValue: boolean): [boolean, (next: boolean) => void, boolean] {
  const [collapsed, setCollapsed] = useState<boolean | null>(null)
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(COLLAPSED_KEY)
      if (saved === '1' || saved === '0') setCollapsed(saved === '1')
    } catch { /* storage blocked */ }
  }, [])
  const set = (next: boolean) => {
    setCollapsed(next)
    try { window.localStorage.setItem(COLLAPSED_KEY, next ? '1' : '0') } catch { /* storage blocked */ }
  }
  return [collapsed ?? defaultValue, set, collapsed !== null]
}

/**
 * The empty village's list opens by itself (the invitation); a newcomer never chose it. It folds away once they walk
 * more than a few metres from where it opened, or go to another world (Anorak, 1 Dec: Hustler's newcomer trap). Only
 * while it is open by itself: a list the person opened stays. Not saved: the next empty landing offers it again.
 */
function useSelfOpenedFold(selfOpen: boolean, worldId: string): boolean {
  const [folded, setFolded] = useState(false)
  // Where and in which world it opened: set once, so a world change compares against the first world.
  const anchor = useRef<{ position: [number, number, number] | null; world: string | null } | null>(null)
  useEffect(() => {
    if (!selfOpen || folded) return
    const where = () => getPlayerAvatarPose()?.position ?? null
    if (!anchor.current) anchor.current = { position: where(), world: worldId }
    const check = () => {
      const a = anchor.current
      if (!a) return
      if (!a.position) { a.position = where(); if (!a.position) return }
      // Never while the first quests point at this list (summon your first agent; bring in a session): the hint says
      // to use it (Anorak, 1 Dec). Walking there doesn't fold it; the next check after that quest can.
      if (questPointsAtAgentsList(getFirstQuests().current)) { a.position = where(); return }
      if (selfOpenedPanelShouldClose(a, { position: where(), world: useOasisStore.getState().activeWorldId })) setFolded(true)
    }
    check()
    const timer = window.setInterval(check, 400)
    return () => window.clearInterval(timer)
  }, [selfOpen, folded, worldId])
  return folded
}

/** A clock for the helpers' elapsed times; it only ticks while some are listed. */
function useClock(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [active])
  return now
}

/** Agents summoned with a cut name get their full title back from the session list (one cheap engine call). */
function useSessionTitlesWhenNamesAreCut() {
  const needed = useOasisStore(s => s.agentEngine.connection.status === 'open'
    && s.agentEngine.sessions.status === 'idle'
    && s.agentEngine.order.some(id => {
      const agent = s.agentEngine.agents[id]
      return Boolean(agent?.owned && agent.sessionId && agent.name.length >= CUT_NAME_LENGTH)
    }))
  useEffect(() => {
    if (!needed) return
    const { agentEngineDispatch: dispatch } = useOasisStore.getState()
    dispatch({ type: 'sessions/loading' })
    getAgentEngineClient()
      .listSessions(300)
      .then(items => dispatch({ type: 'sessions/loaded', items, at: Date.now() }))
      .catch(error => dispatch({ type: 'sessions/error', error: error instanceof Error ? error.message : String(error) }))
  }, [needed])
}

function HelperLine({ agentId, helper, now, focused, onPicked }: { agentId: string; helper: HelperRow; now: number; focused: boolean; onPicked: () => void }) {
  const color = SUBAGENT_LOOK_COLOR[helper.look]
  const running = helper.look === 'running'
  return (
    <button
      type="button"
      onClick={() => { if (focusVillageSubagent(agentId, helper.key)) onPicked() }}
      title={`${helper.description}: ${running ? 'working' : helper.look}. Click to see its work.`}
      className={`flex w-full items-start gap-1.5 rounded px-1.5 py-1 text-left transition hover:bg-[color-mix(in_srgb,currentColor_10%,transparent)] ${focused ? 'underline' : ''}`}
    >
      <span className="mt-[5px] text-[9px] leading-none opacity-50">↳</span>
      <span className={`mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full ${running ? 'animate-pulse' : ''}`} style={{ background: color, boxShadow: `0 0 6px ${color}` }} />
      <span className="min-w-0 flex-1 whitespace-normal break-words text-[11px] leading-snug">{helper.description || 'helper'}</span>
      <span className="mt-[1px] shrink-0 text-[9.5px] uppercase tracking-[0.08em] tabular-nums" style={{ color: running ? 'inherit' : color }}>
        {running ? formatElapsed(now - helper.startedAt) : LOOK_WORD[helper.look]}
      </span>
    </button>
  )
}

export function VillageAgentsMenu() {
  const [outsideOpen, setOutsideOpen] = useState(false)
  useSessionTitlesWhenNamesAreCut()
  const hasHelpers = useOasisStore(s => s.agentEngine.order.some(id => (s.agentEngine.agents[id]?.subagents.length || 0) > 0))
  const now = useClock(hasHelpers)
  const kit = useKitStyle()
  // On a stage (the Council's world) only the agents who are there: its cast (village-council.ts).
  const castVersion = useSyncExternalStore(subscribeCouncil, getCouncilVersion, () => 0)
  const stage = isStageWorldNow()
  const voices = useVoiceWindows(stage)
  // Unrelated world updates can arrive every frame. Recompute the display key only when the roster changes.
  const selectRows = useMemo(() => {
    let previous: ReturnType<typeof useOasisStore.getState>['agentEngine'] | undefined
    let key = ''
    return ({ agentEngine }: ReturnType<typeof useOasisStore.getState>) => {
      if (previous === agentEngine) return key
      previous = agentEngine
      const titles = sessionTitles(agentEngine.sessions.items)
      key = agentEngine.order.map(id => {
        const agent = agentEngine.agents[id]
        if (stage && !getStageCast().has(id)) return ''
        return agent ? rowKey(agent, titles, now) : ''
      }).filter(Boolean).join('\u0002')
      return key
    }
  }, [castVersion, stage, now])
  const rowsKey = useOasisStore(selectRows)
  // Agents live in worlds (village-worlds.ts): everyone is listed, this world's first, then one heading per world.
  useVillageWorldsVersion()
  const attentionKey = useOasisStore(s => selectAttentionQueue(s.agentEngine).join(','))
  const focusedId = useOasisStore(s => s.agentEngine.focusedAgentId)
  // No agent at all (not merely none in this world): the newcomer's case, the guide's invitation.
  const villageEmpty = useOasisStore(s => s.agentEngine.connection.status === 'open' && s.agentEngine.order.length === 0)
  const focusedHelper = useOasisStore(s => (s.agentEngine.focusedSubagent ? `${s.agentEngine.focusedSubagent.agentId}\u0001${s.agentEngine.focusedSubagent.key}` : ''))
  const screenAgentId = useSyncExternalStore(subscribeVillageScreen, getVillageScreen, () => null)
  const viewport = useViewport()
  const railBottom = useRailBottom()
  // The rail's plate fit counts this plate while it is drawn (GameMenuButton.tsx RailPlateFit); tell it when it comes and goes, including when a fullscreen agent hides it without unmounting (Merge Kid, 0651e53f).
  const plateDrawn = !screenAgentId
  useEffect(() => {
    window.dispatchEvent(new Event('oasis:rail-changed'))
    return () => { window.dispatchEvent(new Event('oasis:rail-changed')) }
  }, [plateDrawn])
  const railWidth = useRailButtonWidth()
  const phone = viewport.width < 700
  // Until the newcomer opens or closes it himself: open only while the village is empty (it holds the one invitation),
  // folded once the first agent is there (the owner, 2026-11-22: "when the first agent spawns, the agent menu is not
  // expanded"). A choice he made is kept (useCollapsed).
  const [savedCollapsed, setCollapsed, chosen] = useCollapsed(phone || !villageEmpty)
  const unreadNotices = useUnreadNotices()
  const activeWorldId = useOasisStore(s => s.activeWorldId)
  const selfFolded = useSelfOpenedFold(!chosen && !savedCollapsed, activeWorldId)
  const collapsed = savedCollapsed || (!chosen && selfFolded)
  const [searchQuery, setSearchQuery] = useState('')
  const visibleVoices = useFilteredVoiceWindows(voices, searchQuery)
  // What the quest hints read (lib/village/agents-list-state.ts): is the list standing open, and is the village empty.
  useEffect(() => { setAgentsListState({ open: !collapsed && !screenAgentId, empty: villageEmpty }) }, [collapsed, screenAgentId, villageEmpty])
  useEffect(() => () => setAgentsListState({ open: false, empty: false }), [])
  // The rows' own height, so the open list can rise above its tab instead of scrolling (desktop).
  const contentRef = useRef<HTMLDivElement>(null)
  const [contentHeight, setContentHeight] = useState(0)
  useLayoutEffect(() => {
    const content = contentRef.current
    if (!content) return
    const body = content.parentElement!
    const panel = body.parentElement!
    // Measure the kit's frame and heading too. Each theme has different insets.
    const measure = () => {
      const css = getComputedStyle(body)
      const chrome = panel.offsetHeight - body.clientHeight + parseFloat(css.paddingTop) + parseFloat(css.paddingBottom)
      setContentHeight(content.offsetHeight + chrome)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(content)
    observer.observe(panel)
    return () => observer.disconnect()
  }, [collapsed, screenAgentId, kit])

  // F: the agent's screen fills the view; the menu would sit on top of it.
  if (screenAgentId) return null

  const rows = rowsKey ? rowsKey.split('\u0002').map(parseRow) : []
  const worldGroups = groupAgentsByWorld(rows.map(row => row.id), villageAgentWorld, currentVillageWorld(), world => villageWorldName(world))
  const worldNameByAgent = new Map<string, string>()
  for (const group of worldGroups) {
    for (const id of group.ids) worldNameByAgent.set(id, group.here ? `Here ${group.name}` : group.name)
  }
  const worldOrder = new Map(worldGroups.flatMap(group => group.ids).map((id, index) => [id, index]))
  const attention = new Set(attentionKey ? attentionKey.split(',') : [])
  // Who needs you comes first (the owner, 2026-11-21), in the attention queue's order, each with its reason
  // ("needs you · a question", "· 2 missions for you", "error · …"); then everyone else by world as before.
  const queueOrder = new Map((attentionKey ? attentionKey.split(',') : []).map((id, index) => [id, index]))
  const rank = (id: string) => queueOrder.get(id) ?? Number.MAX_SAFE_INTEGER
  rows.sort((a, b) => rank(a.id) - rank(b.id) || (worldOrder.get(a.id) ?? 0) - (worldOrder.get(b.id) ?? 0))

  const searching = normalizeSearchQuery(searchQuery).length > 0
  const visibleRows = searching
    ? rows.filter(row => {
        const needs = attention.has(row.id)
        return matchesAgentSearch([
          row.name,
          row.model,
          row.label,
          row.repo,
          row.searchMeta,
          row.observed ? 'watched' : '',
          needs ? 'needs you attention' : '',
          worldNameByAgent.get(row.id),
          ...row.helpers.map(h => h.description),
        ], searchQuery)
      })
    : rows

  const groupHeading = new Map<string, string>()
  if (worldGroups.length > 1) {
    for (const group of worldGroups) {
      const first = visibleRows.find(row => group.ids.includes(row.id))
      if (first) groupHeading.set(first.id, group.here ? `Here · ${group.name}` : group.name)
    }
  }
  if (attention.size) {
    const firstNeeding = visibleRows.find(row => attention.has(row.id))
    if (firstNeeding) {
      // The world headings move to the first row of each world that is not in "Needs you".
      groupHeading.clear()
      groupHeading.set(firstNeeding.id, 'Needs you')
      for (const group of worldGroups) {
        const first = visibleRows.find(row => !attention.has(row.id) && group.ids.includes(row.id))
        if (first) groupHeading.set(first.id, worldGroups.length > 1 ? (group.here ? `Here · ${group.name}` : group.name) : 'The others')
      }
    }
  }
  const totalAgentCount = rows.length + voices.length
  const visibleCount = visibleRows.length + visibleVoices.length
  const stickySearchBg = kit === 'parchment'
    ? '#e6d3a7'
    : kit === 'terminal'
      ? '#050b07'
      : kit === 'forged'
        ? 'rgba(14,15,20,0.96)'
        : 'rgba(14,16,24,0.92)'
  const helpersWorking = rows.reduce((sum, row) => sum + row.helpers.filter(helper => helper.look === 'running').length, 0)
  const geometry = getSessionPanelGeometry(viewport.width, viewport.height)
  const top = railBottom + 12
  // A phone's session sheet covers the bottom of the screen: stop above it.
  const bottomGap = phone && focusedId ? geometry.height + geometry.margin * 2 + 8 : MARGIN
  const maxHeight = Math.max(120, viewport.height - top - bottomGap)
  // Desktop: the list opens beside the rail. When the rows don't fit below the tab's top it rises (up to the top
  // margin), so it only scrolls when the whole screen height isn't enough (owner, 2026-11-16).
  const naturalHeight = contentHeight
  const lift = phone || !naturalHeight ? 0 : Math.max(0, Math.min(naturalHeight - maxHeight, top - MARGIN))
  const listMaxHeight = maxHeight + lift
  // Desktop: the tab is as wide as the rail's buttons above it and the list opens to its right.
  // A phone's rail is too narrow for that: the list stacks under the tab, full width; the tab itself stays as wide as the
  // rail's buttons above it (Citizens' iPhone shot, 13 Dec: it stretched to 280 px under five narrow buttons).
  const phoneSheetWidth = Math.min(WIDTH, viewport.width - MARGIN * 2)
  const width = railWidth
  const left = phone ? 8 : MARGIN
  const listWidth = phone ? phoneSheetWidth : Math.min(LIST_WIDTH, viewport.width - left - railWidth - LIST_GAP - MARGIN)
  const summary = [
    `${rows.length + voices.length} in the village`,
    attention.size ? `${attention.size} need${attention.size === 1 ? 's' : ''} you` : '',
    helpersWorking ? `${helpersWorking} helper${helpersWorking === 1 ? '' : 's'} at work` : '',
  ].filter(Boolean).join(' · ')

  return (
    <div
      data-ui-panel="village-agents"
      className={`pointer-events-none fixed z-[calc(var(--z-hud)_+_15)] flex select-none ${phone ? 'flex-col gap-2' : 'flex-row items-start'}`}
      style={{ left, top, width: phone ? phoneSheetWidth : undefined, maxHeight: collapsed ? undefined : maxHeight, gap: phone ? undefined : LIST_GAP }}
      onPointerDown={event => event.stopPropagation()}
      onWheel={event => event.stopPropagation()}
    >
      <style>{ATTENTION_GLOW_CSS}{`
        [data-agents-list] > .kit-panel-body { overscroll-behavior: contain; }
        [data-agents-list] .agents-row {
          width: 100%; height: 72px; padding: 6px 10px; text-align: left;
          display: flex; align-items: center; gap: 11px; color: inherit;
          font: inherit; font-size: 14px; font-weight: 600; line-height: 17px;
          transition: filter 120ms, outline-color 120ms; outline: 1px solid transparent; outline-offset: -2px;
        }
        [data-agents-list] .agents-row .kit-card-title { margin: 0 0 2px; font-size: 14px; line-height: 19px; letter-spacing: .035em; }
        [data-agents-list] .agents-portrait {
          display: grid; place-items: center; flex: none; width: 48px; height: 48px; border-radius: 50%;
          background: #100e0c; color: #efdbac; overflow: hidden; box-shadow: 0 0 0 1px #151008, 0 0 0 2px #bc965a, 0 2px 6px #0009;
        }
        /* Gallery thumbnails frame the entire body. Bring the face and shoulders into the medallion. */
        [data-agents-list] .agents-portrait img { height: 100%; width: 100%; object-fit: cover; transform: scale(1.75); transform-origin: 50% 6%; }
        [data-agents-list] .agents-light { flex: none; width: 7px; height: 7px; border-radius: 50%; box-shadow: 0 0 0 1px #0005; }
        [data-agents-list] .agents-row[data-needs] { outline-color: #e7ae4b; }
        [data-agents-list] .agents-row[aria-current], [data-agents-list] .agents-row:focus-visible { outline: 2px solid currentColor; }
        [data-agents-list] .agents-row:hover { filter: brightness(1.2); outline-color: currentColor; }
        [data-agents-list][data-kit-style="glass"] .agents-row { font-size: 12px; font-weight: 500; background: rgba(15,18,24,.46); }
        [data-agents-list][data-kit-style="glass"] .agents-portrait { color: inherit; background: #292b30; box-shadow: 0 0 0 2px #ffffff57; }
        [data-agents-list][data-kit-style="parchment"] .agents-row:hover { filter: brightness(.9); }
        [data-agents-list][data-kit-style="parchment"] .agents-portrait { background: #50351b; box-shadow: 0 0 0 2px #77532d; }
        [data-agents-list] :is([data-owner-log-entry],[data-notice-log-entry]) { border-color: currentColor; border-color: color-mix(in srgb, currentColor 20%, transparent); }
        [data-agents-list] :is([data-owner-log-entry],[data-notice-log-entry]) :is(.break-words,.font-mono) { color: inherit; }
        [data-agents-list][data-kit-style="parchment"] :is([data-owner-log-entry],[data-notice-log-entry]) .font-bold { color: #6b3809 !important; }
      `}</style>
      {/* A newcomer's first minute: their own sessions brought in, and one line saying what to do (FirstRunGreeting). */}
      <FirstRunGreeting />
      {/* the header, like the rail's buttons; it glows amber while an agent needs you */}
      <div className="pointer-events-auto relative shrink-0" style={{ width }}>
      {attention.size > 0 && (
        <span className="oasis-attn-glow pointer-events-none absolute inset-0 rounded-lg" style={{ boxShadow: `0 0 18px 2px ${ATTENTION}, inset 0 0 14px ${ATTENTION}88`, border: `1px solid ${ATTENTION}` }} />
      )}
      {/* The rail's own button, so it wears whichever rail look is picked (Settings > Experiments). */}
      <GameMenuButton
        type="button"
        label="Agents"
        sublabel={attention.size ? (attention.size === 1 ? 'needs you' : `${attention.size} need you`) : `${(worldGroups.find(group => group.here)?.ids.length ?? (worldGroups.length ? 0 : rows.length)) + voices.length} here`}
        sublabelColor={attention.size ? ATTENTION : undefined}
        accent={ACCENT}
        active={!collapsed}
        widthClassName="w-full"
        onClick={() => setCollapsed(!collapsed)}
        aria-expanded={!collapsed}
        title={`${summary}${unreadNotices ? ` · ${unreadNotices} new notice${unreadNotices === 1 ? '' : 's'}` : ''}. ${collapsed ? 'Show the agents' : 'Hide the list'}.`}
      />
      {/* What happened since he last looked (the notices that used to sit under a bell bottom right; Anorak, 2 Dec). */}
      {unreadNotices > 0 && (
        <span className="pointer-events-none absolute -right-1.5 -top-1.5 min-w-[20px] rounded-full border border-black/40 bg-rose-500 px-1.5 text-center text-[12px] font-bold leading-[20px] text-white shadow" data-agents-notice-count>
          {unreadNotices > 99 ? '99+' : unreadNotices}
        </span>
      )}
      </div>

      {!collapsed && (
        <KitPanel
          data-agents-list data-compact="1" title="Agents" onClose={() => setCollapsed(true)}
          className="oasis-unroll pointer-events-auto min-h-0 flex-1"
          style={{ width: listWidth, maxHeight: listMaxHeight, marginTop: lift ? -lift : undefined, flex: phone ? undefined : '0 0 auto' }}
        >
          <div ref={contentRef} className="flow-root">
          <KitButton type="button" aria-pressed={outsideOpen} onClick={() => setOutsideOpen(open => !open)}>
            {outsideOpen ? 'Back to agents' : 'Held messages'}
          </KitButton>
          {outsideOpen ? <HeldOutsideInbox /> : <>
          {/* Sticky live-filter Search bar when the village has agents so 60+ lists never require scrolling. */}
          {totalAgentCount > 0 && (
            <div
              data-agents-search
              className="sticky top-0 z-10 -mx-1 mb-2 px-1 pb-2 pt-0.5"
              style={{ background: stickySearchBg, borderBottom: '1px solid color-mix(in srgb, currentColor 14%, transparent)' }}
            >
              <AgentSearchBar
                value={searchQuery}
                onChange={setSearchQuery}
                ariaLabel="Filter agents by name, role, model, or status"
                placeholder="Search name, role, model, status…"
                countLabel={searching ? `Showing ${visibleCount} of ${totalAgentCount}` : undefined}
                stopEscapeWhenEmpty
                onSubmit={() => {
                  if (visibleCount !== 1) return
                  if (visibleRows.length === 1) {
                    if (focusVillageAgent(visibleRows[0].id)) setCollapsed(true)
                  } else if (visibleVoices.length === 1) {
                    if (focusVillageVoiceWindow(visibleVoices[0].id)) setCollapsed(true)
                  }
                }}
              />
            </div>
          )}
          {/* An empty village: one invitation, the guide (GuideInvite.tsx). */}
          {villageEmpty && <GuideInvite />}
          {rows.length === 0 && !voices.length && !villageEmpty && (
            // A newcomer's first sentence: what to do, and the button to do it (the plaza's own sign is often behind them).
            <div className="px-2 py-2 text-[11px] leading-snug">
              <div>No agents yet. Bring in one of your Claude Code sessions, or summon a new agent (Claude Code or Codex).</div>
              <KitButton variant="primary" className="mt-2 w-full"
                onClick={() => openVillagePicker(true)}
              >
                Summon an agent
              </KitButton>
            </div>
          )}
          {searching && visibleCount === 0 && (
            <div className="flex flex-col items-start gap-2 px-2 py-3 text-[12px]" data-agents-search-empty>
              <div className="opacity-80">No agents match &ldquo;{searchQuery.trim()}&rdquo;.</div>
              <KitChip type="button" onClick={() => setSearchQuery('')}>Clear search</KitChip>
            </div>
          )}
          {visibleRows.map(row => {
            const focused = row.id === focusedId
            const needs = attention.has(row.id)
            return (
              <div key={row.id} className="mb-1.5 last:mb-0">
                {groupHeading.has(row.id) && (
                  <div data-agents-world={groupHeading.get(row.id)} className="kit-label mt-2 px-1">{groupHeading.get(row.id)}</div>
                )}
                <AgentMenuRow
                  id={row.id} name={row.name} color={row.color} label={row.label} model={row.model}
                  missions={row.missions} focused={focused} needs={needs} wake={row.wake}
                  detail={[row.repo, row.observed ? 'watched (runs elsewhere)' : ''].filter(Boolean).join(' · ')}
                  onPick={() => { if (focusVillageAgent(row.id)) setCollapsed(true) }}
                />
                {row.helpers.length > 0 && (
                  <div className="ml-2 mt-0.5 border-l pl-1" style={{ borderColor: `${VILLAGE_HELPERS_COLOR}55` }}>
                    {row.helpers.map(helper => (
                      <HelperLine key={helper.key} agentId={row.id} helper={helper} now={now} focused={focusedHelper === `${row.id}\u0001${helper.key}`} onPicked={() => setCollapsed(true)} />
                    ))}
                  </div>
                )}
              </div>
            )
          })}
          <VoiceMenuRows voices={visibleVoices} onPicked={() => setCollapsed(true)} />
          {!searching && (rows.length > 0 || (voices.length > 0 && !villageEmpty)) && <SummonMoreLine />}
          {!searching && (
            <>
              {/* His log (mission agents-log, 5 Dec): what concerns him, from every agent, newest first: needs you / done / broke. */}
              <div className="mt-2 border-t border-[color-mix(in_srgb,currentColor_20%,transparent)] px-1.5 pt-2" data-agents-owner-log>
                <div className="kit-label">For you</div>
                <div className="max-h-[320px] overflow-y-auto [scrollbar-width:thin]"><OwnerLogList onOpened={() => setCollapsed(true)} /></div>
              </div>
              {/* Notices: what happened (a microphone fell back, an agent failed, a build is ready), newest first. */}
              <div className="mt-2 border-t border-[color-mix(in_srgb,currentColor_20%,transparent)] px-1.5 pt-2" data-agents-notices>
                <div className="kit-label">Notices</div>
                <div className="max-h-[240px] overflow-y-auto [scrollbar-width:thin]"><NoticeLogList /></div>
              </div>
            </>
          )}
          </>}
          </div>
        </KitPanel>
      )}
    </div>
  )
}
