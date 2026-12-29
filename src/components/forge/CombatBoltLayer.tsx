// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// COMBAT-BOLT LAYER — firebolt, lightning bolt, ice bolt.
//
// One path for every spell and design:
//   aim (bolts/aim.ts)       the crosshair ray into the real scene: where it leaves, where it goes,
//                            what it will hit. Taken the instant the button goes down.
//   flight (bolts/flight.ts) one projectile list for every flying design; the world surface is
//                            known from the aim, moving actors are tested on the way.
//   look (bolts/<spell>/*)   each design only draws: projectile, trail, impact.
//   sound (bolts/bolt-audio) the cast in the caster's ear, the impact where it lands.
// Mana: the cast does not wait for the server. It spends from what the client knows (mana
// refills on its own, 2 a second), fires at once, and the server records it behind.
//
// Listens for oasis:cast-firebolt (LMB, mobile Fire: casts the armed spell),
// oasis:cast-lightning-bolt and oasis:cast-ice-bolt (cast that spell).
// Lightning A (plasma) is instant along the aim; lightning D (thunderbolt) strikes from the sky
// at the aimed point.
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

'use client'

import { DRAWN_AT_ONCE } from '@/lib/forge/scene-warmup-parts'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'

import { PLAYER_BASE_STATS } from '@/lib/player-progression'
import { beginManaSpend, holdManaSpend, manaNow, manaViewFromVitals, queueManaSpend, settleManaSpend, type ManaView, type VitalsDetail } from '@/lib/mana-view'
import { preloadSound, useAudioManager } from '@/lib/audio-manager'
import { setPlayerSpellCasting } from '@/lib/player-avatar-runtime'
import { preloadSpellSoundManifest, spellSoundFor, spellSoundUrlsFor } from '@/lib/spell-sounds'
import { useWorldWalkable } from '@/lib/ui-kit/image-pool'
import { loadAnimationClip } from '@/lib/forge/animation-library'
import { scheduleIdleWork } from '@/lib/schedule-idle-work'
import { precompileArrivalShaders } from '@/lib/forge/scene-warmup'
import { questWorldLoaded } from '@/lib/first-quests/quiet-worlds'
import { castGestureFor } from './combat-stance'
import { useOasisStore } from '@/store/oasisStore'
import { getPvpEnabled, onHitAward, onRemoteBolt, sendPvpCast, sendPvpReportHit, type PvpHitAwardEvent, type PvpRemoteBolt } from '@/lib/pvp-bridge'
import { VILLAGE_TARGET_PREFIX, damageVillageAgent } from '@/lib/village/village-combat'
import { noteIceHit } from '@/lib/forge/ice-chill'
import { hitFirstMinuteDummy, isFirstMinuteTarget } from '@/lib/first-minute'
import type { OasisSettings } from '@/components/scene-lib/types'
import { isProbablyMobileDevice } from '@/lib/mobile-controls'
import { isTouchInput } from '@/lib/touch-look'

import {
  BOLT_CAST_ANIMATION_MS,
  BOLT_DEFAULT_COOLDOWN_MS,
  BOLT_EXPLOSION_TTL_S,
  canCastBolt,
  isQuestFireboltTarget,
  isTypingTarget,
  labelForFireboltTarget,
  randomId,
  recordQuestTargetHit,
} from './bolts/shared'
import type { CombatSpellId, SpellCastResponse } from './bolts/types'
import { castRayFromDetail, collectActorTargets, resolveCombatAim, strikePointFor, worldImpactAlong, type CastRay, type CombatAim } from './bolts/aim'
import { BOLT_MAX_RANGE_M, createBolt, segmentSphereEntry, stepBolt, type ActorTarget, type FlyingBolt, type Vec3 } from './bolts/flight'
import { ImpactFx, type ImpactFxKind } from './impact-fx/ImpactFx'
import { noteRemoteCast } from '@/lib/remote-cast'
import { playBoltSound, preloadBoltSounds } from './bolts/bolt-audio'

// Firebolt designs
import {
  COMET_TRAIL_SPACING_M, COMET_SMOKE_TTL_S,
  CometTailExplosionMesh, CometTailHitMarkerMesh, CometTailMesh, CometTailSmokePuffMesh,
  type CometTailExplosion, type CometTailHitMarker, type CometTailSmokePuff,
} from './bolts/firebolt/comet-tail'
import {
  SOLAR_TRAIL_SPACING_M, SolarFlareExplosionMesh, SolarFlareMesh, SolarFlareTrailMesh,
  type SolarFlareExplosion, type SolarFlareTrailPuff,
} from './bolts/firebolt/solar-flare'
import {
  PHOENIX_TRAIL_SPACING_M, PhoenixEmberMesh, PhoenixExplosionMesh, PhoenixFeatherMesh,
  type PhoenixEmber, type PhoenixExplosion,
} from './bolts/firebolt/phoenix-feather'
import { BoltSmoke, emitBoltSmoke, endBoltSmoke } from './bolts/firebolt/bolt-smoke'
import { FLOP_PARTICLE_SHARE } from '@/lib/flop-saver'
import { useFlopCaps } from '@/lib/use-flop-caps'
// Lightning designs
import {
  PlasmaFilamentImpactMesh, PlasmaFilamentMesh, buildPlasmaBolt,
  type PlasmaFilamentBolt, type PlasmaFilamentImpact,
} from './bolts/lightning-bolt/plasma-filament'
import {
  TeslaCoilImpactMesh, TeslaCoilMesh, TeslaCoilTrailMesh,
  type TeslaCoilImpact, type TeslaCoilTrailPuff,
} from './bolts/lightning-bolt/tesla-coil'
import {
  THUNDERBOLT_TELEGRAPH_S, THUNDERBOLT_TTL_S, ThunderboltImpactMesh, ThunderboltMesh, buildThunderbolt, thunderboltPhase,
  type ThunderboltImpact, type ThunderboltStrike,
} from './bolts/lightning-bolt/thunderbolt'
// Ice designs
import {
  CRYSTAL_TRAIL_SPACING_M, CrystalSpearImpactMesh, CrystalSpearMesh, CrystalSpearTrailFlakeMesh,
  type CrystalSpearImpact, type CrystalSpearTrailFlake,
} from './bolts/ice-bolt/crystal-spear'
import {
  FROZEN_TRAIL_SPACING_M, FrozenFlameImpactMesh, FrozenFlameMesh, FrozenFlameSnowflakeMesh,
  type FrozenFlameImpact, type FrozenFlameSnowflake,
} from './bolts/ice-bolt/frozen-flame'
import {
  BOREAL_TRAIL_SPACING_M, BorealSpiralGlyphMesh, BorealSpiralImpactMesh, BorealSpiralMesh,
  type BorealSpiralGlyph, type BorealSpiralImpact,
} from './bolts/ice-bolt/boreal-spiral'
import { cursorAimNdc, freeMouseCasting, ndcFromEvent, setCursorAim } from '@/lib/cursor-aim'
import { isFreeMouseHeld } from '@/lib/free-mouse-turn'

// ─═̷─═̷─🔮 SPELLS AND DESIGNS ─═̷─═̷─🔮
type FlightKind = 'comet' | 'solar' | 'phoenix' | 'tesla' | 'crystal' | 'frozen' | 'boreal'

