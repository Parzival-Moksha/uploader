'use client'

// ░▒▓ IMPACT FX — hit effects ported from SquigglyFish's "Godot 4 Hit & Impact VFX + SFX" sampler (CC0 1.0) ▓▒░
// critical: gold comic star burst, shards, sparks, twinkles (a firebolt landing)
// energy:   cyan plasma burst with electric arcs (a lightning bolt landing)
// groundslam: shock ring, glowing ground cracks, rocks, dust wall (a conjuration: an object placed)
// and from the same author's "Godot 4 Earth, Water & Wind Spells VFX + SFX" sampler (CC0 1.0), placement effects too:
// stonespikes: the ground splits and stone columns grind up, then crumble
// tidalnova:   water slams down and a wave rolls out over the ground
// tornado:     a tornado touches down, spins up, then blows apart
// waterimpact: an uneven splash that flings drops and foam (looks best about chest height)
// and five of our own (Hipster, 4 Dec), made from scratch under Perf's budget:
// skypillar:    a column of white-gold light slams down, a ground flash and a wide shock ring, then it thins; embers rise
// prismshatter: a hovering pane of crystal glass shines, cracks and bursts into tumbling prismatic shards
// inkbloom:     ink splashes on the ground, creeps out in tendrils with a gold rim, then drains back to a gold glint
// fireflies:    small warm lights spiral in from round the spot, gather and pop into one soft glow
// confettipop:  a cartoon pop, then paper confetti and curly streamers flutter down
// Each layer of the Godot scene is one InstancedMesh with a shared material (impact-fx-shaders.ts), and its
// particles are simulated here the way Godot's CPUParticles3D does: one burst (or, explosiveness < 1, one after
// another), a spot in the emission shape (sphere, ring, box), a direction within a spread, initial speed, gravity,
// radial and tangential acceleration, linear damping, a random scale and angle, lifetime randomness, a start delay
// (fx.gd's metadata/delay). Billboarding is done on the CPU per instance. One frame loop per effect; it removes
// itself when every layer is done.

import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'

import { impactMaterial, impactShaderInputs, type ShaderId, type ShaderParams } from './impact-fx-shaders'
import { useFlopCaps } from '../../../lib/use-flop-caps'
import { flopParticleAmount } from '../../../lib/flop-saver'

type Range = [number, number]
type Vec3 = [number, number, number]
/**
 * billboard: faces the camera, turned by its angle. upright: faces the camera, upright. velocity: faces the camera
 * with its Y along the on-screen flight. ground: flat, turned about Y by its angle. free: tumbles round a random
 * axis. fixed: as placed (Godot's plain 3D particle; the shader turns it by its angle). yaw: turned about Y by its
 * angle, tumbling with its spin. alignY: a real 3D basis with Y along the velocity (Godot's particle_flag_align_y).
 */
type Facing = 'billboard' | 'upright' | 'velocity' | 'ground' | 'free' | 'fixed' | 'yaw' | 'alignY'

interface LayerSpec {
  shader: ShaderId
  params?: ShaderParams
  /** sphere: Godot's SphereMesh (radius, height, radial segments, rings); cylinder: its open CylinderMesh (top, bottom, height, radial segments, rings). */
  mesh: { quad: Range } | { plane: number } | { rock: Range } | { sphere: [number, number, number, number] } | { cylinder: [number, number, number, number, number] }
  amount: number
  lifetime: number
  lifetimeRandomness?: number
  offsetY?: number
  /** The Godot node's position (m) when it is off the effect's vertical axis (wins over offsetY). */
  offset?: Vec3
  facing: Facing
  /** Degrees: a quad's turn about the view axis (or a ground plane's about Y). */
  angle?: Range
  emitRadius?: number
  /** Godot's ring emission round Y: inner and outer radius (m), and the ring's height. */
  ring?: { radius: Range; height?: number }
  /** Godot's box emission: half extents (m). */
  box?: Vec3
  /**
   * Godot's directed emission points on a ring: each particle flies straight out from the centre, tilted up by this
   * (its emission normal is (out, radial), normalized); direction and spread are not used.
   */
  radial?: number
  /** One particle per entry at its own spot (m) heading along `dir`, with four numbers for the shader (aData). */
  instances?: { at: Vec3; dir: Vec3; data: [number, number, number, number] }[]
  direction?: [number, number, number]
  /** Degrees around `direction`; 180 = every way. */
  spread?: number
  /** 1 = the spread lies flat on the ground plane. */
  flatness?: number
  gravityY?: number
  velocity?: Range
  damping?: Range
  scale?: Range
  angularVelocity?: Range
  /** Turns a second each particle tumbles, each its own way round (earth_rock's spin; Godot did it in the shader). */
  spin?: number
  /** m/s², along the line from the layer's origin (negative: inward). */
  radialAccel?: Range
  /** m/s², round the layer's origin (Godot: the origin-to-particle line crossed with gravity's direction). */
  tangentialAccel?: Range
  /** Seconds after the effect starts that this layer starts (fx.gd's metadata/delay). */
  delay?: number
  /** Godot's explosiveness (default 1: all at once); below 1 the particles start one after another over (1 - e) of the lifetime. */
  explosiveness?: number
  /** Lies on the floor: wins the depth test against it. */
  onGround?: boolean
  /** Godot's render_priority: draw order among the layers (without it, ground layers draw before the rest). */
  order?: number
}

export type ImpactFxKind = 'critical' | 'energy' | 'groundslam' | 'stonespikes' | 'tidalnova' | 'tornado' | 'waterimpact'
  | 'skypillar' | 'prismshatter' | 'inkbloom' | 'fireflies' | 'confettipop'

const UP: [number, number, number] = [0, 1, 0]

// Earth, Water & Wind: the colours several layers share.
const EARTH = { light: [0.74, 0.58, 0.41, 1], mid: [0.47, 0.34, 0.24, 1], dark: [0.24, 0.17, 0.12, 1] } satisfies ShaderParams
const EARTH_GLOW: [number, number, number, number] = [0.45, 0.92, 0.5, 1]
const WATER = { core: [0.92, 0.98, 1, 1], body: [0.16, 0.56, 0.96, 1], rim: [0.03, 0.18, 0.48, 1], shallow: [0.3, 0.84, 0.92, 1] } satisfies ShaderParams
const DROPLET = { core: [0.95, 1, 1, 1], body: [0.2, 0.6, 0.98, 1], rim: [0.03, 0.2, 0.52, 1] } satisfies ShaderParams
const DIRT = { light: [0.6, 0.48, 0.36, 1], dark: [0.33, 0.24, 0.17, 1] } satisfies ShaderParams
const FUNNEL = { core: [1, 1, 1, 1], body: [0.8, 1, 0.93, 1], rim: [0.1, 0.5, 0.46, 1] } satisfies ShaderParams

