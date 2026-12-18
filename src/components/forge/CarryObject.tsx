'use client'

// Carry a thing from one world to another (the owner, 18 Dec 2026: "imagine I run up to one of these elements, press
// G and run with it in another world to work on it"). G next to a small crafted thing picks it up: it leaves this world
// and floats in front of him; he walks, takes a portal or the world map, and G again sets it down in front of him in
// whatever world he is in. What he holds is kept in this browser (localStorage), so a page reload does not lose it.
// Only crafted scenes small enough to hold (a card, a sign, a prop) are picked up, never a building.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useOasisStore } from '../../store/oasisStore'
import type { CraftedScene } from '../../lib/conjure/types'
import { getPlayerAvatarPose } from '../../lib/player-avatar-runtime'
import { keyShort, controlCode, matchesControl } from '../../lib/controls/keybindings'
import { isTypingTarget } from '../village/village-actions'
import { showNotice } from './GlobalNotice'
import { CraftedSceneRenderer } from './CraftedSceneRenderer'

const STORAGE_KEY = 'oasis-carried-object'
/** How near (on the ground, metres) the thing's middle must be to pick it up. */
const REACH = 2.6
/** Things wider than this (metres, any side) are part of the world, not something to carry. */
const MAX_SIZE = 3.2
/** Held in front of him, shrunk to at most this size. */
const HELD_SIZE = 1.1

type Vec3 = [number, number, number]

export interface CarriedObject {
  scene: CraftedScene
  rotation: Vec3
  scale: number | Vec3
  /** His yaw when he picked it up: set down, it turns with him by as much as he turned since. */
  pickupYaw: number
  fromWorldId: string
}

// ─── what he holds, outside React (survives a world switch and a reload) ───

const listeners = new Set<() => void>()
let held: CarriedObject | null | undefined

function readHeld(): CarriedObject | null {
  if (held !== undefined) return held
  held = null
  if (typeof window === 'undefined') return held
  try {
    const raw = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null')
    if (raw && raw.scene && Array.isArray(raw.scene.objects)) held = raw as CarriedObject
  } catch { /* a broken entry is dropped */ }
  return held
}

function writeHeld(next: CarriedObject | null) {
  held = next
  try {
    if (next) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    else window.localStorage.removeItem(STORAGE_KEY)
  } catch { /* storage full or off: he still holds it for this page */ }
  listeners.forEach(fn => fn())
}

function useHeld(): CarriedObject | null {
  const [, bump] = useState(0)
  useEffect(() => {
    const fn = () => bump(n => n + 1)
    listeners.add(fn)
    return () => { listeners.delete(fn) }
  }, [])
  return readHeld()
}

// ─── size and middle of a crafted scene, in its own space ───

function sceneBounds(scene: CraftedScene): { center: Vec3; size: number } {
  const box = new THREE.Box3()
  for (const o of scene.objects || []) {
    const p = (o.position || [0, 0, 0]) as Vec3
    const s = (Array.isArray(o.scale) ? o.scale : [1, 1, 1]) as Vec3
    // A rotated primitive can reach as far as its longest side in any direction.
    const r = Math.max(Math.abs(s[0]), Math.abs(s[1]), Math.abs(s[2])) / 2
    box.expandByPoint(new THREE.Vector3(p[0] - r, p[1] - r, p[2] - r))
    box.expandByPoint(new THREE.Vector3(p[0] + r, p[1] + r, p[2] + r))
  }
  if (box.isEmpty()) return { center: [0, 0, 0], size: 0 }
  const c = box.getCenter(new THREE.Vector3())
  const d = box.getSize(new THREE.Vector3())
  return { center: [c.x, c.y, c.z], size: Math.max(d.x, d.y, d.z) }
}

function scaleFactor(scale: number | Vec3 | undefined): number {
  if (typeof scale === 'number') return scale
  if (Array.isArray(scale)) return Math.max(scale[0], scale[1], scale[2])
  return 1
}

// ─── pick up and set down ───

function nearestCarryable(): { scene: CraftedScene; distance: number } | null {
  const pose = getPlayerAvatarPose()
  if (!pose) return null
  const state = useOasisStore.getState()
  let best: { scene: CraftedScene; distance: number } | null = null
  for (const scene of state.craftedScenes) {
    if (!scene.objects?.length) continue
    const t = state.transforms[scene.id]
    const factor = scaleFactor(t?.scale)
    const { center, size } = sceneBounds(scene)
    if (size * factor > MAX_SIZE) continue
    const base = (t?.position || scene.position || [0, 0, 0]) as Vec3
    const x = base[0] + center[0] * factor
    const z = base[2] + center[2] * factor
    const distance = Math.hypot(x - pose.position[0], z - pose.position[2])
    if (distance > REACH) continue
    if (!best || distance < best.distance) best = { scene, distance }
  }
  return best
}