/** Which flying look a spell + design letter is; null for the non-flying lightning designs (A plasma, D thunderbolt).
 *  Lightning C (Storm Lance) is deleted (the owner, 5 Dec): a saved or remote 'C' plays as A. */
function flightKindFor(spell: CombatSpellId, design: string): FlightKind | null {
  const d = (design || 'A').toUpperCase()
  if (spell === 'firebolt') return d === 'B' ? 'solar' : d === 'C' ? 'phoenix' : 'comet'
  if (spell === 'ice-bolt') return d === 'B' ? 'frozen' : d === 'C' ? 'boreal' : 'crystal'
  if (d === 'B') return 'tesla'
  return null
}

function combatBoltSpell(selected: string | null): CombatSpellId | null {
  return selected === 'firebolt' || selected === 'lightning-bolt' || selected === 'ice-bolt' ? selected : null
}

function resolveActiveSpell(): CombatSpellId | null {
  return combatBoltSpell(useOasisStore.getState().selectedSpellId)
}

/** Each spell's designs (the Bolt lab's letters). */
const DESIGNS: Record<CombatSpellId, string[]> = { 'firebolt': ['A', 'B', 'C'], 'lightning-bolt': ['A', 'B', 'D'], 'ice-bolt': ['A', 'B', 'C'] }
function designFor(spell: CombatSpellId, settings: OasisSettings): string {
  // Random each cast unless the Bolt lab says otherwise (the owner, 5 Dec: 'each bolt could be a random bolt').
  if (settings.boltDesignRandom !== false) {
    const list = DESIGNS[spell]
    return list[Math.floor(Math.random() * list.length)]
  }
  return spell === 'firebolt' ? settings.fireboltDesign : spell === 'lightning-bolt' ? settings.lightningBoltDesign : settings.iceBoltDesign
}

/**
 * A cast's time, and where in it the bolt leaves the hand (the owner, 5 Dec: firing five a second the throw started
 * over each time; 'I don't think it should be possible to launch infinite fire bolts... it's a more exciting battle if
 * it's limited'). One throw per bolt, played at the speed that fits this time; a click during it is kept for when it ends.
 */
const CAST_INTERVAL_MS: Record<CombatSpellId, number> = { 'firebolt': 550, 'lightning-bolt': 450, 'ice-bolt': 500 }
const RELEASE_FRACTION = 0.35

type TrailFx =
  | ({ kind: 'comet' } & CometTailSmokePuff)
  | ({ kind: 'solar' } & SolarFlareTrailPuff)
  | ({ kind: 'phoenix' } & PhoenixEmber)
  | ({ kind: 'tesla' } & TeslaCoilTrailPuff)
  | ({ kind: 'crystal' } & CrystalSpearTrailFlake)
  | ({ kind: 'frozen' } & FrozenFlameSnowflake)
  | ({ kind: 'boreal' } & BorealSpiralGlyph)

type ImpactFx =
  | ({ kind: 'comet' } & CometTailExplosion)
  | ({ kind: 'solar' } & SolarFlareExplosion)
  | ({ kind: 'phoenix' } & PhoenixExplosion)
  | ({ kind: 'tesla' } & TeslaCoilImpact)
  | ({ kind: 'crystal' } & CrystalSpearImpact)
  | ({ kind: 'frozen' } & FrozenFlameImpact)
  | ({ kind: 'boreal' } & BorealSpiralImpact)
  | ({ kind: 'plasma' } & PlasmaFilamentImpact)
  | ({ kind: 'thunder' } & ThunderboltImpact)

const seed = () => Math.floor(Math.random() * 10000)
const unit = (v: Vec3): Vec3 => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l] }

/** Per flying look: trail spacing, a trail particle, the impact. Caps keep the counts bounded. */
const FLIGHT: Record<FlightKind, { spacing: number; trailCap: number; trail: (p: Vec3, b: FlyingBolt) => TrailFx; impact: (p: Vec3, b: FlyingBolt) => ImpactFx }> = {
  comet: {
    spacing: COMET_TRAIL_SPACING_M, trailCap: 70,
    trail: p => ({ kind: 'comet', id: randomId(), position: p, age: 0, ttl: COMET_SMOKE_TTL_S, seed: seed(), size: 0.22 + Math.random() * 0.1 }),
    impact: p => ({ kind: 'comet', id: randomId(), position: p, age: 0, ttl: BOLT_EXPLOSION_TTL_S, seed: seed() }),
  },
  solar: {
    spacing: SOLAR_TRAIL_SPACING_M, trailCap: 90,
    trail: (p, b) => ({ kind: 'solar', id: randomId(), position: p, direction: b.velocity, age: 0, ttl: 0.45 }),
    impact: p => ({ kind: 'solar', id: randomId(), position: p, age: 0, ttl: BOLT_EXPLOSION_TTL_S * 1.2, seed: seed() }),
  },
  phoenix: {
    spacing: PHOENIX_TRAIL_SPACING_M, trailCap: 150,
    trail: p => ({ kind: 'phoenix', id: randomId(), position: p, velocity: [(Math.random() - 0.5) * 0.6, 0.4 + Math.random() * 0.4, (Math.random() - 0.5) * 0.6], age: 0, ttl: 0.55, hue: Math.random() }),
    impact: (p, b) => ({ kind: 'phoenix', id: randomId(), position: p, age: 0, ttl: 0.95, seed: seed(), upVec: unit(b.velocity) }),
  },
  tesla: {
    spacing: 0.3, trailCap: 100,
    trail: p => ({ kind: 'tesla', id: randomId(), position: p, age: 0, ttl: 0.55, seed: seed() }),
    impact: p => ({ kind: 'tesla', id: randomId(), position: p, age: 0, ttl: 0.85, seed: seed(), normalUp: [0, 1, 0] }),
  },
  crystal: {
    spacing: CRYSTAL_TRAIL_SPACING_M, trailCap: 120,
    trail: (p, b) => ({ kind: 'crystal', id: randomId(), position: p, age: 0, ttl: 0.6, seed: Math.random() * 100, spinAxis: unit(b.velocity) }),
    impact: p => ({ kind: 'crystal', id: randomId(), position: p, age: 0, ttl: 0.85, seed: seed() }),
  },
  frozen: {
    spacing: FROZEN_TRAIL_SPACING_M, trailCap: 120,
    trail: p => ({ kind: 'frozen', id: randomId(), position: p, age: 0, ttl: 0.9, seed: Math.random() * 100, drift: [(Math.random() - 0.5) * 0.4, 0.3 + Math.random() * 0.3, (Math.random() - 0.5) * 0.4] }),
    impact: p => ({ kind: 'frozen', id: randomId(), position: p, age: 0, ttl: 2, seed: seed() }),
  },
  boreal: {
    spacing: BOREAL_TRAIL_SPACING_M, trailCap: 60,
    trail: (p, b) => ({ kind: 'boreal', id: randomId(), position: p, forward: b.velocity, age: 0, ttl: 0.5, variant: Math.floor(Math.random() * 4) }),
    impact: p => ({ kind: 'boreal', id: randomId(), position: p, age: 0, ttl: 1.1, seed: seed() }),
  },
}
const TRAIL_TOTAL_CAP = 160
const IMPACT_CAP = 12

