// ░▒▓ BODY TURNS — the agents next to you get their bodies first, the others while the picture runs smoothly ▓▒░
// A village opens with forty bodies of 1 to 14 MB. All started at once, and reading them (one thread) finished in no
// order at all: in Oasis Dusk the agent 38 m away had its body at 5.9 s, the one 2 m away at 8.0 s (Perf, 27 Dec). Then
// the near ones came first and all others together after them: nearly every frame was slow until the last one stood, 13
// of 22 seconds (28 Dec). Now, until its turn each shows its stand-in, and the order is (Anorakdev, 28 Dec):
//   1. whoever you deal with (it comes to you, speaks, is open in front of you): at once, wherever it stands;
//   2. the near ones, a few at a time, the nearest first;
//   3. those in view, one at a time, the next when the picture ran smoothly for a moment, or anyway after two seconds;
//   4. those out of view, one at a time while you stand still and it runs smoothly, or anyway after a minute.
// Who is in view is asked at every pick: turn round, and the ones you see now are next, a few at a time like the near
// ones and without waiting for a smooth picture: one by one they took 15 to 20 s after a quick turn (28 Dec). No React here.

import { getPlayerAvatarPose } from '../player-avatar-runtime'

/** Near bodies loading at the same time: enough to have the next one ready while one is read, few enough to keep the order. */
export const BODY_TURNS_AT_ONCE = 3
/** A body that takes longer than this (a file that never answers) gives its place away. */
export const BODY_TURN_MAX_MS = 6000
/** An agent this close (metres) is one you see well when the world opens. */
export const NEAR_BODY_M = 12
/** A frame longer than this is one you feel; the next body waits until none was for SMOOTH_MS. */
export const SLOW_FRAME_MS = 50
export const SMOOTH_MS = 200
/** On a computer that never gets smooth, the next one in view starts this long after the last. */
export const SEEN_BODY_WAIT_MS = 2000
/** Out of view: you stand still for this long, or it has waited for UNSEEN_BODY_WAIT_MS. */
export const STILL_MS = 1500
export const UNSEEN_BODY_WAIT_MS = 60_000
/** How often the line is looked at while somebody waits in it. */
export const BODY_TURNS_LOOK_MS = 250

/** Where a body would stand: metres to the player (Infinity: nobody knows yet), and whether the camera sees that place. */
export interface BodySpot { metres: number; seen: boolean }
type Place = () => BodySpot
interface Turn {
  place: Place; state: 'waiting' | 'loading' | 'in'; since: number; far: boolean
  /** It was out of view once the near ones stood: seen now, you turned to it. */
  hidden: boolean
  ready: Promise<void>; go: () => void; timer?: ReturnType<typeof setTimeout>
}

export class BodyTurns {
  private turns = new Map<string, Turn>()
  private wanted = new Set<string>()
  private listeners = new Set<() => void>()
  private picking = false
  private looking: ReturnType<typeof setInterval> | null = null
  private frameLoop = 0
  private lastFrameAt = -Infinity
  private lastSlowAt = -Infinity
  private lastFarAt = -Infinity

  /** `stillFor`: how long the player has not moved, in ms. */
  constructor(private readonly stillFor: () => number = () => 0, private readonly atOnce = BODY_TURNS_AT_ONCE, private readonly maxMs = BODY_TURN_MAX_MS) {}

  /** What this body has to wait for, or null when it may load. `place` is asked at every pick. */
  wait(key: string, place: Place): Promise<void> | null {
    let turn = this.turns.get(key)
    if (!turn) {
      let go = () => {}
      const ready = new Promise<void>(resolve => { go = resolve })
      turn = { place, state: 'waiting', since: performance.now(), far: false, hidden: false, ready, go }
      this.turns.set(key, turn)
      if (this.wanted.has(key)) this.start(turn)
      else { this.look(); this.pickSoon() }
    }
    return turn.state === 'waiting' ? turn.ready : null
  }

  /** The player deals with this one now (or no longer does): its body does not wait for a turn. */
  want(key: string, on: boolean): void {
    if (!on) { this.wanted.delete(key); return }
    this.wanted.add(key)
    const turn = this.turns.get(key)
    if (turn?.state === 'waiting') this.start(turn)
  }

  /** Its body stands there. */
  arrived(key: string): void {
    const turn = this.turns.get(key)
    if (!turn || turn.state === 'in') return
    this.finish(turn)
  }

  /** The agent left, or changed its body: its place is free. */
  leave(key: string): void {
    this.wanted.delete(key)
    const turn = this.turns.get(key)
    if (!turn) return
    this.turns.delete(key)
    this.finish(turn)
  }

  /** How many bodies within `metres` are still on their way. */
  nearLeft(metres = NEAR_BODY_M): number {
    let left = 0
    for (const turn of this.turns.values()) if (turn.state !== 'in' && turn.place().metres <= metres) left++
    return left
  }

