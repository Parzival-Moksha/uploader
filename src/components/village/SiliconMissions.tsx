'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { renderMarkdown } from '../../lib/anorak-renderers'
import { useLedgerPush } from '../../lib/village/ledger-push'
import { missionAsked, missionLastWorkedLabel, missionStatusFor, missionStatusText, primaryMissionAgent, siliconListItem } from '../../lib/village/mission-list'
import {
  formatAssignedAgents,
  formatCompactAgentDuration,
  formatSiliconSpent,
  formatSiliconTokens,
  unknownSiliconAccounting,
} from '../../lib/village/silicon-accounting'
import { headOf, missionStatus } from '../../lib/village/mission-status'
import type { Mission } from '../../lib/village/village-missions'
import { useOasisStore } from '../../store/oasisStore'
import { MindcraftRoll } from './mindcraft-look'
import { focusVillageAgent } from './village-actions'
import { doneKey, missionDoneAt } from '../../lib/village/mission-done'
import { MissionList, type MissionDoneSectionProps } from './MissionList'
import { useDoneMissions } from './useDoneMissions'
import { MissionSplitPane } from './MissionSplitPane'
import { MissionTimerBar } from './MissionTimerBar'
import { ValorSlider } from './ValorSlider'
import { HowItCounts } from './WorkRows'
import { MissionReopened, MissionThread, withoutMissionThread } from './MissionThread'

function TodayByAgentDrawer({ children, help }: { children: ReactNode; help?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div data-mindcraft="today-by-agent" data-open={open ? '1' : '0'} className="mc-card w-full shrink-0 px-3 py-2" style={{ maxWidth: 500 }}>
      <div className="flex items-baseline justify-between gap-2">
        <button type="button" className="mc-strong cursor-pointer text-left text-[15px]" aria-expanded={open} onClick={() => setOpen(v => !v)}>
          {open ? '▾ ' : '▸ '}Today, by agent
        </button>
        {help && <HowItCounts label="agent hours" text={help} />}
      </div>
      <MindcraftRoll open={open}>
        <div className="max-h-56 overflow-y-auto pt-2">{children}</div>
      </MindcraftRoll>
    </div>
  )
}