// ─═̷─═̷─🔊 SOUNDS ─═̷─═̷─🔊
const EXPLOSION_SOUND_ID = 'mixkit-explosion-hit'
/** The cast is a whoosh: the explosion sound (the old firebolt default) belongs to the impact. */
const CAST_WHOOSH_ID = 'mixkit-magic-sparkle-whoosh'

/** The cast's sound and level: the owner's own, else the shipped pick for this spell (spell-sounds.ts). */
function castSoundId(id: string | undefined): string {
  return !id || id === EXPLOSION_SOUND_ID ? CAST_WHOOSH_ID : id
}

function castSound(spell: CombatSpellId, settings: OasisSettings): { url: string; volume: number } | null {
  return spellSoundFor([spell, 'bolt-cast'], castSoundId(settings.spellSounds?.[spell]))
}

function preloadSpellBolt(spell: CombatSpellId, configuredSound: string | undefined): void {
  preloadBoltSounds([
    ...spellSoundUrlsFor([spell, 'bolt-cast'], castSoundId(configuredSound)),
    ...spellSoundUrlsFor([IMPACT_KEY[spell], 'impact'], EXPLOSION_SOUND_ID),
  ])
}

const IMPACT_KEY: Record<CombatSpellId, string> = { firebolt: 'impact-fire', 'lightning-bolt': 'impact-lightning', 'ice-bolt': 'impact-ice' }

/** A bolt landing: its element's impact pick, else 'impact', else the owner's explosion. */
function playImpactSound(position: Vec3, spell: CombatSpellId) {
  const impact = spellSoundFor([IMPACT_KEY[spell], 'impact'], EXPLOSION_SOUND_ID)
  if (!playBoltSound(impact?.url ?? null, position, 0.9 * (impact?.volume ?? 1))) useAudioManager.getState().play('fireboltHit')
}


/** Test and debug handle: the last casts (aim, origin, impact), read by the playtest. */
interface BoltDebugEntry { id: string; spell: CombatSpellId; design: string; fromHand: boolean; origin: Vec3; direction: Vec3; aimPoint: Vec3; impactDistance: number | null; impactObjectId: string | null; impact?: Vec3 | null; impactTarget?: string | null }
function debugLog(): BoltDebugEntry[] | null {
  if (typeof window === 'undefined' || process.env.NODE_ENV === 'production') return null
  const host = window as unknown as { __oasisBolts?: { log: BoltDebugEntry[] } }
  host.__oasisBolts ??= { log: [] }
  return host.__oasisBolts.log
}

/** A hit effect from the Godot sampler (impact-fx): a firebolt's critical hit, a lightning bolt's energy hit. */
interface HitFx { id: string; kind: ImpactFxKind; position: Vec3 }
const HIT_SCALE = 0.85
const HIT_FX_CAP = 10
/** Which bolts land with a ported hit effect instead of their design's own burst (the owner, 24 Nov). */
const HIT_FX_FOR: Partial<Record<CombatSpellId, ImpactFxKind>> = { firebolt: 'critical', 'lightning-bolt': 'energy' }

interface FxState {
  hits: HitFx[]
  bolts: FlyingBolt[]
  trails: TrailFx[]
  impacts: ImpactFx[]
  markers: CometTailHitMarker[]
  plasma: PlasmaFilamentBolt[]
  strikes: ThunderboltStrike[]
}
const emptyFx = (): FxState => ({ hits: [], bolts: [], trails: [], impacts: [], markers: [], plasma: [], strikes: [] })
const v3 = (v: THREE.Vector3): Vec3 => [v.x, v.y, v.z]