export const IMPACT_FX: Record<ImpactFxKind, LayerSpec[]> = {
  critical: [
    { shader: 'flash', params: { color: [1, 0.72, 0.2, 0.85], ray_count: 0, core_size: 0.5 }, mesh: { quad: [3.4, 3.4] }, amount: 1, lifetime: 0.25, facing: 'billboard' },
    { shader: 'lines', params: { color: [1, 0.72, 0.22, 1], count: 44, width: 0.022 }, mesh: { quad: [3.8, 3.8] }, amount: 1, lifetime: 0.3, facing: 'billboard', angle: [0, 360] },
    { shader: 'ring', params: { color: [1, 0.85, 0.45, 1], thickness: 0.06, start_radius: 0.3 }, mesh: { quad: [3, 3] }, amount: 1, lifetime: 0.3, facing: 'billboard' },
    { shader: 'star', mesh: { quad: [2.9, 2.9] }, amount: 1, lifetime: 0.4, facing: 'billboard', angle: [80, 100] },
    { shader: 'shard', mesh: { quad: [0.13, 0.4] }, amount: 16, lifetime: 0.6, lifetimeRandomness: 0.35, facing: 'velocity', direction: UP, spread: 180, gravityY: -9, velocity: [4, 9], damping: [4, 7], scale: [0.6, 1.4] },
    { shader: 'spark', params: { hot: [1, 1, 0.85, 1], cool: [1, 0.6, 0.1, 1] }, mesh: { quad: [0.04, 0.5] }, amount: 24, lifetime: 0.4, facing: 'velocity', direction: UP, spread: 180, gravityY: -5, velocity: [6, 12], damping: [6, 10], scale: [0.6, 1.2] },
    { shader: 'twinkle', mesh: { quad: [0.34, 0.34] }, amount: 12, lifetime: 0.75, lifetimeRandomness: 0.5, facing: 'billboard', emitRadius: 0.5, direction: UP, spread: 180, gravityY: 0.5, velocity: [1, 4], damping: [3, 5], angle: [0, 45], scale: [0.5, 1.3] },
  ],
  energy: [
    { shader: 'flash', params: { color: [0.1, 0.55, 1, 0.9], ray_count: 0, core_size: 0.55 }, mesh: { quad: [3, 3] }, amount: 1, lifetime: 0.35, facing: 'billboard' },
    { shader: 'ring', params: { color: [0.25, 0.8, 1, 1], thickness: 0.16, start_radius: 0.35 }, mesh: { quad: [2.5, 2.5] }, amount: 1, lifetime: 0.55, facing: 'billboard' },
    { shader: 'plasma', mesh: { quad: [2.5, 2.5] }, amount: 1, lifetime: 0.42, facing: 'upright' },
    { shader: 'arcs', mesh: { quad: [2.9, 2.9] }, amount: 1, lifetime: 0.4, facing: 'billboard', angle: [0, 360] },
    { shader: 'spark', params: { hot: [0.9, 1, 1, 1], cool: [0.1, 0.5, 1, 1] }, mesh: { quad: [0.04, 0.45] }, amount: 18, lifetime: 0.35, facing: 'velocity', direction: UP, spread: 180, gravityY: 0, velocity: [5, 11], damping: [8, 12], scale: [0.6, 1.2] },
    { shader: 'twinkle', params: { color: [0.3, 0.85, 1, 1] }, mesh: { quad: [0.3, 0.3] }, amount: 16, lifetime: 0.7, lifetimeRandomness: 0.5, facing: 'billboard', emitRadius: 0.5, direction: UP, spread: 180, gravityY: 0.8, velocity: [1.5, 4.5], damping: [3, 5], angle: [0, 90], scale: [0.5, 1.3] },
  ],
  groundslam: [
    { shader: 'groundCracks', mesh: { plane: 4.2 }, amount: 1, lifetime: 1, offsetY: 0.02, facing: 'ground', angle: [0, 360] },
    { shader: 'groundRing', mesh: { plane: 5 }, amount: 1, lifetime: 0.45, offsetY: 0.04, facing: 'ground', angle: [0, 360] },
    { shader: 'chunk', mesh: { rock: [0.11, 0.17] }, amount: 18, lifetime: 0.95, offsetY: 0.15, facing: 'free', emitRadius: 0.35, direction: UP, spread: 55, gravityY: -16, velocity: [4, 8.5], angularVelocity: [-720, 720], angle: [0, 360], scale: [0.5, 1.6] },
    { shader: 'puff', mesh: { quad: [1.25, 1.25] }, amount: 20, lifetime: 0.95, lifetimeRandomness: 0.3, offsetY: 0.3, facing: 'upright', emitRadius: 0.25, direction: [1, 0, 0], spread: 180, flatness: 1, gravityY: 1.2, velocity: [4, 9], damping: [5, 8], angle: [0, 360], scale: [0.6, 1.2] },
    { shader: 'spark', params: { hot: [1, 0.95, 0.75, 1], cool: [1, 0.4, 0.08, 1] }, mesh: { quad: [0.04, 0.4] }, amount: 22, lifetime: 0.45, offsetY: 0.1, facing: 'velocity', direction: UP, spread: 75, gravityY: -12, velocity: [5, 12], damping: [3, 6], scale: [0.6, 1.3] },
    { shader: 'flash', params: { color: [1, 0.7, 0.3, 1], ray_count: 0, core_size: 0.5 }, mesh: { quad: [3, 3] }, amount: 1, lifetime: 0.16, offsetY: 0.35, facing: 'billboard' },
    { shader: 'star', params: { body: [1, 0.62, 0.18, 1], rim: [0.85, 0.25, 0.05, 1], points: 6, short_points: 0.7 }, mesh: { quad: [2.6, 3.2] }, amount: 1, lifetime: 0.2, offsetY: 0.55, facing: 'billboard', angle: [85, 95] },
  ],

  // ── Earth, Water & Wind sampler: fx/stone_spikes/stone_spikes.tscn (13 layers there, 10 here: its four Column
  //    layers, one particle each, are one InstancedMesh with their sizes, delays and crumble times per instance) ──
  stonespikes: [
    { shader: 'earthCracks', params: { hot: EARTH_GLOW, edge: [0.15, 0.1, 0.07, 1], dirt: [0.5, 0.38, 0.27, 0.9], count: 8, width: 0.06, crater: 0.3, spread: 0.1, glow_until: 0.75, fade_from: 0.75 }, mesh: { plane: 3.2 }, amount: 1, lifetime: 1.3, offsetY: 0.02, facing: 'fixed', angle: [0, 360], onGround: true, order: -3 },
    { shader: 'puff', params: { ...DIRT, opacity: 0.75 }, mesh: { quad: [0.7, 0.7] }, amount: 12, lifetime: 0.9, offsetY: 0.25, facing: 'upright', ring: { radius: [0.307, 0.497], height: 0.02 }, radial: 0, gravityY: 0.3, velocity: [1.5, 2.4], angle: [0, 360], scale: [0.7, 1.3], order: -1 },
    {
      shader: 'earthSpike', params: { ...EARTH, glow: EARTH_GLOW, glow_until: 0.6, base: 1, taper: 12, jag: 0.25, bend: 0.05, strata: 4, erupt: 0.1, chunks: 7 },
      mesh: { cylinder: [1, 1, 1, 6, 3] }, amount: 4, lifetime: 1.1, facing: 'alignY', velocity: [0.02, 0.02], angle: [0, 360], order: 0,
      // Column1..4: the node's spot, its aim, and (mesh radius, height, delay, crumble_from) from its CylinderMesh and material.
      instances: [
        { at: [-0.1, -0.1, -0.1], dir: [0.25, 1, -0.05], data: [0.42, 2.1, 0, 0.627] },
        { at: [0.35, -0.1, 0.05], dir: [0.5, 1, 0.1], data: [0.34, 1.55, 0.055, 0.635] },
        { at: [-0.45, -0.1, 0.2], dir: [-0.2, 1, 0.2], data: [0.3, 1.25, 0.109, 0.653] },
        { at: [0.1, -0.1, 0.45], dir: [0.3, 1, 0.55], data: [0.25, 0.85, 0.164, 0.674] },
      ],
    },
    { shader: 'earthRock', params: { ...EARTH, glow: [0.45, 0.92, 0.5, 0.6], glow_until: 0.4, stretch: [1.2, 0.7, 1.2], grow: 0.1, shrink_from: 0.8 }, mesh: { sphere: [0.15, 0.3, 6, 3] }, amount: 14, lifetime: 1.1, offsetY: 0.03, facing: 'free', ring: { radius: [0.1, 0.75], height: 0.02 }, direction: UP, spread: 0, velocity: [0.02, 0.02], angle: [0, 360], scale: [0.7, 1.4], order: 0 },
    { shader: 'earthRock', params: { ...EARTH, glow: [0.45, 0.92, 0.5, 0], lumpy: 0.3, stretch: [1.5, 0.4, 1.25], grow: 0.03, shrink_from: 0.78, tilt: 0.6, rise: 0.08, tilt_up: 0.1 }, mesh: { sphere: [0.22, 0.44, 6, 3] }, amount: 11, lifetime: 1.1, offsetY: 0.02, facing: 'yaw', ring: { radius: [0.85, 1.1], height: 0.02 }, angle: [0, 360], scale: [0.8, 1.2], order: 0 },
    { shader: 'earthRock', params: { ...EARTH, glow: [0.45, 0.92, 0.5, 0.8], glow_until: 0.5, shrink_from: 0.85 }, mesh: { sphere: [0.06, 0.12, 6, 3] }, amount: 16, lifetime: 0.75, offsetY: 0.1, facing: 'free', ring: { radius: [0.15, 0.6], height: 0.02 }, direction: UP, spread: 55, gravityY: -10, velocity: [2.5, 6.5], damping: [1, 2], angle: [0, 360], scale: [0.6, 1.3], spin: 2, order: 0 },
    { shader: 'earthRock', params: { ...EARTH, shrink_from: 0.85 }, mesh: { sphere: [0.08, 0.16, 6, 3] }, amount: 8, lifetime: 0.75, offset: [0.15, 1, 0], facing: 'free', box: [0.45, 0.45, 0.3], direction: UP, spread: 75, gravityY: -9, velocity: [0.6, 1.8], angle: [0, 360], scale: [0.6, 1.3], spin: 1.5, delay: 0.28, order: 0 },
    { shader: 'earthRock', params: { ...EARTH, shrink_from: 0.88, delay: 0.57 }, mesh: { sphere: [0.1, 0.2, 6, 3] }, amount: 16, lifetime: 1.25, offset: [0.15, 0.1, 0], facing: 'free', box: [0.5, 0, 0.35], direction: UP, spread: 6, gravityY: -12, velocity: [4.2, 7], angle: [0, 360], scale: [0.6, 1.3], spin: 1.5, order: 0 },
    { shader: 'puff', params: { ...DIRT, opacity: 0.7 }, mesh: { quad: [0.75, 0.75] }, amount: 10, lifetime: 0.55, offsetY: 1, facing: 'upright', box: [0.5, 0.8, 0.4], direction: UP, spread: 60, gravityY: -0.3, velocity: [0.2, 0.6], damping: [1, 2], angle: [0, 360], scale: [0.7, 1.3], delay: 0.7, explosiveness: 0.6, order: -1 },
    { shader: 'flash', params: { color: [0.78, 0.96, 0.66, 1], ray_count: 0, core_size: 0.45 }, mesh: { quad: [3.4, 3.4] }, amount: 1, lifetime: 0.14, offsetY: 0.4, facing: 'billboard', order: 3 },
  ],

  // ── fx/tidal_nova/tidal_nova.tscn (9 layers, as there) ──
  tidalnova: [
    { shader: 'pool', params: { core: [0.92, 0.98, 1, 1], body: [0.05, 0.22, 0.45, 1], sheen: [0.12, 0.38, 0.66, 1], rim: [0.03, 0.14, 0.34, 1], bubbles: 0, spread: 0.45, fade_from: 0.55, opacity: 0.45 }, mesh: { plane: 5 }, amount: 1, lifetime: 0.9, offsetY: 0.02, facing: 'fixed', angle: [0, 360], onGround: true, order: -3 },
    { shader: 'ripple', params: { core: [0.95, 1, 1, 1], body: [0.4, 0.8, 1, 1], rim: [0.1, 0.4, 0.85, 1], trough: [0.02, 0.1, 0.26, 0.5], thickness: 0.28, start_radius: 0.12, ease: 1.4 }, mesh: { plane: 5.2 }, amount: 1, lifetime: 0.6, offsetY: 0.03, facing: 'fixed', onGround: true, order: -2 },
    { shader: 'waterSplash', params: { ...WATER }, mesh: { plane: 2.6 }, amount: 1, lifetime: 0.32, offsetY: 0.05, facing: 'fixed', angle: [0, 360], onGround: true, order: -1 },
    { shader: 'waterBand', params: { ...WATER, radius_from: 0.25, radius_to: 2.45, ease: 1.4, height: 0.6, rise: 0.12, sink_from: 0.45, flare: 0.12, waves: 7, crest: 0.28, fade_from: 0.75 }, mesh: { cylinder: [1, 1, 1, 64, 4] }, amount: 1, lifetime: 0.6, facing: 'fixed', order: 1 },
    { shader: 'waterBand', params: { ...WATER, radius_from: 0.2, radius_to: 0.45, ease: 2, height: 0.9, rise: 0.2, sink_from: 0.4, flare: 0.7, fingers: 9, fade_from: 0.7 }, mesh: { cylinder: [1, 1, 1, 64, 4] }, amount: 1, lifetime: 0.4, facing: 'fixed', order: 2 },
    { shader: 'blob', params: { ...DROPLET, wobble: 0.05, along_velocity: 1 }, mesh: { quad: [0.1, 0.26] }, amount: 26, lifetime: 0.55, offsetY: 0.4, facing: 'velocity', ring: { radius: [0.303, 0.398], height: 0.02 }, radial: 0.9, gravityY: -9, velocity: [3, 4.2], angle: [0, 360], order: 2 },
    { shader: 'foam', mesh: { quad: [0.4, 0.4] }, amount: 18, lifetime: 0.55, offsetY: 0.5, facing: 'upright', ring: { radius: [0.302, 0.349], height: 0.02 }, radial: 0, gravityY: 0, velocity: [3.2, 4.2], angle: [0, 360], scale: [0.7, 1.2], order: 3 },
    { shader: 'puff', params: { light: [1, 1, 1, 1], dark: [0.4, 0.72, 1, 1], opacity: 0.9 }, mesh: { quad: [0.55, 0.55] }, amount: 8, lifetime: 0.6, offsetY: 0.45, facing: 'upright', ring: { radius: [0.303, 0.398], height: 0.02 }, radial: 0, gravityY: 0.5, velocity: [2.8, 3.8], angle: [0, 360], scale: [0.7, 1.3], order: -2 },
    { shader: 'flash', params: { color: [0.5, 0.82, 1, 1], ray_count: 0, core_size: 0.45 }, mesh: { quad: [4.5, 4.5] }, amount: 1, lifetime: 0.14, offsetY: 0.3, facing: 'billboard', order: 4 },
  ],

  // ── fx/tornado/tornado.tscn (7 layers, as there) ──
  tornado: [
    { shader: 'windSwirl', params: { core: [0.95, 0.96, 0.9, 1], body: [0.78, 0.8, 0.72, 1], rim: [0.42, 0.46, 0.4, 1], arms: 6, reach_from: 0.95, reach_to: 0.35, ease: -1, turns: 1.4, span: 2.4, drift: -0.08, thickness: 0.06, grow: 0.2, catch_from: 0.75, pop: 0, opacity: 0.8 }, mesh: { plane: 3.2 }, amount: 1, lifetime: 1.1, offsetY: 0.03, facing: 'fixed', angle: [0, 360], onGround: true, order: -4 },
    { shader: 'flash', params: { color: [0.55, 1, 0.85, 0.9], ray_count: 0, core_size: 0.42 }, mesh: { quad: [3, 3] }, amount: 1, lifetime: 0.14, offsetY: 0.4, facing: 'billboard', order: -3 },
    { shader: 'windDust', params: { light: [0.9, 0.92, 0.86, 1], dark: [0.34, 0.39, 0.36, 1], opacity: 0.65 }, mesh: { quad: [0.5, 0.8] }, amount: 18, lifetime: 0.8, explosiveness: 0.4, offsetY: 0.25, facing: 'velocity', ring: { radius: [0.25, 0.6], height: 0.02 }, gravityY: 0.6, radialAccel: [-4, -2.8], tangentialAccel: [4.8, 6], angle: [0, 360], scale: [0.7, 1.3], order: -2 },
    { shader: 'windFunnel', params: { ...FUNNEL, dust: [0.78, 0.8, 0.72, 0.5], height: 2.8, bands: 3, twist: 1.6, spin: 3.2, width: 0.4, veil: 0.25, sway: 0.14, grow: 0.2, unwind_from: 0.7 }, mesh: { cylinder: [0.42, 0.1, 2.8, 28, 6] }, amount: 1, lifetime: 1.05, offsetY: 1.4, facing: 'fixed', order: -1 },
    { shader: 'windFunnel', params: { ...FUNNEL, dust: [0.78, 0.8, 0.72, 0.6], height: 3, bands: 4, twist: 1.2, spin: 2.2, width: 0.3, veil: 0.1, sway: 0.16, grow: 0.22, unwind_from: 0.72 }, mesh: { cylinder: [0.78, 0.18, 3, 28, 6] }, amount: 1, lifetime: 1.1, offsetY: 1.5, facing: 'fixed', order: 0 },
    { shader: 'windWisp', params: { ...FUNNEL, body: [0.86, 1, 0.95, 1], rim: [0.07, 0.44, 0.4, 1] }, mesh: { quad: [0.06, 0.6] }, amount: 16, lifetime: 0.5, explosiveness: 0.2, offsetY: 0.3, facing: 'velocity', ring: { radius: [0.3, 0.55], height: 0.02 }, direction: UP, spread: 20, gravityY: 4, velocity: [1, 2], radialAccel: [-3, -2.1], tangentialAccel: [11.2, 14], angle: [0, 360], scale: [0.6, 1.3], order: 1 },
    { shader: 'windLeaf', mesh: { quad: [0.1736, 0.28] }, amount: 18, lifetime: 0.9, explosiveness: 0.2, offsetY: 0.2, facing: 'billboard', ring: { radius: [0.4, 0.95], height: 0.02 }, direction: UP, spread: 20, gravityY: 3, velocity: [0.5, 1.5], angularVelocity: [-600, 600], radialAccel: [-5, -3.5], tangentialAccel: [8, 10], angle: [0, 360], scale: [0.6, 1.3], order: 2 },
  ],

  // ── fx/water_impact/water_impact.tscn (6 layers, as there; Globs had Godot's default amount, 8) ──
  waterimpact: [
    { shader: 'puff', params: { light: [1, 1, 1, 1], dark: [0.4, 0.72, 1, 1], opacity: 0.9 }, mesh: { quad: [0.45, 0.45] }, amount: 4, lifetime: 0.55, facing: 'upright', direction: UP, spread: 180, gravityY: 0.2, velocity: [1, 2.6], damping: [3, 5], angle: [0, 360], scale: [0.7, 1.3], order: -2 },
    { shader: 'flash', params: { color: [0.5, 0.82, 1, 1], ray_count: 0, core_size: 0.45 }, mesh: { quad: [3, 3] }, amount: 1, lifetime: 0.14, facing: 'billboard', order: -1 },
    { shader: 'blob', params: { ...DROPLET, wobble: 0.08, shrink: 0.3 }, mesh: { quad: [0.34, 0.34] }, amount: 8, lifetime: 0.5, facing: 'upright', direction: UP, spread: 180, gravityY: -7, velocity: [1.5, 4], damping: [3, 5], angle: [0, 360], scale: [0.6, 1.3], order: 1 },
    { shader: 'blob', params: { ...DROPLET, wobble: 0.05, along_velocity: 1 }, mesh: { quad: [0.11, 0.286] }, amount: 26, lifetime: 0.6, lifetimeRandomness: 0.4, facing: 'velocity', direction: UP, spread: 180, gravityY: -10, velocity: [3, 8], damping: [2, 4], angle: [0, 360], scale: [0.6, 1.3], order: 2 },
    { shader: 'foam', mesh: { quad: [0.36, 0.36] }, amount: 7, lifetime: 0.6, facing: 'upright', direction: UP, spread: 180, gravityY: -1.5, velocity: [1, 2.8], damping: [3, 5], angle: [0, 360], scale: [0.7, 1.2], order: 1 },
    { shader: 'waterSplash', params: { ...WATER }, mesh: { quad: [2.7, 2.7] }, amount: 1, lifetime: 0.36, facing: 'upright', angle: [0, 360], order: 3 },
  ],

  // ── Our own (Hipster, 4 Dec). Sky Pillar: the column's head falls 9 m in 0.15 s (fall 0.094 of 1.6 s); everything
  //    that lands starts at 0.14 s: the flash, the ground's shock ring and halo, the sparks; embers rise after. ──
  skypillar: [
    { shader: 'groundGlow', params: { color: [1, 0.7, 0.22, 1], hot: [1, 0.97, 0.85, 1], pool: 0.3, ring: 0.42, ring_w: 0.03, rays: 16, spin: 0.5, attack: 0.06, release_from: 0.5, intensity: 1 }, mesh: { plane: 3.2 }, amount: 1, lifetime: 1.4, delay: 0.13, offsetY: 0.02, facing: 'ground', angle: [0, 360], onGround: true, order: -3 },
    { shader: 'skyShock', params: { reach: 4.2, start: 0.4, thickness: 0.14, flash: 0.4, flash_r: 0.7 }, mesh: { plane: 2 }, amount: 1, lifetime: 0.36, delay: 0.14, offsetY: 0.03, facing: 'fixed', onGround: true, order: -2 },
    { shader: 'skyPillar', params: { fall: 0.094, thin_from: 0.28, flare: 0.9, swell: 0.7 }, mesh: { cylinder: [0.38, 0.38, 9, 24, 24] }, amount: 1, lifetime: 1.6, offsetY: 4.5, facing: 'fixed', order: 0 },
    { shader: 'spark', params: { hot: [1, 1, 0.94, 1], cool: [1, 0.8, 0.4, 1] }, mesh: { quad: [0.05, 1.1] }, amount: 12, lifetime: 0.17, offsetY: 3.8, box: [0.45, 1.4, 0.45], direction: [0, -1, 0], spread: 2, velocity: [20, 26], facing: 'velocity', order: 1 },
    { shader: 'spark', params: { hot: [1, 1, 0.9, 1], cool: [1, 0.62, 0.18, 1] }, mesh: { quad: [0.05, 0.45] }, amount: 26, lifetime: 0.45, delay: 0.14, offsetY: 0.1, facing: 'velocity', direction: UP, spread: 82, gravityY: -9, velocity: [5, 10], damping: [4, 7], scale: [0.6, 1.3], order: 1 },
    { shader: 'mote', params: { color: [1, 0.78, 0.32, 1], color2: [1, 0.55, 0.14, 1], hot: [1, 0.97, 0.8, 1], halo: 6, blink: 9, fade_in: 0.1, out_from: 0.55, out_to: 1 }, mesh: { quad: [0.15, 0.15] }, amount: 30, lifetime: 1.1, lifetimeRandomness: 0.3, delay: 0.3, explosiveness: 0.6, offsetY: 0.15, ring: { radius: [0.1, 0.75], height: 0.3 }, direction: UP, spread: 25, gravityY: 0.6, velocity: [0.5, 1.4], damping: [0.3, 0.8], tangentialAccel: [-0.8, 0.8], scale: [0.6, 1.3], facing: 'billboard', order: 2 },
    { shader: 'flash', params: { color: [1, 0.86, 0.5, 1], ray_count: 0, core_size: 0.42 }, mesh: { quad: [3.6, 3.6] }, amount: 1, lifetime: 0.2, delay: 0.14, offsetY: 0.35, facing: 'billboard', order: 3 },
  ],

  // ── Prism Shatter: the pane (1.55 m up, above most objects) pops in, shines, cracks from 0.3 s and bursts at 0.42 s (its shatter, 0.7 of 0.6 s). ──
  prismshatter: [
    { shader: 'groundGlow', params: { color: [0.8, 0.95, 1, 1], hot: [1, 1, 1, 1], pool: 0.22, ring: 0.34, ring_w: 0.3, attack: 0.3, release_from: 0.5, intensity: 0.24, rainbow: 1 }, mesh: { plane: 2.4 }, amount: 1, lifetime: 0.8, offsetY: 0.02, facing: 'ground', angle: [0, 360], onGround: true, order: -3 },
    { shader: 'glassPane', params: { glass: [0.82, 0.93, 1, 0.22], edge: [1, 1, 1, 1], pane: 0.55, cells: 3.4, appear: 0.22, crack_from: 0.5, shatter: 0.7, sheen: 0.55 }, mesh: { quad: [2.6, 2.6] }, amount: 1, lifetime: 0.6, offsetY: 1.55, facing: 'upright', angle: [0, 360], order: 0 },
    { shader: 'prismShard', params: { tint: 0.92, opacity: 0.85 }, mesh: { quad: [0.22, 0.22] }, amount: 48, lifetime: 0.75, lifetimeRandomness: 0.3, delay: 0.42, offsetY: 1.55, box: [0.35, 0.45, 0.2], direction: UP, spread: 180, gravityY: -9, velocity: [2, 5], damping: [1, 2.5], angularVelocity: [360, 900], angle: [0, 360], scale: [0.5, 1.5], facing: 'free', order: 1 },
    { shader: 'twinkle', params: { color: [0.85, 0.95, 1, 1] }, mesh: { quad: [0.3, 0.3] }, amount: 14, lifetime: 0.6, lifetimeRandomness: 0.4, delay: 0.42, offsetY: 1.55, box: [0.45, 0.5, 0.2], direction: UP, spread: 180, gravityY: -2, velocity: [0.5, 2], damping: [1, 2], angle: [0, 45], scale: [0.5, 1.2], facing: 'billboard', order: 2 },
    { shader: 'flash', params: { color: [0.85, 0.95, 1, 0.9], ray_count: 3, core_size: 0.3 }, mesh: { quad: [2.4, 2.4] }, amount: 1, lifetime: 0.16, delay: 0.4, offsetY: 1.55, facing: 'billboard', angle: [0, 360], order: 3 },
  ],

  // ── Ink Bloom: the ink splashes out (0.23 s), creeps, drains from 0.9 s; gold flecks are drawn in, a last glint. ──
  inkbloom: [
    { shader: 'inkBloom', params: { reach: 0.82, splash: 0.16, drain_from: 0.62, fingers: 7, rim: 0.012, warp: 0.35 }, mesh: { plane: 4.4 }, amount: 1, lifetime: 1.45, offsetY: 0.02, facing: 'ground', angle: [0, 360], onGround: true, order: -3 },
    { shader: 'waterBand', params: { core: [1, 0.8, 0.35, 1], body: [0.1, 0.04, 0.15, 1], rim: [0.02, 0.01, 0.03, 1], shallow: [0.25, 0.1, 0.35, 1], radius_from: 0.15, radius_to: 0.35, ease: 2, height: 0.7, rise: 0.25, sink_from: 0.45, flare: 0.8, fingers: 9, crest: 0.12, fade_from: 0.75 }, mesh: { cylinder: [1, 1, 1, 48, 4] }, amount: 1, lifetime: 0.45, facing: 'fixed', order: 1 },
    { shader: 'blob', params: { core: [1, 0.82, 0.4, 1], body: [0.09, 0.03, 0.13, 1], rim: [0.02, 0.01, 0.03, 1], wobble: 0.05, along_velocity: 1 }, mesh: { quad: [0.1, 0.24] }, amount: 16, lifetime: 0.7, lifetimeRandomness: 0.25, offsetY: 0.3, ring: { radius: [0.1, 0.25], height: 0.05 }, radial: 2.2, gravityY: -11, velocity: [3, 4.8], scale: [0.6, 1.3], facing: 'velocity', order: 2 },
    { shader: 'mote', params: { color: [1, 0.8, 0.35, 1], color2: [1, 0.9, 0.55, 1], hot: [1, 1, 0.85, 1], halo: 7, blink: 12, fade_in: 0.15, out_from: 0.7, out_to: 1 }, mesh: { quad: [0.12, 0.12] }, amount: 14, lifetime: 0.5, delay: 0.85, offsetY: 0.06, ring: { radius: [0.5, 1.2] }, direction: UP, spread: 20, gravityY: 0.1, velocity: [0.2, 0.5], radialAccel: [-9, -6], facing: 'billboard', order: 2 },
    { shader: 'twinkle', params: { color: [1, 0.8, 0.3, 1] }, mesh: { quad: [0.9, 0.9] }, amount: 1, lifetime: 0.3, delay: 1.25, offsetY: 0.12, facing: 'billboard', order: 3 },
  ],

  // ── Fireflies: they spiral in and gather by 1.04 s (converge 0.72 of 1.45 s), brighten, and pop at 1.16 s. ──
  fireflies: [
    { shader: 'groundGlow', params: { color: [1, 0.78, 0.35, 1], hot: [1, 0.92, 0.6, 1], pool: 0.45, attack: 0.55, release_from: 0.75, intensity: 0.45 }, mesh: { plane: 2.4 }, amount: 1, lifetime: 1.6, offsetY: 0.02, facing: 'ground', onGround: true, order: -3 },
    { shader: 'mote', params: { spiral: 1, turns: 1.4, converge: 0.76, orbit: 0.45, radius_from: 1.5, height_from: 1.5, height_to: 0.7, blink: 7, size_jitter: 0.35, color: [1, 0.9, 0.4, 1], color2: [0.72, 1, 0.35, 1], hot: [1, 1, 0.85, 1], halo: 3.2, fade_in: 0.12, out_from: 0.8, out_to: 0.83, flare: 0.5, dot_size: 0.14 }, mesh: { quad: [0.36, 0.36] }, amount: 38, lifetime: 1.45, facing: 'fixed', order: 1 },
    { shader: 'flash', params: { color: [1, 0.74, 0.3, 0.9], ray_count: 0, core_size: 0.6 }, mesh: { quad: [2.2, 2.2] }, amount: 1, lifetime: 0.45, delay: 1.16, offsetY: 0.7, facing: 'billboard', order: 2 },
    { shader: 'mote', params: { color: [1, 0.9, 0.45, 1], color2: [0.8, 1, 0.45, 1], hot: [1, 1, 0.9, 1], halo: 6, blink: 14, fade_in: 0.02, out_from: 0.4, out_to: 1 }, mesh: { quad: [0.1, 0.1] }, amount: 12, lifetime: 0.5, lifetimeRandomness: 0.3, delay: 1.16, offsetY: 0.7, emitRadius: 0.08, direction: UP, spread: 180, gravityY: 0.3, velocity: [0.8, 1.8], damping: [2.5, 3.5], facing: 'billboard', order: 2 },
  ],

  // ── Confetti Pop: the pop (0.32 s), cartoon puffs, then the confetti and streamers flutter down. ──
  confettipop: [
    { shader: 'puff', params: { light: [1, 1, 1, 1], dark: [0.8, 0.76, 0.95, 1], opacity: 0.95 }, mesh: { quad: [0.55, 0.55] }, amount: 6, lifetime: 0.45, offsetY: 0.5, emitRadius: 0.15, direction: [1, 0, 0], spread: 180, flatness: 1, gravityY: 0.4, velocity: [1.5, 2.8], damping: [5, 7], angle: [0, 360], scale: [0.7, 1.2], facing: 'upright', order: -1 },
    { shader: 'popBurst', mesh: { quad: [2.1, 2.1] }, amount: 1, lifetime: 0.32, offsetY: 0.6, facing: 'billboard', angle: [0, 45], order: 0 },
    { shader: 'confetti', params: { sway: 0.12, shrink_from: 0.82 }, mesh: { quad: [0.09, 0.13] }, amount: 100, lifetime: 1.5, lifetimeRandomness: 0.2, offsetY: 0.5, emitRadius: 0.12, direction: UP, spread: 55, gravityY: -6.5, velocity: [3.5, 7], damping: [3.5, 5], angularVelocity: [360, 1000], angle: [0, 360], scale: [0.7, 1.2], facing: 'free', order: 1 },
    { shader: 'streamer', params: { curls: 2.5, width: 0.45, unfurl: 0.25 }, mesh: { quad: [0.2, 1] }, amount: 4, lifetime: 1.2, offsetY: 0.5, direction: UP, spread: 40, gravityY: -6, velocity: [5, 7], damping: [3, 4], facing: 'velocity', order: 1 },
  ],
}

