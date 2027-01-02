// Summon Tyler (Anorak, 1 Dec 11:23): on a fresh machine the Studio's Make Video finds no villager named Tyler. Then the
// press offers him, and a second press within 20 s makes him: a Claude Code villager named Tyler in a folder holding his
// studio pack (copied by the page server, /api/studio/tyler: source and destination fixed in code; on Codex when the
// computer has Codex and no Claude Code), wearing his body,
// arriving in front of the player at the plinth, and the same job is sent to him unchanged. Debugger's five rules: offer,
// never start a process on one press (an agent-made button can carry studio_make_video); only for the default name, the
// name and the pack fixed here, never from the world; one summon at a time; the server's text sent unchanged; the route
// closed. No static import of the agent engine client or the store (they import the store, which calls this).

import { STUDIO_DEFAULT_AGENT } from './studio-ids'
import type { TylerAllowRules } from './tyler-allow'

/** A second press within this long summons. */
export const TYLER_OFFER_MS = 20_000
/** Tyler's body: a TV for a head, for the one who makes the videos (CC0, its own VRM says so). */
export const TYLER_BODY = '/avatars/gallery/SportTV.vrm'
export const TYLER_ROLE = 'Makes the videos in the Studio: a clip, three dials, Make Video'
// The press is the person's yes to his list (Anorak, 2 Dec 00:15), so the line says what he may do.
export const TYLER_OFFER_LINE = `No ${STUDIO_DEFAULT_AGENT} here: press Make Video again to summon ${STUDIO_DEFAULT_AGENT}. ${STUDIO_DEFAULT_AGENT} may run his editor and write in your studio folder, and nothing else without asking.`
/** A Codex Tyler: Codex has no list like Claude Code's, so he runs in its Auto review mode and may ask. */
export const TYLER_CODEX_LINE = `${STUDIO_DEFAULT_AGENT} runs on Codex here: he may ask you once before his editor writes the finished video into your studio folder.`
/** The page's own notice when his tools start downloading, and when they are ready (Anorak 03:40: never silent). */
/** The one-time setup's size, as the button says it (tyler-pack.ts TYLER_SETUP_BYTES: measured 4 Dec, 906 MB on disk, + 84 MB for Diarization 6 Dec). */
export const TYLER_SETUP_MB = 990
/** What it fetches and how long it takes: Innkeeper's real first setup on an old laptop, 1 Jan 2027: 16 min 53 s. */
export const TYLER_SETUP_TIME = 'about 15 to 20 minutes, it fetches about 700 MB'
const THEN = `Then ${STUDIO_DEFAULT_AGENT} starts by himself.`
export const TYLER_SETUP_NOTICE = `${STUDIO_DEFAULT_AGENT} is here. Getting his tools ready, once (${TYLER_SETUP_TIME}): the Make Video button shows how far. ${THEN}`
export const TYLER_READY_LINE = `${STUDIO_DEFAULT_AGENT}'s tools are ready: he is starting your video.`
/** Neither is here. The plate shows 70 characters (SpatialStudioButton3D), so an install line never fitted on it: the
 * summon window opens beside this sentence, on Claude Code, with the line for this computer and its Copy button. */
export const TYLER_NEEDS_CLAUDE = `${STUDIO_DEFAULT_AGENT} needs Claude Code or Codex. Install one, then press again.`

let offeredAt = 0
let inFlight = false

/** What a press without a Tyler does: offer him, summon him (a second press soon after), or wait for the one coming. */
export function tylerStep(now: number): 'offer' | 'summon' | 'busy' {
  if (inFlight) return 'busy'
  if (offeredAt && now - offeredAt <= TYLER_OFFER_MS) { offeredAt = 0; return 'summon' }
  offeredAt = now
  return 'offer'
}

export function resetTylerForTests(): void { offeredAt = 0; inFlight = false }