// ─═̷─═̷─🎯 THE LAYER ─═̷─═̷─🎯
export function CombatBoltLayer({ enabled, settings, warmOnLoad = true }: {
  enabled: boolean; settings: OasisSettings; warmOnLoad?: boolean
}) {
  const { camera, gl, scene } = useThree()
  // Everything alive lives in one ref, advanced in one frame loop; one render per frame while anything is alive.
  const fxRef = useRef<FxState>(emptyFx())
  const [, setFrame] = useState(0)
  const bump = useCallback(() => setFrame(n => (n + 1) & 0xffff), [])
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  // The flop saver's particles tier off: every bolt's trail puffs come further apart (a share of them stay), the same way
  // bolt-smoke.tsx and the impact effects thin (flop-saver.ts FLOP_PARTICLE_SHARE; flop-saver mission, Perf 5 Dec).
  const { particles: particlesOn } = useFlopCaps()
  const trailThinRef = useRef(1)
  trailThinRef.current = particlesOn ? 1 : 1 / FLOP_PARTICLE_SHARE
  const enabledRef = useRef(enabled)
  enabledRef.current = enabled

  const lastCastAtRef = useRef(0)
  const suppressCastFollowupUntilRef = useRef(0)
  const reportedQuestTargetHitsRef = useRef<Set<string>>(new Set())
  // PvP: ids of bolts this client cast; only the caster reports its hits.
  const localBoltIdsRef = useRef<Set<string>>(new Set())
  const manaRef = useRef<ManaView | null>(null)
  // Casts sent whose reply has not come back: a reply's mana is from before them, so they are taken off it.
  const spellStatsRef = useRef<{ speed: number; damage: number; cost: number }>({ speed: PLAYER_BASE_STATS.fireboltSpeedMetersPerSecond, damage: 14, cost: PLAYER_BASE_STATS.fireboltManaCost })
  const flashRef = useRef<{ el: HTMLDivElement | null; alpha: number }>({ el: null, alpha: 0 })

  // ─═̷─ Hits ─═̷─
  const addMarker = useCallback((position: Vec3, label: string, ttl: number) => {
    const fx = fxRef.current
    fx.markers = [...fx.markers.slice(-6), { id: randomId(), position, label, age: 0, ttl }]
  }, [])

  const reportHit = useCallback((boltId: string, targetId: string, position: Vec3, local: boolean, spell?: CombatSpellId) => {
    const ice = local && spell === 'ice-bolt'
    if (isFirstMinuteTarget(targetId)) {
      if (local) hitFirstMinuteDummy()
      if (ice) noteIceHit(targetId, Date.now(), true)
      return
    }
    if (targetId.startsWith(VILLAGE_TARGET_PREFIX)) {
      // A village agent: cosmetic HP only, nothing reaches its Claude Code process.
      const hit = damageVillageAgent(targetId.slice(VILLAGE_TARGET_PREFIX.length), undefined, undefined, position)
      if (ice) noteIceHit(targetId.slice(VILLAGE_TARGET_PREFIX.length), Date.now(), hit.landed)
      return
    }
    if (targetId.startsWith('pvp:')) {
      // The wound point goes along: under party rules the room shows the gore there on every screen.
      // The room decides the hit. This page does not chill anyone from its own claim.
      if (local && localBoltIdsRef.current.has(boltId)) sendPvpReportHit({ boltId, victimSessionId: targetId.slice(4), x: position[0], y: position[1], z: position[2] })
      return
    }
    if (!local) return
    if (isQuestFireboltTarget(targetId)) addMarker(position, labelForFireboltTarget(targetId), 1.15)
    recordQuestTargetHit(targetId, position, reportedQuestTargetHitsRef.current)
    if (ice) noteIceHit(targetId, Date.now(), true)
  }, [addMarker])

  const awardPvpDamageXp = useCallback((event: PvpHitAwardEvent) => {
    const amount = Math.max(0, Math.floor(Number.isFinite(event.xp) ? event.xp : event.damage))
    if (amount <= 0) return
    addMarker(event.position, `+${amount} XP`, 1.2)
    bump()
    void fetch('/api/xp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'PVP_DAMAGE', amount }),
    })
      .then(response => response.ok ? response.json().catch(() => null) : null)
      .then(data => { if (data) window.dispatchEvent(new CustomEvent('oasis:xp-awarded', { detail: data })) })
      .catch(() => {})
  }, [addMarker, bump])

  // ─═̷─ Spawning (local casts and remote PvP bolts share it) ─═̷─
  const spawn = useCallback((spell: CombatSpellId, design: string, aim: CombatAim, speed: number, damage: number, id: string, local: boolean) => {
    const fx = fxRef.current
    const kind = flightKindFor(spell, design)
    const designLetter = (design || 'A').toUpperCase()

    if (kind) {
      fx.bolts = [...fx.bolts.slice(-23), createBolt({
        id, spell, design: designLetter,
        origin: v3(aim.origin), direction: v3(aim.direction), speed, damage,
        impactDistance: aim.impactDistance, impactObjectId: aim.impactObjectId, local,
      })]
    } else if (designLetter === 'D') {
      // Thunderbolt: a telegraph ring where it will land, then the strike from the sky.
      const ground = strikePointFor(aim)
      useOasisStore.getState().spawnMarchOrderVfx([ground.x, ground.y, ground.z])
      const strikeSeed = Date.now() & 0xffffffff
      const aimedActor = aim.aimedActor
      window.setTimeout(() => {
        const strike: ThunderboltStrike = {
          id, groundPoint: [ground.x, ground.y, ground.z], age: 0,
          ttl: THUNDERBOLT_TTL_S - THUNDERBOLT_TELEGRAPH_S, damage, seed: strikeSeed,
          segments: buildThunderbolt(ground, strikeSeed),
          target: aimedActor ? { id: aimedActor.id, position: [aimedActor.center[0], ground.y, aimedActor.center[2]], radius: aimedActor.radius } : (aim.impactObjectId ? { id: aim.impactObjectId, position: [ground.x, ground.y, ground.z], radius: 0 } : null),
        }
        ;(strike as ThunderboltStrike & { local?: boolean }).local = local
        fxRef.current.strikes = [...fxRef.current.strikes.slice(-3), strike]
        bump()
      }, THUNDERBOLT_TELEGRAPH_S * 1000)
    } else {
      // Plasma filament: instant, along the aim, up to what it meets (40 m at most). Chains through up to three actors.
      const length = Math.min(40, aim.impactDistance ?? 40)
      const strikeSeed = Date.now() & 0xffffffff
      const actors = collectActorTargets(local)
      const o = v3(aim.origin)
      const d = v3(aim.direction)
      const actorHits = actors
        .map(actor => ({ actor, t: segmentSphereEntry(o, d, length, actor.center, actor.radius) }))
        .filter((h): h is { actor: ActorTarget; t: number } => h.t !== null && h.t > 0.3)
        .sort((a, b) => a.t - b.t)
        .slice(0, 3)
      const end = aim.origin.clone().addScaledVector(aim.direction, actorHits[0]?.t ?? length)
      fx.plasma = [...fx.plasma.slice(-6), {
        id, origin: o, length: actorHits[0]?.t ?? length, direction: d, age: 0, ttl: 0.9, damage, seed: strikeSeed,
        curves: buildPlasmaBolt(aim.origin, aim.direction, actorHits[0]?.t ?? length, strikeSeed),
      }]
      const hitsSomething = actorHits.length > 0 || aim.impactDistance !== null
      window.setTimeout(() => {
        if (hitsSomething) {
          const pos: Vec3 = [end.x, end.y, end.z]
          fxRef.current.hits = [...fxRef.current.hits.slice(-HIT_FX_CAP), { id: randomId(), kind: 'energy', position: pos }]
          playImpactSound(pos, 'lightning-bolt')
          if (actorHits.length > 0) for (const h of actorHits) reportHit(id, h.actor.id, h.actor.center, local)
          else if (aim.impactObjectId) reportHit(id, aim.impactObjectId, pos, local)
          bump()
        }
      }, 120)
    }
    bump()
  }, [bump, reportHit])

  // ─═̷─ Mana bookkeeping (the HUD and server tell us; we spend locally) ─═̷─
  useEffect(() => {
    const onVitals = (event: Event) => {
      type Stats = { passiveManaPerSecond?: unknown; fireboltDamage?: unknown; fireboltManaCost?: unknown }
      const detail = (event as CustomEvent<VitalsDetail & { stats?: Stats }>).detail
      if (!detail || typeof detail.mana !== 'number') return
      manaRef.current = manaViewFromVitals(detail, manaRef.current)
      if (typeof detail.stats?.fireboltDamage === 'number') spellStatsRef.current.damage = detail.stats.fireboltDamage
      if (typeof detail.stats?.fireboltManaCost === 'number') spellStatsRef.current.cost = detail.stats.fireboltManaCost
    }
    window.addEventListener('oasis:player-vitals', onVitals)
    return () => window.removeEventListener('oasis:player-vitals', onVitals)
  }, [])

  // ─═̷─ The cast ─═̷─
  const queuedCastRef = useRef<number | null>(null)
  const castingTimerRef = useRef<number | null>(null)
  const releaseTimerRef = useRef<number | null>(null)
  const castBoltRef = useRef<(forcedSpell?: CombatSpellId, ray?: CastRay | null, ndc?: ReturnType<typeof cursorAimNdc>) => void>(() => {})
  // ray: a VR controller's (oasis:cast-* detail { origin, direction }); else the camera's crosshair or the cursor.
  const castBolt = useCallback((forcedSpell?: CombatSpellId, ray: CastRay | null = null, ndc = cursorAimNdc()) => {
    if (!enabledRef.current || !canCastBolt()) return
    const spell = forcedSpell ?? resolveActiveSpell()
    if (!spell) return
    const now = performance.now()
    const interval = CAST_INTERVAL_MS[spell] ?? 500
    // Still in the last cast's time: this click waits for its end (one kept, not a queue).
    const wait = lastCastAtRef.current + interval - now
    if (wait > 0) {
      if (queuedCastRef.current === null) {
        queuedCastRef.current = window.setTimeout(() => {
          queuedCastRef.current = null
          if (forcedSpell || resolveActiveSpell() === spell) castBoltRef.current(forcedSpell, ray, ndc)
        }, wait)
      }
      return
    }
    const { speed, damage, cost } = spellStatsRef.current
    const known = manaNow(manaRef.current)
    if (known !== null && known < cost) {
      window.dispatchEvent(new CustomEvent('oasis:firebolt-failed', { detail: { error: 'Not enough mana' } }))
      return
    }
    lastCastAtRef.current = now

    // Aim now, at the click: not after a server round trip (the old cast read the camera
    // only when the mana POST came back, so a turning player shot wherever they had turned to).
    const s = settingsRef.current
    const design = designFor(spell, s)
    // Third person, free mouse: through the cursor the click came from (lib/cursor-aim.ts), used once.
    const aim = resolveCombatAim(camera, scene, undefined, ray ? null : ndc, ray)
    setCursorAim(null)
    const id = randomId()

    // The throw: one per bolt, sized to the cast time; the body counts as casting until it ends.
    window.dispatchEvent(new CustomEvent('oasis:cast-gesture', { detail: { spell, ms: interval } }))
    setPlayerSpellCasting(true)
    if (castingTimerRef.current !== null) window.clearTimeout(castingTimerRef.current)
    castingTimerRef.current = window.setTimeout(() => { castingTimerRef.current = null; setPlayerSpellCasting(false) }, interval + 60)

    // The bolt leaves the hand a third into the throw, with its sound and, in a shared world, its message.
    // (Not after a world switch or a K.O. in the throw's first third, nor after the layer is gone: Merge Goat, 69c5eac1.)
    const castWorld = useOasisStore.getState().activeWorldId
    const spendMana = (have: number | null) => {
      // Spend locally at the release, from what is left THEN (not at the click: a Sky Leap in the throw's wind-up may have spent since); the server records it (and corrects us) behind.
      if (have !== null && manaRef.current) {
        const view = manaRef.current
        window.dispatchEvent(new CustomEvent('oasis:player-vitals', { detail: { mana: have - cost, maxMana: view.maxMana, manaPerSecond: view.perSecond } }))
      }
      // One ledger for every spell that spends (the Sky Leap too): an older answer arriving late is dropped, not taken.
      const seq = beginManaSpend()
      const worldId = useOasisStore.getState().activeWorldId
      // One spend at the server at a time (lib/mana-view.ts): the answers then come back in the order it committed them.
      queueManaSpend(signal => fetch('/api/profile/spells/firebolt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ worldId, spell }),
        signal,
      })
        .then(async response => {
          const data = await response.json().catch(() => ({})) as SpellCastResponse
          if (signal.aborted) return // given up on while it was out: its late reply is not taken (lib/mana-view.ts)
          if (typeof data.spell?.speedMetersPerSecond === 'number') spellStatsRef.current.speed = data.spell.speedMetersPerSecond
          if (typeof data.spell?.damage === 'number') spellStatsRef.current.damage = data.spell.damage
          const progression = settleManaSpend(seq, data.progression)
          if (!response.ok || !data.ok) {
            if (progression) {
              window.dispatchEvent(new CustomEvent('oasis:firebolt-failed', { detail: { ...data, progression } }))
              // The server's count is the truth: every view (the leap's too) takes it, so a denied cast is not followed by a free one.
              window.dispatchEvent(new CustomEvent('oasis:player-vitals', { detail: progression }))
            }
            return
          }
          if (progression) window.dispatchEvent(new CustomEvent('oasis:player-vitals', { detail: progression }))
        })
        .catch(() => { holdManaSpend(seq) }), () => holdManaSpend(seq)) // no answer: the point stays reserved (it may still commit)
    }
    const release = () => {
      releaseTimerRef.current = null
      if (useOasisStore.getState().activeWorldId !== castWorld || !canCastBolt()) return
      // The mana is looked at again as the bolt leaves: a Sky Leap in the wind-up may have spent it since the click.
      const have = manaNow(manaRef.current)
      if (have !== null && have < cost) {
        window.dispatchEvent(new CustomEvent('oasis:firebolt-failed', { detail: { error: 'Not enough mana' } }))
        return
      }
      spawn(spell, design, aim, speed, damage, id, true)
      const log = debugLog()
      if (log) {
        log.push({ id, spell, design, fromHand: aim.fromHand, origin: v3(aim.origin), direction: v3(aim.direction), aimPoint: v3(aim.aimPoint), impactDistance: aim.impactDistance, impactObjectId: aim.impactObjectId })
        if (log.length > 40) log.splice(0, log.length - 40)
      }
      const cast = castSound(spell, s)
      if (!playBoltSound(cast?.url ?? null, null, 0.8 * (cast?.volume ?? 1))) useAudioManager.getState().play('fireboltCast')
      if (getPvpEnabled()) {
        localBoltIdsRef.current.add(id)
        if (localBoltIdsRef.current.size > 100) {
          const oldest = localBoltIdsRef.current.values().next().value
          if (oldest) localBoltIdsRef.current.delete(oldest)
        }
        sendPvpCast({
          spell, design,
          ox: aim.origin.x, oy: aim.origin.y, oz: aim.origin.z,
          dx: aim.direction.x, dy: aim.direction.y, dz: aim.direction.z,
          speed, damage, seed: Math.floor(Math.random() * 0xffffffff), clientPredictionId: id,
        })
      }
      // (direction: where it flew, for page probes of the aim; website/docs/developer/free-mouse-camera.md.)
      window.dispatchEvent(new CustomEvent('oasis:spell-cast', { detail: { spell, damage, direction: [aim.direction.x, aim.direction.y, aim.direction.z] } }))
      // The mana goes when the bolt leaves the hand: one cancelled by a K.O. or a world switch costs nothing (Merge Goat, 354460b6).
      spendMana(have)
    }
    if (releaseTimerRef.current !== null) window.clearTimeout(releaseTimerRef.current)
    releaseTimerRef.current = window.setTimeout(release, Math.round(interval * RELEASE_FRACTION))
  }, [camera, scene, spawn])
  castBoltRef.current = castBolt
  useEffect(() => () => {
    if (queuedCastRef.current !== null) window.clearTimeout(queuedCastRef.current)
    if (castingTimerRef.current !== null) window.clearTimeout(castingTimerRef.current)
    if (releaseTimerRef.current !== null) window.clearTimeout(releaseTimerRef.current)
  }, [])

  const selectedBolt = useOasisStore(s => combatBoltSpell(s.selectedSpellId))
  const worldReady = useOasisStore(questWorldLoaded)
  const walkable = useWorldWalkable()
  const fireSound = settings.spellSounds?.firebolt
  const selectedSound = selectedBolt ? settings.spellSounds?.[selectedBolt] : undefined
  useEffect(() => {
    if (!worldReady || !walkable || !warmOnLoad) return
    let cancelled = false
    const warmAudio = () => {
      if (cancelled) return
      preloadSpellBolt('firebolt', fireSound)
      if (selectedBolt && selectedBolt !== 'firebolt') preloadSpellBolt(selectedBolt, selectedSound)
    }
    warmAudio()
    void preloadSpellSoundManifest().then(warmAudio)
    preloadSound('fireboltCast')
    preloadSound('fireboltHit')
    void loadAnimationClip(castGestureFor('firebolt').clip)
    if (selectedBolt && selectedBolt !== 'firebolt') void loadAnimationClip(castGestureFor(selectedBolt).clip)
    return () => { cancelled = true }
  }, [worldReady, walkable, warmOnLoad, fireSound, selectedBolt, selectedSound])

  useEffect(() => onHitAward(awardPvpDamageXp), [awardPvpDamageXp])

  // PvP: a peer's bolt flies the same path here (no mana, no XP: the caster paid).
  useEffect(() => onRemoteBolt((bolt: PvpRemoteBolt) => {
    // The caster's avatar turns to the bolt and plays its gesture on this screen (remote-cast.ts).
    noteRemoteCast(bolt.casterSessionId, bolt.spell, bolt.direction)
    const origin = new THREE.Vector3(...bolt.origin)
    const direction = new THREE.Vector3(...bolt.direction).normalize()
    const hit = worldImpactAlong(scene, origin, direction)
    const aim: CombatAim = {
      origin, direction,
      aimPoint: origin.clone().addScaledVector(direction, hit?.distance ?? BOLT_MAX_RANGE_M),
      impactDistance: hit?.distance ?? null, impactObjectId: hit?.objectId ?? null, aimedActor: null, fromHand: true,
    }
    const cast = castSound(bolt.spell, settingsRef.current)
    playBoltSound(cast?.url ?? null, [origin.x, origin.y, origin.z], 0.8 * (cast?.volume ?? 1))
    spawn(bolt.spell, bolt.design || 'A', aim, bolt.speed, bolt.damage, bolt.id, false)
  }), [scene, spawn])

  // ─═̷─ Input ─═̷─
  useEffect(() => {
    const onArmed = (e: Event) => {
      const detail = (e as CustomEvent<{ point?: { clientX: number; clientY: number } }>).detail
      const ndc = detail?.point ? ndcFromEvent(detail.point, gl.domElement.getBoundingClientRect()) : null
      castBolt(undefined, castRayFromDetail(detail), ndc)
    }
    const onLightning = (e: Event) => castBolt('lightning-bolt', castRayFromDetail((e as CustomEvent).detail))
    const onIce = (e: Event) => castBolt('ice-bolt', castRayFromDetail((e as CustomEvent).detail))
    window.addEventListener('oasis:cast-firebolt', onArmed)
    window.addEventListener('oasis:cast-lightning-bolt', onLightning)
    window.addEventListener('oasis:cast-ice-bolt', onIce)
    return () => {
      window.removeEventListener('oasis:cast-firebolt', onArmed)
      window.removeEventListener('oasis:cast-lightning-bolt', onLightning)
      window.removeEventListener('oasis:cast-ice-bolt', onIce)
    }
  }, [castBolt, gl])

  useEffect(() => {
    if (!enabled) return
    const canvas = gl.domElement
    const isCanvasEvent = (event: Event) => event.target instanceof Node && canvas.contains(event.target)
    const swallowCastFollowup = (event: MouseEvent) => {
      if (Date.now() > suppressCastFollowupUntilRef.current || !isCanvasEvent(event) || isTouchInput(event)) return
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || isTouchInput(event) || !isCanvasEvent(event) || isTypingTarget(event.target)) return
      // Mouse-look or a phone, as before; or third person, free mouse: a left click on the world casts at the cursor.
      const free = freeMouseCasting()
      if (document.pointerLockElement !== canvas && !isProbablyMobileDevice() && !free) return
      if (!canCastBolt() || !resolveActiveSpell()) return
      setCursorAim(free ? ndcFromEvent(event, canvas.getBoundingClientRect()) : null)
      suppressCastFollowupUntilRef.current = Date.now() + 700
      event.preventDefault()
      event.stopImmediatePropagation()
      castBolt(undefined)
    }
    // Holding the right button (turning the view), a left click is no pointerdown: browsers send a pointer's second button
    // as a move. Its mousedown comes all the same: then it casts at the crosshair (the owner, 5 Dec: 'holding the right
    // mouse I should be able to shoot wherever the crosshair is, and when I release, shoot wherever I click').
    const onMouseDown = (event: MouseEvent) => {
      if (event.button !== 0 || isTouchInput(event) || !isFreeMouseHeld() || !isCanvasEvent(event) || isTypingTarget(event.target)) return
      if (!canCastBolt() || !resolveActiveSpell()) return
      setCursorAim(null)
      suppressCastFollowupUntilRef.current = Date.now() + 700
      event.preventDefault()
      event.stopImmediatePropagation()
      castBolt(undefined)
    }
    window.addEventListener('mousedown', onMouseDown, { capture: true })
    window.addEventListener('pointerdown', onPointerDown, { capture: true })
    window.addEventListener('pointerup', swallowCastFollowup, { capture: true })
    window.addEventListener('click', swallowCastFollowup, { capture: true })
    return () => {
      window.removeEventListener('mousedown', onMouseDown, { capture: true })
      window.removeEventListener('pointerdown', onPointerDown, { capture: true })
      window.removeEventListener('pointerup', swallowCastFollowup, { capture: true })
      window.removeEventListener('click', swallowCastFollowup, { capture: true })
    }
  }, [castBolt, enabled, gl])

  // Firebolt and the armed spell get their programs first. Keep the warm materials mounted
  // so Three can reuse them. The remaining warmups run one small batch at a time in idle
  // periods after entry, compiling asynchronously via KHR_parallel_shader_compile before drawing.
  const [warmGroups, setWarmGroups] = useState<WarmupGroup[]>([])
  const mountedWarmGroupsRef = useRef<Set<WarmupGroup>>(new Set())
  const activeIdleGroupRef = useRef<WarmupGroup | null>(null)
  const advanceIdleRef = useRef<(() => void) | null>(null)

  const mountWarmGroup = useCallback((group: WarmupGroup) => {
    if (mountedWarmGroupsRef.current.has(group)) return false
    mountedWarmGroupsRef.current.add(group)
    setWarmGroups(current => current.includes(group) ? current : [...current, group])
    return true
  }, [])

  const handleWarmGroupDone = useCallback((group: WarmupGroup) => {
    if (activeIdleGroupRef.current === group) {
      activeIdleGroupRef.current = null
      advanceIdleRef.current?.()
    }
  }, [])

  useEffect(() => {
    if (!worldReady || !walkable || !warmOnLoad) return
    mountWarmGroup('firebolt')
    if (selectedBolt) mountWarmGroup(selectedBolt)
  }, [worldReady, walkable, warmOnLoad, selectedBolt, mountWarmGroup])

  useEffect(() => {
    if (!worldReady || !walkable || !warmOnLoad || !enabled) return
    let idx = 0
    let cancelled = false
    let cancelIdle = () => {}
    const scheduleNext = () => {
      if (cancelled || activeIdleGroupRef.current !== null) return
      while (idx < IDLE_WARMUP_QUEUE.length && mountedWarmGroupsRef.current.has(IDLE_WARMUP_QUEUE[idx])) {
        idx += 1
      }
      if (idx >= IDLE_WARMUP_QUEUE.length) return
      const group = IDLE_WARMUP_QUEUE[idx++]
      cancelIdle = scheduleIdleWork(() => {
        if (cancelled) return
        if (!mountWarmGroup(group)) {
          scheduleNext()
          return
        }
        activeIdleGroupRef.current = group
      })
    }
    advanceIdleRef.current = scheduleNext
    scheduleNext()
    return () => {
      cancelled = true
      cancelIdle()
      if (advanceIdleRef.current === scheduleNext) advanceIdleRef.current = null
      activeIdleGroupRef.current = null
    }
  }, [worldReady, walkable, warmOnLoad, enabled, mountWarmGroup])

  // ─═̷─ Thunder flash: one DOM div, its opacity set from the frame loop (no React state) ─═̷─
  useEffect(() => {
    const el = document.createElement('div')
    el.setAttribute('data-thunderbolt-flash', '')
    el.style.cssText = 'position:fixed;inset:0;background:rgba(255,255,240,1);opacity:0;pointer-events:none;z-index:var(--z-hud);mix-blend-mode:screen;'
    document.body.appendChild(el)
    flashRef.current.el = el
    return () => { el.remove(); flashRef.current.el = null }
  }, [])

  // ─═̷─═̷─🔁 ONE FRAME LOOP ─═̷─═̷─🔁
  useFrame((_, rawDelta) => {
    const fx = fxRef.current
    const flash = flashRef.current
    const alive = fx.bolts.length + fx.trails.length + fx.impacts.length + fx.hits.length + fx.markers.length + fx.plasma.length + fx.strikes.length
    if (alive === 0 && flash.alpha <= 0) return
    // A long frame (tab hidden, a hitch) must not teleport bolts through what they should hit.
    const delta = Math.min(rawDelta, 0.1)

    // Flying bolts
    if (fx.bolts.length > 0) {
      const actorsLocal = collectActorTargets(true)
      let actorsRemote: ActorTarget[] | null = null
      const nextBolts: FlyingBolt[] = []
      const newTrails: TrailFx[] = []
      for (const bolt of fx.bolts) {
        const kind = flightKindFor(bolt.spell, bolt.design) ?? 'comet'
        const look = FLIGHT[kind]
        const actors = bolt.local ? actorsLocal : (actorsRemote ??= collectActorTargets(false))
        const step = stepBolt(bolt, delta, actors, look.spacing * trailThinRef.current)
        // Every firebolt leaves the smoke trail (bolt-smoke.tsx; the owner, 5 Dec); the comet's own old puffs are gone.
        if (bolt.spell === 'firebolt') {
          emitBoltSmoke(bolt.id, bolt.position, step.bolt?.position ?? step.impact?.position ?? bolt.position)
          if (!step.bolt) endBoltSmoke(bolt.id)
        }
        if (kind !== 'comet') for (const p of step.trail) newTrails.push(look.trail(p, bolt))
        if (step.bolt) nextBolts.push(step.bolt)
        if (step.impact) {
          // Burst a hand's breadth in front of the surface, not inside it.
          const back = unit(bolt.velocity)
          const p: Vec3 = step.impact.actor ? step.impact.position : [step.impact.position[0] - back[0] * 0.12, step.impact.position[1] - back[1] * 0.12, step.impact.position[2] - back[2] * 0.12]
          const hitKind = HIT_FX_FOR[bolt.spell]
          if (hitKind) {
            // A surface hit (often the ground): lift the burst so it is not half buried.
            const at: Vec3 = step.impact.actor ? p : [p[0], p[1] + 0.3, p[2]]
            fx.hits = [...fx.hits.slice(-HIT_FX_CAP), { id: randomId(), kind: hitKind, position: at }]
          } else {
            fx.impacts = [...fx.impacts.slice(-IMPACT_CAP), look.impact(p, bolt)]
          }
          playImpactSound(p, bolt.spell)
          if (step.impact.targetId) reportHit(bolt.id, step.impact.targetId, p, bolt.local, bolt.spell)
          const entry = bolt.local ? debugLog()?.find(e => e.id === bolt.id) : undefined
          if (entry && !entry.impact) { entry.impact = p; entry.impactTarget = step.impact.targetId }
        }
      }
      fx.bolts = nextBolts
      if (newTrails.length > 0) fx.trails = [...fx.trails, ...newTrails].slice(-TRAIL_TOTAL_CAP)
    }

    // Age trails, impacts, markers, plasma
    if (fx.trails.length > 0) {
      fx.trails = fx.trails.filter(t => t.age + delta < t.ttl).map(t => {
        if (t.kind !== 'phoenix') return { ...t, age: t.age + delta }
        return {
          ...t,
          age: t.age + delta,
          position: [t.position[0] + t.velocity[0] * delta, t.position[1] + t.velocity[1] * delta, t.position[2] + t.velocity[2] * delta],
          velocity: [t.velocity[0] * 0.94, t.velocity[1] * 0.95 - 0.4 * delta, t.velocity[2] * 0.94],
        }
      })
    }
    if (fx.impacts.length > 0) fx.impacts = fx.impacts.filter(i => i.age + delta < i.ttl).map(i => ({ ...i, age: i.age + delta }))
    if (fx.markers.length > 0) fx.markers = fx.markers.filter(m => m.age + delta < m.ttl).map(m => ({ ...m, age: m.age + delta }))
    if (fx.plasma.length > 0) fx.plasma = fx.plasma.filter(b => b.age + delta < b.ttl).map(b => ({ ...b, age: b.age + delta }))

    // Thunderbolt strikes: the impact lands the frame the bolt reaches the ground.
    if (fx.strikes.length > 0) {
      const next: ThunderboltStrike[] = []
      for (const s of fx.strikes) {
        const age = s.age + delta
        if (!thunderboltPhase(s.age).justStruck && thunderboltPhase(age).justStruck) {
          flash.alpha = 0.7
          fx.hits = [...fx.hits.slice(-HIT_FX_CAP), { id: randomId(), kind: 'energy', position: [s.groundPoint[0], s.groundPoint[1] + 0.4, s.groundPoint[2]] }]
          playImpactSound(s.groundPoint, 'lightning-bolt')
          const local = (s as ThunderboltStrike & { local?: boolean }).local !== false
          if (s.target) {
            const [tx, ty, tz] = s.target.position
            reportHit(s.id, s.target.id, s.target.id.startsWith(VILLAGE_TARGET_PREFIX) ? [tx, ty + 1.05, tz] : s.groundPoint, local)
          }
        }
        if (age < s.ttl) next.push({ ...s, age })
      }
      fx.strikes = next
    }
    if (flash.alpha > 0) {
      flash.alpha = Math.max(0, flash.alpha - delta * 2.4)
      if (flash.el) flash.el.style.opacity = String(flash.alpha)
    }

    bump()
  })

  const fx = fxRef.current
  return (
    <group name="combat-bolt-layer" userData={DRAWN_AT_ONCE}>
      {warmGroups.map(group => <BoltWarmup key={group} group={group} onDone={handleWarmGroupDone} />)}
      <BoltSmoke enabled={settings.boltSmoke !== false} />
      {fx.trails.map(t => <TrailView key={t.id} fx={t} />)}
      {fx.bolts.map(b => <BoltView key={b.id} bolt={b} />)}
      {fx.impacts.map(i => <ImpactView key={i.id} fx={i} />)}
      {fx.markers.map(m => <CometTailHitMarkerMesh key={m.id} marker={m} />)}
      {fx.hits.map(h => (
        <ImpactFx key={h.id} kind={h.kind} position={h.position} scale={HIT_SCALE} onDone={() => { fxRef.current.hits = fxRef.current.hits.filter(x => x.id !== h.id); bump() }} />
      ))}
      {fx.plasma.map(b => <PlasmaFilamentMesh key={b.id} bolt={b} />)}
      {fx.strikes.map(s => <ThunderboltMesh key={s.id} strike={s} />)}
    </group>
  )
}

