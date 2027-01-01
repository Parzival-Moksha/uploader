/**
 * Fights between the people of one Online World, while its owner has PvP on (collab-hub.ts keeps one of these a room).
 *
 * The room decides: a page says "I cast this", "it struck them", "this round struck them", and the numbers are ours.
 * Damage a page claims is not even read. Health is the room's own, 100 for everybody, never anybody's profile.
 * The rules are the party's (rooms/WorldRoom.ts): at 0 somebody is knocked down, lies six seconds and gets up where
 * they fell with full health; nothing is lost. The bolt itself flies on every page; the caster's page reports where it
 * struck, and that is taken only for a bolt of their own that could have come that far by now.
 * With PvP off nothing here answers, everybody is up and whole. Who is out of it (a ghost, a seat without a place yet)
 * the hub says by handing no place for them.
 */
import { acceptPulse, beamHit, LIGHTNING, validBeamStart } from './lightning.js'

export const COMBAT = {
  hp: 100,
  /** What a village agent takes as well: a bolt 25, a rifle round 8. */
  boltDamage: 25,
  shotDamage: 8,
  downMs: 6000,
  /** Somebody down may get up themselves after this. */
  standUpAfterMs: 1000,
  /** Health comes back this long after the last hit, all of it. */
  healAfterMs: 20_000,
  castsPerSecond: 4,
  castBurst: 6,
  shotsPerSecond: 14,
  shotBurst: 8,
  /** A bolt's flight, and what the network may add to a report. */
  boltTtlMs: 3500,
  lateMs: 250,
  maxDistanceM: 90,
  /** The hand is this near its body (a fast flyer's place is a moment old). */
  handM: 10,
  /** How far a body may have moved from where the room last heard it. */
  slackM: 2,
  chestM: 1.05,
  /** Legacy projectile hit limit. A beam always stops at its first hit. */
  strikesPerBolt: 3,
} as const

export type Vec3 = [number, number, number]
/** Where somebody is; null when they take no part (gone, a ghost, no place yet). */
export type PlaceOf = (sid: string) => Vec3 | null

export interface BoltFrame { t: 'bolt'; from: string; id: string; spell: string; design: string; o: Vec3; d: Vec3; speed: number; seed: number; h?: Vec3 }
export interface HitFrame { t: 'hit'; from: string; sid: string; at: Vec3; src: Vec3; damage: number; hp: number; down: boolean; weapon: string; downMs: number }
export interface UpFrame { t: 'up'; sid: string }

const SPELLS: ReadonlySet<unknown> = new Set(['firebolt', 'lightning-bolt', 'ice-bolt'])
const DESIGNS: ReadonlySet<unknown> = new Set(['A', 'B', 'C', 'D'])
const ID = /^[A-Za-z0-9_-]{1,64}$/

interface Bolt { from: string; spell: string; o: Vec3; d: Vec3; speed: number; at: number; struck: Set<string> }
interface Fighter { hp: number; downAt: number | null; hitAt: number; bolts: Map<string, Bolt>; casts: Bucket; shots: Bucket; beam: { next: number } }
interface Bucket { left: number; at: number }

const round = (n: number) => Math.round(n * 1000) / 1000
const distance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const chest = (p: Vec3): Vec3 => [p[0], round(p[1] + COMBAT.chestM), p[2]]

function vec(raw: unknown): Vec3 | null {
  if (!Array.isArray(raw) || raw.length !== 3 || !raw.every(n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 6000)) return null
  return [round(raw[0]), round(raw[1]), round(raw[2])]
}

function take(bucket: Bucket, now: number, perSecond: number, burst: number): boolean {
  bucket.left = Math.min(burst, bucket.left + (Math.max(0, now - bucket.at) / 1000) * perSecond)
  bucket.at = now
  if (bucket.left < 1) return false
  bucket.left -= 1
  return true
}

export class CollabCombat {
  private readonly fighters = new Map<string, Fighter>()

  constructor(private readonly now: () => number, private enabled = false) {}

  get on(): boolean { return this.enabled }

  /** The owner's switch. Any change starts from nothing: the fights so far are over. True when it changed. */
  setOn(on: boolean): boolean {
    if (on === this.enabled) return false
    this.enabled = on
    this.fighters.clear()
    return true
  }

  /** A seat that left: whoever comes back starts whole. */
  forget(sid: string): void { this.fighters.delete(sid) }

  /** A bolt leaves the hand of `sid`. The frame for the others, or null. */
  cast(sid: string, raw: Record<string, unknown>, placeOf: PlaceOf): BoltFrame | null {
    const place = this.enabled ? placeOf(sid) : null
    if (!place || !SPELLS.has(raw.spell) || typeof raw.id !== 'string' || !ID.test(raw.id)) return null
    const o = vec(raw.o)
    const toward = vec(raw.d)
    const length = toward ? Math.hypot(...toward) : 0
    if (!o || !toward || length < 0.01 || distance(o, place) > COMBAT.handM) return null
    const now = this.now()
    const me = this.fighter(sid)
    if (me.downAt !== null || me.bolts.has(raw.id)) return null
    const beam = raw.spell === 'lightning-bolt'
    const d: Vec3 = [round(toward[0] / length), round(toward[1] / length), round(toward[2] / length)]
    if (beam ? !validBeamStart(o, d, place) || !acceptPulse(me.beam, now)
      : !take(me.casts, now, COMBAT.castsPerSecond, COMBAT.castBurst)) return null
    const speed = typeof raw.speed === 'number' && Number.isFinite(raw.speed) ? Math.max(1, Math.min(100, raw.speed)) : 24
    const seed = typeof raw.seed === 'number' && Number.isFinite(raw.seed) ? Math.floor(Math.abs(raw.seed)) % 0xffffffff : 0
    const spell = raw.spell as string
    // A tip further than 1 m from the start is no hand. The lead is 0.75 m at most; a farther point would draw the bolt across the map.
    const h = vec(raw.h)
    const hand = h && distance(h, o) <= 1 ? h : null
    for (const [id, bolt] of me.bolts) if (now - bolt.at > COMBAT.boltTtlMs + COMBAT.lateMs) me.bolts.delete(id)
    me.bolts.set(raw.id, { from: sid, spell, o, d, speed, at: now, struck: new Set() })
    return {
      t: 'bolt', from: sid, id: raw.id, spell, design: DESIGNS.has(raw.design) ? raw.design as string : 'A',
      o, d, speed, seed,
      ...(hand ? { h: hand } : {}),
    }
  }

