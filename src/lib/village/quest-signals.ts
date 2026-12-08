// The signals for first quests 4 to 7, and which agent runtime this machine has (onboarding.md "First quests", 30 Nov;
// Battlemage's chain in src/lib/first-quests/state.ts listens). Read from the store the engine already fills, nothing
// polled: window CustomEvent "oasis:quest-signal" with
//   { quest: 'summon-agent' }   a new agent of this engine appeared after this page's first hello (the player summoned it)
//   { quest: 'talk-agent' }     one of those agents gave its first live answer after a live message to it
//   { quest: 'agent-builds' }   an agent's world tool (place, craft, conjure, media) finished without error in the
//                               world the player stands in (or naming no world: the engine places in the active one)
//   { quest: 'bring-session' }  a session from elsewhere was brought in (a watched or bridged session, or an agent
//                               whose thread starts with history), or a second agent was summoned
//   { runtime: 'claude' | 'codex' | null, install?: string }   for quest 4's hint: the runtime that is installed and
//                               logged in (Claude Code first), else null with the one line that installs and signs in
// Each quest signal is sent once per page; the chain remembers an early one.
import { useOasisStore } from '@/store/oasisStore'
import { getAgentEngineClient } from '@/lib/agent-engine-client'
import defaultWorlds from '../../../prisma/default-worlds/manifest.json'
import { codexSetupLine } from '@/components/village/summon-runtimes'

export type QuestSignal = 'summon-agent' | 'talk-agent' | 'agent-builds' | 'bring-session'
export const QUEST_SIGNAL_EVENT = 'oasis:quest-signal'

/** Tools that put something into a world (the Oasis MCP's, under either prefix). */
export const WORLD_TOOL = /(^|__)(place_object|place_conjured_asset|place_media|self_craft_scene|craft_scene|conjure_asset|conjure_framed_picture|text_to_pic_building|create_spatial_web_object|place_browser_window|craft_portal)$/

interface AgentLike {
  kind?: string
  bridged?: boolean
  log?: Array<{ type: string; history?: boolean; status?: string; name?: string; input?: Record<string, unknown> }>
}

/**
 * What the agents' state says, against the agents known at this page's first hello. Pure, for tests:
 * -> the quests it signals.
 */
export function questSignalsFrom(agents: Record<string, AgentLike>, baseline: Set<string>, worldId: string | null): Set<QuestSignal> {
  const out = new Set<QuestSignal>()
  const fresh = Object.entries(agents).filter(([id]) => !baseline.has(id))
  const summoned = fresh.filter(([, a]) => a.kind === 'owned' && !(a.log || []).some(e => e.history))
  const broughtIn = fresh.filter(([, a]) => a.kind !== 'owned' || a.bridged || (a.log || []).some(e => e.history))
  if (summoned.length) out.add('summon-agent')
  if (broughtIn.length || summoned.length >= 2) out.add('bring-session')
  for (const [, a] of fresh) {
    const live = (a.log || []).filter(e => !e.history)
    const asked = live.findIndex(e => e.type === 'user')
    if (asked >= 0 && live.slice(asked + 1).some(e => e.type === 'text')) out.add('talk-agent')
  }
  // Building counts for any agent, new or not: "ask it to build something and see it appear".
  for (const a of Object.values(agents)) {
    for (const e of a.log || []) {
      if (e.history || e.type !== 'tool' || e.status !== 'done' || !e.name || !WORLD_TOOL.test(e.name)) continue
      const target = typeof e.input?.worldId === 'string' ? e.input.worldId : null
      if (!target || !worldId || target === worldId) { out.add('agent-builds'); break }
    }
  }
  return out
}

