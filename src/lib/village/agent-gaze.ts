// ░▒▓ AGENT GAZE — where an agent's head looks while it lives next to you ▓▒░
// It looks up when the owner comes, at him now and then, at the others, around; and the way it is about to walk,
// before its body turns (step-weight.ts). Every agent on its own clock, so a group never moves as one.
// Pure: angles in, angles out. The body (WorldObjects.tsx) lays them over whatever clip it plays.

export const GAZE = {
  /** The head turns this far from the body (radians); a target further round than `behind` is let go. */
  maxYaw: 1.1,
  maxPitch: 0.42,
  behind: 1.9,
  /** He comes up to it: nearer than this and closing in. */
  comeWithin: 5,
  closing: 0.35,
  /** Left alone, how far it bothers to look at him and at the others (metres). */
  ownerWithin: 8,
  peerWithin: 5.5,
  /** Only this many bodies turn their heads: the nearest to him of those in view. */
  nearest: 8,
  /** The spring the head moves on (1/s). */
  spring: 6.5,
} as const

export interface GazePoint { x: number; y: number; z: number }

export interface GazeInput {
  /** Its head in the world, and which way its body faces (0 = +Z). */
  head: GazePoint
  bodyYaw: number
  /** The owner's eyes. */
  owner: GazePoint | null
  /** Shared list of heads. Our own head is at distance zero and skipped. */
  peers: readonly GazePoint[]
  /** Which way it is going or about to go; null standing. */
  heading: number | null
  /** It talks to him or waits for his answer: it looks at him. */
  engaged: boolean
  /** At work: it looks up for him only, not around. */
  busy: boolean
  /** Others are nearer to him: the head goes back to where the clip has it. */
  resting?: boolean
}

export type GazeKind = 'rest' | 'owner' | 'peer' | 'around' | 'way'

export interface GazeState {
  yaw: number
  pitch: number
  yawSpeed: number
  pitchSpeed: number
  kind: GazeKind
  /** Seconds left with what it looks at. */
  hold: number
  /** He came: seconds before it notices, then seconds it looks at him. */
  notice: number
  welcome: number
  ownerDistance: number
  greeted: boolean
  /** He came up behind it: it looks up once he is where it can see him. */
  unseen: boolean
  peer: GazePoint
  aroundYaw: number
  aroundPitch: number
  seed: number
}

export function createGaze(seed: number): GazeState {
  const s: GazeState = {
    yaw: 0, pitch: 0, yawSpeed: 0, pitchSpeed: 0, kind: 'rest', hold: 0, notice: 0, welcome: 0,
    ownerDistance: Infinity, greeted: false, unseen: false, peer: { x: 0, y: 0, z: 0 }, aroundYaw: 0, aroundPitch: 0, seed: seed >>> 0 || 1,
  }
  s.hold = random(s) * 3
  return s
}

