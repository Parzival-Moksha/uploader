'use client'

// ░▒▓ MINDCRAFT — the list of days: what was worked on, how long, how much XP ▓▒░
// Self-contained: <MindcraftView /> fills whatever holds it (a menu tile's page, a window) and needs
// nothing but /api/village/work. <MindcraftWindow /> is the same view as a window over the world; it
// opens on the `oasis:open-mindcraft` window event (openMindcraft()).
//
// Tabs: Mine (the owner's days), The Oasis (all agents together), and one per agent. A day is one
// row; click it and it opens into its units of work: one per mission, one for time with agents, one
// for just being in the Oasis. Never a row per turn.

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useOnlineUI } from '../online/online-ui'
import { MissionScopes } from '../online/OnlineMissions'
import { useIsHostedOasis } from '@/lib/oasis-mode-client'
import { useMindcraftLook } from './mindcraft-look'
import { CarbonMissions } from './CarbonMissions'
import { useLiveWork } from './useLiveWork'
import { useShippedToday } from './shipped-today'
import { HowItCounts, siliconRows, useSecond, WorkRowList } from './WorkRows'
import { SiliconMissions } from './SiliconMissions'
import { useOasisStore as useStoreForWork } from '../../store/oasisStore'
import { useKitStyle } from '@/components/ui-kit'
import { layerZ, raiseLayer, useLayer } from '@/lib/ui-kit/layers'
import { setWorkInMindcraft } from './work-vow-client'
import { MindcraftVoiceCards } from './VillageVoiceWidget'
import { MindcraftWindowScope } from './mindcraft-window-scope'
import { CompanyMindcraft } from './CompanyMindcraft'
import { showNotice } from '../forge/GlobalNotice'
import { changeFailedLine, sendChange } from '../../lib/change-words'
import { formatClock, type MindcraftBook, type WorkSnapshot } from '../../lib/village/work-vow'
import { workingWords } from '../../lib/village/message-read'

export const MINDCRAFT_TABS = [
  { id: 'carbon' as const, label: 'Carbon' },
  { id: 'silicon' as const, label: 'Silicon' },
  // The team's day across Oases (IMPLOA, 18 Dec): each person's time, every agent with its owner, the leaderboard.
  { id: 'company' as const, label: 'Company' },
]

export const MINDCRAFT_EVENT = 'oasis:open-mindcraft'

/** Open the Mindcraft window from anywhere (a menu tile, a key, the work counter). */
export function openMindcraft(file?: string, lane: 'carbon' | 'silicon' = 'carbon'): void {
  window.dispatchEvent(new CustomEvent(MINDCRAFT_EVENT, { detail: file ? { [lane]: file } : {} }))
}

/**
 * Under the chosen tab, one big box (the owner, 2026-11-25: "three X bigger"): Carbon, today's time and its XP; Silicon,
 * the agents' time and XP today, how many are working right now, and on what, by name. Every figure runs.
 */
