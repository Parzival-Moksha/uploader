'use client'
// A crafted scene of a Studio station: drawn semi-transparent while the station's skill is missing on this machine
// (lib/studio/station-skills.ts; hasAcademySkill), and pulsing on every press of its control (the owner, 11:57: "the
// entire object to wobble or pulse"; Debugger's 53f0cfc8 plays the sound and the spell at the control). Any other
// scene renders exactly as before, with no per-frame work.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useFrame } from '@react-three/fiber'
import type * as THREE from 'three'
import type { CraftedScene } from '@/lib/conjure/types'
import { getAcademyState, hasAcademySkill, subscribeAcademy } from '@/components/village/academy-store'
import { useOasisStore } from '@/store/oasisStore'
import { STATION_CONTROLS, STATION_SKILLS, fadeSceneObjects, pressPulseScale, stationOpacity } from '@/lib/studio/station-skills'
import { CraftedSceneRenderer } from './CraftedSceneRenderer'
import { visibleStationPieces } from '@/lib/studio/station-decor'

function readOpacity(name: string): number {
  return stationOpacity(name, getAcademyState().trainees.length > 0, hasAcademySkill)
}

/** Swells the building for a moment each time its control is pressed (its lastInteractionAt changes). */
function PressPulse({ controlId, children }: { controlId: string; children: ReactNode }) {
  const pressedAt = useOasisStore(s => s.spatialWebObjects.find(o => o.id === controlId)?.lastInteractionAt)
  const group = useRef<THREE.Group>(null)
  const first = useRef(pressedAt)
  const startedAt = useRef<number | null>(null)
  useEffect(() => {
    if (pressedAt === first.current) return
    first.current = pressedAt
    startedAt.current = -1
  }, [pressedAt])
  useFrame(({ clock }) => {
    if (startedAt.current === null || !group.current) return
    if (startedAt.current === -1) startedAt.current = clock.elapsedTime
    const scale = pressPulseScale(clock.elapsedTime - startedAt.current)
    group.current.scale.setScalar(scale)
    if (scale === 1) startedAt.current = null
  })
  return <group ref={group}>{children}</group>
}

export function StationFadedScene({ scene, onDelete }: { scene: CraftedScene; onDelete?: (id: string) => void }) {
  const isStation = Boolean(STATION_SKILLS[scene.name])
  const controlId = STATION_CONTROLS[scene.name]
  const [opacity, setOpacity] = useState(() => (isStation ? readOpacity(scene.name) : 1))
  useEffect(() => {
    if (!isStation) return
    setOpacity(readOpacity(scene.name))
    return subscribeAcademy(() => setOpacity(readOpacity(scene.name)))
  }, [isStation, scene.name])
  const shown = useMemo(() => {
    const objects = visibleStationPieces(scene)
    if (opacity < 1) return { ...scene, objects: fadeSceneObjects(objects, opacity) }
    return objects === scene.objects ? scene : { ...scene, objects }
  }, [scene, opacity])
  if (!shown.objects.length) return null
  const drawn = <CraftedSceneRenderer scene={shown} onDelete={onDelete} />
  return controlId ? <PressPulse controlId={controlId}>{drawn}</PressPulse> : drawn
}