export interface TylerDeps {
  /** The engine's runtimes report, or null when it cannot say (an older engine). */
  runtimes: () => Promise<{ claude?: { found?: boolean }; codex?: { loggedIn?: boolean } } | null>
  /** The page server copies the pack (POST /api/studio/tyler): the folder, or why not. */
  preparePack: () => Promise<{ ok: true; cwd: string; allowRules?: TylerAllowRules | null } | { ok: false; error: string }>
  spawn: (args: { name: string; cwd: string; createCwd: boolean; runtime?: 'codex'; permissionMode?: string; allowedOnly?: true; allowRules?: TylerAllowRules }) => Promise<{ id: string }>
  arrive: (agentId: string) => void
  send: (agentId: string, text: string) => Promise<unknown>
  /** How far his tools' setup is (GET /api/studio/tyler). */
  readSetup: () => Promise<TylerSetup | null>
  /** Waits between reads (tests: none). */
  wait: (ms: number) => Promise<void>
  /** A line on the page itself (the centre notice), for the moments that matter: the setup starts, ends or fails. */
  notice?: (line: string, tone: 'info' | 'error') => void
  /** Opens the summon window on Claude Code: what to paste, for the computer the Oasis runs on (install-guides.ts). */
  showInstall?: () => void
  /** His setup has just finished: the Academy's station plates read again at once (oasis:skill-needs-refresh, 5197010a). */
  toolsReady?: () => void
}

/** Makes Tyler and sends him the server's job text, unchanged. A line for the button. */
export async function summonTylerAndSend(text: string, job: string, deps: TylerDeps = browserDeps(), onLine: (line: string) => void = () => {}): Promise<{ ok: boolean; line: string; agentId?: string }> {
  if (inFlight) return { ok: false, line: `${STUDIO_DEFAULT_AGENT} is on his way.` }
  inFlight = true
  // Never a button that looks dead (Anorak 03:40, Hustler's stranger gate: 62 s of the offer line): a line at once.
  onLine(`Summoning ${STUDIO_DEFAULT_AGENT}…`)
  try {
    // Claude Code when it is there; else Codex, which runs the pack as it is (its AGENTS.md; Tyler tried it, 1 Dec, in
    // Codex's Auto review mode); else what to install. An engine that cannot say: Claude Code, as before.
    const runtimes = await deps.runtimes().catch(() => null)
    const onCodex = runtimes?.claude?.found === false && runtimes?.codex?.loggedIn === true
    if (runtimes?.claude?.found === false && !onCodex) {
      deps.showInstall?.()
      return { ok: false, line: TYLER_NEEDS_CLAUDE }
    }
    const pack = await deps.preparePack()
    if (!pack.ok) return { ok: false, line: pack.error }
    // Claude Code: his list from the pack (allow.json, filled by the route), only that, no card (the engine judges each
    // call: allow-rules.js); a pack without one: as before. Codex: its Auto review mode, and the button says he may ask.
    const kept = !onCodex && pack.allowRules ? { allowedOnly: true as const, allowRules: pack.allowRules } : {}
    const agent = await deps.spawn({ name: STUDIO_DEFAULT_AGENT, cwd: pack.cwd, createCwd: true, ...(onCodex ? { runtime: 'codex' as const, permissionMode: 'agent' } : kept) })
    deps.arrive(agent.id)
    if (onCodex) onLine(TYLER_CODEX_LINE)
    // His tools first (started by the pack route): the job goes once they are ready, so he never starts it without
    // them. The button shows how far they are meanwhile; a failure says why and sends nothing.
    let waited = false
    for (const until = Date.now() + 30 * 60_000; ;) {
      const setup = await deps.readSetup().catch(() => null)
      if (setup?.error) {
        deps.notice?.(tylerSetupLine(setup), 'error')
        return { ok: false, line: `${tylerSetupLine(setup)} The job was not sent: press Make Video again once that is fixed.`, agentId: agent.id }
      }
      if (!setup || setup.done) {
        if (waited) { deps.notice?.(setup?.voices ? `${TYLER_READY_LINE} ${setup.voices}` : TYLER_READY_LINE, 'info'); deps.toolsReady?.() }
        break
      }
      if (!waited) deps.notice?.(TYLER_SETUP_NOTICE, 'info')
      waited = true
      onLine(tylerSetupLine(setup) || `Getting ${STUDIO_DEFAULT_AGENT}'s tools ready, once: ${TYLER_SETUP_TIME}. ${THEN}`)
      if (Date.now() > until) return { ok: false, line: "Tyler's tools took more than 30 minutes; the job was not sent. Press Make Video again.", agentId: agent.id }
      await deps.wait(3000)
    }
    // The engine keeps a message sent to an agent that is still starting, and gives it with its first turn.
    await deps.send(agent.id, text)
    return { ok: true, line: `Summoned ${STUDIO_DEFAULT_AGENT} and sent him the job · ${job}`, agentId: agent.id }
  } catch (error) {
    return { ok: false, line: `${STUDIO_DEFAULT_AGENT} could not be summoned: ${error instanceof Error ? error.message : String(error)}` }
  } finally {
    inFlight = false
  }
}

