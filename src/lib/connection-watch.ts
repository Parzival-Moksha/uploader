// ░▒▓ CONNECTION WATCH — which of the Oasis's own processes is down, in words ▓▒░
// The owner wants a red warning that stays while something they run is offline (2026-11-17): the Oasis server
// (pnpm dev, this page's server), the agent engine (pnpm dev:engine, the village's agents) and the relay
// (pnpm dev:relay, the Hermes / OpenClaw bridges). Pure: ConnectionWarning.tsx feeds it what it sees.

import { isLocalHost } from '../components/LocalServiceWorkerGuard'
import type { EngineConnectionStatus } from '../store/slices/agentEngineSlice'
import { INVALID_ENGINE_URL } from './agent-engine-url'

/** The engine may take this long to connect (first load, a restart) before it counts as down. */
export const ENGINE_GRACE_MS = 8_000
/** Failed /api/health checks in a row before the Oasis server counts as down (one can be a hiccup). */
export const SERVER_FAILS_DOWN = 2
/** So many in a row (about a minute): trying again has not helped. */
export const SERVER_FAILS_LONG = 6

/**
 * The page was opened at another address than this computer's own (a phone, a second laptop). The engine listens on the
 * Oasis's computer only, so there it is out of reach, not off, and there is nothing to start (Anorakdev, 25 Dec).
 */
export function openedOnAnotherDevice(hostname = typeof window === 'undefined' ? 'localhost' : window.location.hostname): boolean {
  return !isLocalHost(hostname)
}
export const OTHER_DEVICE_TITLE = 'On another device'
export const OTHER_DEVICE_LINE = 'Agents are summoned on the computer the Oasis runs on.'

export interface WatchInput {
  now: number
  /** The agent engine connection; null where this page doesn't use one (status 'disabled'). */
  engine: { status: EngineConnectionStatus; since: number; nextRetryAt: number | null; error: string | null } | null
  /** Failed health checks in a row. */
  serverFailures: number
  /**
   * The relay: running now (null: not known, e.g. while the server is down), and whether it ran at some point
   * since this page loaded. It is optional locally, so it only counts as down once it was seen up.
   */
  relay: { running: boolean | null; seen: boolean } | null
  /** The engine answered "unknown command" since it last connected: it runs older code than this page. */
  engineOutdated?: boolean
  /** Why a restart would be refused now (the update route's engine folder check), said under the notice. */
  engineBlocked?: string | null
  /** The engine found its saved list of agents damaged at this start (its own sentence): the village looks empty, and is not. */
  listBroken?: string | null
  /**
   * The Oasis server answered 401 (local-token.ts: "This Oasis asks for its local key"): it runs, this browser just
   * has not got its key (another browser, or 127.0.0.1 instead of localhost). The engine refuses it for the same reason.
   */
  keyMissing?: boolean
  /** A packaged Oasis (NEXT_PUBLIC_OASIS_EDITION=slim): started with /oasis or its oasis file, not pnpm. */
  packaged?: boolean
  /**
   * The hosted Oasis (a public site): its visitors start nothing, so no start command is shown to them (the deployed
   * Oasis is built as the package's edition since 28 Nov and showed the package's start line to strangers).
   */
  hosted?: boolean
  /** openedOnAnotherDevice(): an engine that does not answer is no alarm there. */
  otherDevice?: boolean
  /** In somebody's online world: `visitor` came by a link and runs nothing, `own` stands there with their own Oasis. */
  online?: 'visitor' | 'own' | null
}

/** What a visitor of the hosted Oasis is told while its server does not answer. */
export const HOSTED_SERVER_DOWN = 'Nothing saves or loads until it is back. It usually returns by itself within a minute; reload the page if it does not.'

export type WarningId = 'oasis' | 'engine' | 'engine-old' | 'relay' | 'key' | 'saved-list'

export interface ConnectionWarningLine {
  id: WarningId
  title: string
  detail: string
  action?: 'retry-engine' | 'start-relay' | 'engine-settings'
}

/**
 * A test copy cut off from the agent engine on purpose (isCutOffEngineUrl): its engine never answers and nobody misses it,
 * and its page server is stopped when the test is over. Both are one quiet line there, not two alarms (the owner, 1 Jan 2027).
 * What else can be wrong stays a warning.
 */
