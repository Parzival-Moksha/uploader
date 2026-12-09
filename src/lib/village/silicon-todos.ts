// ░▒▓ SILICON TO-DOS — each agent's own missions, for Mindcraft's Silicon tab (the owner, 7 Dec 2026) ▓▒░
// "Silicon tab: each agent's assigned missions." Pure. An agent's missions are the open ones whose `who` names it
// (isNamedIn, the same rule as dispatch and XP); the mission it works on now is the engine's word
// (data/agent-missions.local.json: set by a message that carries it, by the chain, or by `me.mjs mission`).
import { isNamedIn } from './mission-dispatch'

export interface TodoMission { file: string; title: string; column: string; who: string; priority: number | null; waits?: string | null }
/** The engine's verdict on a mission (GET /api/village/agent-missions status; mission-status.ts). */
export interface MissionVerdict { kind: string; why?: string; on?: Array<{ stem: string; title: string | null }> }
export interface TodoAgent { id: string; name: string }
/** The engine's current mission of an agent, with the title the server found for its stem (null: no such file). */
export interface AgentNow { mission: string; how: string; at: number; title: string | null }
export interface AgentTodos { id: string; name: string; now: AgentNow | null; missions: TodoMission[] }

const byPriority = (a: TodoMission, b: TodoMission) =>
  Number(Boolean(a.waits)) - Number(Boolean(b.waits)) || (b.priority ?? 0) - (a.priority ?? 0) || Number(b.column === 'doing') - Number(a.column === 'doing') || a.title.localeCompare(b.title)

/**
 * Every agent with its open named missions (ready before waiting, highest priority first, doing before open at a tie) and what it
 * works on now. Agents working on something now come first (latest first), then those with most missions; an agent
 * with neither stays in the list with nothing (the view folds those into one line). `nobody`: open missions that name
 * no agent in the village.
 */
/** What a waiting mission waits for, in words; null when it does not wait. */
export function waitsText(v: MissionVerdict | undefined): string | null {
  if (!v || v.kind !== 'waits') return null
  if (v.on?.length) return `waits for ${v.on.map(o => o.title || o.stem).join(', ')}`
  return v.why ? `waits: ${v.why}` : 'waits'
}

export function siliconTodos(missions: TodoMission[], agents: TodoAgent[], current: Record<string, AgentNow | undefined> = {}, status: Record<string, MissionVerdict | undefined> = {}): { agents: AgentTodos[]; nobody: TodoMission[] } {
  // Done by the engine's rules when it has a verdict ("shipped (af_oasis b6b6528)" is done too); else by the board's column.
  const verdict = (m: TodoMission) => status[m.file.replace(/\.md$/i, '')]
  const open = missions.filter(m => { const v = verdict(m); return v ? v.kind !== 'done' : m.column !== 'done' }).map(m => ({ ...m, waits: waitsText(verdict(m)) }))
  const named = new Set<string>()
  const rows: AgentTodos[] = agents.filter(a => a.name.trim()).map(a => {
    const mine = open.filter(m => isNamedIn(m.who, a.name)).sort(byPriority)
    for (const m of mine) named.add(m.file)
    return { id: a.id, name: a.name, now: current[a.id] || null, missions: mine }
  })
  rows.sort((x, y) => Number(Boolean(y.now)) - Number(Boolean(x.now)) || (y.now?.at ?? 0) - (x.now?.at ?? 0) || y.missions.length - x.missions.length || x.name.localeCompare(y.name))
  return { agents: rows, nobody: open.filter(m => !named.has(m.file)).sort(byPriority) }
}

/** How the engine came to put the agent on its mission, in words. */
export function nowHow(how: string): string {
  return how === 'message' ? 'a message carried it' : how === 'chain' ? 'passed on by the agent who asked' : how === 'said' ? 'it said so' : how
}
