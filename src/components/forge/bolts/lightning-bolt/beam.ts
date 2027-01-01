import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { LIGHTNING } from '../../../../../packages/oasis-room-server/src/lightning'
import { useOasisStore } from '@/store/oasisStore'
import { setPlayerSpellCasting } from '@/lib/player-avatar-runtime'
import { getPvpEnabled, sendPvpCast, sendPvpReportHit, type PvpRemoteBolt } from '@/lib/pvp-bridge'
import { noteRemoteCast } from '@/lib/remote-cast'
import { getVrGunRay } from '@/lib/vr-gun-ray'
import { freeMouseCasting, ndcFromEvent } from '@/lib/cursor-aim'
import { canCastBolt, randomId } from '../shared'
import { collectActorTargets, resolveCombatAim, worldImpactAlong, type CastRay } from '../aim'
import { segmentSphereEntry, type ActorTarget, type Vec3 } from '../flight'
import { supportsBoltDecal } from '../terrain-support'
import { getCastingHandWorld } from '../../combat-stance'

const spell = 'lightning-bolt'
const visualReach = 450
type World = Pick<ReturnType<typeof useOasisStore.getState>, 'isViewMode' | 'viewingWorldId' | 'activeWorldId'>
const displayedId = (s: World) => s.viewingWorldId ?? s.activeWorldId
type Cursor = { x: number; y: number } | null
type Source = 'mouse' | 'touch' | 'vr' | 'tap'
type View = { from: THREE.Vector3; to: THREE.Vector3; impact: boolean; expires: number; gesture?: number }
export type Beams = Map<string, View>
const vec = (v: THREE.Vector3): Vec3 => [v.x, v.y, v.z]

// Only the page has the actual prop and terrain meshes. Keep the end cap on
// the nearest surface even if two targets line up or a wall cuts the ray.
export function firstContact(origin: THREE.Vector3, direction: THREE.Vector3,
  wall: number | null, objectId: string | null, actors: ActorTarget[], skip?: string) {
  const o = vec(origin), d = vec(direction)
  let body: ActorTarget | null = null
  let distance = Math.min(wall ?? Infinity, visualReach)
  let target = wall !== null && wall <= LIGHTNING.reach ? objectId : null
  // A distant wall still catches the light. Only targets in combat range
  // can receive a hit or interrupt the beam as a body.
  let impact = wall !== null && wall <= visualReach
  for (const actor of actors) {
    if (actor.id === skip) continue
    const t = segmentSphereEntry(o, d, distance, actor.center, actor.radius)
    if (t !== null && t < distance && t < LIGHTNING.reach) {
      // The hit sphere can protrude through a thin wall or overlap the
      // caster. Do not tag a chest behind cover or behind the hand.
      const along = (actor.center[0] - o[0]) * d[0] + (actor.center[1] - o[1]) * d[1] + (actor.center[2] - o[2]) * d[2]
      if (along < 0 || (wall !== null && along > wall)) continue
      distance = t
      impact = true
      body = actor
      target = actor.id
    }
  }
  const to = origin.clone().addScaledVector(direction, distance)
  // The generous hit sphere extends well in front of a torso. Seat the
  // flash against the chest without moving the reported entry point.
  const surface = to.clone()
  if (body) {
    const centre = new THREE.Vector3(...body.center)
    const inset = Math.min(.54, (wall ?? Infinity) - distance, Math.max(0, centre.distanceTo(to) - .16))
    surface.addScaledVector(centre.sub(to).normalize(), inset)
  }
  return { target, impact, to, surface }
}