/** How long one layer lasts: its delay, then its last particle's start and lifetime. */
function layerDuration(layer: LayerSpec): number {
  const stagger = (1 - (layer.explosiveness ?? 1)) * (layer.amount - 1) / layer.amount
  return (layer.delay ?? 0) + layer.lifetime * (1 + stagger)
}

/** How long an effect lasts (its longest layer). */
export function impactFxDuration(kind: ImpactFxKind): number {
  return Math.max(...IMPACT_FX[kind].map(layerDuration))
}

/**
 * A layer's shared material, drawn once (one draw call a layer, Perf's budget rule 1). Until 4 Dec the Hit & Impact
 * kinds (critical, energy, groundslam) drew their transparent double-sided layers twice (back faces, then front), 12 to
 * 14 draw calls each; their layers face the camera or lie flat, so one pass shows the same (checked on the sheet).
 */
export function impactFxLayerMaterial(_kind: ImpactFxKind, spec: LayerSpec): THREE.ShaderMaterial {
  return impactMaterial(spec.shader, spec.params, spec.onGround, true)
}

const rand = (r: Range | undefined, fallback = 0) => (r ? r[0] + Math.random() * (r[1] - r[0]) : fallback)
const DEG = Math.PI / 180

function makeGeometry(mesh: LayerSpec['mesh']): THREE.BufferGeometry {
  if ('quad' in mesh) return new THREE.PlaneGeometry(mesh.quad[0], mesh.quad[1])
  if ('plane' in mesh) return new THREE.PlaneGeometry(mesh.plane, mesh.plane).rotateX(-Math.PI / 2)
  // Godot's SphereMesh and CylinderMesh have rings + 1 bands; three counts the bands.
  if ('sphere' in mesh) {
    const [radius, height, segments, rings] = mesh.sphere
    return new THREE.SphereGeometry(radius, segments, rings + 1).scale(1, height / (radius * 2), 1)
  }
  if ('cylinder' in mesh) {
    const [top, bottom, height, segments, rings] = mesh.cylinder
    return new THREE.CylinderGeometry(top, bottom, height, segments, rings + 1, true)
  }
  // Godot's SphereMesh(radius, height, radial_segments 5, rings 2): a squashed low-poly rock.
  return new THREE.SphereGeometry(mesh.rock[0], 5, 2).scale(1, mesh.rock[1] / (mesh.rock[0] * 2), 1).toNonIndexed()
}