function TodayBox({ tab, snapshot, mine, theirs, working }: { tab: 'carbon' | 'silicon'; snapshot: WorkSnapshot; mine: number; theirs: number; working: Array<{ id: string; name: string }> }) {
  // What each working agent is on: its task in hand (the todo it is doing), else why it works, else its mission.
  const doing = useStoreForWork(s => working.map(w => {
    const a = s.agentEngine.agents[w.id]
    // Between turns, a helper still at work (a background upload): what that helper does.
    const helper = a && a.status !== 'working' ? a.subagents?.find(h => h.status === 'running') : undefined
    if (helper) return `${w.name}\u0001${`helper: ${helper.description || 'working'}`.slice(0, 90)}`
    const todo = a?.todos?.find(t => t.status === 'in_progress')
    return `${w.name}\u0001${(todo?.activeForm || todo?.content || (a ? workingWords(a) : '')).slice(0, 90)}`
  }).join('\u0002'))
  const list = doing ? doing.split('\u0002').map(item => { const [name, what] = item.split('\u0001'); return { name, what } }) : []
  const carbon = tab === 'carbon'
  const seconds = carbon ? mine : theirs
  const xp = carbon
    ? snapshot.today.xp + Math.max(0, mine - snapshot.today.seconds) / 60
    : (snapshot.summary?.agentHours.xp || 0) + Math.max(0, theirs - (snapshot.agentHours?.today || 0)) / 60
  const color = carbon ? '#f1dca8' : '#d8b4fe'
  return (
    <div data-mindcraft="today-box" className="flex min-w-0 flex-col items-start gap-0.5 pl-1">
      <div className="mc-head-time flex min-w-0 flex-col items-start gap-0.5">
        <div className="mc-head-label text-[11px] uppercase tracking-[0.18em] text-white/50">{carbon ? 'your time today' : "your agents' time today"}</div>
        <div className="flex flex-wrap items-baseline gap-x-3">
          <span className="mc-clock text-[34px] font-bold leading-none tabular-nums" style={{ color }}>{formatClock(seconds)}</span>
          <span className="text-[17px] font-bold tabular-nums text-white/75">{Math.round(xp * 10) / 10} XP</span>
        </div>
      </div>
      {!carbon && (
        <div className="mc-head-working max-w-full text-[13px] leading-snug text-white/85">
          {list.length === 0 ? 'No agent is working right now.' : (
            <>
              <b style={{ color }}>{list.length} working now: </b>
              {list.map((item, i) => <span key={item.name} title={item.what || undefined}>{i ? ', ' : ''}<b>{item.name}</b>{item.what ? <span className="text-white/55"> ({item.what.slice(0, 40)}{item.what.length > 40 ? '…' : ''})</span> : null}</span>)}
            </>
          )}
        </div>
      )}
    </div>
  )
}

function SiliconToday({ snapshot }: { snapshot: WorkSnapshot }) {
  const live = useLiveWork()
  const now = useSecond()
  const shipped = useShippedToday()
  const agents = (snapshot.summary?.agentHours.agents || []).map(a => ({ key: a.key, name: a.name, seconds: a.totalSeconds, xp: a.xp, ...(a.mission ? { mission: a.mission } : {}) }))
  return <WorkRowList rows={siliconRows(agents, live.working, now, shipped, live.sleeps)} tone="silicon" empty="No agent has worked yet today." />
}

type MindcraftTarget = { carbonFile?: string | null; siliconFile?: string | null }

export function MindcraftView({ carbonFile, siliconFile, voiceCards }: MindcraftTarget & { voiceCards?: ReactNode } = {}) {
  useMindcraftLook() // the look (textures, typefaces) lives in mindcraft-look.tsx; this file carries its class names
  const ui = useOnlineUI()
  const hosted = useIsHostedOasis()
  // Time in Mindcraft is work at valor 1 (the owner, 2026-11-20), wherever this view is shown.
  useEffect(() => {
    setWorkInMindcraft(true)
    return () => setWorkInMindcraft(false)
  }, [])
  const local = <><LocalMindcraft carbonFile={carbonFile} siliconFile={siliconFile} />{voiceCards}</>
  if (!ui || hosted) return local
  return <MissionScopes ui={ui}>{local}</MissionScopes>
}