export function SiliconMissions({ todayByAgent, todayByAgentHelp, initialFile = null }: { todayByAgent?: ReactNode; todayByAgentHelp?: string; initialFile?: string | null }) {
  const [missions, setMissions] = useState<Mission[] | null>(null)
  const [directMission, setDirectMission] = useState<Mission | null>(null)
  const [selected, setSelected] = useState<string | null>(initialFile)
  const [view, setView] = useState<'priority' | 'agent' | 'done-new' | 'done-old'>('priority')
  const [showDone, setShowDone] = useState(false)
  const [error, setError] = useState('')
  const [readFailed, setReadFailed] = useState(false)
  const loadVersion = useRef(0)
  const roster = useOasisStore(s => s.agentEngine.order.map(id => s.agentEngine.agents[id]?.name || '').filter(Boolean).join('\n'))
  const names = useMemo(() => roster.split('\n').filter(Boolean), [roster])
  const finishedView = view === 'done-new' || view === 'done-old'
  const doneOrder: 'newest' | 'oldest' = view === 'done-old' ? 'oldest' : 'newest'
  const done = useDoneMissions<Mission>('/api/village/missions', doneOrder)
  const syncDoneTotal = done.syncTotal
  const refreshLoadedDone = done.refreshLoaded
  const needsAll = showDone && !finishedView

  const load = useCallback(async () => {
    const version = ++loadVersion.current
    try {
      const url = needsAll ? '/api/village/missions' : '/api/village/missions?scope=open'
      const response = await fetch(url, { cache: 'no-store' })
      const data = await response.json() as { missions?: Mission[]; doneCount?: number; error?: string }
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`)
      if (version !== loadVersion.current) return
      const next = data.missions || []
      setMissions(next)
      if (typeof data.doneCount === 'number') syncDoneTotal(data.doneCount)
      else syncDoneTotal(next.filter(m => m.relation?.kind !== 'duplicate of' && m.relation?.kind !== 'merged into' && missionStatus(headOf(m.markdown)).kind === 'done').length)
      setError('')
      setReadFailed(false)
      void refreshLoadedDone()
    } catch (problem) {
      if (version === loadVersion.current) {
        setError(problem instanceof Error ? problem.message : String(problem))
        // Never keep stale accounting precision after a read failure; show unknown instead.
        setReadFailed(true)
      }
    }
  }, [needsAll, syncDoneTotal, refreshLoadedDone])
  useEffect(() => { void load(); const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load() }, 30_000); return () => { loadVersion.current++; window.clearInterval(timer) } }, [load])
  // Refresh Silicon mission accounting through the existing ledger SSE update path.
  useLedgerPush(load, true)

  // Deep-link fallback: if opened directly on an old done mission before scrolling into DONE, fetch that single file.
  useEffect(() => {
    if (!selected || !missions) { setDirectMission(null); return }
    if (missions.some(m => m.file === selected) || done.items.some(m => m.file === selected)) {
      setDirectMission(null)
      return
    }
    let live = true
    void fetch(`/api/village/missions?file=${encodeURIComponent(selected)}`, { cache: 'no-store' })
      .then(r => r.ok ? r.json() as Promise<{ mission?: Mission }> : null)
      .then(data => { if (live && data?.mission) setDirectMission(data.mission) })
      .catch(() => {})
    return () => { live = false }
  }, [selected, missions, done.items])

  // Switching View -> done-new / done-old loads the first 35 finished missions immediately.
  useEffect(() => {
    if ((view === 'done-new' || view === 'done-old') && !done.initialized) void done.loadMore()
  }, [view, done.initialized, done.loadMore])

  const items = useMemo(() => {
    if (finishedView) return []
    const kept = (missions || []).filter(m => m.relation?.kind !== 'duplicate of' && m.relation?.kind !== 'merged into'
      && (showDone || missionStatus(headOf(m.markdown)).kind !== 'done'))
    const rows = kept.map(m => ({
      ...siliconListItem(readFailed ? { ...m, accounting: unknownSiliconAccounting() } : m, names),
      who: primaryMissionAgent(m.who, names),
      status: missionStatusFor(m, names),
      done: doneKey(m.doneAt !== undefined ? m.doneAt : missionDoneAt(m.markdown)),
    }))
    return rows.sort((a, b) => (view === 'agent' ? (a.who || 'Unassigned').localeCompare(b.who || 'Unassigned') : 0) || (b.priority ?? -1) - (a.priority ?? -1) || a.title.localeCompare(b.title))
  }, [missions, view, finishedView, showDone, names, readFailed])

  const doneRows = useMemo(() => done.items.map(m => ({
    ...siliconListItem(readFailed ? { ...m, accounting: unknownSiliconAccounting() } : m, names),
    who: primaryMissionAgent(m.who, names),
    status: missionStatusFor(m, names),
  })), [done.items, names, readFailed])

  const doneSection: MissionDoneSectionProps | null = (!showDone || finishedView)
    ? {
        items: doneRows,
        total: done.total,
        hasMore: done.hasMore,
        loading: done.loading,
        error: done.error,
        initialized: done.initialized,
        onLoadMore: () => { void done.loadMore() },
        headingOnly: finishedView,
        orderLabel: doneOrder === 'oldest' ? 'Oldest finished first' : 'Newest finished first',
      }
    : null

  const current = useMemo(() => {
    const found = missions?.find(m => m.file === selected)
      || done.items.find(m => m.file === selected)
      || (directMission?.file === selected ? directMission : null)
    if (!found) return null
    return readFailed ? { ...found, accounting: unknownSiliconAccounting() } : found
  }, [missions, done.items, directMission, selected, readFailed])
  const openAgent = (name: string) => {
    const state = useOasisStore.getState().agentEngine
    const agent = state.order.map(id => state.agents[id]).find(a => a && a.name.toLowerCase() === name.toLowerCase())
    if (agent) focusVillageAgent(agent.id)
  }
  if (!missions) return <div className="p-4 text-white/65">{error || 'Reading agent missions…'}</div>
  const list = <div className="flex h-full min-h-0 min-w-0 flex-col gap-2">
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 text-[14px]">
      <button type="button" className="mc-field px-2 py-1" onClick={() => setSelected(null)}>All missions · {finishedView ? done.total : items.length}</button>
      <label className="mc-field px-2 py-1">View <select aria-label="Agent mission view" value={view} onChange={event => setView(event.target.value as typeof view)}><option value="priority">by priority</option><option value="agent">by agent</option><option value="done-new">done, newest</option><option value="done-old">done, oldest</option></select></label>
      <label className="flex items-center gap-1"><input type="checkbox" checked={showDone} onChange={e => setShowDone(e.target.checked)} /> Include done</label>
    </div>
    <p className="shrink-0 text-[12px] leading-tight text-white/60">Doing = file says doing · Next = queued with an agent · Open = unassigned · Waiting = blocked. Spent = agent ledger work (excludes owner review &amp; machine); Tokens = reported (0 zero, n/a missing, ~ est, * partial, ? unknown).</p>
    <MissionList items={items} lane="silicon" selected={selected} onOpen={setSelected} byAgent={view === 'agent'} onAgent={openAgent} doneSection={doneSection} />
    {todayByAgent && <TodayByAgentDrawer help={todayByAgentHelp}>{todayByAgent}</TodayByAgentDrawer>}
    {error && <span role="alert" className="text-[13px] text-rose-200">{error}</span>}
  </div>
  return <div className="flex h-full min-h-0 min-w-0 flex-1 overflow-hidden" data-mindcraft="silicon-missions">
    <MissionSplitPane lane="silicon" list={list} detail={current ? <SiliconMissionDetail key={current.file} mission={current} names={names} onSent={() => void load()} onBack={() => setSelected(null)} /> : null} />
  </div>
}

export function SiliconMissionDetail({ mission, names = [], onBack, onSent }: { mission: Mission; names?: string[]; onBack: () => void; onSent?: () => void }) {
  const [valor, setValor] = useState(1)
  const body = withoutMissionThread(mission.markdown).replace(/^[\s\S]*?^# [^\n]*\n/m, '')
  const now = Date.now()
  const status = missionStatusFor(mission, names)
  const lastWorked = missionLastWorkedLabel(mission.lastWorkAt, now)
  const askedRaw = siliconListItem(mission, names).asked
  const askedLabel = askedRaw ? missionAsked(askedRaw) : ''
  const owners = formatAssignedAgents(mission.who, names)
  const acc = mission.accounting
  const spent = formatSiliconSpent(acc)
  const tokens = formatSiliconTokens(acc)
  const activeAgents = (acc?.agents || []).filter(a => a.agentMs > 0)
  return <div data-mindcraft="silicon-detail" className="flex h-full min-h-0 min-w-0 flex-col gap-2 overflow-y-auto">
    <div className="flex shrink-0 items-start gap-2">
      <MissionTimerBar mission={mission} lane="silicon" valor={valor} className="mc-timer min-w-0 flex-1" />
    </div>
    <div data-mindcraft="mission-detail-scroll" className="mc-card min-h-[72px] flex-1 space-y-2 overflow-y-auto overscroll-contain px-3 py-2">
    <MissionReopened markdown={mission.markdown} />
    <h2 className="break-words text-[22px] font-bold leading-tight">{mission.title}</h2>
    <div className="shrink-0 text-[14px] text-white/75">Urgency {mission.urgency ?? '—'} · Impact {mission.impact ?? '—'} · Ease {mission.ease ?? '—'}</div>
    <ValorSlider mission={mission} onChange={setValor} className="mc-valor" />
    <div data-mindcraft="silicon-activity" className="shrink-0 text-[13px] text-white/60">
      {mission.who || 'Unassigned'} · {missionStatusText(status)}
      {askedLabel ? <span data-mindcraft="silicon-asked">{` · asked ${askedLabel}`}</span> : null}
      {lastWorked ? ` · last worked ${lastWorked}` : ''}
    </div>
    {acc && (
      <div data-mindcraft="silicon-accounting" className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 rounded border border-white/10 bg-black/25 px-2.5 py-1.5 text-[12.5px] tabular-nums text-white/80">
        <span><span className="text-white/45">Assigned</span> <strong className="text-violet-200">{owners}</strong></span>
        <span title={spent.title}><span className="text-white/45">Agent work</span> <strong className={spent.tag === 'unknown' || spent.tag === 'ambiguous' ? 'text-amber-300' : 'text-violet-200'}>{spent.text}</strong></span>
        {acc.machineMs > 0 && (
          <span data-mindcraft="silicon-machine-time" title="Machine job time (kept distinct from agent elapsed work)">
            <span className="text-white/45">Machine</span> <strong className="text-sky-200">{formatCompactAgentDuration(acc.machineMs)}</strong>
          </span>
        )}
        <span title={tokens.title}><span className="text-white/45">Tokens</span> <strong className={tokens.tag === 'partial' || tokens.tag === 'unknown' || tokens.tag === 'ambiguous' ? 'text-amber-200' : 'text-white/90'}>{tokens.text}</strong></span>
        {activeAgents.length > 1 && (
          <span data-mindcraft="silicon-agent-breakdown" className="text-[11.5px] text-white/55">
            ({activeAgents.map(a => `${a.name} ${formatCompactAgentDuration(a.agentMs)}`).join(' · ')})
          </span>
        )}
        {acc.status === 'unknown' && (
          <span className="text-[11.5px] text-amber-200/85">Ledger unavailable</span>
        )}
        {acc.status === 'ambiguous' && (
          <span className="text-[11.5px] text-amber-200/85">Bare filename shared with Carbon — legacy spans excluded</span>
        )}
        {acc.status === 'ok' && Boolean(acc.skippedAmbiguousCount) && (
          <span className="text-[11.5px] text-amber-200/75">({acc.skippedAmbiguousCount} ambiguous bare span(s) excluded)</span>
        )}
      </div>
    )}
    {mission.pictureUrl && <img src={mission.pictureUrl} alt="" className="h-24 w-full shrink-0 object-cover" />}
    <div className="text-[17px] leading-relaxed">{renderMarkdown(body)}</div>
    </div>
    <MissionThread key={`silicon:${mission.file}`} lane="silicon" mission={mission} valor={valor} onSent={onSent} onClose={onBack} />
  </div>
}
