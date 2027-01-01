'use client'
// Forms v3 (Sculpted Observatory look): floating choice orbs on fluted travertine & bronze pedestals,
// and dark-slate architectural signs with beveled bronze frames and thin question-colour accent rules.
// Faces local +z. The invisible hit box is bigger than the orb so a tap at the screen centre finds it on a phone.

import { Text, useGLTF } from '@react-three/drei'
import { TextLoadGuard } from './TextLoadGuard'
import { useFrame } from '@react-three/fiber'
import { Suspense, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { useOasisStore } from '@/store/oasisStore'
import {
  GATE_ORB_INTERACTIVE_MIN_ALPHA,
  GATE_TEXT_FADE_FULL_M,
  GATE_TEXT_FADE_GONE_M,
  computeGateFadeOpacity,
  isSpatialGateOrbInteractive,
  type SpatialWebObject,
} from '@/lib/spatial-web'
import { useAudioManager } from '@/lib/audio-manager'
import { getPlayerAvatarPose } from '@/lib/player-avatar-runtime'
import { setObjectRaycastEnabled } from './SpatialFormField3D'

const ORB_Y = 1.08
const CHOSEN_LIFT = 0.22
export const ORB_PEDESTAL_GLB = '/models/forms/forms-orb-pedestal.glb'
export { GATE_TEXT_FADE_FULL_M, GATE_TEXT_FADE_GONE_M, GATE_ORB_INTERACTIVE_MIN_ALPHA, isSpatialGateOrbInteractive }
export const computeGateTextOpacity = computeGateFadeOpacity

const SLATE_FACE = '#111621'
const BRONZE_FRAME = '#c8a358'
const BRONZE_DARK = '#2a241b'
const CREAM_TEXT = '#f6f2e8'
const GOLD_BADGE = '#f5cb69'
const HINT_TEXT = '#e8e2d2'

export function isAnswerOrb(object: SpatialWebObject): boolean {
  return object.visualStyle === 'answer-orb' && object.type === 'button'
}

export function isAnswerReadout(object: SpatialWebObject): boolean {
  return object.visualStyle === 'answer-readout' && (object.type === 'select' || object.type === 'multiselect' || object.type === 'output')
}

/** The text a select shows for its value (a string, or a list joined). */
export function answerText(value: SpatialWebObject['value']): string {
  if (Array.isArray(value)) return value.join(', ')
  if (value === null || value === undefined) return ''
  return String(value)
}

/** Count wrapped lines conservatively word-by-word so text always keeps clear margins inside the sculpted sign frame. */
export function estimateWrappedLines(text: string, maxWidth: number, fontSize: number): number {
  const charW = Math.max(0.05, fontSize * 0.56)
  const charsPerLine = Math.max(8, Math.floor(maxWidth / charW))
  let total = 0
  for (const para of text.split(/\r?\n/)) {
    const words = para.trim().split(/\s+/).filter(Boolean)
    if (words.length === 0) {
      total += 1
      continue
    }
    let lineLen = 0
    let lines = 1
    for (const word of words) {
      const wLen = word.length
      if (lineLen === 0) {
        if (wLen > charsPerLine) {
          lines += Math.ceil(wLen / charsPerLine) - 1
          lineLen = wLen % charsPerLine || charsPerLine
        } else {
          lineLen = wLen
        }
      } else if (lineLen + 1 + wLen <= charsPerLine) {
        lineLen += 1 + wLen
      } else {
        lines += 1
        if (wLen > charsPerLine) {
          lines += Math.ceil(wLen / charsPerLine) - 1
          lineLen = wLen % charsPerLine || charsPerLine
        } else {
          lineLen = wLen
        }
      }
    }
    total += lines
  }
  return Math.max(1, total)
}

export interface ReadoutSignLayout {
  width: number
  height: number
  textMaxWidth: number
  fontSize: number
  eyebrowY: number
  bodyY: number
  lineHeight: number
}

/** Compute generous side/vertical margins and auto-grown height so sign text fills ~3/4 width without touching the bronze frame. */
export function layoutReadoutSign(
  text: string,
  width: number,
  baseHeight: number,
  isQuestion: boolean,
): ReadoutSignLayout {
  const padX = isQuestion ? Math.max(0.42, width * 0.075) : Math.max(0.32, width * 0.08)
  const textMaxWidth = Math.max(1.2, width - padX * 2)
  const lineHeight = isQuestion ? 1.22 : 1.18

  if (!isQuestion) {
    const display = text ? `✓ ${text}` : 'Choose below'
    const fontSize = display.length > 44 ? 0.17 : display.length > 26 ? 0.195 : 0.22
    const pillWidth = text ? Math.min(width, Math.max(2.3, display.length * fontSize * 0.62 + 0.9)) : width
    const pillTextMax = Math.max(1.2, pillWidth - padX * 2)
    const lines = estimateWrappedLines(display, pillTextMax, fontSize)
    const needed = lines * fontSize * lineHeight + 0.26
    const height = Math.max(0.5, needed)
    return { width: pillWidth, height, textMaxWidth: pillTextMax, fontSize, eyebrowY: 0, bodyY: 0.015, lineHeight }
  }

  const hasNewline = text.includes('\n')
  const fontSize = hasNewline
    ? (text.length > 95 ? 0.235 : 0.265)
    : text.length > 95
      ? 0.24
      : text.length > 56
        ? 0.285
        : 0.335
  const lines = estimateWrappedLines(text, textMaxWidth, fontSize)
  const eyebrowBand = 0.36
  const bodyBlock = lines * fontSize * lineHeight
  const padBottom = 0.26
  const height = Math.max(baseHeight, eyebrowBand + bodyBlock + padBottom)
  const eyebrowY = height / 2 - 0.2
  const bodyCenterOffset = -eyebrowBand / 2 + 0.03
  return { width, height, textMaxWidth, fontSize, eyebrowY, bodyY: bodyCenterOffset, lineHeight }
}

function PedestalFallback() {
  return (
    <group>
      <mesh position={[0, 0.08, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.46, 0.52, 0.16, 24]} />
        <meshStandardMaterial color="#d8d1c2" roughness={0.75} metalness={0.08} />
      </mesh>
      <mesh position={[0, 0.34, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.32, 0.35, 0.36, 24]} />
        <meshStandardMaterial color="#e0d9ca" roughness={0.72} metalness={0.08} />
      </mesh>
      <mesh position={[0, 0.56, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.42, 0.34, 0.12, 24]} />
        <meshStandardMaterial color={BRONZE_FRAME} roughness={0.38} metalness={0.68} />
      </mesh>
    </group>
  )
}

function SculptedOrbPedestal() {
  const { scene } = useGLTF(ORB_PEDESTAL_GLB)
  const cloned = useMemo(() => scene.clone(true), [scene])
  return <primitive object={cloned} />
}

/** Shared fluted travertine & brass Observatory pedestal used by both answer orbs and the larger Send button. */
export function SculptedFormPedestal({
  position = [0, 0, 0],
  scale = [1, 1, 1],
}: {
  position?: [number, number, number]
  scale?: [number, number, number]
}) {
  return (
    <group position={position} scale={scale}>
      <Suspense fallback={<PedestalFallback />}>
        <SculptedOrbPedestal />
      </Suspense>
    </group>
  )
}

const LEGACY_ORB_Y = 1.0

type AnswerOrbProps = {
  object: SpatialWebObject
  accent: string
  canClickInteract: boolean
  runInteraction: () => void
  interactionHint: boolean
}

/** Exact pre-Observatory renderer (main 9fcb70c6d) so already-saved form worlds draw completely untouched. */
function LegacySpatialAnswerOrb3D({ object, accent, canClickInteract, runInteraction, interactionHint }: AnswerOrbProps) {
  const targetId = object.action?.targetObjectId
  const target = useOasisStore(s => (targetId ? s.spatialWebObjects.find(entry => entry.id === targetId) : undefined))
  const isCheckbox = target?.type === 'multiselect'
  const mine = object.action?.value
  const chosen = mine !== undefined && mine !== null && (
    Array.isArray(target?.value)
      ? target.value.map(String).includes(String(mine))
      : answerText(target?.value as SpatialWebObject['value']) === answerText(mine)
  )
  const [hover, setHover] = useState(false)
  const orbRef = useRef<THREE.Mesh>(null)
  const ringRef = useRef<THREE.Mesh>(null)
  const lit = chosen || hover || interactionHint

  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    if (orbRef.current) {
      orbRef.current.position.y = LEGACY_ORB_Y + Math.sin(t * 1.6 + object.position[0]) * 0.05 + (chosen ? 0.12 : 0)
      const s = chosen ? 1.18 : hover ? 1.08 : 1
      orbRef.current.scale.setScalar(THREE.MathUtils.lerp(orbRef.current.scale.x, s, 0.18))
    }
    if (ringRef.current) ringRef.current.rotation.z = t * (chosen ? 1.6 : 0.4)
  })

  const color = new THREE.Color(accent)
  return (
    <group
      onClick={(event) => {
        if (!canClickInteract) return
        event.stopPropagation()
        runInteraction()
      }}
      onPointerOver={() => {
        if (!canClickInteract) return
        setHover(true)
        try { useAudioManager.getState().play('buttonHover') } catch { /* sound is a nicety */ }
      }}
      onPointerOut={() => setHover(false)}
    >
      <mesh position={[0, 0.9, 0]} visible={false}>
        <boxGeometry args={[Math.min(1.5, object.width ?? 1.5), 1.9, 1.2]} />
        <meshBasicMaterial />
      </mesh>
      <mesh position={[0, 0.25, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.44, 0.56, 0.5, 32]} />
        <meshStandardMaterial color="#3a2c1b" metalness={0.5} roughness={0.4} />
      </mesh>
      <mesh position={[0, 0.51, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.3, 0.4, 48]} />
        <meshBasicMaterial color={accent} transparent opacity={lit ? 0.95 : 0.45} toneMapped={false} />
      </mesh>
      <mesh ref={ringRef} position={[0, LEGACY_ORB_Y, 0]} rotation={[Math.PI / 2.4, 0, 0]}>
        <torusGeometry args={[0.55, 0.014, 8, 56]} />
        <meshBasicMaterial color={accent} transparent opacity={chosen ? 0.95 : 0.35} toneMapped={false} />
      </mesh>
      <mesh ref={orbRef} position={[0, LEGACY_ORB_Y, 0]} castShadow>
        {isCheckbox ? <octahedronGeometry args={[0.44, 0]} /> : <sphereGeometry args={[0.38, 32, 24]} />}
        <meshStandardMaterial
          color={chosen ? '#ffffff' : color.clone().multiplyScalar(0.6)}
          emissive={color}
          emissiveIntensity={chosen ? 2.6 : hover || interactionHint ? 1.5 : 0.6}
          roughness={0.2}
          metalness={0.1}
        />
      </mesh>
      <TextLoadGuard>
        <Text
          position={[0, 1.72, 0]}
          fontSize={0.17}
          maxWidth={1.5}
          lineHeight={1.15}
          textAlign="center"
          anchorX="center"
          anchorY="bottom"
          outlineWidth={0.012}
          outlineColor="#05050a"
        >
          {object.label}
          <meshBasicMaterial color={chosen ? '#ffffff' : '#e5e7eb'} toneMapped={false} />
        </Text>
      </TextLoadGuard>
    </group>
  )
}