// ─═̷─═̷─🔥 WARM-UP SET ─═̷─═̷─🔥
const WARM_Y = -1000
const WARM_SHADER_WAIT_MS = 4000
const PLACEMENT_WARM_KINDS: readonly ImpactFxKind[] = [
  'groundslam', 'stonespikes', 'tidalnova', 'tornado', 'waterimpact',
  'skypillar', 'prismshatter', 'inkbloom', 'fireflies', 'confettipop',
]
type PlacementWarmupGroup = `placement:${ImpactFxKind}`
type WarmupGroup = CombatSpellId | PlacementWarmupGroup
const IDLE_WARMUP_QUEUE: readonly WarmupGroup[] = [
  'lightning-bolt',
  'ice-bolt',
  ...PLACEMENT_WARM_KINDS.map((kind): PlacementWarmupGroup => `placement:${kind}`),
]
const SPELL_WARM_IMPACTS: Record<CombatSpellId, readonly ImpactFxKind[]> = {
  firebolt: ['critical'],
  'lightning-bolt': ['energy'],
  'ice-bolt': [],
}
function impactsForWarmupGroup(group: WarmupGroup): readonly ImpactFxKind[] {
  if (group.startsWith('placement:')) return [group.slice('placement:'.length) as ImpactFxKind]
  return SPELL_WARM_IMPACTS[group as CombatSpellId]
}
const KIND_SPELL: Record<FlightKind, [CombatSpellId, string]> = {
  comet: ['firebolt', 'A'], solar: ['firebolt', 'B'], phoenix: ['firebolt', 'C'],
  tesla: ['lightning-bolt', 'B'],
  crystal: ['ice-bolt', 'A'], frozen: ['ice-bolt', 'B'], boreal: ['ice-bolt', 'C'],
}

