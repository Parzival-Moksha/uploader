/**
 * What a visitor by link and an installed Oasis may do in Online Worlds: one table (the visitor spec, part 2), asked by
 * every HTTP route and every socket message. What is not in it is refused.
 *
 * The role comes from the door somebody came through (POST /visit-pass or POST /session), never from the key and never
 * from what a page says. "Installed" is no level of trust: worlds are protected by their owner's settings, and creator,
 * owner and admin rights keep their own checks behind this table.
 */
export type CollabRole = 'visitor' | 'installed'

const BOTH: readonly CollabRole[] = ['visitor', 'installed']
const INSTALLED: readonly CollabRole[] = ['installed']
const VISITOR: readonly CollabRole[] = ['visitor']

const TABLE = {
  /** Walk, look around, one's own card and switches. */
  walk: BOTH,
  /** This world's models, and the avatars and pictures of the room. */
  download: BOTH,
  /** Text, under the world's own rule (speak). */
  text: BOTH,
  signOut: BOTH,
  renew: VISITOR,
  picture: INSTALLED,
  /** A body that is not in the shipped gallery. */
  ownBody: INSTALLED,
  voice: BOTH,
  /** Shoot and be shot, only where and while the world's owner has PvP on (collab-combat.ts). */
  fight: BOTH,
  build: INSTALLED,
  agents: INSTALLED,
  missions: INSTALLED,
  /** Lists of worlds, create, import, settings, revisions, model upload. */
  worlds: INSTALLED,
  /** What a room's host sends. */
  host: INSTALLED,
} satisfies Record<string, readonly CollabRole[]>
export type CollabAction = keyof typeof TABLE

export function may(role: CollabRole, action: CollabAction): boolean {
  return TABLE[action].includes(role)
}

/** The role's row, for its page: it shows only what is true here. */
export function capabilitiesOf(role: CollabRole): Record<CollabAction, boolean> {
  return Object.fromEntries((Object.keys(TABLE) as CollabAction[]).map(a => [a, may(role, a)])) as Record<CollabAction, boolean>
}

/** Socket messages after the first one. */
export const MESSAGE_ACTIONS: ReadonlyMap<string, CollabAction> = new Map([
  ['pose', 'walk'], ['me', 'walk'], ['switches', 'walk'],
  ['chat', 'text'], ['dm', 'text'], ['dm-ask', 'text'], ['dm-allow', 'text'],
  ['cast', 'fight'], ['hit', 'fight'], ['shot', 'fight'], ['stand-up', 'fight'],
  ['pass', 'renew'],
  ['mut', 'build'],
  ['agents', 'agents'], ['say', 'agents'],
  ['voice', 'voice'], ['voice-wake', 'voice'], ['voice-ready', 'voice'],
  ['stats', 'host'], ['snap', 'host'], ['rotate', 'host'], ['kick', 'host'], ['drop-images', 'host'], ['end', 'host'],
])

export function mayMessage(role: CollabRole, type: unknown): boolean {
  const action = typeof type === 'string' ? MESSAGE_ACTIONS.get(type) : undefined
  return action !== undefined && may(role, action)
}

const ID = '[A-Za-z0-9_-]{22}'
/** REST routes that ask for a session. (Without one: nonce, session and visit-pass; an upload has its grant, a download its seat.) */
const ROUTE_ACTIONS: readonly (readonly [method: string, route: RegExp, action: CollabAction])[] = [
  ['DELETE', /^\/session$/, 'signOut'],
  ['POST', /^\/visit-pass\/renew$/, 'renew'],
  ['GET', /^\/worlds\/(mine|public)$/, 'worlds'],
  ['POST', /^\/worlds(\/import)?$/, 'worlds'],
  ['POST', new RegExp(`^/worlds/${ID}/assets/(prepare|attach)$`), 'worlds'],
  ['GET', new RegExp(`^/worlds/${ID}/revisions$`), 'worlds'],
  ['POST', new RegExp(`^/worlds/${ID}/(settings|delete|restore)$`), 'worlds'],
  ['GET', /^\/missions$/, 'missions'],
  ['POST', new RegExp(`^/missions(/verify-claim|/${ID}(/award)?)?$`), 'missions'],
]

/** What a route is for; null when there is no such route. */
export function routeAction(method: string, route: string): CollabAction | null {
  return ROUTE_ACTIONS.find(([m, r]) => m === method && r.test(route))?.[2] ?? null
}

/** The only frames a visitor's socket is ever handed: no missions, no host's numbers, no invite. */
const VISITOR_FRAMES: ReadonlySet<string> = new Set([
  'welcome', 'world', 'players', 'left', 'agents', 'snap', 'snap-reset', 'mut', 'chat', 'image', 'images-gone', 'switches', 'chat-refused', 'pass', 'kicked', 'ended',
  'dm', 'dm-ask', 'dm-open', 'dm-muted', 'dm-refused',
  'bolt', 'hit', 'up',
  'voice', 'voice-off', 'voice-allow', 'voice-wake', 'voice-refused',
])
/** Every frame of the hub starts with its type. */
export function visitorFrame(text: string): boolean {
  const type = /^\{"t":"([a-z-]{1,20})"/.exec(text)?.[1]
  return type !== undefined && VISITOR_FRAMES.has(type)
}
