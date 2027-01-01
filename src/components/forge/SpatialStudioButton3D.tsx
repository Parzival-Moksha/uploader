'use client'
// ░▒▓ The Studio's push buttons in Architect's plate system (1 Dec 14:07): MAKE VIDEO and Pick a clip ▓▒░
// A big domed push button (half a sphere 0.5 m across, glossy red for Make, teal for Pick; its glow 0.35, 0.9 in
// reach) in a brass bezel ring lying flat on the walnut pedestal's top, and its name on a small Studio plate standing
// just behind it. A press: the dome sinks 3 cm and springs back over 0.2 s, the bezel flashes cream. The button's line
// (its description: 'Copying… 45%', 'Sent to Tyler · studio-…', or why not) sits on the plate under the name.
// Sizes are in world metres: the object's own scale is divided out. Faces local +z.

import { Text } from '@react-three/drei'
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { memo, useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { SpatialWebObject } from '@/lib/spatial-web'
import { getPlayerAvatarPose } from '@/lib/player-avatar-runtime'
import { insideButtonReach } from '@/lib/studio/drum'
import { StudioPlate } from './StudioPlate'
import { StudioRecordingShrine3D } from './StudioRecordingShrine3D'
import { sceneEditorOwnsRay } from '@/lib/studio/studio-scene-pointer'
import { boardPressRouted } from '@/lib/studio/board-press'
import { useBoardFace } from './StudioBoard'
import { StudioRulesPanel3D } from './StudioRulesPanel3D'
import { STUDIO_RECORDING_TOP, STUDIO_RULES_OFFSET } from '@/lib/studio/studio-editor-target'

const Recording = memo(StudioRecordingShrine3D)
const Rules = memo(StudioRulesPanel3D)
const FONT = '/fonts/inter-latin-700.woff'
const ONE_SIDED = { side: THREE.FrontSide } as unknown as Record<string, never>
const BRASS = '#c9a463'
const CREAM = '#ffe8c2'
const DETAIL = '#d9c7a6'
/** Each button's colour, and the world y its bezel sits at (Architect lowered the brass caps to 0.970 / 0.870, 1 cm under these). */
const BUTTONS: Record<string, { color: string; pedestalTop: number }> = {
  pick_clip: { color: '#14b8a6', pedestalTop: STUDIO_RECORDING_TOP },
  studio_make_video: { color: '#dc2626', pedestalTop: 0.98 },
}
const DOME_R = 0.25

export function isStudioButton(object: SpatialWebObject): boolean {
  return object.type === 'button' && Boolean(object.action?.type && BUTTONS[object.action.type])
}

export function SpatialStudioButton3D({ object, runInteraction, interactionHint, keyLabel }: {
  object: SpatialWebObject
  canClickInteract: boolean
  runInteraction: () => void
  interactionHint: boolean
  keyLabel: string
}) {
  const shrine = object.action?.type === 'pick_clip'
  const kind = BUTTONS[object.action?.type || ''] || BUTTONS.studio_make_video
  const scale = typeof object.scale === 'number' ? object.scale : Array.isArray(object.scale) ? object.scale[0] : 1
  const s = scale > 0 ? 1 / scale : 1
  const color = useMemo(() => new THREE.Color(kind.color), [kind.color])
  const brass = useMemo(() => new THREE.Color(BRASS), [])
  const cream = useMemo(() => new THREE.Color(CREAM), [])
  const dome = useRef<THREE.Mesh>(null)
  const domeMat = useRef<THREE.MeshStandardMaterial>(null)
  const ringMat = useRef<THREE.MeshStandardMaterial>(null)
  const glow = useRef(0.35)
  const pressedAt = useRef<number | null>(null)
  const firstPress = useRef(object.lastInteractionAt)
  const keyHint = useRef<THREE.Group>(null)

  useEffect(() => {
    if (object.lastInteractionAt === firstPress.current) return
    firstPress.current = object.lastInteractionAt
    pressedAt.current = -1
  }, [object.lastInteractionAt])

  useFrame(({ clock }, delta) => {
    const now = clock.elapsedTime
    glow.current += ((interactionHint ? 0.9 : 0.35) - glow.current) * Math.min(1, delta / 0.15)
    if (domeMat.current) domeMat.current.emissiveIntensity = glow.current
    if (pressedAt.current === -1) pressedAt.current = now
    const since = pressedAt.current === null ? Infinity : now - pressedAt.current
    if (dome.current) {
      // down 3 cm and springing back over 0.2 s
      const t = Math.min(1, since / 0.2)
      dome.current.position.y = since < 0.2 ? -0.03 * Math.sin(Math.PI * t) * (1 - 0.3 * t) : 0
    }
    if (ringMat.current) ringMat.current.color.copy(since < 0.12 ? cream : brass)
    // The quick action key appears while the player stands within reach.
    if (keyHint.current) {
      const pose = getPlayerAvatarPose()
      keyHint.current.visible = Boolean(pose && insideButtonReach(pose.position, object.position))
    }
  })

  const get = useThree(state => state.get)
  useBoardFace(dome, () => runInteraction(), DOME_R, false)
  const press = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation()
    if (!dome.current || event.button !== 0 || boardPressRouted(event.nativeEvent)) return
    const ray = new THREE.Raycaster()
    ray.ray.copy(event.ray)
    ray.layers.mask = get().raycaster.layers.mask
    if (sceneEditorOwnsRay(get().scene, dome.current, ray)) runInteraction()
  }
  const line = object.description || ''

  return (
    <group scale={[s, s, s]}>
      <group position={[0, (kind.pedestalTop - object.position[1]), 0]}>
        {/* the brass bezel ring, flat on the pedestal top */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]}>
          <torusGeometry args={[DOME_R + 0.02, 0.03, 14, 48]} />
          <meshStandardMaterial ref={ringMat} color={BRASS} metalness={0.55} roughness={0.35} />
        </mesh>
        {/* the dome: half a sphere, glossy, glowing in its colour */}
        <mesh ref={dome} onClick={press}>
          <sphereGeometry args={[DOME_R, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2]} />
          <meshStandardMaterial ref={domeMat} color={color} emissive={color} emissiveIntensity={0.35} roughness={0.18} metalness={0.1} />
        </mesh>
        {/* the key that presses it, floating above its plate while he is within reach (Anorak 22:02, as a station's) */}
        <group ref={keyHint} visible={false} position={[0, shrine ? 1.48 : 0.34 + 0.16 + 0.13, -DOME_R - 0.1]}>
          <mesh>
            <circleGeometry args={[0.075, 32]} />
            <meshStandardMaterial color="#0b1a1d" emissive={color} emissiveIntensity={0.5} side={THREE.FrontSide} />
          </mesh>
          <Text font={FONT} {...ONE_SIDED} position={[0, 0, 0.003]} fontSize={0.09} color={CREAM} anchorX="center" anchorY="middle">{keyLabel}</Text>
        </group>
        {/* its name on a small plate just behind it, the button's line under the name */}
        {shrine ? <>
          <group position={[0, 0.82, -DOME_R - 0.12]}><Recording object={object} /></group>
          <group position={STUDIO_RULES_OFFSET}><Rules /></group>
        </> : <group position={[0, 0.34, -DOME_R - 0.12]}>
          <StudioPlate fixedBoard width={0.9} height={0.32} accent={kind.color} title={object.label || ''} hot={interactionHint} pressedAt={object.lastInteractionAt ?? null}>
            {line ? (
              <Text font={FONT} {...ONE_SIDED} position={[0, 0, 0.002]} fontSize={0.03} maxWidth={0.72} textAlign="center" color={object.errorMessage ? '#fca5a5' : DETAIL} anchorX="center" anchorY="middle">
                {line.length > 70 ? `${line.slice(0, 67)}…` : line}
              </Text>
            ) : interactionHint ? (
              <Text font={FONT} {...ONE_SIDED} position={[0, 0, 0.002]} fontSize={0.03} letterSpacing={0.1} color={DETAIL} anchorX="center" anchorY="middle">
                {`${keyLabel} · PRESS`}
              </Text>
            ) : null}
          </StudioPlate>
        </group>}
      </group>
    </group>
  )
}