/** One of every look, frozen mid-life, out of sight. Compiles shaders asynchronously via
 *  KHR_parallel_shader_compile while hidden, then draws for three frames and hides for good. */
const BoltWarmup = memo(function BoltWarmup({ group, onDone }: { group: WarmupGroup; onDone?: (group: WarmupGroup) => void }) {
  const set = useMemo(() => {
    const p: Vec3 = [0, 0, 0]
    const kinds = (Object.keys(KIND_SPELL) as FlightKind[]).filter(kind => KIND_SPELL[kind][0] === group)
    const bolts = kinds.map(kind => {
      const [spell, design] = KIND_SPELL[kind]
      return { ...createBolt({ id: `warm-${kind}`, spell, design, origin: p, direction: [0, 0, -1], speed: 24, damage: 0, impactDistance: null, impactObjectId: null, local: false }), age: 0.2 }
    })
    const trails = bolts.map(b => ({ ...FLIGHT[flightKindFor(b.spell, b.design) ?? 'comet'].trail(p, b), age: 0.1 }))
    const impacts: ImpactFx[] = bolts.map(b => ({ ...FLIGHT[flightKindFor(b.spell, b.design) ?? 'comet'].impact(p, b), age: 0.1 }))
    if (group !== 'lightning-bolt') return { bolts, trails, impacts, plasma: null, strike: null }
    impacts.push({ kind: 'plasma', id: 'warm-plasma-i', position: p, age: 0.1, ttl: 0.7, seed: 1, groundingTargets: [] })
    impacts.push({ kind: 'thunder', id: 'warm-thunder-i', position: p, age: 0.1, ttl: 0.85, seed: 1 })
    const zero = new THREE.Vector3()
    const dir = new THREE.Vector3(0, 0, -1)
    const plasma: PlasmaFilamentBolt = { id: 'warm-plasma', origin: p, length: 4, direction: [0, 0, -1], age: 0.1, ttl: 0.9, damage: 0, seed: 1, curves: buildPlasmaBolt(zero, dir, 4, 1) }
    const strike: ThunderboltStrike = { id: 'warm-strike', groundPoint: p, age: 0.5, ttl: 1, damage: 0, seed: 1, segments: buildThunderbolt(zero, 1), target: null }
    return { bolts, trails, impacts, plasma, strike }
  }, [group])
  const warmImpacts = useMemo(() => impactsForWarmupGroup(group), [group])
  const groupRef = useRef<THREE.Group>(null)
  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone
  useEffect(() => {
    const g = groupRef.current
    if (!g) { onDoneRef.current?.(group); return }
    let cancelled = false
    let raf = 0
    g.visible = false
    g.traverse(object => { object.frustumCulled = false })
    void precompileArrivalShaders(g, WARM_SHADER_WAIT_MS).then(() => {
      if (cancelled) return
      // Drawn (not culled) for three frames, through the same render target and post-processing
      // as everything else, so the programs match the real ones; then hidden for good.
      g.visible = true
      let frames = 0
      raf = requestAnimationFrame(function tick() {
        if (cancelled) return
        frames += 1
        if (frames < 4) { raf = requestAnimationFrame(tick); return }
        g.visible = false
        onDoneRef.current?.(group)
      })
    })
    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      g.visible = false
    }
  }, [group])
  return (
    <group ref={groupRef} visible={false} name="combat-bolt-warmup" position={[0, WARM_Y, 0]}>
      {set.trails.map(t => <TrailView key={t.id} fx={t} />)}
      {set.bolts.map(b => <BoltView key={b.id} bolt={b} />)}
      {set.impacts.map(i => <ImpactView key={i.id} fx={i} />)}
      {set.plasma && <PlasmaFilamentMesh bolt={set.plasma} />}
      {set.strike && <ThunderboltMesh strike={set.strike} />}
      {warmImpacts.map(kind => <ImpactFx key={kind} kind={kind} position={[0, 0, 0]} hold={0.1} />)}
    </group>
  )
})