export function testCopyView(lines: readonly ConnectionWarningLine[]): { mark: string; lines: ConnectionWarningLine[] } {
  return {
    mark: lines.some(line => line.id === 'oasis') ? 'Test copy: its server has stopped' : 'Test copy: agent engine offline',
    lines: lines.filter(line => line.id !== 'oasis' && line.id !== 'engine'),
  }
}

/** How a packaged Oasis is started (scripts/oasis.mjs start; its launcher opens the browser with the key). */
export const START_PACKAGED = 'Start the Oasis again: `node scripts/oasis.mjs start` in its folder, or open the oasis file there (oasis.command on a Mac, oasis.cmd on Windows, oasis.sh on Linux); with the Claude Code plugin, /oasis.'
export const KEY_DETAIL = 'Open the Oasis from its icon on your desktop: that brings the key along. No icon? `node scripts/oasis.mjs open` in its folder, or /oasis with the Claude Code plugin. For another browser on this machine, `node scripts/oasis.mjs link` puts the address with the key on the clipboard; paste it there. 127.0.0.1 instead of localhost has no key either.'

export function connectionWarnings(input: WatchInput): ConnectionWarningLine[] {
  const out: ConnectionWarningLine[] = []
  // Both run; this browser has no key: one line that says so, not two that say "offline".
  if (input.keyMissing) {
    out.push({ id: 'key', title: "This browser has not got this Oasis's key", detail: KEY_DETAIL })
    return out
  }
  const start = input.packaged ? START_PACKAGED : null
  const serverDown = input.serverFailures >= SERVER_FAILS_DOWN
  if (serverDown && input.online) {
    const long = input.serverFailures >= SERVER_FAILS_LONG
    // Reloading does not help who runs the server that is gone: they get its start line.
    const help = input.online === 'visitor' ? 'Reload the page.' : `Your own Oasis does not answer. ${start || 'Run pnpm dev.'}`
    out.push({ id: 'oasis', title: 'Connection lost', detail: long ? help : 'Trying again.' })
  } else if (serverDown) {
    out.push({ id: 'oasis', title: 'Oasis server offline', detail: input.hosted ? HOSTED_SERVER_DOWN : `Nothing saves or loads until it is back. ${start || 'Run pnpm dev.'}` })
  }
  // A public site has no agent engine or relay of the visitor's to start: only the server line.
  if (input.hosted || input.online === 'visitor') return out
  // On another device the engine is out of reach, not broken, and the reader can do nothing about it: no red alarm. The
  // summon window and the plaza sign say where agents are summoned (Anorakdev, 25 Dec).
  const engine = input.otherDevice && input.engine?.status !== 'open' ? null : input.engine
  if (engine?.status === 'offline' && engine.error === INVALID_ENGINE_URL) {
    out.push({ id: 'engine', title: 'Agent engine offline', detail: INVALID_ENGINE_URL })
  } else if (engine && engine.status !== 'disabled' && engine.status !== 'open' && input.now - engine.since >= ENGINE_GRACE_MS) {
    const retryIn = engine.nextRetryAt ? Math.max(0, Math.ceil((engine.nextRetryAt - input.now) / 1000)) : null
    out.push({
      id: 'engine',
      title: 'Agent engine offline',
      detail: `Your agents can't hear you. ${start ? start.replace(/\.$/, '') : 'You can still explore'}${retryIn !== null ? ` · retry in ${retryIn}s` : ''}.`,
      action: 'retry-engine',
    })
  }
  if (input.listBroken && engine?.status === 'open') out.push({ id: 'saved-list', title: 'Your agents are not back', detail: input.listBroken })
  if (input.engineOutdated && engine?.status === 'open') {
    // There is no ENGINE window since the supervisor (29 Nov): the Restart is in Settings > Misc, next to Agent engine.
    // The reason first when a restart would be refused (the owner, 6 Dec: two presses, nothing restarted, nothing said why).
    const blocked = input.engineBlocked ? `It can't restart yet: ${input.engineBlocked}. ` : ''
    out.push({ id: 'engine-old', title: 'Agent engine is older than this page', detail: `${blocked}Restart it in Menu > Settings > Misc (Restart next to Agent engine), now or when everyone is idle.`, action: 'engine-settings' })
  }
  if (!serverDown && input.relay?.seen && input.relay.running === false) {
    out.push({ id: 'relay', title: 'Relay offline', detail: 'Hermes and OpenClaw bridges are cut off. Run pnpm dev:relay.', action: 'start-relay' })
  }
  return out
}
