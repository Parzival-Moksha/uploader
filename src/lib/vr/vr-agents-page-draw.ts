// ░▒▓ THE AGENTS PAGE IN VR: the agents here, point and trigger (Hipster, 6 Dec) ▓▒░
// Anorak's list of VR gaps (6 Dec, after the owner's first look in the headset): the rail's Agents said "The list is not
// in VR yet". Now it is the list: every agent in this world, the ones needing him first (the N key's queue, so X in VR
// and this page agree), each with what it is doing now, NEEDS YOU / STUCK / WORKING on the right, the chosen one marked.
// A row's press is `agent:<id>`: the caller chooses it and opens the agent panel (as the right trigger on an agent does).
// Draw only: rows from vrAgentRows (pure, tested), drawing from the shared list page (vr-list-page-draw.ts).

import type { EngineAgentState } from '@/store/slices/agentEngineSlice'
import { attentionRank } from '@/store/slices/agentEngineSlice'
import { workingWords } from '@/lib/village/message-read'
import { loadForgedKit } from '@/lib/ui-kit/forged-canvas'
import { drawVrListPage, vrListScroll, type VrListRow } from '@/lib/vr/vr-list-page-draw'

export type VrAgentsHitId = 'menu-back' | 'exit-vr' | 'agent-panel' | 'agents-up' | 'agents-down' | `agent:${string}`
export interface VrAgentsHit { id: VrAgentsHitId; x: number; y: number; w: number; h: number }

/** What its waiting messages are known by (workingWords). */
type WaitFields = Partial<Pick<EngineAgentState, 'log' | 'pendingUser' | 'runtime'>>
type AgentFields = Pick<EngineAgentState, 'id' | 'name' | 'status' | 'statusReason' | 'unseen' | 'decisions' | 'todos' | 'subagents' | 'parked' | 'offline'> & WaitFields

/** What it is doing, in a line: a helper at work between turns, else its task in hand, else why it works. */
export function vrAgentDoing(agent: Pick<AgentFields, 'status' | 'statusReason' | 'todos' | 'subagents'> & WaitFields): string {
  const helper = agent.status !== 'working' ? agent.subagents?.find(h => h.status === 'running') : undefined
  if (helper) return `helper: ${helper.description || 'working'}`
  const todo = agent.todos?.find(t => t.status === 'in_progress')
  return todo?.activeForm || todo?.content || workingWords(agent) || (agent.status === 'idle' || agent.status === 'waiting' ? 'resting' : '')
}

/**
 * The rows: needing him first (a decision, then stuck, oldest first: the store's attention order is passed in as
 * `attention`), then the rest in the village's order. Pure.
 */
export function vrAgentRows(agents: AgentFields[], options: { selectedId?: string | null; attention?: string[] }): VrListRow[] {
  const queue = options.attention ?? []
  const byId = new Map(agents.map(a => [a.id, a]))
  const first = queue.map(id => byId.get(id)).filter((a): a is AgentFields => Boolean(a))
  const rest = agents.filter(a => !queue.includes(a.id))
  return [...first, ...rest].map(agent => {
    const rank = attentionRank(agent)
    const tag = rank === 0 ? 'NEEDS YOU' : rank === 1 ? 'STUCK' : agent.status === 'working' ? 'WORKING' : agent.id === options.selectedId ? 'CHOSEN' : undefined
    const tagColor = rank === 0 ? '#fbbf24' : rank === 1 ? '#fca5a5' : agent.status === 'working' ? '#86efac' : undefined
    const doing = vrAgentDoing(agent)
    return {
      hit: `agent:${agent.id}`,
      name: agent.name,
      icon: (agent.name.trim()[0] || '?').toUpperCase(),
      ...(doing ? { sub: doing.slice(0, 120) } : {}),
      ...(tag ? { tag } : {}),
      ...(tagColor ? { tagColor } : {}),
      current: agent.id === options.selectedId,
      loud: rank === 0,
    }
  })
}

export interface VrAgentsPageState {
  rows: VrListRow[]
  offset?: number
  notice?: string
  hover?: VrAgentsHitId | null
  pressed?: VrAgentsHitId | null
}

export function vrAgentsScroll(offset: number, total: number, by: 1 | -1): number {
  return vrListScroll(offset, total, by)
}

export function loadVrAgentsPageLook(onReady?: () => void): void {
  loadForgedKit([], onReady)
}

/** Paints the Agents page into ctx (its whole canvas, VR_MENU_SIZE) and returns the press rectangles. Local only. */
export function drawVrAgentsPage(ctx: CanvasRenderingContext2D, state: VrAgentsPageState): { hits: VrAgentsHit[] } {
  const needing = state.rows.filter(r => r.loud).length
  const { hits } = drawVrListPage(ctx, {
    title: 'Agents',
    rows: state.rows,
    offset: state.offset,
    notice: state.notice || (needing ? `${needing} need${needing === 1 ? 's' : ''} you · X goes to the next` : undefined),
    empty: 'No agents in this world.',
    hover: state.hover,
    pressed: state.pressed,
    up: 'agents-up',
    down: 'agents-down',
  })
  return { hits: hits as VrAgentsHit[] }
}
