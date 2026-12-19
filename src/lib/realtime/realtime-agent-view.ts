/**
 * The Real-time agent's views, like a village agent's (the owner, 18 Dec 13:50: "I want a full F key agent. Every
 * real time agent shall henceforth spawn with the F key menu."): nothing open, its side panel (E) or its full
 * screen (F). The same table as the village decides where E, F and Esc go (village-keys.ts VILLAGE_VIEW_TABLE),
 * so the keys feel the same whichever agent you stand at.
 *
 * Pure: the panel (components/realtime/RealtimeCallPanel.tsx) feeds it what the page knows.
 */

import { VILLAGE_VIEW_TABLE, villageViewKey, type VillageViewKey } from '@/lib/village/village-keys'

export type RealtimeViewKind = 'none' | 'panel' | 'screen'

/** Gallery body a new Real-time agent spawns with (not the old green alien every agent type falls back to). */
export const REALTIME_AGENT_AVATAR_URL = '/avatars/gallery/Orion.vrm'
/** Avatar agent type of a Real-time agent's body. */
export const REALTIME_AGENT_AVATAR_TYPE = 'realtime' as const
/** Walk this close (metres, on the ground) and E / F open it: the village's talking range. */
export const REALTIME_TALK_RADIUS = 3.4
export const REALTIME_TALK_HEIGHT = 2.5

export function nextRealtimeView(view: RealtimeViewKind, key: VillageViewKey): RealtimeViewKind {
  return VILLAGE_VIEW_TABLE[view][key]
}

export interface RealtimeKeyContext {
  code: string
  ctrl: boolean
  meta: boolean
  alt: boolean
  repeat: boolean
  /** The key goes into a text box. */
  typing: boolean
  view: RealtimeViewKind
  /** The Real-time body within reach, null when none is. */
  nearAvatarId: string | null
  /** A village agent's panel or screen is open: its keys are its own. */
  villageFocused: boolean
  /** Placing, painting, or another menu holds the keys. */
  blocked: boolean
}

/** The view a key moves to, or null when the key is not the Real-time agent's. */
export function realtimeKeyAction(c: RealtimeKeyContext): RealtimeViewKind | null {
  if (c.ctrl || c.meta || c.alt || c.repeat || c.typing) return null
  const key = villageViewKey(c.code)
  if (!key) return null
  if (c.view !== 'none') return nextRealtimeView(c.view, key)
  if (key === 'Esc' || c.villageFocused || c.blocked || !c.nearAvatarId) return null
  return nextRealtimeView('none', key)
}

type Vec3 = [number, number, number]

export interface RealtimeBodyLike {
  id: string
  agentType: string
  position?: Vec3 | null
}

/** Ids whose bodies count as the Real-time agent: every 'realtime' body, and the one the call speaks through. */
export function realtimeBodyIds(avatars: readonly RealtimeBodyLike[], speakerId: string | null): Set<string> {
  const ids = new Set(avatars.filter(avatar => avatar.agentType === REALTIME_AGENT_AVATAR_TYPE).map(avatar => avatar.id))
  if (speakerId && avatars.some(avatar => avatar.id === speakerId)) ids.add(speakerId)
  return ids
}

/** The nearest Real-time body within reach of `actor` (ground distance, and not far above or below), else null. */
export function nearestRealtimeBody(
  actor: Vec3 | null,
  avatars: readonly RealtimeBodyLike[],
  ids: ReadonlySet<string>,
  positionOf: (avatar: RealtimeBodyLike) => Vec3 | null | undefined = avatar => avatar.position,
  radius: number = REALTIME_TALK_RADIUS,
  height: number = REALTIME_TALK_HEIGHT,
): { id: string; distance: number } | null {
  if (!actor) return null
  let best: { id: string; distance: number } | null = null
  for (const avatar of avatars) {
    if (!ids.has(avatar.id)) continue
    const at = positionOf(avatar)
    if (!at) continue
    const distance = Math.hypot(actor[0] - at[0], actor[2] - at[2])
    if (distance > radius || Math.abs(actor[1] - at[1]) > height) continue
    if (!best || distance < best.distance) best = { id: avatar.id, distance }
  }
  return best
}

/** True when the Real-time agent takes the keys and the prompt from the village agent within reach (if any). */
export function realtimeWinsProximity(viewOpen: boolean, realtimeDistance: number | null, agentDistance: number | null): boolean {
  if (viewOpen) return true
  if (realtimeDistance === null) return false
  return agentDistance === null || realtimeDistance <= agentDistance
}

/**
 * The body a request speaks through: the one asked for if it is in the world, else the first Real-time body,
 * else null (spawn one).
 */
export function realtimeBodyFor(avatars: readonly RealtimeBodyLike[], requestedId: string | null | undefined): string | null {
  if (requestedId && avatars.some(avatar => avatar.id === requestedId)) return requestedId
  return avatars.find(avatar => avatar.agentType === REALTIME_AGENT_AVATAR_TYPE)?.id ?? null
}

/**
 * The Real-time body E / F and the hint go to, or null (Merge Kid, 18 Dec): the nearest 'realtime' body in reach;
 * the body a call speaks through only while that call runs (otherwise any agent's lone body would take the keys);
 * and none while a village agent stands nearer, so the hint and the keys always name the same agent.
 */
export function realtimeBodyInReach(args: {
  actor: Vec3 | null
  avatars: readonly RealtimeBodyLike[]
  speakerId: string | null
  inCall: boolean
  /** The village agent within reach as the village last saw it, null when none. */
  villageAgentDistance: number | null
  /** A village agent holds the keys outright (one called or following that stands close, or one open), at any distance. */
  villageAgentHolds?: boolean
  positionOf?: (avatar: RealtimeBodyLike) => Vec3 | null | undefined
}): { id: string; distance: number } | null {
  if (args.villageAgentHolds) return null
  const ids = realtimeBodyIds(args.avatars, args.inCall ? args.speakerId : null)
  if (!ids.size) return null
  const reach = nearestRealtimeBody(args.actor, args.avatars, ids, args.positionOf)
  return reach && realtimeWinsProximity(false, reach.distance, args.villageAgentDistance) ? reach : null
}