/** A direction within `spread` degrees of `dir` (flatness 1: within the ground plane). */
function spreadDirection(dir: THREE.Vector3, spreadDeg: number, flatness: number, out: THREE.Vector3): THREE.Vector3 {
  if (flatness >= 1) {
    const base = Math.atan2(dir.z, dir.x)
    const a = base + (Math.random() * 2 - 1) * spreadDeg * DEG
    return out.set(Math.cos(a), 0, Math.sin(a))
  }
  const cosMax = Math.cos(Math.min(180, spreadDeg) * DEG)
  const cosT = 1 - Math.random() * (1 - cosMax)
  const sinT = Math.sqrt(Math.max(0, 1 - cosT * cosT))
  const phi = Math.random() * Math.PI * 2
  out.set(Math.cos(phi) * sinT, cosT, Math.sin(phi) * sinT) // around +Y
  return out.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir))
}

interface Particle {
  pos: THREE.Vector3
  vel: THREE.Vector3
  life: number
  /** Seconds after the effect starts that it appears (the layer's delay and its place in a staggered emission). */
  start: number
  damping: number
  scale: number
  angle: number
  spin: THREE.Vector3
  angVel: number
  radialAccel: number
  tangentialAccel: number
}

class Layer {
  readonly mesh: THREE.InstancedMesh
  private readonly ages: Float32Array
  private readonly angles: Float32Array | null
  private readonly times: Float32Array | null
  private readonly particles: Particle[]
  /** The emitter's spot: radial and tangential acceleration pull round it. */
  private readonly origin: THREE.Vector3
  readonly lifetime: number

