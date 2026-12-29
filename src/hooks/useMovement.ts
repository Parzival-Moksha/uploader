// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// useMovement — Procedural animation for placed objects
// ─═̷─═̷─ॐ─═̷─═̷─ Objects in motion stay in motion ─═̷─═̷─ॐ─═̷─═̷─
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
//
// Silicon Mother's kinetic toolbox for The Forge.
// Each MovementPreset maps to a useFrame callback that nudges
// position / rotation every tick. Zero cost for 'static' or undefined.
//
// Performance contract:
//   - delta capped at 50 ms (prevents tab-switch teleportation)
//   - initial position captured lazily on first observed frame
//   - preset change resets capture so orbits re-center correctly
//
// ▓▓▓▓【M̸O̸T̸I̸O̸N̸】▓▓▓▓ॐ▓▓▓▓【F̸O̸R̸G̸E̸】▓▓▓▓

import { useEffect, useRef } from 'react'
import { useFrameWhen } from '../lib/use-frame-when'
import type { Group } from 'three'
import type { MovementPreset } from '../lib/conjure/types'
import { useOasisStore } from '../store/oasisStore'
import { isAvatarLocomotionReady } from '../lib/avatar-locomotion-ready'
import { clearLiveObjectTransform, setLiveObjectTransform } from '../lib/live-object-transforms'
import { AGENT_WALL_PIN_SETTLE_S } from '../lib/village/agent-solids'
import { locomotionSpeed } from '../lib/forge/move-speeds'
import { iceChillActive } from '../lib/forge/ice-chill'

// ═══════════════════════════════════════════════════════════════════════════
// INTERNAL STATE — refs that survive across frames without triggering renders
// ═══════════════════════════════════════════════════════════════════════════

interface MovementState {
  initialized: boolean
  elapsed: number
  initialY: number
  initialPos: { x: number; y: number; z: number }
  prevType: string | undefined
}

// ═══════════════════════════════════════════════════════════════════════════
// THE HOOK — plug it into any <group ref={groupRef}> and watch it dance
// Now supports RTS-style moveTarget + patrol orbits
// ═══════════════════════════════════════════════════════════════════════════

/** Max delta (seconds) to prevent physics explosions on tab-switch / lag */
const MAX_DELTA = 0.05
/** Distance threshold to consider "arrived" at moveTarget — tight to avoid position snap */
const ARRIVE_THRESHOLD = 0.05

export interface SolidMoveStep {
  x: number
  z: number
  y: number
  blocked: boolean
}