function LocalMindcraft({ carbonFile, siliconFile }: MindcraftTarget) {
  const [book, setBook] = useState<MindcraftBook | null>(null)
  const [snapshot, setSnapshot] = useState<WorkSnapshot | null>(null)
  // Carbon: what the Oasis needs from him. Silicon: what the agents did. (Today & Past live in Stats -> Daily.)
  const [tab, setTab] = useState<'carbon' | 'silicon' | 'company'>(siliconFile ? 'silicon' : 'carbon')
  const live = useLiveWork()
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const [b, s] = await Promise.all([
        fetch('/api/village/work?mindcraft=1', { cache: 'no-store' }),
        fetch('/api/village/work', { cache: 'no-store' }),
      ])
      if (!b.ok || !s.ok) throw new Error(`the work book answered ${b.ok ? s.status : b.status}`)
      setBook(await b.json() as MindcraftBook)
      setSnapshot(await s.json() as WorkSnapshot)
      setError('')
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem))
    }
  }, [])
  // The lists move slowly: on open, then every 30 s while it is looked at.
  useEffect(() => {
    void load()
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load() }, 30_000)
    return () => window.clearInterval(timer)
  }, [load])

  const post = async (body: unknown) => {
    await sendChange('/api/village/work', body).catch(error => showNotice(changeFailedLine('The valor with nothing in focus', error)))
    void load()
  }

  if (error && !book) return <div className="p-6 text-rose-200">Mindcraft can&rsquo;t read the work book: {error}</div>
  if (!book || !snapshot) return <div className="p-6 text-white/50">Opening the book…</div>

  // Every running figure ticks: his time and the agents' (turns running now included).
  const mine = Math.max(snapshot.today.seconds, live.mine)
  const theirs = Math.max(snapshot.agentHours?.today || 0, live.agents)
  const tabs = MINDCRAFT_TABS
  const vow = snapshot.commitments[0]
  return (
    <div className="mc-scope flex h-full min-h-0 flex-col gap-3">
      {/* The title in the middle, the valor selector at the right, never over each other (three columns). */}
      {/* One short header (the owner, 2026-11-26: "the whole header less than 50% as tall"): today's time top left,
          Mindcraft and its tabs in the middle, the valor selector top right beside the X. With Stats open beside it the
          window is half as wide: the tabs then take a row of their own (mc-head in mindcraft-look.tsx). */}
      <div className="mc-head shrink-0">
      <div className="mc-head-grid grid grid-cols-[1fr_auto_1fr] items-start gap-3 pr-12 pt-3">
        <TodayBox tab={tab === 'silicon' ? 'silicon' : 'carbon'} snapshot={snapshot} mine={mine} theirs={theirs} working={live.working} />
        <div className="mc-head-middle flex flex-col items-center gap-1.5">
          <div className="mc-title text-center text-[38px] leading-none tracking-[0.08em]">Mindcraft</div>
          {vow && <div className="mc-note mc-head-vow text-center" style={{ fontSize: 17 }}>{vow.label}.</div>}
          <div className="mc-head-tabs flex flex-wrap justify-center gap-2.5">
            {tabs.map(item => (
              <button key={item.id} type="button" onClick={() => setTab(item.id)} className="mc-tab" style={{ minWidth: 170 }} data-on={tab === item.id ? '1' : '0'}>
                <div>{item.label}</div>
              </button>
            ))}
          </div>
        </div>
        <label className="mc-field mc-head-valor flex items-center gap-2 justify-self-end px-2.5 py-1.5 text-[13px]" title="What a minute is worth when no agent and no mission is open">
          Valor with nothing in focus
          <select
            value={String(snapshot.settings.freeValor)}
            onChange={event => { void post({ settings: { freeValor: Number(event.target.value) } }) }}
            onKeyDown={event => event.stopPropagation()}
            className="rounded border border-white/15 bg-black/50 px-1 py-0.5 text-white"
          >
            {[...new Set([0, 0.3, 0.5, 0.7, 0.8, 1, snapshot.settings.freeValor])].sort((a, b) => a - b).map(value => <option key={value} value={String(value)}>×{value}</option>)}
          </select>
        </label>
      </div>
      </div>
      {/* Each mission list and detail owns its scroll; the outer board keeps the available height. */}
      {/* Full window width (M9, 6 Dec: not the middle 70%). */}
      <div className="min-h-0 w-full flex-1 overflow-hidden">
      <div className="flex h-full min-h-0 w-full flex-col">
        {tab === 'carbon' && (
          // The list on the left, the open mission on the right, nothing else (the owner, 8 Dec: "click on the left side,
          // the mission list; the right side, that mission's details"). Today & Past live in Stats -> Daily.
          <div className="flex h-full min-h-0 flex-1 flex-col" data-mindcraft="carbon-board">
            <CarbonMissions key={carbonFile || ''} initialFile={carbonFile || null} />
          </div>
        )}
        {tab === 'company' && <CompanyMindcraft />}
        {tab === 'silicon' && (
          <SiliconMissions initialFile={siliconFile || null}
            todayByAgent={<SiliconToday snapshot={snapshot} />}
            todayByAgentHelp={`An agent-hour is time inside an agent's turns (minus time it only waited on its helpers) plus its helpers' time; time between turns doesn't count, helpers working at once each count. 24 h of agent work in a day: alive · 72 h: superalive · 168 h: uploaded. Yesterday ${formatClock(snapshot.agentHours?.yesterday || 0)}.`}
          />
        )}
      </div>
      </div>
      <div className="shrink-0 pt-1.5 text-right">
        <HowItCounts text={`Hours are what counts here. Behind them, in your Profile level, your time on missions multiplies by each mission's multiplier (10× priority, at least 1×), with an agent or in Mindcraft counts at 1×, and in the world with nothing in focus at ${snapshot.settings.freeValor}×; agents earn 1 XP a minute. A day runs from ${snapshot.settings.dayStartsAt} to ${snapshot.settings.dayStartsAt}.`} />
      </div>
    </div>
  )
}