  constructor(private readonly spec: LayerSpec, scale: number, material: THREE.ShaderMaterial) {
    const geometry = makeGeometry(spec.mesh)
    const inputs = impactShaderInputs(spec.shader)
    this.ages = new Float32Array(spec.amount)
    const seeds = new Float32Array(spec.amount)
    for (let i = 0; i < spec.amount; i++) seeds[i] = Math.random()
    geometry.setAttribute('aAge', new THREE.InstancedBufferAttribute(this.ages, 1))
    geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1))
    this.angles = inputs.includes('angle') ? new Float32Array(spec.amount) : null
    this.times = inputs.includes('time') ? new Float32Array(spec.amount) : null
    if (this.angles) geometry.setAttribute('aAngle', new THREE.InstancedBufferAttribute(this.angles, 1))
    if (this.times) geometry.setAttribute('aTime', new THREE.InstancedBufferAttribute(this.times, 1))
    if (inputs.includes('data')) {
      const data = new Float32Array(spec.amount * 4)
      const own = spec.instances ?? []
      for (let i = 0; i < spec.amount; i++) data.set(own.length ? own[i % own.length].data : [0, 0, 0, 0], i * 4)
      geometry.setAttribute('aData', new THREE.InstancedBufferAttribute(data, 4))
    }
    this.mesh = new THREE.InstancedMesh(geometry, material, spec.amount)
    this.mesh.frustumCulled = false
    // Godot's render_priority keeps its order among the layers (1.1 .. 1.9: after the scene, like the old 1 and 2).
    this.mesh.renderOrder = spec.order !== undefined ? 1.5 + spec.order * 0.1 : spec.facing === 'ground' ? 1 : 2
    const dir = new THREE.Vector3(...(spec.direction ?? [1, 0, 0])).normalize()
    this.origin = new THREE.Vector3(...(spec.offset ?? [0, spec.offsetY ?? 0, 0])).multiplyScalar(scale)
    const explosiveness = spec.explosiveness ?? 1
    this.particles = Array.from({ length: spec.amount }, (_, i) => {
      const own = spec.instances?.length ? spec.instances[i % spec.instances.length] : undefined
      const pos = own ? new THREE.Vector3(...own.at).multiplyScalar(scale) : this.origin.clone()
      let out: THREE.Vector3 | null = null // a directed point's emission normal
      if (spec.emitRadius) {
        const r = spec.emitRadius * scale * Math.cbrt(Math.random())
        pos.add(new THREE.Vector3().randomDirection().multiplyScalar(r))
      } else if (spec.ring) {
        // Godot's ring: an even spread over its area, a random height within it.
        const [inner, outer] = spec.ring.radius
        const a = Math.random() * Math.PI * 2
        const r = Math.sqrt(Math.random() * (outer * outer - inner * inner) + inner * inner)
        pos.add(new THREE.Vector3(Math.cos(a) * r, (Math.random() - 0.5) * (spec.ring.height ?? 0), Math.sin(a) * r).multiplyScalar(scale))
        if (spec.radial !== undefined) out = new THREE.Vector3(Math.cos(a), spec.radial, Math.sin(a)).normalize()
      } else if (spec.box) {
        const [x, y, z] = spec.box
        pos.add(new THREE.Vector3((Math.random() * 2 - 1) * x, (Math.random() * 2 - 1) * y, (Math.random() * 2 - 1) * z).multiplyScalar(scale))
      }
      const speed = rand(spec.velocity) * scale
      const heading = own ? new THREE.Vector3(...own.dir).normalize() : out
      const vel = speed > 0
        ? (heading ?? spreadDirection(dir, spec.spread ?? 45, spec.flatness ?? 0, new THREE.Vector3())).multiplyScalar(speed)
        : new THREE.Vector3()
      return {
        pos, vel,
        life: spec.lifetime * (1 - Math.random() * (spec.lifetimeRandomness ?? 0)),
        start: (spec.delay ?? 0) + (i / spec.amount) * spec.lifetime * (1 - explosiveness),
        damping: rand(spec.damping) * scale,
        scale: rand(spec.scale, 1) * scale,
        angle: rand(spec.angle) * DEG,
        spin: new THREE.Vector3().randomDirection(),
        angVel: spec.spin ? spec.spin * Math.PI * 2 * (Math.random() < 0.5 ? -1 : 1) : rand(spec.angularVelocity) * DEG,
        radialAccel: rand(spec.radialAccel),
        tangentialAccel: rand(spec.tangentialAccel),
      }
    })
    this.lifetime = spec.lifetime
  }

  private static readonly _m = new THREE.Matrix4()
  private static readonly _zero = new THREE.Matrix4().makeScale(0, 0, 0)
  private static readonly _q = new THREE.Quaternion()
  private static readonly _q2 = new THREE.Quaternion()
  private static readonly _s = new THREE.Vector3()
  private static readonly _x = new THREE.Vector3()
  private static readonly _y = new THREE.Vector3()
  private static readonly _z = new THREE.Vector3()
  private static readonly _d = new THREE.Vector3()
  private static readonly _zAxis = new THREE.Vector3(0, 0, 1)
  private static readonly _yAxis = new THREE.Vector3(0, 1, 0)

  /** Moves the particles to time `t` (s since the effect began, stepped by `dt`); false once every one is gone. */
  update(t: number, dt: number, camera: THREE.Camera, gravityScale: number): boolean {
    const { _m, _zero, _q, _q2, _s, _x, _y, _z, _d, _zAxis, _yAxis } = Layer
    const gravityY = this.spec.gravityY ?? 0
    let alive = false
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i]
      const local = t - p.start // its own time
      if (local < 0) {
        // Not started yet (a delayed layer, a staggered emission): there, but nothing drawn.
        alive = true
        this.ages[i] = 0
        this.mesh.setMatrixAt(i, _zero)
        continue
      }
      const age = local / p.life
      if (age >= 1) {
        this.ages[i] = 1
        this.mesh.setMatrixAt(i, _m.makeScale(0, 0, 0))
        continue
      }
      alive = true
      this.ages[i] = Math.max(0, age)
      // Godot: gravity, radial and tangential acceleration add; damping takes speed off linearly.
      const step = Math.min(dt, local)
      if (step > 0) {
        p.vel.y += gravityY * gravityScale * step
        if (p.radialAccel !== 0 || p.tangentialAccel !== 0) {
          _d.copy(p.pos).sub(this.origin)
          if (_d.lengthSq() > 0) {
            _d.normalize()
            p.vel.addScaledVector(_d, p.radialAccel * gravityScale * step)
            // Tangential: (origin to particle) x (gravity's direction), here always straight up or down.
            if (gravityY !== 0) {
              _x.crossVectors(_d, _y.set(0, Math.sign(gravityY), 0))
              if (_x.lengthSq() > 0) p.vel.addScaledVector(_x.normalize(), p.tangentialAccel * gravityScale * step)
            }
          }
        }
        if (p.damping > 0) {
          const speed = p.vel.length()
          const next = Math.max(0, speed - p.damping * step)
          if (speed > 0) p.vel.multiplyScalar(next / speed)
        }
        p.pos.addScaledVector(p.vel, step)
      }
      // Godot's INSTANCE_CUSTOM.x: the angle, turned on by its angular velocity.
      const angle = p.angle + p.angVel * local
      if (this.angles) this.angles[i] = angle
      if (this.times) this.times[i] = local
      _s.setScalar(p.scale)
      switch (this.spec.facing) {
        case 'billboard':
          _q.copy(camera.quaternion).multiply(_q2.setFromAxisAngle(_zAxis, angle))
          break
        case 'upright':
          _q.copy(camera.quaternion)
          break
        case 'ground':
          _q.setFromAxisAngle(_yAxis, p.angle)
          break
        case 'free':
          _q.setFromAxisAngle(p.spin, angle)
          break
        case 'fixed':
          _q.identity()
          break
        case 'yaw':
          _q.setFromAxisAngle(_yAxis, angle)
          break
        case 'alignY': {
          // Godot's particle_flag_align_y on a 3D particle: Y along the velocity, X = Y x Z, Z = X x Y.
          _y.copy(p.vel)
          if (_y.lengthSq() < 1e-12) _y.set(0, 1, 0)
          _y.normalize()
          _x.crossVectors(_y, _zAxis)
          if (_x.lengthSq() < 1e-12) _x.set(1, 0, 0)
          _x.normalize()
          _z.crossVectors(_x, _y).normalize()
          _m.makeBasis(_x, _y, _z)
          _q.setFromRotationMatrix(_m)
          break
        }
        case 'velocity': {
          // Face the camera with the quad's Y along the on-screen flight (Godot's FX_ALIGN_VELOCITY).
          _z.set(0, 0, 1).applyQuaternion(camera.quaternion)
          _y.copy(p.vel).addScaledVector(_z, -_z.dot(p.vel))
          if (_y.lengthSq() < 1e-8) _y.set(0, 1, 0).applyQuaternion(camera.quaternion)
          _y.normalize()
          _x.crossVectors(_y, _z).normalize()
          _m.makeBasis(_x, _y, _z)
          _q.setFromRotationMatrix(_m)
          break
        }
      }
      _m.compose(p.pos, _q, _s)
      this.mesh.setMatrixAt(i, _m)
    }
    this.mesh.instanceMatrix.needsUpdate = true
    ;(this.mesh.geometry.getAttribute('aAge') as THREE.InstancedBufferAttribute).needsUpdate = true
    if (this.angles) (this.mesh.geometry.getAttribute('aAngle') as THREE.InstancedBufferAttribute).needsUpdate = true
    if (this.times) (this.mesh.geometry.getAttribute('aTime') as THREE.InstancedBufferAttribute).needsUpdate = true
    return alive
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    this.mesh.dispose()
  }
}

