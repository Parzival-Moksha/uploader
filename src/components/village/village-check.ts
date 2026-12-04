// ░▒▓ VILLAGE CHECK — at every engine start (and page load): is every villager drawn in the world he is in? ▓▒░
// Anorak, 1 Dec, after Prophet was "gone" again ("the Prophet always leaves the Oasis"): a check that runs when the
// engine starts, so a villager missing from his world is noticed and says why. When the page connects to the engine
// (a fresh engine, or this page loading), once the identity store has answered (or a minute has passed) and the
// bodies have had time to load, every agent the engine runs is looked at: drawn here, or not, and why (the rule that
// placed it elsewhere: its home world, a call, an old single home spot, the identity store not answering...).
// The report goes to /api/village/check (data/village-check.local.json, for agents to read) and the console; a
// villager missing for a reason nobody chose (the store not answering, an old home spot deciding alone, no body
// drawn) is said to him in one notice, with its name and why.

import { useOasisStore } from '../../store/oasisStore'
import { isVillageIdentityOffline, isVillageIdentityReady } from '../../lib/village/village-identity-client'
import { villageSoundSource } from './village-companion'
import { currentVillageWorld } from './village-homes'
import { isVillageAgentHere, villageAgentWorld, villageAgentWorldWhy, villageWorldName } from './village-worlds'

export interface VillagerCheck {
  id: string
  name: string
  drawn: boolean
  /** Not drawn here: why, in a few words. */
  why?: string
  /** A reason nobody chose: worth his attention. */
  unexpected?: boolean
}

const WHY_WORDS: Record<string, string> = {
  follows: 'it follows him across worlds',
  called: 'it was called into that world',
  everywhere: 'agents come with him',
  homeWorld: 'its home world is there',
  oneHomeSpot: 'its only home spot is there (an old one) and no home world is set',
  village: "it lives in the village's world",
}

/** The check, now. */
export function checkVillagers(): { world: string | null; worldName: string; identity: string; villagers: VillagerCheck[] } {
  const state = useOasisStore.getState()
  const here = currentVillageWorld()
  const identityAway = !isVillageIdentityReady() || isVillageIdentityOffline()
  const villagers: VillagerCheck[] = []
  for (const id of state.agentEngine.order) {
    const agent = state.agentEngine.agents[id]
    if (!agent || !agent.owned) continue
    const name = agent.name || id
    if (isVillageAgentHere(id)) {
      const drawn = villageSoundSource(id) !== null
      villagers.push(drawn ? { id, name, drawn } : { id, name, drawn, why: 'it belongs in this world but no body is drawn', unexpected: true })
      continue
    }
    const why = villageAgentWorldWhy(id)
    const world = villageWorldName(villageAgentWorld(id))
    const reason = `in ${world}: ${WHY_WORDS[why || ''] || 'unknown'}${identityAway ? ' (the identity store did not answer, so home worlds are unknown)' : ''}`
    villagers.push({ id, name, drawn: false, why: reason, unexpected: identityAway || why === 'oneHomeSpot' })
  }
  return { world: here, worldName: villageWorldName(here), identity: identityAway ? 'not answering' : 'ok', villagers }
}

async function runCheck(): Promise<void> {
  const report = { at: Date.now(), ...checkVillagers() }
  const missing = report.villagers.filter(v => !v.drawn)
  const odd = missing.filter(v => v.unexpected)
  console.info(`[village-check] ${report.villagers.length - missing.length} of ${report.villagers.length} villagers drawn in ${report.worldName}${missing.length ? `; not here: ${missing.map(v => `${v.name} (${v.why})`).join('; ')}` : ''}`)
  await fetch('/api/village/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(report) }).catch(() => {})
  // Not a notice (the owner, 3 Dec: '(an old one), and no home world is set', 'Not in this world, and nobody chose
  // that. ASI Piller': 'it sounds like it means nothing'). The report goes to /api/village/check and the console above;
  // agents read it there.
  void odd
}

/** Mounted once by the village (VillageController). Returns the stop. */
export function startVillageCheck(): () => void {
  let timer = 0
  let connectedAt = useOasisStore.getState().agentEngine.connection.connectedAt
  const schedule = () => {
    window.clearTimeout(timer)
    const started = Date.now()
    const wait = () => {
      // The identity store first (a minute at most), then time for the bodies to load.
      const storeDone = isVillageIdentityReady() && !isVillageIdentityOffline()
      if (!storeDone && Date.now() - started < 60_000) { timer = window.setTimeout(wait, 2000); return }
      timer = window.setTimeout(() => { void runCheck() }, 25_000)
    }
    wait()
  }
  if (useOasisStore.getState().agentEngine.connection.status === 'open') schedule()
  const unsubscribe = useOasisStore.subscribe(state => {
    const at = state.agentEngine.connection.connectedAt
    if (at === connectedAt) return
    connectedAt = at
    if (state.agentEngine.connection.status === 'open') schedule()
  })
  return () => {
    window.clearTimeout(timer)
    unsubscribe()
  }
}