/** For quest 4: the runtime to offer, from the engine's runtimes report. */
type CodexAdapter = { found?: boolean; installing?: boolean; bytes?: number | null; expected?: number | null; error?: string | null }
export function questRuntimeFrom(report: { claude?: { found?: boolean; loggedIn?: boolean; install?: string; login?: string; signIn?: string | null }; codex?: { found?: boolean; loggedIn?: boolean; install?: string; login?: string; adapter?: CodexAdapter | null } } | null): { runtime: 'claude' | 'codex' | null; install?: string; setup?: string } {
  if (report?.claude?.found && report.claude.loggedIn) return { runtime: 'claude' }
  if (report?.codex?.found && report.codex.loggedIn) {
    // Codex's adapter (about 540 MB, once) may still be on its way: the hint says how far (Summoner, 30 Nov).
    const setup = codexSetupLine(report.codex.adapter)
    return setup ? { runtime: 'codex', setup } : { runtime: 'codex' }
  }
  const c = report?.claude
  // Anthropic's native installer, never npm (the owner's first install, 4 Dec: the npm line failed for him); a newer
  // engine names its line for this computer (signin.js claudeInstallLine).
  const NATIVE = 'irm https://claude.ai/install.ps1 | iex (Mac or Linux: curl -fsSL https://claude.ai/install.sh | bash)'
  const SIGN_IN = 'then run claude once and sign in when it asks'
  const install = c ? (c.found ? c.signIn || 'run claude once in a terminal and sign in when it asks' : `${c.install && !/^npm /.test(c.install) ? c.install : NATIVE}, ${SIGN_IN}`) : `${NATIVE}, ${SIGN_IN}`
  return { runtime: null, install }
}

const send = (detail: Record<string, unknown>) => { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(QUEST_SIGNAL_EVENT, { detail })) }

/** Watch the store; returns the stop. Mount once (VillageController). */
export function startQuestSignals(): () => void {
  let baseline: Set<string> | null = null
  const sent = new Set<QuestSignal>()
  let runtimeAsked = false
  let stopped = false
  const look = () => {
    const state = useOasisStore.getState()
    const engine = state.agentEngine
    if (!engine.connection.server) return // before the first hello nothing is known
    if (!baseline) baseline = new Set(Object.keys(engine.agents))
    if (!runtimeAsked) {
      runtimeAsked = true
      // Again every 10 s while Codex's adapter downloads (the hint counts up), for at most 30 minutes.
      const until = Date.now() + 30 * 60_000
      const ask = () => getAgentEngineClient().cmd('runtimes', {}, { timeoutMs: 30_000 })
        .then(report => {
          const r = questRuntimeFrom(report as Parameters<typeof questRuntimeFrom>[0])
          send(r)
          if (r.setup && !stopped && Date.now() < until) setTimeout(() => { void ask() }, 10_000)
        })
        .catch(() => send(questRuntimeFrom(null)))
      void ask()
    }
    const worldId = (state as unknown as { activeWorldId?: string }).activeWorldId || null
    for (const quest of questSignalsFrom(engine.agents as unknown as Record<string, AgentLike>, baseline, worldId)) {
      if (sent.has(quest)) continue
      sent.add(quest)
      send({ quest })
    }
  }
  look()
  const unsubscribe = useOasisStore.subscribe((state, prev) => { if (state.agentEngine !== prev.agentEngine) look() })
  return () => { stopped = true; unsubscribe() }
}

const SHIPPED = new Set<string>(((defaultWorlds as { worlds?: Array<{ id?: string }> }).worlds || []).map(w => w.id || '').filter(Boolean))
/** A world the player made: not shipped (core, template, or one the install seeds). */
export function isOwnWorld(w: { id?: string; visibility?: string }): boolean {
  return w.visibility !== 'core' && w.visibility !== 'template' && !SHIPPED.has(w.id || '')
}

/**
 * Battlemage's switch inputs, the cheapest true reads: has agents = this engine's hello listed an agent of its own;
 * has own worlds = a world in the registry that is not a shipped one: not core or template, and not one of the default
 * worlds a fresh install seeds (prisma/default-worlds/manifest.json: public and private ones; Merge Goat on 66a9695f).
 * null until known.
 */
export function freshInstallInputs(): { hasAgents: boolean | null; hasOwnWorlds: boolean | null } {
  const state = useOasisStore.getState()
  const engine = state.agentEngine
  const hasAgents = engine.connection.server ? Object.values(engine.agents).some(a => (a as { kind?: string }).kind === 'owned') : null
  const registry = (state as unknown as { worldRegistry?: Array<{ id?: string; visibility?: string }> }).worldRegistry
  const hasOwnWorlds = registry && registry.length ? registry.some(w => isOwnWorld(w)) : null
  return { hasAgents, hasOwnWorlds }
}