// Its layer (Hipster's one order, src/lib/ui-kit/layers.ts): the panel layer, with the agent panels, so whichever
// opened last is on top (the owner, 2026-11-22: Mindcraft opened over an agent panel is above it; an agent opened from
// Mindcraft is above Mindcraft). Above the HUD, so over the rail's World and Spells buttons (the owner, 2026-11-23);
// below the spell book, Settings, the main menu and dialogs. Esc closes it when it is the topmost.
// Nearly full screen (the owner: "honestly, that could be full screen somehow"), between the always-on buttons.
// The same margin on all four sides (the owner, 2026-11-23: "horizontally 95 percent, vertically only about 90").
const WINDOW_GAP = 28

/**
 * Where the window may stand: between the always-on overlays that sit above it (the game rail on the
 * left, the key hints on the right), so it opens beside them, never under them (the owner, 2026-11-20).
 * Measured from the page, so a restyled rail or a phone layout needs no change here.
 */
export function clearBand(viewportWidth: number, obstacles: Array<{ left: number; right: number }>): { left: number; right: number } {
  let left = 0
  let right = viewportWidth
  for (const box of obstacles) {
    const middle = (box.left + box.right) / 2
    if (middle < viewportWidth / 2) left = Math.max(left, box.right)
    else right = Math.min(right, box.left)
  }
  // Too narrow beside them (a phone): use the whole width; the window then covers the rail, as before.
  if (right - left < 360) return { left: 0, right: viewportWidth }
  return { left, right }
}

/** Fixed, narrow overlays at an edge that stand above `minZ` (the game rail, the key hints). */
export function overlayObstacles(minZ = layerZ('panel'), ignore = '[data-ui-panel="mindcraft"]'): Array<{ left: number; right: number }> {
  const out: Array<{ left: number; right: number }> = []
  const vw = window.innerWidth
  const vh = window.innerHeight
  for (const el of Array.from(document.body.querySelectorAll<HTMLElement>('body *'))) {
    const style = getComputedStyle(el)
    if (style.position !== 'fixed' || style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) continue
    const z = Number.parseInt(style.zIndex, 10)
    if (!Number.isFinite(z) || z <= minZ) continue
    if (el.closest(ignore)) continue
    const box = el.getBoundingClientRect()
    // Edge overlays only: narrow, inside the window's height band, not full-screen layers or bars, and standing at the
    // left or right edge (a loading box or a hint in the middle once squeezed Mindcraft to half the screen, 2026-11-25).
    if (box.width <= 0 || box.height <= 0 || box.width > vw * 0.4 || box.bottom < vh * 0.05 || box.top > vh * 0.95) continue
    if (box.left > vw * 0.2 && box.right < vw * 0.8) continue
    out.push({ left: box.left, right: box.right })
  }
  return out
}

