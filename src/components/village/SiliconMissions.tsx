'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { renderMarkdown } from '../../lib/anorak-renderers'
import { missionLastWorkedLabel, missionStatusFor, missionStatusText, primaryMissionAgent, siliconListItem } from '../../lib/village/mission-list'
import { headOf, missionStatus } from '../../lib/village/mission-status'
import type { Mission } from '../../lib/village/village-missions'
import { useOasisStore } from '../../store/oasisStore'
import { MindcraftRoll } from './mindcraft-look'
import { focusVillageAgent } from './village-actions'
import { MissionList } from './MissionList'
import { MissionSplitPane } from './MissionSplitPane'
import { MissionTimerBar } from './MissionTimerBar'
import { ValorSlider } from './ValorSlider'
import { HowItCounts } from './WorkRows'
import { MissionThread, withoutMissionThread } from './MissionThread'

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

export function SiliconMissions({ todayByAgent, todayByAgentHelp }: { todayByAgent?: ReactNode; todayByAgentHelp?: string }) {
  const [missions, setMissions] = useState<Mission[] | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [view, setView] = useState<'priority' | 'agent'>('priority')
  const [showDone, setShowDone] = useState(false)
  const [error, setError] = useState('')
  const loadVersion = useRef(0)
  const roster = useOasisStore(s => s.agentEngine.order.map(id => s.agentEngine.agents[id]?.name || '').filter(Boolean).join('\n'))
  const names = useMemo(() => roster.split('\n').filter(Boolean), [roster])
  const load = useCallback(async () => {
    const version = ++loadVersion.current
    try {
      const response = await fetch('/api/village/missions', { cache: 'no-store' })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`)
      if (version !== loadVersion.current) return
      setMissions(data.missions || [])
      setError('')
    } catch (problem) { if (version === loadVersion.current) setError(problem instanceof Error ? problem.message : String(problem)) }
  }, [])
  useEffect(() => { void load(); const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load() }, 30_000); return () => { loadVersion.current++; window.clearInterval(timer) } }, [load])
  const items = useMemo(() => (missions || []).filter(m => (showDone || missionStatus(headOf(m.markdown)).kind !== 'done') && m.relation?.kind !== 'duplicate of' && m.relation?.kind !== 'merged into').map(m => { return { ...siliconListItem(m), who: primaryMissionAgent(m.who, names), status: missionStatusFor(m, names) } }).sort((a, b) => (view === 'agent' ? (a.who || 'Unassigned').localeCompare(b.who || 'Unassigned') : 0) || (b.priority ?? -1) - (a.priority ?? -1) || a.title.localeCompare(b.title)), [missions, view, showDone, names])
  const current = missions?.find(m => m.file === selected) || null
  const openAgent = (name: string) => {
    const state = useOasisStore.getState().agentEngine
    const agent = state.order.map(id => state.agents[id]).find(a => a && a.name.toLowerCase() === name.toLowerCase())
    if (agent) focusVillageAgent(agent.id)
  }
  if (!missions) return <div className="p-4 text-white/65">{error || 'Reading agent missions…'}</div>
  const list = <div className="flex h-full min-h-0 min-w-0 flex-col gap-2">
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 text-[14px]">
      <button type="button" className="mc-field px-2 py-1" onClick={() => setSelected(null)}>All missions · {items.length}</button>
      <label className="mc-field px-2 py-1">View <select aria-label="Agent mission view" value={view} onChange={event => setView(event.target.value as typeof view)}><option value="priority">by priority</option><option value="agent">by agent</option></select></label>
      <label className="flex items-center gap-1"><input type="checkbox" checked={showDone} onChange={e => setShowDone(e.target.checked)} /> Include done</label>
    </div>
    <p className="shrink-0 text-[12px] leading-tight text-white/60">Doing = the file says doing. Next = queued with an agent. Open = queued, nobody yet. Waiting = blocked, with its reason. The state line in the file decides, not how recently someone worked.</p>
    <MissionList items={items} lane="silicon" selected={selected} onOpen={setSelected} byAgent={view === 'agent'} onAgent={openAgent} />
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
  return <div data-mindcraft="silicon-detail" className="flex h-full min-h-0 min-w-0 flex-col gap-2">
    <MissionTimerBar mission={mission} valor={valor} className="mc-timer" />
    <div data-mindcraft="mission-detail-scroll" className="mc-card min-h-[72px] flex-1 space-y-2 overflow-y-auto overscroll-contain px-3 py-2">
    <button type="button" className="mc-field self-start px-2 py-1 text-[13px]" onClick={onBack}>← All missions</button>
    <h2 className="break-words text-[22px] font-bold leading-tight">{mission.title}</h2>
    <div className="shrink-0 text-[14px] text-white/75">Urgency {mission.urgency ?? '—'} · Impact {mission.impact ?? '—'} · Ease {mission.ease ?? '—'}</div>
    <ValorSlider mission={mission} onChange={setValor} className="mc-valor" />
    <div data-mindcraft="silicon-activity" className="shrink-0 text-[13px] text-white/60">{mission.who || 'Unassigned'} · {missionStatusText(status)}{lastWorked ? ` · last worked ${lastWorked}` : ''}</div>
    {mission.pictureUrl && <img src={mission.pictureUrl} alt="" className="h-24 w-full shrink-0 object-cover" />}
    <div className="text-[17px] leading-relaxed">{renderMarkdown(body)}</div>
    </div>
    <MissionThread key={`silicon:${mission.file}`} lane="silicon" mission={mission} valor={valor} onSent={onSent} />
  </div>
}