function browserDeps(): TylerDeps {
  const client = async () => (await import('@/lib/agent-engine-client')).getAgentEngineClient()
  return {
    runtimes: async () => (await client()).cmd('runtimes', {}, { timeoutMs: 20_000 }) as Promise<{ claude?: { found?: boolean }; codex?: { loggedIn?: boolean } }>,
    preparePack: async () => {
      const response = await fetch('/api/studio/tyler', { method: 'POST' })
      const data = await response.json().catch(() => ({})) as { ok?: boolean; cwd?: string; error?: string; allowRules?: TylerAllowRules | null }
      return data.ok && data.cwd ? { ok: true, cwd: data.cwd, allowRules: data.allowRules ?? null } : { ok: false, error: data.error || `Tyler's folder could not be made (HTTP ${response.status}).` }
    },
    // Codex's first start may fetch its bridge (about 540 MB, once): give it time.
    spawn: async args => {
      // As from the summon menu: not drawn until its show begins (summon-cast.ts).
      const [engine, { expectSummonShow }, { useOasisStore }] = await Promise.all([client(), import('@/components/village/summon-cast'), import('@/store/oasisStore')])
      const show = expectSummonShow(Object.keys(useOasisStore.getState().agentEngine.agents))
      try {
        const agent = await (args.runtime === 'codex' ? engine.cmd('spawnAgent', args, { timeoutMs: 10 * 60_000 }) : engine.spawnAgent(args)) as Awaited<ReturnType<typeof engine.spawnAgent>>
        if (agent.sessionId) show.claim(agent.id)
        else show.cancel()
        return agent
      } catch (error) { show.cancel(); throw error }
    },
    arrive: agentId => { void import('@/components/village/summon-arrival').then(m => m.afterSummon(agentId, { here: true, avatar: TYLER_BODY, role: TYLER_ROLE })) },
    send: async (agentId, text) => (await client()).send(agentId, text),
    readSetup,
    notice: (line, tone) => { window.dispatchEvent(new CustomEvent('oasis:notice', { detail: { message: line, tone } })) },
    showInstall: () => { void import('@/components/village/summon-request').then(m => m.openSummonMenu('claude')) },
    toolsReady: () => { window.dispatchEvent(new CustomEvent('oasis:skill-needs-refresh')) },
    wait: ms => new Promise(resolve => setTimeout(resolve, ms)),
  }
}

/** How far a Tyler folder's one-time setup is (GET /api/studio/tyler; tyler-pack.ts measures it). */
export interface TylerSetup { done: boolean; started: boolean; bytes: number; expected: number; error?: string | null; /** Done, but voices cannot be told apart: the line that says so. */ voices?: string }

/** The button's line while the setup runs, like Codex's download; '' when there is nothing to say. */
export function tylerSetupLine(setup: TylerSetup | null | undefined): string {
  if (setup?.error) return `Tyler's tools could not be set up: ${setup.error}`
  if (!setup || setup.done || !setup.started) return ''
  // the count never passes its own total (Hustler's 0.7.7 gate read '825 of about 770 MB'): past it, the last unpacking
  if (setup.bytes >= setup.expected) return `Getting Tyler's tools ready, once: almost done, unpacking. ${THEN}`
  return `Getting Tyler's tools ready, once: ${Math.round(setup.bytes / 1e6)} of about ${Math.round(setup.expected / 1e6)} MB on disk. ${THEN}`
}

async function readSetup(): Promise<TylerSetup | null> {
  const response = await fetch('/api/studio/tyler', { cache: 'no-store' })
  const data = await response.json().catch(() => null) as { setup?: TylerSetup } | null
  return data?.setup || null
}