/** The view as a window over the world. Esc or a click outside closes it. */
export function MindcraftWindow() {
  const kitStyle = useKitStyle()
  const [open, setOpen] = useState(false)
  // The mission to open on; `n` remounts the view, so asking again for the same one goes back to it.
  const [target, setTarget] = useState<{ carbon: string | null; silicon: string | null; n: number }>({ carbon: null, silicon: null, n: 0 })
  // On the panel layer: the later opened (or clicked) of Mindcraft and an agent panel is on top; Esc closes the topmost.
  const z = useLayer('mindcraft', 'panel', open, () => setOpen(false))
  const zRef = useRef(z)
  zRef.current = z
  useEffect(() => {
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ carbon?: string; silicon?: string }>).detail
      const carbon = typeof detail?.carbon === 'string' ? detail.carbon : null
      const silicon = typeof detail?.silicon === 'string' ? detail.silicon : null
      setTarget(last => ({ carbon, silicon, n: carbon || silicon ? last.n + 1 : 0 }))
      raiseLayer('mindcraft', 'panel')
      setOpen(true)
    }
    window.addEventListener(MINDCRAFT_EVENT, onOpen)
    return () => window.removeEventListener(MINDCRAFT_EVENT, onOpen)
  }, [])
  // Beside the always-on buttons, not under them: measured on open and on every resize.
  const [band, setBand] = useState<{ left: number; right: number } | null>(null)
  useLayoutEffect(() => {
    if (!open) return
    // Only what stands above Mindcraft is in its way (the HUD and its rail are below it).
    const measure = () => setBand(clearBand(window.innerWidth, overlayObstacles(zRef.current)))
    measure()
    const late = window.setTimeout(measure, 300) // overlays that settle after the first paint
    window.addEventListener('resize', measure)
    return () => {
      window.clearTimeout(late)
      window.removeEventListener('resize', measure)
    }
  }, [open, z])
  if (!open) return null
  const vw = typeof window === 'undefined' ? 1280 : window.innerWidth
  const area = band || { left: 0, right: vw }
  const width = Math.max(0, area.right - area.left - WINDOW_GAP * 2)
  const left = area.left + (area.right - area.left - width) / 2
  // Top and bottom as far from the edge as left and right (a wide screen caps the width, not the height).
  const margin = Math.min(WINDOW_GAP * 2, Math.max(WINDOW_GAP, left - area.left))
  return (
    <>
      <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm" style={{ zIndex: z - 1 }} onClick={() => setOpen(false)} />
      <div
        data-ui-panel="mindcraft"
        // A kit panel (Hipster's UI kit), so the one menu-style switch reaches Mindcraft too.
        data-kit-style={kitStyle}
        className="kit-panel fixed flex flex-col px-2 pb-1 pt-0"
        style={{ left, width, top: margin, bottom: margin, zIndex: z }}
        onPointerDown={() => raiseLayer('mindcraft', 'panel')}
      >
        <button type="button" onClick={() => setOpen(false)} title="Close (Esc)" className="mc-scope absolute right-1 top-1 z-10"><span className="mc-close flex items-center justify-center">✕</span></button>
        <MindcraftWindowScope.Provider value={true}>
          <MindcraftView key={target.n} carbonFile={target.carbon} siliconFile={target.silicon} voiceCards={<MindcraftVoiceCards />} />
        </MindcraftWindowScope.Provider>
      </div>
    </>
  )
}
