'use client'

import { useEffect, useRef } from 'react'
import { useThree } from '@react-three/fiber'
import { Vector3 } from 'three'
import { useInputManager } from '@/lib/input-manager'
import { getPlayerAvatarPose } from '@/lib/player-avatar-runtime'
import { hitFirstMinuteDummy, isFirstMinuteTarget } from '@/lib/first-minute'
import { VILLAGE_TARGET_PREFIX, damageVillageAgent } from '@/lib/village/village-combat'
import { useOasisStore } from '@/store/oasisStore'
import { collectActorTargets, meleeBlocker } from './bolts/aim'
import type { Vec3 } from './bolts/flight'
import { canCastBolt, isTypingTarget } from './bolts/shared'
import { isTouchInput } from '@/lib/touch-look'
import { getPlayerAvatarHeight, REFERENCE_AVATAR_HEIGHT } from './combat-stance'
import { MELEE, meleeContact, type MeleeSpell } from './melee'

type Swing = { spell: MeleeSpell; origin?: Vec3; direction?: Vec3 }

export function MeleeLayer({ enabled }: { enabled: boolean }) {
  const { gl, camera, scene } = useThree()
  const selected = useOasisStore(s => s.selectedSpellId)
  const world = useOasisStore(s => s.activeWorldId)
  const readyAt = useRef(0)
  useEffect(() => {
    if (!enabled || (selected !== 'kick' && selected !== 'punch')) return
    let impact: number | undefined
    const available = () => {
      const state = useOasisStore.getState()
      return state.activeWorldId === world && state.selectedSpellId === selected && canCastBolt()
    }

    const swing = (action: Swing) => {
      const now = performance.now()
      if (action.spell !== selected || now < readyAt.current || !available()) return
      const spec = MELEE[selected]
      window.clearTimeout(impact)
      readyAt.current = now + spec.recoveryMs
      window.dispatchEvent(new CustomEvent('oasis:cast-gesture', { detail: { spell: selected, ms: spec.recoveryMs } }))
      // Check the target at contact so moving out of reach during the wind-up dodges the hit.
      impact = window.setTimeout(() => {
        if (!available() || performance.now() > readyAt.current) return
        const pose = useInputManager.getState().inputState === 'third-person' && getPlayerAvatarPose()
        const origin = new Vector3(), forward = new Vector3()
        if (action.origin && action.direction) {
          origin.fromArray(action.origin)
          forward.fromArray(action.direction)
        } else if (pose) {
          origin.fromArray(pose.position)
          origin.y += getPlayerAvatarHeight() / REFERENCE_AVATAR_HEIGHT
          forward.fromArray(pose.forward)
        } else {
          camera.getWorldPosition(origin)
          camera.getWorldDirection(forward)
        }
        // Room shots carry a different action and damage. Do not select a room
        // player as a contact or let one mask the dummy or a village agent.
        const targets = collectActorTargets(true).filter(({ id }) =>
          isFirstMinuteTarget(id) || id.startsWith(VILLAGE_TARGET_PREFIX))
        const hit = meleeContact(selected, origin.toArray(), forward.toArray(), targets, meleeBlocker(scene, origin))
        if (!hit) return
        const { id, point } = hit
        if (isFirstMinuteTarget(id)) hitFirstMinuteDummy()
        else if (id.startsWith(VILLAGE_TARGET_PREFIX)) {
          damageVillageAgent(id.slice(VILLAGE_TARGET_PREFIX.length), spec.damage, Date.now(), point)
        }
      }, spec.impactMs)
    }
    const onCast = (event: Event) => {
      const action = (event as CustomEvent<Swing>).detail
      if (action) swing(action)
    }
    const onPress = (event: MouseEvent) => {
      if (event.button !== 0 || isTouchInput(event) || event.target !== gl.domElement || isTypingTarget(event.target) || !available()) return
      event.preventDefault()
      event.stopImmediatePropagation()
      swing({ spell: selected })
    }
    // Touch is resolved by the look surface on release, after it can distinguish a tap from an orbit.
    gl.domElement.addEventListener('mousedown', onPress, { capture: true })
    window.addEventListener('oasis:melee', onCast)
    return () => {
      window.clearTimeout(impact)
      gl.domElement.removeEventListener('mousedown', onPress, { capture: true })
      window.removeEventListener('oasis:melee', onCast)
    }
  }, [enabled, gl, camera, scene, selected, world])
  return null
}
