// What each agent works on now, as the engine keeps it (data/agent-missions.local.json, written by
// packages/oasis-agent-engine/src/mission-credit.js MissionState: { [agentId]: { mission: <stem>, how, at } }).
// Read-only here; the title of each stem is looked up in the owner's questions, then in the agents' missions.
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { missionsDir } from './oasis-settings'
import { questionsDir } from './village/carbon-server'
import type { AgentNow } from './village/silicon-todos'
import { headOf, missionStatus, needsOf, type MissionStatusKind } from './village/mission-status'

const file = () => process.env.OASIS_AGENT_MISSIONS_STATE || path.join(process.cwd(), 'data', 'agent-missions.local.json')
/** The engine's own rule for a mission stem (validStem): no path, no dots in front. */
const STEM = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}$/

async function titleOf(stem: string, dirs: string[]): Promise<string | null> {
  for (const dir of dirs) {
    try {
      const text = await fs.readFile(path.join(dir, `${stem}.md`), 'utf8')
      const line = text.split(/\r?\n/).find(row => row.startsWith('# '))
      return line ? line.slice(2).trim() : stem
    } catch { /* not in this folder */ }
  }
  return null
}

export interface MissionVerdict { kind: MissionStatusKind; why?: string; on?: Array<{ stem: string; title: string | null }> }

/**
 * Every Silicon mission's verdict by the engine's rules (mission-status.ts): done, active, other, or waits (an
 * "after ..." in its state, or needs that are not done yet, with their titles). Keyed by file stem.
 */
export async function readMissionStatuses(): Promise<Record<string, MissionVerdict>> {
  const questions = (() => { try { return questionsDir() } catch { return null } })()
  const board = missionsDir()
  const list = async (dir: string | null) => { if (!dir) return []; try { return (await fs.readdir(dir)).filter(n => n.endsWith('.md') && n.toLowerCase() !== 'readme.md') } catch { return [] } }
  const read = async (dir: string, n: string) => { try { return await fs.readFile(path.join(dir, n), 'utf8') } catch { return null } }
  const done = new Set<string>()
  const known = new Map<string, string | null>()
  const heads = new Map<string, Record<string, string>>()
  for (const [dir, isMission] of [[questions, false], [board, true]] as const) {
    if (!dir) continue
    for (const n of await list(dir)) {
      const text = await read(dir, n)
      if (text === null) continue
      const stem = n.replace(/\.md$/i, '')
      const head = headOf(text)
      known.set(stem, (text.split(/\r?\n/).find(row => row.startsWith('# ')) || '').slice(2).trim() || null)
      if (missionStatus(head).kind === 'done') done.add(stem)
      if (isMission) heads.set(stem, head)
    }
  }
  const out: Record<string, MissionVerdict> = {}
  for (const [stem, head] of heads) {
    const status = missionStatus(head)
    const on = status.kind === 'active' ? needsOf(head, s => known.has(s)).filter(s => !done.has(s)) : []
    out[stem] = on.length ? { kind: 'waits', on: on.map(s => ({ stem: s, title: known.get(s) ?? null })) } : status
  }
  return out
}

export async function readAgentMissions(): Promise<Record<string, AgentNow>> {
  let raw: unknown
  try { raw = JSON.parse(await fs.readFile(file(), 'utf8')) } catch { return {} }
  if (!raw || typeof raw !== 'object') return {}
  const dirs: string[] = []
  try { dirs.push(questionsDir()) } catch { /* a test run without its folder */ }
  dirs.push(missionsDir())
  const out: Record<string, AgentNow> = {}
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    const v = value as { mission?: unknown; how?: unknown; at?: unknown } | null
    if (!v || typeof v.mission !== 'string' || !STEM.test(v.mission)) continue
    out[id] = { mission: v.mission, how: typeof v.how === 'string' ? v.how : 'said', at: typeof v.at === 'number' ? v.at : 0, title: await titleOf(v.mission, dirs) }
  }
  return out
}