/**
 * One hit effect at `position`. Plays once and calls onDone. `scale` sizes it (1 = the Godot sizes, in metres).
 * `hold` freezes it at that time (s) and never ends it: the shader warm-up keeps one of each.
 */
function isHiddenByAncestor(object: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = object
  while (cur) {
    if (!cur.visible) return true
    cur = cur.parent
  }
  return false
}

export function ImpactFx({ kind, position, scale = 1, hold, onDone }: {
  kind: ImpactFxKind
  position: [number, number, number]
  scale?: number
  hold?: number
  onDone?: () => void
}) {
  const camera = useThree(state => state.camera)
  // The flop saver's particles tier (Perf, 5 Dec): off, each layer keeps FLOP_PARTICLE_SHARE of its particles. The same
  // material either way (cached by shader and params), so a lighter cast compiles nothing new.
  const { particles } = useFlopCaps()
  const layers = useMemo(() => IMPACT_FX[kind].map(spec => {
    const amount = flopParticleAmount(spec.amount, particles)
    return new Layer(amount === spec.amount ? spec : { ...spec, amount }, scale, impactFxLayerMaterial(kind, spec))
  }), [kind, scale, particles])
  const group = useMemo(() => {
    const g = new THREE.Group()
    for (const layer of layers) g.add(layer.mesh)
    return g
  }, [layers])
  const time = useRef(0)
  const done = useRef(false)
  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone

  useEffect(() => () => { for (const layer of layers) layer.dispose() }, [layers])

  useFrame((_, rawDelta) => {
    if (done.current) return
    if (hold !== undefined) {
      if (isHiddenByAncestor(group)) return
      for (const layer of layers) layer.update(hold, 0, camera, scale)
      return
    }
    // Tests can slow it down to look at it frame by frame (window.__impactFxTimeScale, e.g. 0.15).
    const timeScale = (globalThis as { __impactFxTimeScale?: number }).__impactFxTimeScale ?? 1
    const dt = Math.min(rawDelta, 0.05) * timeScale
    time.current += dt
    let alive = false
    for (const layer of layers) alive = layer.update(time.current, dt, camera, scale) || alive
    if (!alive) {
      done.current = true
      group.visible = false
      onDoneRef.current?.()
    }
  })

  return <primitive object={group} position={position} />
}