// ─═̷─═̷─🎨 LOOKS ─═̷─═̷─🎨
function BoltView({ bolt }: { bolt: FlyingBolt }) {
  switch (flightKindFor(bolt.spell, bolt.design)) {
    case 'solar': return <SolarFlareMesh projectile={bolt} />
    case 'phoenix': return <PhoenixFeatherMesh projectile={bolt} />
    case 'tesla': return <TeslaCoilMesh projectile={bolt} />
    case 'crystal': return <CrystalSpearMesh projectile={bolt} />
    case 'frozen': return <FrozenFlameMesh projectile={bolt} />
    case 'boreal': return <BorealSpiralMesh projectile={bolt} />
    default: return <CometTailMesh projectile={bolt} />
  }
}

function TrailView({ fx }: { fx: TrailFx }) {
  switch (fx.kind) {
    case 'comet': return <CometTailSmokePuffMesh puff={fx} />
    case 'solar': return <SolarFlareTrailMesh puff={fx} />
    case 'phoenix': return <PhoenixEmberMesh ember={fx} />
    case 'tesla': return <TeslaCoilTrailMesh puff={fx} />
    case 'crystal': return <CrystalSpearTrailFlakeMesh flake={fx} />
    case 'frozen': return <FrozenFlameSnowflakeMesh flake={fx} />
    case 'boreal': return <BorealSpiralGlyphMesh glyph={fx} />
  }
}

function ImpactView({ fx }: { fx: ImpactFx }) {
  switch (fx.kind) {
    case 'comet': return <CometTailExplosionMesh explosion={fx} />
    case 'solar': return <SolarFlareExplosionMesh explosion={fx} />
    case 'phoenix': return <PhoenixExplosionMesh explosion={fx} />
    case 'tesla': return <TeslaCoilImpactMesh impact={fx} />
    case 'crystal': return <CrystalSpearImpactMesh impact={fx} />
    case 'frozen': return <FrozenFlameImpactMesh impact={fx} />
    case 'boreal': return <BorealSpiralImpactMesh impact={fx} />
    case 'plasma': return <PlasmaFilamentImpactMesh impact={fx} />
    case 'thunder': return <ThunderboltImpactMesh impact={fx} />
  }
}