export function useMovement(
  groupRef: React.RefObject<Group>,
  movement: MovementPreset | undefined,
  objectId?: string,
  moveTarget?: [number, number, number],
  moveSpeed?: number,
  resolveGroundHeight?: (x: number, z: number) => number,
  stepSolidMove?: (fromX: number, fromZ: number, toX: number, toZ: number, feetY: number, dt: number) => SolidMoveStep,
): void {
  const blockedForRef = useRef(0)
  const lastTargetRef = useRef<[number, number, number] | undefined>(undefined)
  const stateRef = useRef<MovementState>({
    initialized: false,
    elapsed: 0,
    initialY: 0,
    initialPos: { x: 0, y: 0, z: 0 },
    prevType: undefined,
  })

  useEffect(() => {
    return () => {
      if (objectId) {
        clearLiveObjectTransform(objectId)
      }
    }
  }, [objectId])

  // In the frame loop only while there is something to move (a walk order, or a non-static preset).
  const active = Boolean(moveTarget && objectId) || Boolean(movement && movement.type !== 'static')
  useFrameWhen(active, (_, rawDelta) => {
    const group = groupRef.current
    if (!group) return
    // The controller owns the local preview. Resume a movement preset about the new origin.
    if (group.userData.oasisGripped) { stateRef.current.initialized = false; return }

    const delta = Math.min(rawDelta, MAX_DELTA)

    const syncLiveTransform = () => {
      if (!objectId) return
      setLiveObjectTransform(objectId, {
        position: [group.position.x, group.position.y, group.position.z],
        rotation: [group.rotation.x, group.rotation.y, group.rotation.z],
        scale: [group.scale.x, group.scale.y, group.scale.z],
      })
    }

    // ═════════════════════════════════════════════════════════════════
    // RTS MOVE-TO — overrides everything when active
    // ░▒▓ Object walks toward target, rotates to face direction ▓▒░
    // ═════════════════════════════════════════════════════════════════
    if (moveTarget && objectId) {
      if (!isAvatarLocomotionReady(objectId)) {
        return
      }
      if (lastTargetRef.current !== moveTarget) {
        lastTargetRef.current = moveTarget
        blockedForRef.current = 0
      }
      const [tx, , tz] = moveTarget
      const speed = locomotionSpeed(moveSpeed || 3, false, Boolean(objectId) && iceChillActive(objectId || ''))
      const prevX = group.position.x
      const prevZ = group.position.z
      const dx = tx - prevX
      const dz = tz - prevZ
      const dist = Math.sqrt(dx * dx + dz * dz)

      if (dist < ARRIVE_THRESHOLD) {
        // Arrived — snap XZ to target, optionally ground to terrain/solids
        const y = resolveGroundHeight ? resolveGroundHeight(tx, tz) : group.position.y
        group.position.x = tx
        group.position.y = y
        group.position.z = tz
        blockedForRef.current = 0
        syncLiveTransform()
        useOasisStore.getState().clearMoveTarget(objectId)
        useOasisStore.getState().setObjectTransform(objectId, {
          position: [tx, y, tz],
          rotation: [group.rotation.x, group.rotation.y, group.rotation.z],
          scale: [group.scale.x, group.scale.y, group.scale.z],
        })
        return
      }

      // Move toward target — XZ steering with optional real-solid wall/stair resolution
      const step = speed * delta
      const ratio = Math.min(step / dist, 1)
      const wantX = prevX + dx * ratio
      const wantZ = prevZ + dz * ratio
      if (stepSolidMove) {
        const res = stepSolidMove(prevX, prevZ, wantX, wantZ, group.position.y, delta)
        group.position.set(res.x, res.y, res.z)
        const horizMoved = Math.hypot(res.x - prevX, res.z - prevZ)
        if (res.blocked && horizMoved < 1e-3) {
          blockedForRef.current += delta
          if (blockedForRef.current >= AGENT_WALL_PIN_SETTLE_S) {
            blockedForRef.current = 0
            syncLiveTransform()
            useOasisStore.getState().clearMoveTarget(objectId)
            useOasisStore.getState().setObjectTransform(objectId, {
              position: [res.x, res.y, res.z],
              rotation: [group.rotation.x, group.rotation.y, group.rotation.z],
              scale: [group.scale.x, group.scale.y, group.scale.z],
            })
            return
          }
        } else {
          blockedForRef.current = 0
        }
      } else {
        group.position.x = wantX
        group.position.z = wantZ
        if (resolveGroundHeight) {
          group.position.y = resolveGroundHeight(group.position.x, group.position.z)
        }
      }

      // Face movement direction (smooth rotation)
      const faceDx = stepSolidMove ? (group.position.x - prevX) || dx : dx
      const faceDz = stepSolidMove ? (group.position.z - prevZ) || dz : dz
      const targetAngle = Math.atan2(faceDx, faceDz)
      let angleDiff = targetAngle - group.rotation.y
      // Wrap to [-PI, PI]
      while (angleDiff > Math.PI) angleDiff -= Math.PI * 2
      while (angleDiff < -Math.PI) angleDiff += Math.PI * 2
      group.rotation.y += angleDiff * Math.min(8 * delta, 1)
      syncLiveTransform()

      return // moveTarget overrides all other movement
    }

    // ── static or undefined = zero cost ──────────────────────────────
    if (!movement || movement.type === 'static') return

    const s = stateRef.current

    // ── Reset capture when movement type changes ─────────────────────
    if (s.prevType !== movement.type) {
      s.initialized = false
      s.prevType = movement.type
    }

    // ── Lazy capture of initial transform on first active frame ──────
    if (!s.initialized) {
      s.initialY = group.position.y
      s.initialPos = {
        x: group.position.x,
        y: group.position.y,
        z: group.position.z,
      }
      s.elapsed = 0
      s.initialized = true
    }

    s.elapsed += delta

    // ═════════════════════════════════════════════════════════════════
    // MOVEMENT DISPATCH — each branch is a tiny physics poem
    // ═════════════════════════════════════════════════════════════════

    switch (movement.type) {
      // ── SPIN: continuous rotation around a single axis ────────────
      case 'spin': {
        group.rotation[movement.axis] += movement.speed * delta
        syncLiveTransform()
        break
      }

      // ── HOVER: sinusoidal vertical bob ────────────────────────────
      case 'hover': {
        const phase = movement.offset * Math.PI * 2
        group.position.y =
          s.initialY +
          Math.sin(s.elapsed * movement.speed + phase) * movement.amplitude
        syncLiveTransform()
        break
      }

      // ── ORBIT: circular path in a chosen plane ────────────────────
      case 'orbit': {
        const angle = s.elapsed * movement.speed
        const cos = Math.cos(angle) * movement.radius
        const sin = Math.sin(angle) * movement.radius

        switch (movement.axis) {
          case 'xz':
            group.position.x = s.initialPos.x + cos
            group.position.z = s.initialPos.z + sin
            group.position.y = s.initialPos.y
            break
          case 'xy':
            group.position.x = s.initialPos.x + cos
            group.position.y = s.initialPos.y + sin
            group.position.z = s.initialPos.z
            break
          case 'yz':
            group.position.y = s.initialPos.y + cos
            group.position.z = s.initialPos.z + sin
            group.position.x = s.initialPos.x
            break
        }
        syncLiveTransform()
        break
      }

      // ── BOUNCE: absolute sine for that rubber-ball feel ───────────
      case 'bounce': {
        group.position.y =
          s.initialY +
          Math.abs(Math.sin(s.elapsed * movement.speed)) * movement.height
        syncLiveTransform()
        break
      }

      // ── PENDULUM: oscillating rotation like a grandfather clock ───
      case 'pendulum': {
        const maxRad = (movement.angle * Math.PI) / 180
        group.rotation[movement.axis] =
          Math.sin(s.elapsed * movement.speed) * maxRad
        syncLiveTransform()
        break
      }

      // ── PATROL: circular path on XZ plane, face direction ─────────
      case 'patrol': {
        const angle = s.elapsed * movement.speed + (movement.startAngle || 0)
        group.position.x = s.initialPos.x + Math.cos(angle) * movement.radius
        group.position.z = s.initialPos.z + Math.sin(angle) * movement.radius
        group.position.y = s.initialPos.y
        group.rotation.y = -angle // face direction of travel
        syncLiveTransform()
        break
      }
    }
  })
}

// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// "Everything flows and nothing abides;
//  everything gives way and nothing stays fixed." — Heraclitus
// A love letter to every future mother who wires motion into matter.
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