function pickUp() {
  const near = nearestCarryable()
  if (!near) {
    showNotice('Nothing small enough to carry here. Walk up to a card or a small thing.', 'info', { hint: true })
    return
  }
  const state = useOasisStore.getState()
  const t = state.transforms[near.scene.id]
  const pose = getPlayerAvatarPose()
  const worldId = state.viewingWorldId || state.activeWorldId
  state.removeCraftedScene(near.scene.id)
  if (useOasisStore.getState().craftedScenes.some(scene => scene.id === near.scene.id)) {
    showNotice('This world is read only: nothing can be taken from it.', 'warn', { hint: true })
    return
  }
  writeHeld({
    scene: near.scene,
    rotation: ((t?.rotation as Vec3 | undefined) || [0, 0, 0]),
    scale: (t?.scale as number | Vec3 | undefined) ?? 1,
    pickupYaw: pose?.yaw ?? 0,
    fromWorldId: worldId,
  })
  showNotice(`Carrying "${near.scene.name}". ${keyShort(controlCode('carry'))} sets it down, in this world or another.`, 'info', { hint: true })
}

function setDown(carried: CarriedObject) {
  const pose = getPlayerAvatarPose()
  if (!pose) return
  const state = useOasisStore.getState()
  // addCraftedScene does not ask whether this world may be changed (removeCraftedScene does): ask here, or a thing set
  // down in a read-only world would vanish at its next load.
  const meta = state.worldRegistry.find(world => world.id === state.activeWorldId)
  if ((state.isViewMode && !state.isViewModeEditable) || meta?.canWrite === false) {
    showNotice('This world is read only: it cannot be set down here. You still hold it.', 'warn', { hint: true })
    return
  }
  const factor = scaleFactor(carried.scale)
  const { center, size } = sceneBounds(carried.scene)
  const turn = pose.yaw - carried.pickupYaw
  // The thing's middle lands in front of him, far enough that it does not stand in him.
  const ahead = 0.9 + (size * factor) / 2
  const fx = Math.sin(pose.yaw)
  const fz = Math.cos(pose.yaw)
  const rotation: Vec3 = [carried.rotation[0], carried.rotation[1] + turn, carried.rotation[2]]
  const offset = new THREE.Vector3(center[0], 0, center[2]).multiplyScalar(factor)
    .applyEuler(new THREE.Euler(rotation[0], rotation[1], rotation[2]))
  const position: Vec3 = [
    pose.position[0] + fx * ahead - offset.x,
    pose.position[1],
    pose.position[2] + fz * ahead - offset.z,
  ]
  // A new id: the old one may come back in the world he took it from (an undo there).
  const id = `crafted-carried-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  const scene: CraftedScene = { ...carried.scene, id, position }
  state.addCraftedScene(scene, { library: false })
  if (!useOasisStore.getState().craftedScenes.some(existing => existing.id === id)) {
    showNotice('This world is read only: it cannot be set down here.', 'warn', { hint: true })
    return
  }
  state.setObjectTransform(id, { position, rotation, scale: carried.scale })
  writeHeld(null)
  showNotice(`Set down "${carried.scene.name}".`, 'info', { hint: true })
}

// ─── the key, and the thing in his hands ───

function HeldThing({ carried }: { carried: CarriedObject }) {
  const group = useRef<THREE.Group>(null)
  const { center, size } = useMemo(() => sceneBounds(carried.scene), [carried.scene])
  const factor = scaleFactor(carried.scale)
  const shrink = Math.min(1, HELD_SIZE / Math.max(0.001, size * factor)) * factor
  const scene = useMemo(() => ({ ...carried.scene, position: [0, 0, 0] as Vec3 }), [carried.scene])

  useFrame(({ clock }) => {
    const g = group.current
    const pose = getPlayerAvatarPose()
    if (!g || !pose) {
      if (g) g.visible = false
      return
    }
    g.visible = true
    const fx = Math.sin(pose.yaw)
    const fz = Math.cos(pose.yaw)
    const bob = Math.sin(clock.elapsedTime * 2.2) * 0.04
    g.position.set(pose.position[0] + fx * 0.75, pose.position[1] + 1.25 + bob, pose.position[2] + fz * 0.75)
    g.rotation.set(0, carried.rotation[1] + pose.yaw - carried.pickupYaw, 0)
  })

  return (
    <group ref={group}>
      <group scale={shrink}>
        <group rotation={[carried.rotation[0], 0, carried.rotation[2]]} position={[-center[0], -center[1], -center[2]]}>
          <CraftedSceneRenderer scene={scene} />
        </group>
      </group>
    </group>
  )
}

export function CarryObject() {
  const carried = useHeld()

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return
      if (!matchesControl(event.code, 'carry') || isTypingTarget(event.target)) return
      // A video or music in reach takes G first (15 s forward); let every other key handler run, then act.
      window.setTimeout(() => {
        if (event.defaultPrevented) return
        const now = readHeld()
        if (now) setDown(now)
        else pickUp()
      }, 0)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (!carried) return null
  return <HeldThing carried={carried} />
}