/** Exact pre-Observatory readout sign renderer (main 9fcb70c6d) for untagged saved forms. */
function LegacySpatialAnswerReadout3D({ object, accent }: { object: SpatialWebObject; accent: string }) {
  const width = object.width ?? 4.2
  const height = object.height ?? 0.5
  const text = answerText(object.value)
  const isQuestion = object.type === 'output'
  return (
    <group>
      <mesh>
        <boxGeometry args={[width, height, 0.05]} />
        <meshStandardMaterial color="#241b14" metalness={0.3} roughness={0.5} emissive={accent} emissiveIntensity={isQuestion || text ? 0.35 : 0.08} />
      </mesh>
      <mesh position={[0, -height / 2 + 0.03, 0.03]}>
        <boxGeometry args={[width - 0.1, 0.035, 0.02]} />
        <meshBasicMaterial color={accent} toneMapped={false} />
      </mesh>
      {isQuestion ? (
        <TextLoadGuard>
          <Text position={[0, height / 2 - 0.13, 0.04]} fontSize={0.12} anchorX="center" anchorY="middle" letterSpacing={0.12}>
            {object.label.toUpperCase()}
            <meshBasicMaterial color={accent} toneMapped={false} />
          </Text>
        </TextLoadGuard>
      ) : null}
      <TextLoadGuard>
        <Text
          position={[0, isQuestion ? -0.08 : 0, 0.04]}
          fontSize={isQuestion ? (text.length > 60 ? 0.19 : 0.26) : 0.2}
          maxWidth={width - 0.5}
          lineHeight={1.1}
          textAlign="center"
          anchorX="center"
          anchorY="middle"
          outlineWidth={0.008}
          outlineColor="#05050a"
        >
          {text || 'choose below'}
          <meshBasicMaterial color={isQuestion || text ? '#ffffff' : '#7c7a94'} toneMapped={false} />
        </Text>
      </TextLoadGuard>
    </group>
  )
}

