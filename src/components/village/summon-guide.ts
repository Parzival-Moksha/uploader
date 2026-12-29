// ░▒▓ SUMMON A GUIDE — one click from an empty village to a first agent that talks ▓▒░
// Spawns "Guide" (lib/village/guide.ts: model, permissions, first message, card) in ~/Oasis (created if missing), on
// Claude Code, or on Codex when this computer has only Codex,
// walks the camera to it so its first reply is seen and heard, and writes its card once its session exists.
// Nothing here needs a key: the reply's spoken line plays in the browser's own voice when there is no ElevenLabs key.

import { useOasisStore } from '../../store/oasisStore'
import { getAgentEngineClient } from '../../lib/agent-engine-client'
import { GUIDE_CODEX_MODE, GUIDE_MODEL, GUIDE_NAME, GUIDE_PERMISSION_MODE, GUIDE_ROLE, guideFirstMessage, guideWho, type GuideRuntime } from '../../lib/village/guide'
import type { RuntimeReport } from '../../lib/village/runtime-check'
import { guideRuntime } from './summon-runtimes'
import type { EngineRuntimeReport } from '../../lib/agent-engine-types'
import { focusVillageAgent, openVillagePicker } from './village-actions'

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || ''

/** No AI on this computer that could be the guide yet: something to set up first, not a fault. */
export class GuideNeedsSetup extends Error {}

interface Where { workspace: string; readme: string; runtimes?: RuntimeReport }

async function where(): Promise<Where> {
  const response = await fetch(`${BASE}/api/local/summon-defaults`, { cache: 'no-store' })
  const data = await response.json().catch(() => null) as Partial<Where> & { error?: string } | null
  if (!response.ok || !data?.workspace) throw new Error(data?.error || `the Oasis could not say where your home folder is (HTTP ${response.status})`)
  return { workspace: data.workspace, readme: data.readme || '', runtimes: data.runtimes }
}

/**
 * Claude Code when this computer has it, else Codex (a machine with only Codex still gets a guide), else a sentence
 * saying what to install. The engine's own report first (`runtimes`), the page server's look at the disk otherwise.
 */
async function pickRuntime(page: RuntimeReport | undefined): Promise<GuideRuntime> {
  const engine = await getAgentEngineClient().cmd('runtimes', {}, { timeoutMs: 20_000 }).catch(() => null) as EngineRuntimeReport | null
  if (engine?.claude || engine?.codex) {
    // `signIn`: a summon would be refused. Then a signed-in Codex is the better guide.
    if (engine.claude?.found && !engine.claude.signIn) return 'claude'
    if (engine.codex?.loggedIn) return 'codex'
    if (engine.claude?.found) throw new GuideNeedsSetup(engine.claude.signIn || undefined)
    throw new GuideNeedsSetup(`no coding agent on this computer yet. ${engine.claude?.install || 'Install Claude Code'}, or ${engine.codex?.install || 'install Codex'} and sign in, then summon the guide again`)
  }
  // No answer, or an engine without `runtimes` (it predates Codex support and its fixed world gate): Claude Code only.
  if (guideRuntime(page) === 'claude') return 'claude'
  if (page && !page.claude.ready && (page.codex.ready || page.codex.setup)) throw new Error('this agent engine is older than Codex support: restart it (Menu > Settings > Misc, Restart next to the agent engine), then summon the guide again')
  if (!page || page.claude.ready) return 'claude'
  throw new GuideNeedsSetup(`no coding agent on this computer yet. ${page.claude.missing} Or: ${page.codex.missing}`.trim())
}

/** Walk to the agent once the page knows it (the engine's roster update can trail the spawn's reply). */
function focusWhenKnown(agentId: string, tries = 40): void {
  if (focusVillageAgent(agentId) || tries <= 0) return
  window.setTimeout(() => focusWhenKnown(agentId, tries - 1), 150)
}

/** Its card needs its session: write it as soon as the session id shows up (the first turn starts it). */
function writeCardWhenReady(agentId: string, who: string): void {
  const done = () => {
    getAgentEngineClient().setCharacter(agentId, { role: GUIDE_ROLE, who }).catch(() => { /* told again with its next message anyway */ })
  }
  if (useOasisStore.getState().agentEngine.agents[agentId]?.sessionId) { done(); return }
  const stopAt = Date.now() + 5 * 60_000
  const unsubscribe = useOasisStore.subscribe(state => {
    const agent = state.agentEngine.agents[agentId]
    if (agent?.sessionId) { unsubscribe(); done() }
    else if (!agent || Date.now() > stopAt) unsubscribe()
  })
}

let busy = false

/** Spawns the guide and sends its first message. Resolves with its agent id; throws with a sentence to show. */
export async function summonGuide(): Promise<string> {
  if (busy) throw new Error('the guide is already on its way')
  busy = true
  try {
    // One guide: a second click walks to the first.
    const existing = Object.values(useOasisStore.getState().agentEngine.agents).find(agent => agent.owned && agent.name === GUIDE_NAME)
    if (existing) { focusWhenKnown(existing.id); return existing.id }
    const { workspace, readme, runtimes } = await where()
    const runtime = await pickRuntime(runtimes)
    const client = getAgentEngineClient()
    const agent = runtime === 'codex'
      // Codex's first start may fetch its adapter (a one-time download): give it time.
      ? await client.cmd('spawnAgent', { runtime: 'codex', name: GUIDE_NAME, cwd: workspace, createCwd: true, permissionMode: GUIDE_CODEX_MODE }, { timeoutMs: 10 * 60_000 })
      : await client.spawnAgent({ name: GUIDE_NAME, cwd: workspace, createCwd: true, model: GUIDE_MODEL, permissionMode: GUIDE_PERMISSION_MODE })
    focusWhenKnown(agent.id)
    const voice = await client.cmd('earsSetup', {}, { timeoutMs: 1200 }).catch(() => null)
    await client.send(agent.id, guideFirstMessage(workspace, runtime, voice?.cloudReady ? 'ready' : voice?.state))
    writeCardWhenReady(agent.id, guideWho(workspace, readme, runtime))
    return agent.id
  } finally {
    busy = false
  }
}

/**
 * The guide from a button. Without a signed-in AI the summoning circle opens: it knows what this computer has and shows
 * the one line to paste. The sentence alone said "run claude", which this very computer did not know as a command, and
 * offered no way on (a stranger's visit to the installed 0.9.2, 27 Dec). A headset shows no circle: `say` gets the
 * sentence there, as it does for every other fault.
 */
export async function summonGuideOrShowHow(say: (sentence: string) => void, headset = false): Promise<boolean> {
  try {
    await summonGuide()
    return true
  } catch (problem) {
    if (problem instanceof GuideNeedsSetup && !headset) openVillagePicker(true)
    else say(`The guide could not start: ${problem instanceof Error ? problem.message : String(problem)}`)
    return false
  }
}