/** Its own dice (mulberry32): the same agent, the same life, whatever the others do. */
function random(s: GazeState): number {
  s.seed = (s.seed + 0x6d2b79f5) >>> 0
  let t = s.seed
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

function wrap(a: number): number { return Math.atan2(Math.sin(a), Math.cos(a)) }
function clamp(v: number, limit: number): number { return Math.max(-limit, Math.min(limit, v)) }
function yawTo(input: GazeInput, p: GazePoint): number {
  return wrap(Math.atan2(p.x - input.head.x, p.z - input.head.z) - input.bodyYaw)
}
function flat(a: GazePoint, b: GazePoint): number { return Math.hypot(a.x - b.x, a.z - b.z) }

function pickNext(s: GazeState, input: GazeInput, distance: number): void {
  const dice = random(s)
  s.hold = 1.4 + random(s) * 3.6
  if (!input.busy) {
    if (dice < 0.3) {
      let seen = 0
      for (let i = 0; i < input.peers.length; i++) {
        const p = input.peers[i]
        const d = flat(p, input.head)
        if (!(d >= 0.3 && d <= GAZE.peerWithin) || Math.abs(yawTo(input, p)) > GAZE.maxYaw + 0.2) continue
        // Any one of those it can see, each as likely (reservoir of one).
        seen++
        if (random(s) * seen < 1) { s.peer.x = p.x; s.peer.y = p.y; s.peer.z = p.z }
      }
      if (seen) { s.kind = 'peer'; return }
    }
    if (dice < 0.62) {
      s.kind = 'around'
      s.aroundYaw = (random(s) * 2 - 1) * 0.85
      s.aroundPitch = random(s) * 0.26 - 0.12
      return
    }
    if (dice < 0.9 && distance < GAZE.ownerWithin) { s.kind = 'owner'; return }
  }
  s.kind = 'rest'
}

/** One frame: the head's yaw (left positive, like the body's) and pitch (up positive), relative to the body. */
export function stepGaze(s: GazeState, input: GazeInput, dt: number): GazeState {
  const step = Math.max(0, Math.min(dt, 0.1))
  if (step === 0) return s
  const distance = input.owner ? flat(input.owner, input.head) : Infinity

  // He walks up to it (or it was somewhere else a moment ago and he is suddenly here): it looks up, a beat later.
  const closing = Number.isFinite(s.ownerDistance) ? (s.ownerDistance - distance) / step : 0
  if (distance > GAZE.comeWithin + 1) s.greeted = s.unseen = false
  else if (!s.greeted && input.owner && distance < GAZE.comeWithin && (s.unseen || closing > GAZE.closing)) {
    s.unseen = Math.abs(yawTo(input, input.owner)) > GAZE.behind
    if (!s.unseen) {
      s.greeted = true
      s.notice = 0.12 + random(s) * 0.5
      s.welcome = 2.5 + random(s) * 3
    }
  }
  s.ownerDistance = distance
  if (s.notice > 0) s.notice -= step
  else if (s.welcome > 0) s.welcome -= step

  s.hold -= step
  let kind: GazeKind
  if (input.resting) kind = 'rest'
  else if (input.heading !== null) {
    kind = 'way'
    s.hold = Math.min(s.hold, 0.4)
  } else if (input.owner && ((input.engaged && distance < GAZE.ownerWithin) || (s.notice <= 0 && s.welcome > 0))) kind = 'owner'
  else {
    if (s.hold <= 0 || s.kind === 'way') pickNext(s, input, distance)
    kind = s.kind
  }
  if (kind === 'way') s.kind = 'way'

  let yaw = 0
  let pitch = 0
  const at = kind === 'owner' ? input.owner : kind === 'peer' ? s.peer : null
  if (at) {
    const off = yawTo(input, at)
    if (Math.abs(off) <= GAZE.behind) {
      yaw = off
      pitch = Math.atan2(at.y - input.head.y, Math.max(0.4, flat(at, input.head)))
    }
  } else if (kind === 'way') yaw = wrap((input.heading as number) - input.bodyYaw)
  else if (kind === 'around') { yaw = s.aroundYaw; pitch = s.aroundPitch }
  yaw = clamp(yaw, GAZE.maxYaw)
  pitch = clamp(pitch, GAZE.maxPitch)

  // A critically damped spring, in short steps so a slow frame cannot throw it past the target.
  const k = GAZE.spring
  for (let rest = step; rest > 1e-6; rest -= 0.02) {
    const h = Math.min(rest, 0.02)
    s.yawSpeed += (k * k * (yaw - s.yaw) - 2 * k * s.yawSpeed) * h
    s.pitchSpeed += (k * k * (pitch - s.pitch) - 2 * k * s.pitchSpeed) * h
    s.yaw += s.yawSpeed * h
    s.pitch += s.pitchSpeed * h
  }
  return s
}

// ─── who is where (the bodies write, the bodies read) ───────────────────────

interface Presence extends GazePoint {
  heading: number | null
  /** Distance, giving an already turning head a small advantage. Infinity out of view. */
  near: number
  /** It is one of the nearest: its head turns. */
  turns: boolean
}
const present = new Map<string, Presence>()
/** The same, to run through every frame without making anything. */
const list: Presence[] = []

function presence(id: string): Presence {
  let p = present.get(id)
  if (!p) {
    present.set(id, p = { x: NaN, y: NaN, z: NaN, heading: null, near: Infinity, turns: false })
    list.push(p)
  }
  return p
}

/** Which way this agent is going or about to go (the follower writes it every frame it is away from its desk). */
export function setAgentHeading(id: string, heading: number | null): void { presence(id).heading = heading }
export function agentHeading(id: string): number | null { return present.get(id)?.heading ?? null }
export function setAgentHead(id: string, x: number, y: number, z: number): void {
  const p = presence(id)
  p.x = x
  p.y = y
  p.z = z
}
export function forgetAgentPresence(id: string): void {
  const p = present.get(id)
  if (!p) return
  present.delete(id)
  list.splice(list.indexOf(p), 1)
}

let selectedAt = NaN
let reserved = 0

// Pick once, from the last complete frame. A nearer head drawn late cannot take the place of
// one that has already turned in this frame. At most eight scans, no sorting or new objects.
function chooseHeads(frame: number): void {
  selectedAt = frame
  for (let i = 0; i < list.length; i++) list[i].turns = false
  for (reserved = 0; reserved < GAZE.nearest; reserved++) {
    let best: Presence | null = null
    let distance = Infinity
    for (let i = 0; i < list.length; i++) {
      const p = list[i]
      // Exact ties retain the order in which the bodies arrived.
      if (p.near < distance) { best = p; distance = p.near }
    }
    if (!best) break
    best.turns = true
    best.near = Infinity
  }
  // Only bodies that draw again submit a distance for the next selection.
  for (let i = 0; i < list.length; i++) list[i].near = Infinity
}

export function headTurns(id: string, distance: number, frame: number): boolean {
  if (frame !== selectedAt) chooseHeads(frame)
  const p = presence(id)
  if (!Number.isFinite(distance)) { headRests(id); return false }
  // On first appearance there may be empty places. Filling them never displaces a chosen head.
  if (!p.turns && reserved < GAZE.nearest) { p.turns = true; reserved++ }
  p.near = p.turns ? distance * 0.9 : distance
  return p.turns
}
/** Out of view: it leaves its place to another. */
export function headRests(id: string): void {
  const p = present.get(id)
  if (p) { p.near = Infinity; p.turns = false }
}
/** Updated in place. Looking around needs neither a copy nor an iterator. */
export function agentHeads(): readonly GazePoint[] { return list }

/** A number for an id, for its reaction time, its dice and its place in a loop. */
export function lifeSeed(id: string): number {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  return h >>> 0
}