export function SpatialAnswerOrb3D(props: AnswerOrbProps) {
  if (props.object.formStyle !== 'observatory') {
    return <LegacySpatialAnswerOrb3D {...props} />
  }
  return <ObservatorySpatialAnswerOrb3D {...props} />
}

function ObservatorySpatialAnswerOrb3D({ object, accent, canClickInteract, runInteraction, interactionHint }: AnswerOrbProps) {
  const targetId = object.action?.targetObjectId
  const target = useOasisStore(s => (targetId ? s.spatialWebObjects.find(entry => entry.id === targetId) : undefined))
  // A checkbox field's orbs are cut gems that toggle on their own; a radio field's are round and the last one wins.
  const isCheckbox = target?.type === 'multiselect'
  const mine = object.action?.value
  const chosen = mine !== undefined && mine !== null && (
    Array.isArray(target?.value)
      ? target.value.map(String).includes(String(mine))
      : answerText(target?.value as SpatialWebObject['value']) === answerText(mine)
  )
  const [hover, setHover] = useState(false)
  const hitBoxRef = useRef<THREE.Mesh>(null)
  const orbVisualGroupRef = useRef<THREE.Group>(null)
  const orbRef = useRef<THREE.Mesh>(null)
  const orbMatRef = useRef<THREE.MeshStandardMaterial>(null)
  const ringRef = useRef<THREE.Mesh>(null)
  const ringMatRef = useRef<THREE.MeshBasicMaterial>(null)
  const innerRingRef = useRef<THREE.Mesh>(null)
  const innerRingMatRef = useRef<THREE.MeshBasicMaterial>(null)
  const dishRingMatRef = useRef<THREE.MeshBasicMaterial>(null)
  const columnMatRef = useRef<THREE.MeshBasicMaterial>(null)
  const labelGroupRef = useRef<THREE.Group>(null)
  const labelTextRef = useRef<any>(null)
  const underlineMatRef = useRef<THREE.MeshBasicMaterial>(null)
  const hoverRef = useRef(hover)
  hoverRef.current = hover
  const lit = chosen || hover || interactionHint
  const fadeOrbs = object.gateFade?.fadeOrbs === true
  const initialAlpha = computeGateTextOpacity(getPlayerAvatarPose()?.position, object.gateFade)

  useFrame(({ clock, camera }) => {
    const t = clock.elapsedTime
    const targetY = ORB_Y + Math.sin(t * 1.6 + object.position[0]) * 0.045 + (chosen ? CHOSEN_LIFT : 0)
    if (orbRef.current) {
      orbRef.current.position.y = THREE.MathUtils.lerp(orbRef.current.position.y, targetY, 0.16)
      const s = chosen ? 1.22 : hover ? 1.08 : 1
      orbRef.current.scale.setScalar(THREE.MathUtils.lerp(orbRef.current.scale.x, s, 0.18))
    }
    if (ringRef.current) {
      ringRef.current.position.y = THREE.MathUtils.lerp(ringRef.current.position.y, targetY, 0.16)
      ringRef.current.rotation.z = t * (chosen ? 1.6 : 0.4)
    }
    if (innerRingRef.current) {
      innerRingRef.current.position.y = THREE.MathUtils.lerp(innerRingRef.current.position.y, targetY, 0.16)
      innerRingRef.current.rotation.z = -t * 1.1
    }
    if (object.gateFade) {
      const pose = getPlayerAvatarPose()
      const pos: readonly [number, number, number] = pose ? pose.position : [camera.position.x, camera.position.y, camera.position.z]
      const alpha = computeGateTextOpacity(pos, object.gateFade)
      const visible = alpha > 0.02
      if (labelGroupRef.current) labelGroupRef.current.visible = visible
      if (labelTextRef.current) {
        labelTextRef.current.fillOpacity = alpha
        labelTextRef.current.outlineOpacity = alpha
      }
      if (underlineMatRef.current) {
        underlineMatRef.current.opacity = alpha
      }
      if (fadeOrbs) {
        if (orbVisualGroupRef.current) orbVisualGroupRef.current.visible = visible
        if (orbMatRef.current) orbMatRef.current.opacity = alpha
        if (dishRingMatRef.current) dishRingMatRef.current.opacity = alpha * (lit ? 0.98 : 0.52)
        if (ringMatRef.current) ringMatRef.current.opacity = alpha * (chosen ? 0.98 : 0.38)
        if (innerRingMatRef.current) innerRingMatRef.current.opacity = alpha * 0.92
        if (columnMatRef.current) columnMatRef.current.opacity = alpha * 0.28
        const interactive = alpha >= GATE_ORB_INTERACTIVE_MIN_ALPHA
        if (hitBoxRef.current) setObjectRaycastEnabled(hitBoxRef.current, interactive)
        if (orbRef.current) setObjectRaycastEnabled(orbRef.current, interactive)
        if (!interactive && hoverRef.current) setHover(false)
      }
    }
  })

  const color = new THREE.Color(accent)
  const labelLen = object.label.length
  const baseLabelSize = labelLen > 24 ? 0.18 : labelLen > 14 ? 0.21 : 0.24
  const labelFontSize = chosen ? baseLabelSize * 1.08 : baseLabelSize
  const labelMaxWidth = chosen
    ? Math.min(1.75, (object.width ?? 1.5) * 1.08)
    : Math.min(1.42, (object.width ?? 1.5) * 0.88)
  const displayLabel = chosen ? `✓ ${object.label}` : object.label
  const labelY = chosen ? 1.92 : 1.72
  return (
    <group
      onClick={(event) => {
        if (!canClickInteract) return
        if (fadeOrbs && !isSpatialGateOrbInteractive(getPlayerAvatarPose()?.position, object.gateFade)) return
        event.stopPropagation()
        runInteraction()
      }}
      onPointerOver={() => {
        if (!canClickInteract) return
        if (fadeOrbs && !isSpatialGateOrbInteractive(getPlayerAvatarPose()?.position, object.gateFade)) return
        setHover(true)
        try { useAudioManager.getState().play('buttonHover') } catch { /* sound is a nicety */ }
      }}
      onPointerOut={() => setHover(false)}
    >
      <mesh ref={hitBoxRef} position={[0, 1.0, 0]} visible={false}>
        <boxGeometry args={[Math.min(1.5, object.width ?? 1.5), 2.1, 1.2]} />
        <meshBasicMaterial />
      </mesh>
      <Suspense fallback={<PedestalFallback />}>
        <SculptedOrbPedestal />
      </Suspense>
      <group ref={orbVisualGroupRef} visible={!fadeOrbs || initialAlpha > 0.02}>
        <mesh position={[0, 0.632, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[chosen ? 0.16 : 0.22, chosen ? 0.35 : 0.31, 48]} />
          <meshBasicMaterial ref={dishRingMatRef} color={chosen ? GOLD_BADGE : accent} transparent opacity={lit ? 0.98 : 0.52} toneMapped={false} />
        </mesh>
        {chosen ? (
          /* Unmistakable rising light column & second golden halo so selection reads at a glance even without colour */
          <mesh position={[0, 0.96, 0]}>
            <cylinderGeometry args={[0.14, 0.31, 0.66, 24, 1, true]} />
            <meshBasicMaterial ref={columnMatRef} color={GOLD_BADGE} transparent opacity={0.28} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
          </mesh>
        ) : null}
        <mesh ref={ringRef} position={[0, ORB_Y, 0]} rotation={[Math.PI / 2.4, 0, 0]}>
          <torusGeometry args={[chosen ? 0.62 : 0.54, chosen ? 0.028 : 0.014, 10, 56]} />
          <meshBasicMaterial ref={ringMatRef} color={chosen ? GOLD_BADGE : accent} transparent opacity={chosen ? 0.98 : 0.38} toneMapped={false} />
        </mesh>
        {chosen ? (
          <mesh ref={innerRingRef} position={[0, ORB_Y + CHOSEN_LIFT, 0]} rotation={[Math.PI / 3.2, 0.5, 0]}>
            <torusGeometry args={[0.52, 0.02, 10, 48]} />
            <meshBasicMaterial ref={innerRingMatRef} color="#ffffff" transparent opacity={0.92} toneMapped={false} />
          </mesh>
        ) : null}
        <mesh ref={orbRef} position={[0, ORB_Y, 0]} castShadow>
          {isCheckbox ? <octahedronGeometry args={[0.42, 0]} /> : <sphereGeometry args={[0.37, 32, 24]} />}
          <meshStandardMaterial
            ref={orbMatRef}
            color={chosen ? color : color.clone().multiplyScalar(0.58)}
            emissive={color}
            emissiveIntensity={chosen ? 0.95 : hover || interactionHint ? 0.85 : 0.45}
            roughness={0.26}
            metalness={0.12}
            transparent={fadeOrbs}
            opacity={fadeOrbs ? initialAlpha : 1}
          />
        </mesh>
      </group>
      <group ref={labelGroupRef} visible={initialAlpha > 0.02}>
        {chosen ? (
          <mesh position={[0, labelY - 0.06, 0]}>
            <boxGeometry args={[Math.min(labelMaxWidth, Math.max(0.7, displayLabel.length * labelFontSize * 0.52)), 0.03, 0.012]} />
            <meshBasicMaterial ref={underlineMatRef} color={GOLD_BADGE} transparent toneMapped={false} />
          </mesh>
        ) : null}
        <TextLoadGuard>
          <Text
            ref={labelTextRef}
            position={[0, labelY, 0]}
            fontSize={labelFontSize}
            maxWidth={labelMaxWidth}
            lineHeight={1.15}
            textAlign="center"
            anchorX="center"
            anchorY="bottom"
            outlineWidth={0.015}
            outlineColor="#05050a"
          >
            {displayLabel}
            <meshBasicMaterial color={chosen ? '#ffffff' : '#f4f0e6'} transparent toneMapped={false} />
          </Text>
        </TextLoadGuard>
      </group>
    </group>
  )
}

export function SpatialAnswerReadout3D(props: { object: SpatialWebObject; accent: string }) {
  if (props.object.formStyle !== 'observatory') {
    return <LegacySpatialAnswerReadout3D {...props} />
  }
  return <ObservatorySpatialAnswerReadout3D {...props} />
}

function ObservatorySpatialAnswerReadout3D({ object, accent }: { object: SpatialWebObject; accent: string }) {
  const baseWidth = object.width ?? 4.2
  const baseHeight = object.height ?? 0.56
  const text = answerText(object.value)
  // An output is the question or welcome sign: its label is the small eyebrow ("Question 2 of 5" / "Welcome"), its value the main text.
  const isQuestion = object.type === 'output'
  const textGroupRef = useRef<THREE.Group>(null)
  const pillGroupRef = useRef<THREE.Group>(null)
  const eyebrowTextRef = useRef<any>(null)
  const bodyTextRef = useRef<any>(null)
  const initialAlpha = computeGateTextOpacity(getPlayerAvatarPose()?.position, object.gateFade)

  useFrame(({ camera }) => {
    if (!object.gateFade) return
    const pose = getPlayerAvatarPose()
    const pos: readonly [number, number, number] = pose ? pose.position : [camera.position.x, camera.position.y, camera.position.z]
    const alpha = computeGateTextOpacity(pos, object.gateFade)
    const visible = alpha > 0.02
    if (textGroupRef.current) textGroupRef.current.visible = visible
    if (pillGroupRef.current) pillGroupRef.current.visible = visible
    if (eyebrowTextRef.current) {
      eyebrowTextRef.current.fillOpacity = alpha
      eyebrowTextRef.current.outlineOpacity = alpha
    }
    if (bodyTextRef.current) {
      bodyTextRef.current.fillOpacity = alpha
      bodyTextRef.current.outlineOpacity = alpha
    }
  })

  // Before an answer is picked, keep "Choose below" / "Choose one or more below" as a small clean line under the sign — no heavy empty frame.
  if (!isQuestion && !text) {
    const hint = object.type === 'multiselect' ? 'Choose one or more below' : 'Choose below'
    return (
      <group ref={textGroupRef} position={[0, 0.16, 0.06]} visible={initialAlpha > 0.02}>
        <TextLoadGuard>
          <Text
            ref={bodyTextRef}
            position={[0, 0, 0]}
            fontSize={0.175}
            maxWidth={baseWidth}
            textAlign="center"
            anchorX="center"
            anchorY="middle"
            outlineWidth={0.018}
            outlineColor="#05070d"
          >
            {hint}
            <meshBasicMaterial color={HINT_TEXT} transparent toneMapped={false} />
          </Text>
        </TextLoadGuard>
      </group>
    )
  }

  const layout = layoutReadoutSign(text, baseWidth, baseHeight, isQuestion)
  const { width, height } = layout
  const growUpY = isQuestion ? (height - baseHeight) / 2 : 0.08
  const cornerX = width / 2 + 0.04
  const cornerY = height / 2 + 0.04
  const cornerSize = isQuestion ? 0.14 : 0.095
  const displayText = isQuestion ? text : `✓ ${text}`

  const hasEyebrow = isQuestion && object.label.trim().length > 0
  const hideWholeFrame = Boolean(object.gateFade?.hideFrame)
  return (
    <group ref={(!isQuestion || hideWholeFrame) ? pillGroupRef : undefined} position={[0, growUpY, 0]} visible={(!isQuestion || hideWholeFrame) ? initialAlpha > 0.02 : true}>
      {/* Stepped antique-bronze outer architectural frame (matches the Forged receipt & Observatory arch trim) */}
      <mesh>
        <boxGeometry args={[width + 0.18, height + 0.18, 0.06]} />
        <meshStandardMaterial color={BRONZE_FRAME} metalness={0.72} roughness={0.34} emissive="#7d5f24" emissiveIntensity={0.22} />
      </mesh>
      {/* Recessed dark-bronze inner bezel step */}
      <mesh position={[0, 0, 0.022]}>
        <boxGeometry args={[width + 0.06, height + 0.06, 0.04]} />
        <meshStandardMaterial color={BRONZE_DARK} metalness={0.45} roughness={0.55} />
      </mesh>
      {/* Matte dark-slate sign face — zero coloured wash, maximum readability */}
      <mesh position={[0, 0, 0.042]}>
        <boxGeometry args={[width, height, 0.025]} />
        <meshStandardMaterial color={SLATE_FACE} metalness={0.14} roughness={0.65} />
      </mesh>
      {/* Sculpted bronze corner medallions */}
      {[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([sx, sy]) => (
        <mesh key={`${sx}-${sy}`} position={[sx * cornerX, sy * cornerY, 0.036]}>
          <boxGeometry args={[cornerSize, cornerSize, 0.055]} />
          <meshStandardMaterial color={BRONZE_FRAME} metalness={0.78} roughness={0.28} emissive="#8c6c2d" emissiveIntensity={0.25} />
        </mesh>
      ))}
      {/* Thin question-colour accent rule along bottom bezel (and fine top rule on question signs) */}
      <mesh position={[0, -height / 2 + 0.024, 0.06]}>
        <boxGeometry args={[width - 0.16, 0.032, 0.012]} />
        <meshBasicMaterial color={isQuestion ? accent : GOLD_BADGE} toneMapped={false} />
      </mesh>
      {isQuestion ? (
        <mesh position={[0, height / 2 - 0.018, 0.06]}>
          <boxGeometry args={[width - 0.36, 0.018, 0.012]} />
          <meshBasicMaterial color={accent} transparent opacity={0.75} toneMapped={false} />
        </mesh>
      ) : null}
      <group ref={textGroupRef} visible={initialAlpha > 0.02}>
        {hasEyebrow ? (
          <TextLoadGuard>
            <Text
              ref={eyebrowTextRef}
              position={[0, layout.eyebrowY, 0.066]}
              fontSize={0.135}
              maxWidth={layout.textMaxWidth}
              anchorX="center"
              anchorY="middle"
              letterSpacing={0.13}
            >
              {object.label.toUpperCase()}
              <meshBasicMaterial color={GOLD_BADGE} transparent toneMapped={false} />
            </Text>
          </TextLoadGuard>
        ) : null}
        <TextLoadGuard>
          <Text
            ref={bodyTextRef}
            position={[0, hasEyebrow ? layout.bodyY : 0, 0.066]}
            fontSize={layout.fontSize}
            maxWidth={layout.textMaxWidth}
            lineHeight={layout.lineHeight}
            textAlign="center"
            anchorX="center"
            anchorY="middle"
            outlineWidth={0.008}
            outlineColor="#05070d"
          >
            {displayText}
            <meshBasicMaterial color={CREAM_TEXT} transparent toneMapped={false} />
          </Text>
        </TextLoadGuard>
      </group>
    </group>
  )
}
