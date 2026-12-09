'use client'

// ░▒▓ SILICON TO-DOS — Mindcraft's Silicon tab: each agent's own missions (the owner, 7 Dec 2026) ▓▒░
// One block per agent: what it works on now (the engine's word: a message carried it, the asker passed it on, or the
// agent said so) and the open missions whose `who` names it, highest priority first. Agents with nothing fold into
// one line; missions that name nobody in the village close the card. Read on open and every 30 s while visible.
// The logic is src/lib/village/silicon-todos.ts; the look is Hipster's (classes from mindcraft-look.tsx).

import { useEffect, useMemo, useState } from 'react'
import { useOasisStore } from '../../store/oasisStore'
import { nowHow, siliconTodos, type AgentNow, type MissionVerdict, type TodoMission } from '../../lib/village/silicon-todos'
import { focusVillageAgent } from './village-actions'

const SEP = '\u0001'

function MissionLine({ m }: { m: TodoMission }) {
  return (
    <div className="flex items-start gap-3 text-white/85">
      <span className="w-[54px] shrink-0 pt-[2px] text-[11px] font-bold uppercase tracking-[0.08em]" style={{ color: m.column === 'doing' ? '#34d399' : 'rgba(255,255,255,0.45)' }}>{m.column === 'doing' ? 'doing' : 'open'}</span>
      <span className="min-w-0 flex-1 break-words">{m.title}{m.waits && <span className="ml-1.5 rounded border border-amber-300/50 px-1 text-[11px] text-amber-200" data-mindcraft="silicon-todo-waits">{m.waits}</span>}</span>
      <span className="w-[42px] shrink-0 text-right tabular-nums text-white/55" title="priority: ease × impact × urgency ÷ 125">{m.priority === null ? '—' : m.priority.toFixed(2)}</span>
    </div>
  )
}

export function SiliconTodos() {
  // A string, not an array: the store hands back the same value while nothing changed (no render loop).
  const roster = useOasisStore(s => s.agentEngine.order.map(id => s.agentEngine.agents[id]).filter(Boolean).map(a => `${a.id}${SEP}${a.name || ''}`).join('\n'))
  const agents = useMemo(() => (roster ? roster.split('\n').map(row => { const [id, name] = row.split(SEP); return { id, name } }) : []), [roster])
  const [missions, setMissions] = useState<TodoMission[] | null>(null)
  const [current, setCurrent] = useState<Record<string, AgentNow>>({})
  const [status, setStatus] = useState<Record<string, MissionVerdict>>({})
  useEffect(() => {
    let gone = false
    const load = () => {
      fetch('/api/village/missions', { cache: 'no-store' })
        .then(response => (response.ok ? response.json() : null))
        .then((data: { missions?: TodoMission[] } | null) => { if (!gone) setMissions(data?.missions || []) })
        .catch(() => { if (!gone) setMissions([]) })
      fetch('/api/village/agent-missions', { cache: 'no-store' })
        .then(response => (response.ok ? response.json() : null))
        .then((data: { current?: Record<string, AgentNow>; status?: Record<string, MissionVerdict> } | null) => {
          if (gone || !data) return
          if (data.current) setCurrent(data.current)
          if (data.status) setStatus(data.status)
        })
        .catch(() => {})
    }
    load()
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') load() }, 30_000)
    return () => { gone = true; window.clearInterval(timer) }
  }, [])
  const todos = useMemo(() => siliconTodos(missions || [], agents, current, status), [missions, agents, current, status])
  if (missions === null) return null
  const busy = todos.agents.filter(a => a.now || a.missions.length)
  const idle = todos.agents.filter(a => !a.now && !a.missions.length)
  return (
    <div className="mc-card flex flex-col gap-2 px-3 py-2" data-mindcraft="silicon-todos">
      <div className="mc-strong text-[17px]">Each agent&rsquo;s missions</div>
      <div className="text-[12.5px] text-white/55">Now: the mission its work counts on (a message carried it, the agent who asked passed it on, or it said so). Below: the open missions whose who names it, highest priority first; one that waits says on what. An idle agent is woken on its first ready one. Read every 30 s.</div>
      {busy.map(agent => (
        <div key={agent.id} className="flex flex-col gap-0.5 border-t border-white/10 pt-1.5" data-mindcraft="silicon-todo-agent">
          <div className="flex items-baseline gap-2">
            <button type="button" onClick={() => focusVillageAgent(agent.id)} className="mc-strong text-[15px] hover:underline" title={`Open ${agent.name}`}>{agent.name}</button>
            <span className="text-[12.5px] text-white/50">{agent.missions.length} named</span>
          </div>
          {agent.now && (
            <div className="text-[14px] text-emerald-200/90" data-mindcraft="silicon-todo-now">
              now: {agent.now.title || agent.now.mission} <span className="text-white/45">({nowHow(agent.now.how)})</span>
            </div>
          )}
          {agent.missions.map(m => <MissionLine key={m.file} m={m} />)}
        </div>
      ))}
      {idle.length > 0 && <div className="border-t border-white/10 pt-1.5 text-[13px] text-white/50">No mission named for: {idle.map(a => a.name).join(', ')}.</div>}
      {todos.nobody.length > 0 && (
        <div className="flex flex-col gap-0.5 border-t border-white/10 pt-1.5">
          <div className="text-[13px] text-amber-200/80">Naming nobody in the village ({todos.nobody.length})</div>
          {todos.nobody.map(m => <MissionLine key={m.file} m={m} />)}
        </div>
      )}
    </div>
  )
}
