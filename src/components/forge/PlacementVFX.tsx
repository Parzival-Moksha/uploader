'use client'

// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// PLACEMENT VFX — the spell that plays when an object lands in the world
// ═══════════════════════════════════════════════════════════════════════════
//
//   The owner went through every one on 4 Dec ("a job for the Hipster, to make these look amazing") and kept five:
//   Reality Detonation, Hex Storm, Dimensional Maw, Singularity Drop (AdvancedSpellVFX.tsx) and Ground Slam
//   (impact-fx, from SquigglyFish's CC0 sampler, with its sound). The twelve older ones (Rune Flash, Spark Burst,
//   Portal Ring, Sigil Pulse, Quantum Collapse, Phoenix Ascension, Dimensional Rift, Crystal Genesis, Meteor Impact,
//   Arcane Bloom, Void Anchor, Stellar Forge) are gone; a saved choice of one of them plays its stand-in
//   (RETIRED_PLACEMENT_VFX in placement-types.ts). New ones join here, each under Perf's budget.
//   Then Stone Spikes, Tidal Nova, Tornado and Water Impact joined, from the same author's CC0 Earth, Water & Wind
//   sampler (impact-fx, each with its own sound).
//   Then five of our own, made from scratch (impact-fx, 4 Dec): Sky Pillar, Prism Shatter, Ink Bloom, Fireflies and
//   Confetti Pop, each with a sound pick from the library ('place-<kind>').
//
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import { DRAWN_AT_ONCE } from '@/lib/forge/scene-warmup-parts'
import { useRef } from 'react'
import type { ActivePlacementVfx } from '../../store/oasisStore'
import { useOasisStore } from '../../store/oasisStore'
import { ImpactFx, type ImpactFxKind } from './impact-fx/ImpactFx'
import { playSoundMoment } from '../../lib/sound-moments'
import {
  DimensionalMawPlacementEffect,
  HexstormPlacementEffect,
  RealityDetonationPlacementEffect,
  SingularityDropPlacementEffect,
} from './AdvancedSpellVFX'

// ═══════════════════════════════════════════════════════════════════════════════
// MAIN DISPATCHER
// Routes each VFX instance to its spell component
// ═══════════════════════════════════════════════════════════════════════════════