export function useLightning(enabled: boolean, pay: () => boolean, hit: (id: string, at: Vec3) => void) {
  const { camera, gl, scene } = useThree()
  const beams = useRef<Beams>(new Map()).current
  const held = useRef<{ source: Source; cursor: Cursor; gesture: number } | null>(null)
  const next = useRef(0)
  const initial = useOasisStore.getState()
  const visit = useRef({ view: initial.isViewMode, id: displayedId(initial) })

  function stop() {
    if (!held.current) return
    held.current = null
    beams.delete('')
    setPlayerSpellCasting(false)
  }
  // A read-only visit leaves activeWorldId pointing at home. Invalidate
  // every trail, including remote pulses and taps with no held trigger.
  function syncVisit(s: World) {
    const id = displayedId(s)
    if (visit.current.view === s.isViewMode && visit.current.id === id) return
    visit.current = { view: s.isViewMode, id }
    stop()
    beams.clear()
  }
  function update(now: number, ray?: CastRay | null) {
    const press = held.current
    if (!press) return
    const s = useOasisStore.getState()
    if (!enabled || document.hidden || !canCastBolt() ||
        (press.source !== 'tap' && s.selectedSpellId !== spell)) return stop()
    if (press.source === 'vr') {
      ray = getVrGunRay()
      if (!ray) return stop()
    }
    const due = now >= next.current
    if (due && !pay()) return stop()
    if (now >= press.gesture) {
      window.dispatchEvent(new CustomEvent('oasis:cast-gesture', { detail: { spell, ms: 780 } }))
      press.gesture = now + 780
    }
    // A held controller starts at the tip itself. It has no projectile lead.
    const aim = ray ? null : resolveCombatAim(camera, scene, visualReach, press.cursor, null, supportsBoltDecal)
    const origin = ray?.origin ?? aim!.origin, direction = ray?.direction ?? aim!.direction
    const wall = ray ? worldImpactAlong(scene, origin, direction, visualReach, supportsBoltDecal) : null
    const end = firstContact(origin, direction, aim?.impactDistance ?? wall?.distance ?? null,
      aim?.impactObjectId ?? wall?.objectId ?? null, collectActorTargets(true))
    const palm = aim?.fromHand && getCastingHandWorld(new THREE.Vector3())
    const from = palm && palm.distanceToSquared(origin) < 2.25 ? palm : origin
    beams.set('', { from, to: end.surface, impact: end.impact, expires: now + LIGHTNING.intervalMs })
    if (!due) return
    next.current = (now - next.current > 30 ? now : next.current) + LIGHTNING.intervalMs
    const id = randomId()
    if (getPvpEnabled()) {
      sendPvpCast({ spell, design: 'A', ox: origin.x, oy: origin.y, oz: origin.z,
        dx: direction.x, dy: direction.y, dz: direction.z, speed: 100, damage: LIGHTNING.damage,
        seed: Math.floor(Math.random() * 0xffffffff), clientPredictionId: id })
      if (end.target?.startsWith('pvp:')) sendPvpReportHit({
        boltId: id, victimSessionId: end.target.slice(4), x: end.to.x, y: end.to.y, z: end.to.z,
      })
    }
    if (end.target && !end.target.startsWith('pvp:')) hit(end.target, vec(end.to))
    window.dispatchEvent(new CustomEvent('oasis:spell-cast', { detail: { spell, damage: LIGHTNING.damage, direction: vec(direction) } }))
  }
  const start = (source: Source, cursor: Cursor = null, ray?: CastRay | null) => {
    const now = performance.now()
    syncVisit(useOasisStore.getState())
    if (held.current || (now < next.current && source === 'tap') || !enabled || !canCastBolt()) return
    held.current = { source, cursor, gesture: 0 }
    setPlayerSpellCasting(true)
    if (now >= next.current) update(now, ray)
    if (source === 'tap') {
      held.current = null
      setPlayerSpellCasting(false)
    }
  }
  function peer(bolt: PvpRemoteBolt) {
    syncVisit(useOasisStore.getState())
    const from = new THREE.Vector3(...bolt.origin)
    const d = new THREE.Vector3(...bolt.direction).normalize()
    const wall = worldImpactAlong(scene, from, d, visualReach, supportsBoltDecal)
    const end = firstContact(from, d, wall?.distance ?? null, wall?.objectId ?? null,
      collectActorTargets(false), 'pvp:' + bolt.casterSessionId)
    const now = performance.now()
    const previous = beams.get(bolt.casterSessionId)
    let gesture = previous?.gesture ?? 0
    if (now >= gesture) {
      noteRemoteCast(bolt.casterSessionId, bolt.spell, bolt.direction)
      gesture = now + 700
    }
    beams.set(bolt.casterSessionId, { from, to: end.surface, impact: end.impact, expires: now + LIGHTNING.leaseMs, gesture })
  }

  const latest = useRef(start)
  latest.current = start
  useEffect(() => {
    // A round trip within one frame must end the old press too.
    const unsubscribe = useOasisStore.subscribe?.(syncVisit)
    const trigger = (e: Event) => {
      const { down, vr } = (e as CustomEvent).detail
      if (down) latest.current(vr ? 'vr' : 'touch')
      else stop()
    }
    const move = (e: PointerEvent) => {
      if (held.current?.source !== 'mouse' || e.pointerType === 'touch') return
      held.current.cursor = freeMouseCasting() ? ndcFromEvent(e, gl.domElement.getBoundingClientRect()) : null
    }
    const release = (e: MouseEvent) => { if (held.current?.source === 'mouse' && e.button === 0) stop() }
    const hide = () => { if (document.hidden) stop() }
    window.addEventListener('oasis:lightning-trigger', trigger)
    window.addEventListener('pointermove', move, true)
    window.addEventListener('mouseup', release, true)
    window.addEventListener('pointerup', release, true)
    window.addEventListener('pointercancel', stop, true)
    window.addEventListener('blur', stop)
    document.addEventListener('visibilitychange', hide)
    return () => {
      unsubscribe?.()
      stop()
      beams.clear()
      window.removeEventListener('oasis:lightning-trigger', trigger)
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('mouseup', release, true)
      window.removeEventListener('pointerup', release, true)
      window.removeEventListener('pointercancel', stop, true)
      window.removeEventListener('blur', stop)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [beams, gl, enabled])
  useFrame(() => {
    if (!held.current && !beams.size) return
    syncVisit(useOasisStore.getState())
    const now = performance.now()
    for (const [id, b] of beams) if (b.expires < now || (id && !getPvpEnabled())) beams.delete(id)
    if (held.current && (now >= next.current || beams.has(''))) update(now)
  })
  return { beams, start, peer }
}