  /** The caster's page saw its bolt strike somebody. */
  hit(sid: string, raw: Record<string, unknown>, placeOf: PlaceOf, seats: Iterable<string> = []): HitFrame | null {
    if (!this.enabled || typeof raw.bolt !== 'string' || typeof raw.sid !== 'string' || raw.sid === sid) return null
    // A bolt already in the air still strikes when its caster has been knocked down since.
    const bolt = this.fighters.get(sid)?.bolts.get(raw.bolt)
    const from = placeOf(sid)
    const victim = placeOf(raw.sid)
    if (!bolt || !from || !victim || bolt.struck.has(raw.sid) || bolt.struck.size >= COMBAT.strikesPerBolt) return null
    const age = this.now() - bolt.at
    if (age > COMBAT.boltTtlMs + COMBAT.lateMs) return null
    if (bolt.spell === 'lightning-bolt') {
      if (bolt.struck.size || this.fighter(sid).downAt !== null ||
        !beamHit(bolt.o, bolt.d, victim, age, seats, id =>
          id === sid || id === raw.sid || this.fighters.get(id)?.downAt != null ? null : placeOf(id))) return null
      bolt.struck.add(raw.sid)
      return this.wound(sid, raw.sid, victim, from, LIGHTNING.damage, bolt.spell, raw.at)
    }
    const reach = Math.min(COMBAT.maxDistanceM, (bolt.speed * (age + COMBAT.lateMs)) / 1000 + COMBAT.slackM)
    if (distance(chest(victim), bolt.o) > reach) return null
    const frame = this.wound(sid, raw.sid, victim, from, COMBAT.boltDamage, bolt.spell, raw.at)
    if (frame) bolt.struck.add(raw.sid)
    return frame
  }

  /** A rifle round that struck somebody (a round has no flight: page and room see the same moment). */
  shot(sid: string, raw: Record<string, unknown>, placeOf: PlaceOf): HitFrame | null {
    if (!this.enabled || typeof raw.sid !== 'string' || raw.sid === sid) return null
    const from = placeOf(sid)
    const victim = placeOf(raw.sid)
    if (!from || !victim || distance(from, victim) > COMBAT.maxDistanceM) return null
    const me = this.fighter(sid)
    if (me.downAt !== null || !take(me.shots, this.now(), COMBAT.shotsPerSecond, COMBAT.shotBurst)) return null
    return this.wound(sid, raw.sid, victim, from, COMBAT.shotDamage, 'machine-gun', raw.at)
  }

  /** Somebody down gets up early. */
  standUp(sid: string): UpFrame | null {
    const me = this.fighters.get(sid)
    if (!me || me.downAt === null || this.now() - me.downAt < COMBAT.standUpAfterMs) return null
    this.whole(me)
    return { t: 'up', sid }
  }

  /** The clock: who gets up now, and whether anybody's health came back. */
  tick(): { up: UpFrame[]; healed: boolean } {
    const up: UpFrame[] = []
    let healed = false
    const now = this.now()
    for (const [sid, f] of this.fighters) {
      if (f.downAt !== null) {
        if (now - f.downAt >= COMBAT.downMs) { this.whole(f); up.push({ t: 'up', sid }) }
      } else if (f.hp < COMBAT.hp && now - f.hitAt >= COMBAT.healAfterMs) { this.whole(f); healed = true }
    }
    return { up, healed }
  }

  /** What the players list says of a seat: nothing for somebody whole. */
  row(sid: string): { hp?: number; down?: true } {
    const f = this.fighters.get(sid)
    if (!f || f.hp >= COMBAT.hp) return {}
    return { hp: f.hp, ...(f.downAt !== null ? { down: true as const } : {}) }
  }

  private fighter(sid: string): Fighter {
    let f = this.fighters.get(sid)
    if (!f) {
      const at = this.now()
      f = { hp: COMBAT.hp, downAt: null, hitAt: 0, beam: { next: 0 }, bolts: new Map(), casts: { left: COMBAT.castBurst, at }, shots: { left: COMBAT.shotBurst, at } }
      this.fighters.set(sid, f)
    }
    return f
  }

  private whole(f: Fighter): void { f.hp = COMBAT.hp; f.downAt = null }

  private wound(from: string, sid: string, victim: Vec3, src: Vec3, amount: number, weapon: string, claimed: unknown): HitFrame | null {
    const them = this.fighter(sid)
    if (them.downAt !== null) return null
    const now = this.now()
    const damage = Math.min(them.hp, amount)
    them.hp -= damage
    them.hitAt = now
    if (them.hp <= 0) them.downAt = now
    const middle = chest(victim)
    const at = vec(claimed)
    return {
      t: 'hit', from, sid, at: at && distance(at, middle) <= COMBAT.slackM ? at : middle, src: chest(src),
      damage, hp: them.hp, down: them.downAt !== null, weapon, downMs: COMBAT.downMs,
    }
  }
}