export function PlacementVFX({ vfx, onComplete }: { vfx: ActivePlacementVfx; onComplete: (id: string) => void }) {
  switch (vfx.type) {
    case 'realitydetonation':
      return <RealityDetonationPlacementEffect vfx={vfx} onComplete={onComplete} />
    case 'dimensionalmaw':
      return <DimensionalMawPlacementEffect vfx={vfx} onComplete={onComplete} />
    case 'hexstorm':
      return <HexstormPlacementEffect vfx={vfx} onComplete={onComplete} />
    case 'singularitydrop':
      return <SingularityDropPlacementEffect vfx={vfx} onComplete={onComplete} />
    case 'stonespikes':
      return <StoneSpikesPlacementEffect vfx={vfx} onComplete={onComplete} />
    case 'tidalnova':
      return <TidalNovaPlacementEffect vfx={vfx} onComplete={onComplete} />
    case 'tornado':
      return <TornadoPlacementEffect vfx={vfx} onComplete={onComplete} />
    case 'waterimpact':
      return <WaterImpactPlacementEffect vfx={vfx} onComplete={onComplete} />
    case 'skypillar':
      return <SkyPillarPlacementEffect vfx={vfx} onComplete={onComplete} />
    case 'prismshatter':
      return <PrismShatterPlacementEffect vfx={vfx} onComplete={onComplete} />
    case 'inkbloom':
      return <InkBloomPlacementEffect vfx={vfx} onComplete={onComplete} />
    case 'fireflies':
      return <FirefliesPlacementEffect vfx={vfx} onComplete={onComplete} />
    case 'confettipop':
      return <ConfettiPopPlacementEffect vfx={vfx} onComplete={onComplete} />
    case 'groundslam':
    default:
      // Anything else (an old world's retired name that slipped past the stand-ins) plays Ground Slam, never nothing:
      // an effect that draws nothing would also never finish.
      return <GroundSlamPlacementEffect vfx={vfx} onComplete={onComplete} />
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// RENDERER — reads from Zustand, renders all active VFX
// Drop this into your R3F scene and forget about it.
// ═══════════════════════════════════════════════════════════════════════════════

export function PlacementVFXRenderer() {
  const activePlacementVfx = useOasisStore(s => s.activePlacementVfx)
  const removePlacementVfx = useOasisStore(s => s.removePlacementVfx)

  return (
    <group userData={{ noPlacementSurface: true, ...DRAWN_AT_ONCE }}>
      {activePlacementVfx.map(vfx => (
        <PlacementVFX key={vfx.id} vfx={vfx} onComplete={removePlacementVfx} />
      ))}
    </group>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// Shared props interface for internal effect components
// ═══════════════════════════════════════════════════════════════════════════════
interface EffectProps {
  vfx: ActivePlacementVfx
  onComplete: (id: string) => void
}

// ═══════════════════════════════════════════════════════════════════════════════
// GROUND SLAM: the Godot sampler's ground slam (impact-fx, CC0), with its sound (the 'place-groundslam' pick)
// ═══════════════════════════════════════════════════════════════════════════════
function GroundSlamPlacementEffect({ vfx, onComplete }: EffectProps) {
  const played = useRef(false)
  if (!played.current) {
    played.current = true
    playSoundMoment('place-groundslam')
  }
  return <ImpactFx kind="groundslam" position={vfx.position} scale={1.15} onDone={() => onComplete(vfx.id)} />
}

// ═══════════════════════════════════════════════════════════════════════════════
// EARTH, WATER & WIND: the same author's sampler (impact-fx, CC0), each with its own sound pick ('place-<kind>').
// The three ground ones stand where the object lands; Water Impact splashes about chest height (the author's advice).
// ═══════════════════════════════════════════════════════════════════════════════
function SamplerPlacementEffect({ vfx, onComplete, kind, pick, lift = 0 }: EffectProps & { kind: ImpactFxKind; pick: string; lift?: number }) {
  const played = useRef(false)
  if (!played.current) {
    played.current = true
    playSoundMoment(pick)
  }
  const [x, y, z] = vfx.position
  return <ImpactFx kind={kind} position={[x, y + lift, z]} onDone={() => onComplete(vfx.id)} />
}

function StoneSpikesPlacementEffect(props: EffectProps) {
  return <SamplerPlacementEffect {...props} kind="stonespikes" pick="place-stonespikes" />
}

function TidalNovaPlacementEffect(props: EffectProps) {
  return <SamplerPlacementEffect {...props} kind="tidalnova" pick="place-tidalnova" />
}

function TornadoPlacementEffect(props: EffectProps) {
  return <SamplerPlacementEffect {...props} kind="tornado" pick="place-tornado" />
}

function WaterImpactPlacementEffect(props: EffectProps) {
  return <SamplerPlacementEffect {...props} kind="waterimpact" pick="place-waterimpact" lift={0.8} />
}

// ═══════════════════════════════════════════════════════════════════════════════
// OUR OWN (impact-fx, 4 Dec): drawn where the object lands, each with its sound pick ('place-<kind>').
// ═══════════════════════════════════════════════════════════════════════════════
function SkyPillarPlacementEffect(props: EffectProps) {
  return <SamplerPlacementEffect {...props} kind="skypillar" pick="place-skypillar" />
}

function PrismShatterPlacementEffect(props: EffectProps) {
  return <SamplerPlacementEffect {...props} kind="prismshatter" pick="place-prismshatter" />
}

function InkBloomPlacementEffect(props: EffectProps) {
  return <SamplerPlacementEffect {...props} kind="inkbloom" pick="place-inkbloom" />
}

function FirefliesPlacementEffect(props: EffectProps) {
  return <SamplerPlacementEffect {...props} kind="fireflies" pick="place-fireflies" />
}

function ConfettiPopPlacementEffect(props: EffectProps) {
  return <SamplerPlacementEffect {...props} kind="confettipop" pick="place-confettipop" />
}