  /** Called whenever a body came in or was asked for. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** A frame of the page took this long (the page's own loop calls it while somebody waits). */
  noteFrame(ms: number): void {
    this.lastFrameAt = performance.now()
    if (ms > SLOW_FRAME_MS) this.lastSlowAt = this.lastFrameAt
  }

  private smooth(now: number): boolean {
    return now - this.lastFrameAt < SMOOTH_MS && now - this.lastSlowAt >= SMOOTH_MS
  }

  private start(turn: Turn): void {
    turn.state = 'loading'
    turn.timer = setTimeout(() => this.finish(turn), this.maxMs)
    turn.go()
  }

  private finish(turn: Turn): void {
    clearTimeout(turn.timer)
    turn.state = 'in'
    turn.go()
    this.lastSlowAt = Math.max(this.lastSlowAt, performance.now()) // what it costs to show it comes in the next frames
    this.pickSoon()
    this.listeners.forEach(listener => listener())
  }

  /** After this moment's work: everybody who mounts together is in the line before the first one is picked. */
  private pickSoon(): void {
    if (this.picking) return
    this.picking = true
    setTimeout(() => { this.picking = false; this.pick() }, 0)
  }

  /** While somebody waits: a look a few times a second, and the length of every frame. */
  private look(): void {
    if (this.looking !== null) return
    this.looking = setInterval(() => this.pick(), BODY_TURNS_LOOK_MS)
    if (typeof requestAnimationFrame !== 'function') return
    let last = 0
    const frame = (at: number) => {
      if (last) this.noteFrame(at - last)
      last = at
      this.frameLoop = requestAnimationFrame(frame)
    }
    this.frameLoop = requestAnimationFrame(frame)
  }

  private rest(): void {
    if (this.looking === null) return
    clearInterval(this.looking)
    this.looking = null
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.frameLoop)
  }

  private pick(): void {
    const now = performance.now()
    let nearLoading = 0
    let farLoading = 0
    const near: { turn: Turn; m: number }[] = []
    const far: { turn: Turn; m: number; seen: boolean }[] = []
    for (const turn of this.turns.values()) {
      if (turn.state === 'in') continue
      if (turn.state === 'loading' && turn.far) { farLoading++; continue }
      const { metres: m, seen } = turn.place()
      const isNear = m <= NEAR_BODY_M || m === Infinity // not placed yet: it may turn out to be near
      if (turn.state === 'loading') { if (isNear) nearLoading++ }
      else if (isNear) near.push({ turn, m })
      else far.push({ turn, m, seen })
    }
    near.sort((a, b) => a.m - b.m)
    // A near one never waits for far ones that started before it came near.
    for (const { turn } of near.slice(0, Math.max(0, this.atOnce - nearLoading))) { this.start(turn); nearLoading++ }
    if (nearLoading > 0) this.lastFarAt = now
    else if (far.length) this.pickFar(far, farLoading, now)
    if (near.every(({ turn }) => turn.state !== 'waiting') && far.every(({ turn }) => turn.state !== 'waiting')) this.rest()
    this.listeners.forEach(listener => listener())
  }

  private pickFar(far: { turn: Turn; m: number; seen: boolean }[], loading: number, now: number): void {
    far.sort((a, b) => Number(b.seen) - Number(a.seen) || a.m - b.m)
    for (const { turn, seen } of far) if (!seen) turn.hidden = true
    const turnedTo = far.filter(({ turn, seen }) => seen && turn.hidden)
    if (turnedTo.length) {
      for (const { turn } of turnedTo.slice(0, Math.max(0, this.atOnce - loading))) this.startFar(turn, now)
      return
    }
    const calm = loading === 0 && this.smooth(now)
    const due = now - this.lastFarAt >= SEEN_BODY_WAIT_MS
    let next: Turn | undefined
    if (far[0].seen) next = calm || due ? far[0].turn : undefined
    else if (calm && this.stillFor() >= STILL_MS) next = far[0].turn
    else if (loading === 0 && due) next = far.find(({ turn }) => now - turn.since >= UNSEEN_BODY_WAIT_MS)?.turn
    if (next) this.startFar(next, now)
  }

  private startFar(turn: Turn, now: number): void {
    turn.far = true
    this.lastFarAt = now
    this.start(turn)
  }
}

let stoodAt: readonly number[] | null = null
let stoodSince = 0
/** How long the player has stood in one place (looking round counts as standing). */
function playerStillFor(): number {
  const at = getPlayerAvatarPose()?.position ?? null
  const now = performance.now()
  if (!at || !stoodAt || Math.hypot(at[0] - stoodAt[0], at[1] - stoodAt[1], at[2] - stoodAt[2]) > 0.1) { stoodAt = at; stoodSince = now }
  return now - stoodSince
}

export const bodyTurns = new BodyTurns(playerStillFor)
