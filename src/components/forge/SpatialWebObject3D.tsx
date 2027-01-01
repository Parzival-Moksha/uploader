'use client'

import { Center, Text3D } from '@react-three/drei'
import type { ThreeEvent } from '@react-three/fiber'
import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'

import { useOasisStore } from '@/store/oasisStore'
import { useAudioManager } from '@/lib/audio-manager'
import { PORTAL_ZERO_SPELLBOOK_PICKUP_ID } from '@/lib/spatial-web-presets'
import {
  SPATIAL_WEB_OPTION_WRAP_CHARS,
  getSpatialWebOptionLetter,
  isGoogleFormWorldObjects,
  isFormsFrontDoorAltar,
  type SpatialWebObject,
  type SpatialWebValue,
} from '@/lib/spatial-web'
import { SettingsContext } from '@/components/scene-lib'
import { isProbablyMobileDevice } from '@/lib/mobile-controls'
import { isQuestLiteActive } from '@/lib/quest-lite'
import { CLICK_FIRST } from '@/lib/click-first'
import { beginSliderDrag, endSliderDragFor, isSliderDragOwner, sliderProgressFromRay, sliderSnap } from '@/lib/spatial-slider'
import { LettersNet, PlainLetters } from './LettersNet'
import { SpatialDial3D } from './SpatialDial3D'
import { isShowcaseResponseUrl } from '@/lib/forms-showcase'
import { FormsFrontDoorAltar3D } from './FormsFrontDoorAltar3D'
import { SpatialFormField3D, isFormFieldPanel } from './SpatialFormField3D'
import { SpatialFormReceipt3D, isFormReceipt } from './SpatialFormReceipt3D'
import { SculptedFormPedestal, SpatialAnswerOrb3D, SpatialAnswerReadout3D, isAnswerOrb, isAnswerReadout } from './SpatialAnswerOrb3D'
import { VisaCrossingObject3D, isVisaCrossingObject } from './VisaCrossingObjects3D'
import { SpatialStation3D } from './SpatialStation3D'
import { SpatialDrum3D } from './SpatialDrum3D'
import { ShowSwitch3D, StationPanelPair } from './StationPanel3D'
import { SHOW_SWITCH_ID } from '@/lib/studio/shows'
import { panelKindFor } from '@/lib/studio/station-panel'
import { stationById } from '@/lib/studio/studio-ids'
import { SpatialStudioButton3D, isStudioButton } from './SpatialStudioButton3D'
import { SpatialStudioOutput3D, isStudioOutput } from './SpatialStudioOutput3D'
import { controlCode, keyShort } from '@/lib/controls/keybindings'

const TEXT3D_FONT = '/fonts/helvetiker_regular.typeface.json'

function displayValue(value: SpatialWebValue): string {
  if (Array.isArray(value)) return value.length ? value.join(', ') : 'None'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (value === null || value === undefined || value === '') return 'Blank'
  return String(value)
}

function normalizeHex(value: string | undefined, fallback: string): string {
  if (!value || !/^#[0-9a-f]{6}$/i.test(value.trim())) return fallback
  return value.trim()
}

function valueForLabel(object: SpatialWebObject): string {
  if ((object.type === 'select' || object.type === 'multiselect') && object.options?.length) {
    if (Array.isArray(object.value)) {
      const labels = object.value.map(value => object.options?.find(option => option.value === value)?.label || value)
      return labels.length ? labels.join(', ') : 'None'
    }
    const selected = object.options.find(option => option.value === object.value)
    return selected?.label || displayValue(object.value ?? null)
  }
  return displayValue(object.value ?? null)
}

function clampText(value: string, maxLength: number): string {
  return value.length > maxLength ? `${value.slice(0, maxLength - 1)}...` : value
}

function colorTimes(hex: string, scalar: number): string {
  const color = new THREE.Color(normalizeHex(hex, '#ffffff'))
  color.multiplyScalar(scalar)
  return `#${color.getHexString()}`
}

function splitLongWord(word: string, maxChars: number): string[] {
  const chunks: string[] = []
  for (let index = 0; index < word.length; index += maxChars) {
    chunks.push(word.slice(index, index + maxChars))
  }
  return chunks.length ? chunks : [word]
}

function wrapText(value: string, maxChars: number, maxLines: number, truncate = true): string[] {
  const lines: string[] = []
  let consumedAll = true
  const paragraphs = value.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')

  outer:
  for (const paragraph of paragraphs) {
    const words = paragraph.replace(/[ \t\f\v]+/g, ' ').trim().split(' ').filter(Boolean)
    if (words.length === 0) {
      if (lines.length < maxLines) {
        lines.push('')
        continue
      }
      consumedAll = false
      break
    }

    let line = ''
    for (const word of words) {
      const chunks = word.length > maxChars ? splitLongWord(word, maxChars) : [word]
      for (const chunk of chunks) {
        const candidate = line ? `${line} ${chunk}` : chunk
        if (candidate.length <= maxChars) {
          line = candidate
          continue
        }
        if (line) lines.push(line)
        line = chunk
        if (lines.length >= maxLines) {
          consumedAll = false
          break outer
        }
      }
      if (lines.length >= maxLines) {
        consumedAll = false
        break outer
      }
    }
    if (line) {
      if (lines.length < maxLines) {
        lines.push(line)
      } else {
        consumedAll = false
        break
      }
    }
  }

  while (lines.length > 1 && lines[lines.length - 1] === '') lines.pop()
  if (lines.length === 0) return ['']
  if (truncate && !consumedAll && lines.length > 0) {
    lines[lines.length - 1] = clampText(lines[lines.length - 1], Math.max(4, maxChars - 3)) + '...'
  }
  return lines
}

const SELECTOR_OPTION_FONT_SIZE = 0.068
const SELECTOR_OPTION_LINE_HEIGHT = SELECTOR_OPTION_FONT_SIZE * 1.42
const SELECTOR_OPTION_ROW_GAP = 0.055
const SELECTOR_OPTION_BASE_ROW_HEIGHT = 0.24

type SelectorOptionRow = {
  key: string
  letter: string
  label: string
  selected: boolean
  lineCount: number
  height: number
  centerY: number
}

function selectorOptionLines(label: string): string[] {
  return wrapText(
    label,
    SPATIAL_WEB_OPTION_WRAP_CHARS,
    Math.max(1, Math.ceil(label.length / SPATIAL_WEB_OPTION_WRAP_CHARS) + 4),
    false,
  )
}

function selectorRowsFor(object: SpatialWebObject): { rows: SelectorOptionRow[]; totalHeight: number } {
  if ((object.type !== 'select' && object.type !== 'multiselect') || !object.options?.length) {
    return { rows: [], totalHeight: 0 }
  }

  const rawRows = object.options.map((option, index) => {
    const label = option.label || option.value
    const lineCount = selectorOptionLines(label).length
    return {
      key: `${option.value}-${index}`,
      letter: getSpatialWebOptionLetter(index),
      label,
      selected: Array.isArray(object.value) ? object.value.includes(option.value) : object.value === option.value,
      lineCount,
      height: SELECTOR_OPTION_BASE_ROW_HEIGHT + Math.max(0, lineCount - 1) * SELECTOR_OPTION_LINE_HEIGHT,
      centerY: 0,
    }
  })

  const totalHeight = rawRows.reduce((sum, row) => sum + row.height, 0)
    + Math.max(0, rawRows.length - 1) * SELECTOR_OPTION_ROW_GAP
  let cursor = totalHeight / 2
  const rows = rawRows.map(row => {
    const centerY = cursor - row.height / 2
    cursor -= row.height + SELECTOR_OPTION_ROW_GAP
    return { ...row, centerY }
  })

  return { rows, totalHeight }
}

function EmbossedText({
  children,
  position,
  fontSize,
  maxChars,
  maxLines = 2,
  color = '#f8fafc',
  sideColor,
  truncate = true,
}: {
  children: string
  position: [number, number, number]
  fontSize: number
  maxChars: number
  maxLines?: number
  color?: string
  sideColor?: string
  truncate?: boolean
}) {
  const lines = wrapText(children, maxChars, maxLines, truncate)
  const lineHeight = fontSize * 1.42
  const top = ((lines.length - 1) * lineHeight) / 2
  const darkSide = sideColor || colorTimes(color, 0.22)
  return (
    <group position={position}>
      {lines.map((line, index) => (
        <group key={`${line}-${index}`} position={[0, top - index * lineHeight, 0]}>
          <LettersNet font={TEXT3D_FONT} plain={<PlainLetters text={line} size={fontSize} color={color} />}>
          <Center>
            <Text3D
              font={TEXT3D_FONT}
              size={fontSize}
              height={fontSize * 0.24}
              bevelEnabled={false}
              curveSegments={2}
            >
              {line}
              <meshBasicMaterial
                attach="material-0"
                color={color}
              />
              <meshBasicMaterial
                attach="material-1"
                color={darkSide}
              />
            </Text3D>
          </Center>
          </LettersNet>
        </group>
      ))}
    </group>
  )
}

function setPointerCapture(event: ThreeEvent<PointerEvent>) {
  const target = event.target as EventTarget & { setPointerCapture?: (pointerId: number) => void }
  target?.setPointerCapture?.(event.pointerId)
}

function releasePointerCapture(event: ThreeEvent<PointerEvent>) {
  const target = event.target as EventTarget & { releasePointerCapture?: (pointerId: number) => void }
  target?.releasePointerCapture?.(event.pointerId)
}

type ConfettiPiece = {
  angle: number
  radius: number
  rise: number
  fall: number
  spin: number
  size: number
  colorIndex: number
}

function ConfettiBand({
  pieces,
  startedAt,
  color,
}: {
  pieces: ConfettiPiece[]
  startedAt: number | null
  color: string
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null)
  const dummy = useMemo(() => new THREE.Object3D(), [])

  useEffect(() => {
    const mesh = meshRef.current
    if (!mesh) return
    mesh.count = 0
  }, [pieces])

  useFrame(() => {
    const mesh = meshRef.current
    if (!mesh) return
    if (startedAt === null) {
      mesh.count = 0
      return
    }
    const elapsed = (performance.now() - startedAt) / 1000
    if (elapsed > 1.75) {
      mesh.count = 0
      return
    }
    const live = elapsed < 1.25 ? pieces.length : Math.floor(pieces.length * Math.max(0, 1 - (elapsed - 1.25) / 0.5))
    for (let index = 0; index < live; index += 1) {
      const piece = pieces[index]
      const burst = Math.min(1, elapsed / 0.65)
      const settle = Math.max(0, elapsed - 0.65)
      const swirl = piece.angle + elapsed * 0.9
      const radius = piece.radius * (0.25 + burst)
      const x = Math.cos(swirl) * radius
      const z = Math.sin(swirl) * radius
      const y = 0.25 + piece.rise * Math.sin(burst * Math.PI * 0.72) - settle * piece.fall
      dummy.position.set(x, Math.max(0.05, y), z)
      dummy.rotation.set(elapsed * piece.spin, elapsed * piece.spin * 0.37, piece.angle)
      dummy.scale.set(piece.size, piece.size * 0.22, piece.size * 1.45)
      dummy.updateMatrix()
      mesh.setMatrixAt(index, dummy.matrix)
    }
    mesh.count = live
    mesh.instanceMatrix.needsUpdate = true
  })

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, pieces.length]} frustumCulled={false}>
      <boxGeometry args={[1, 1, 1]} />
      <meshBasicMaterial color={color} side={THREE.DoubleSide} toneMapped={false} />
    </instancedMesh>
  )
}

function SubmitConfetti({ trigger, accent }: { trigger?: string; accent: string }) {
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const palette = useMemo(() => ['#facc15', '#fb7185', '#38bdf8', '#22c55e', '#f97316', accent], [accent])
  const pieces = useMemo<ConfettiPiece[]>(() => (
    Array.from({ length: 90 }, (_, index) => ({
      angle: (index * 2.399963 + (index % 7) * 0.13) % (Math.PI * 2),
      radius: 0.35 + ((index * 37) % 100) / 100 * 1.45,
      rise: 2.0 + ((index * 19) % 100) / 100 * 1.2,
      fall: 1.4 + ((index * 23) % 100) / 100 * 1.2,
      spin: 4.0 + ((index * 29) % 100) / 100 * 7,
      size: 0.025 + ((index * 31) % 100) / 100 * 0.025,
      colorIndex: index % palette.length,
    }))
  ), [palette.length])
  const piecesByColor = useMemo(
    () => palette.map((_, colorIndex) => pieces.filter(piece => piece.colorIndex === colorIndex)),
    [palette, pieces],
  )

  useEffect(() => {
    if (!trigger) return
    setStartedAt(performance.now())
  }, [trigger])

  return (
    <group>
      {palette.map((color, index) => (
        <ConfettiBand key={`${color}-${index}`} pieces={piecesByColor[index] || []} startedAt={startedAt} color={color} />
      ))}
    </group>
  )
}

function GoogleFormsAltar({
  object,
  busy,
  accent,
  canClickInteract,
  interactionHint,
  runInteraction,
}: {
  object: SpatialWebObject
  busy: boolean
  accent: string
  canClickInteract: boolean
  interactionHint: boolean
  runInteraction: () => void
}) {
  const rootRef = useRef<THREE.Group>(null)
  const gearARef = useRef<THREE.Mesh>(null)
  const gearBRef = useRef<THREE.Mesh>(null)
  const coreRef = useRef<THREE.Mesh>(null)
  const streamARef = useRef<THREE.Mesh>(null)
  const streamBRef = useRef<THREE.Mesh>(null)
  const hasWorld = Boolean(object.generatedWorldUrl && object.generatedWorldId)
  const frontDoor = isFormsFrontDoorAltar(object)
  const actionText = frontDoor ? 'TAP OR PRESS F' : busy ? 'BUILDING WORLD' : hasWorld ? 'HIT E TO COPY URL' : 'HIT E TO CREATE'
  const statusText = frontDoor
    ? 'Paste a Google Forms link'
    : busy
    ? 'BUILDING WORLD'
    : object.errorMessage
      ? object.errorMessage
      : hasWorld
        ? object.statusMessage || 'FORMS WORLD BUILT!'
        : 'Paste a public Google Forms URL.'
  const inputText = hasWorld
    ? object.generatedWorldUrl || ''
    : typeof object.value === 'string' && object.value
      ? object.value
      : object.placeholder || 'https://forms.gle/...'

  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    if (rootRef.current) {
      const shake = busy ? Math.sin(t * 34) * 0.018 : 0
      rootRef.current.position.set(shake, busy ? Math.sin(t * 27) * 0.012 : 0, 0)
      rootRef.current.rotation.z = busy ? Math.sin(t * 41) * 0.006 : 0
    }
    if (gearARef.current) gearARef.current.rotation.z = busy ? t * 3.2 : t * 0.35
    if (gearBRef.current) gearBRef.current.rotation.z = busy ? -t * 3.7 : -t * 0.28
    if (coreRef.current) {
      const pulse = busy || hasWorld ? 1 + Math.sin(t * 5.5) * 0.08 : 1
      coreRef.current.scale.setScalar(pulse)
    }
    if (streamARef.current) streamARef.current.position.x = -2.1 + ((t * 1.8) % 4.2)
    if (streamBRef.current) streamBRef.current.position.x = 2.1 - ((t * 1.45) % 4.2)
  })

  return (
    <group
      ref={rootRef}
      onClick={(event) => {
        if (!canClickInteract) return
        event.stopPropagation()
        runInteraction()
      }}
    >
      <mesh castShadow receiveShadow position={[0, -0.58, 0]} scale={[1, 1, 1]}>
        <boxGeometry args={[5.25, 0.34, 1.2]} />
        <meshStandardMaterial color="#111827" roughness={0.58} metalness={0.18} emissive="#06111f" emissiveIntensity={0.22} />
      </mesh>
      <mesh castShadow receiveShadow position={[0, -0.34, 0.04]}>
        <boxGeometry args={[4.75, 0.26, 0.98]} />
        <meshStandardMaterial color="#263244" roughness={0.42} metalness={0.32} emissive={accent} emissiveIntensity={0.1} />
      </mesh>
      <mesh castShadow receiveShadow position={[0, 0.1, 0.02]}>
        <boxGeometry args={[4.42, 1.08, 0.42]} />
        <meshStandardMaterial color="#07111e" roughness={0.36} metalness={0.18} emissive={accent} emissiveIntensity={0.34} />
      </mesh>
      <mesh position={[0, 0.1, 0.29]}>
        <boxGeometry args={[3.72, 0.62, 0.055]} />
        <meshBasicMaterial color="#05111f" />
      </mesh>
      <mesh position={[0, 0.47, 0.34]}>
        <boxGeometry args={[3.95, 0.045, 0.05]} />
        <meshBasicMaterial color={accent} />
      </mesh>
      <mesh position={[0, -0.28, 0.34]}>
        <boxGeometry args={[3.95, 0.045, 0.05]} />
        <meshBasicMaterial color={hasWorld ? '#86efac' : accent} />
      </mesh>

      <group position={[-2.12, 0.08, 0.36]}>
        <mesh ref={gearARef} rotation={[0, 0, 0]}>
          <torusGeometry args={[0.28, 0.045, 8, 18]} />
          <meshStandardMaterial color="#94a3b8" roughness={0.34} metalness={0.68} emissive={accent} emissiveIntensity={busy ? 0.38 : 0.12} />
        </mesh>
        {Array.from({ length: 8 }, (_, index) => (
          <mesh key={index} rotation={[0, 0, (index / 8) * Math.PI * 2]} position={[Math.cos((index / 8) * Math.PI * 2) * 0.31, Math.sin((index / 8) * Math.PI * 2) * 0.31, 0]}>
            <boxGeometry args={[0.08, 0.045, 0.045]} />
            <meshStandardMaterial color="#cbd5e1" roughness={0.45} metalness={0.55} />
          </mesh>
        ))}
      </group>

      <group position={[2.12, 0.08, 0.36]}>
        <mesh ref={gearBRef}>
          <torusGeometry args={[0.22, 0.04, 8, 18]} />
          <meshStandardMaterial color="#bae6fd" roughness={0.28} metalness={0.62} emissive={accent} emissiveIntensity={busy ? 0.42 : 0.14} />
        </mesh>
        {Array.from({ length: 8 }, (_, index) => (
          <mesh key={index} rotation={[0, 0, (index / 8) * Math.PI * 2]} position={[Math.cos((index / 8) * Math.PI * 2) * 0.25, Math.sin((index / 8) * Math.PI * 2) * 0.25, 0]}>
            <boxGeometry args={[0.07, 0.04, 0.04]} />
            <meshStandardMaterial color="#e0f2fe" roughness={0.42} metalness={0.5} />
          </mesh>
        ))}
      </group>

      <mesh ref={coreRef} castShadow position={[0, 0.95, 0.1]}>
        <octahedronGeometry args={[0.34, 0]} />
        <meshStandardMaterial
          color={hasWorld ? '#86efac' : accent}
          emissive={hasWorld ? '#22c55e' : accent}
          emissiveIntensity={busy || hasWorld ? 1.6 : 0.72}
          roughness={0.18}
          metalness={0.18}
        />
      </mesh>
      {!isQuestLiteActive() && <pointLight color={hasWorld ? '#86efac' : accent} intensity={busy || hasWorld ? 2.1 : 0.85} distance={5} position={[0, 0.95, 0.75]} />}

      {busy && (
        <>
          <mesh ref={streamARef} position={[-2.1, 0.76, 0.42]}>
            <boxGeometry args={[0.72, 0.035, 0.035]} />
            <meshBasicMaterial color="#67e8f9" transparent opacity={0.82} />
          </mesh>
          <mesh ref={streamBRef} position={[2.1, -0.48, 0.42]}>
            <boxGeometry args={[0.64, 0.035, 0.035]} />
            <meshBasicMaterial color="#a7f3d0" transparent opacity={0.76} />
          </mesh>
        </>
      )}

      <EmbossedText position={[0, 1.52, 0.5]} fontSize={0.16} maxChars={24} maxLines={2} color="#e0f2fe" sideColor="#082f49">
        {busy ? 'BUILDING WORLD' : hasWorld ? 'FORMS WORLD BUILT!' : object.label}
      </EmbossedText>
      <EmbossedText position={[0, 0.22, 0.52]} fontSize={hasWorld ? 0.062 : 0.078} maxChars={hasWorld ? 54 : 48} maxLines={hasWorld ? 6 : 5} color="#f8fafc" sideColor="#020617" truncate={false}>
        {inputText}
      </EmbossedText>
      <EmbossedText position={[0, -0.54, 0.52]} fontSize={0.075} maxChars={38} maxLines={2} color={object.errorMessage ? '#fecdd3' : '#a7f3d0'} sideColor="#042f2e">
        {statusText}
      </EmbossedText>

      {hasWorld && (
        <group position={[0, -1.04, 0.22]}>
          <mesh castShadow>
            <boxGeometry args={[2.18, 0.28, 0.18]} />
            <meshStandardMaterial color="#064e3b" roughness={0.34} metalness={0.2} emissive="#22c55e" emissiveIntensity={0.46} />
          </mesh>
          <EmbossedText position={[0, -0.03, 0.15]} fontSize={0.075} maxChars={20} color="#ecfdf5" sideColor="#022c22">
            COPY WORLD URL
          </EmbossedText>
        </group>
      )}

      {interactionHint && (
        <group position={[0, 2.12, 0.56]}>
          <mesh>
            <boxGeometry args={[hasWorld ? 1.86 : busy ? 1.68 : 1.62, 0.26, 0.06]} />
            <meshStandardMaterial color="#020617" emissive={accent} emissiveIntensity={0.45} roughness={0.45} metalness={0.2} />
          </mesh>
          <EmbossedText position={[0, 0, 0.08]} fontSize={0.064} maxChars={18} color="#ffffff" sideColor="#111827">
            {actionText}
          </EmbossedText>
        </group>
      )}
    </group>
  )
}

/** What a sent Google Form gate says (Forms v3): the word, then the reassurance. Samples say DONE / Just a sample so they never claim a real send. */
const SENT_GATE_LABEL = 'SENT'
const SENT_GATE_NOTE = 'Your answer has been sent'
const SAMPLE_DONE_LABEL = 'DONE'
const SAMPLE_DONE_NOTE = 'Just a sample'

function SpellbookPickup3D({
  object,
  accent,
  canClickInteract,
  interactionHint,
  runInteraction,
}: {
  object: SpatialWebObject
  accent: string
  canClickInteract: boolean
  interactionHint: boolean
  runInteraction: () => void
}) {
  const rootRef = useRef<THREE.Group>(null)
  const bookRef = useRef<THREE.Group>(null)
  const glowRef = useRef<THREE.Mesh>(null)
  const awakened = Boolean(object.submittedAt)
  const promptText = awakened ? 'HIT E TO OPEN' : 'HIT E TO PICK UP'
  const statusText = awakened ? object.statusMessage || 'SPELLBOOK AWAKENED' : object.statusMessage || 'HIT E TO PICK UP'

  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    if (rootRef.current) rootRef.current.position.y = Math.sin(t * 1.6) * 0.025
    if (bookRef.current) {
      bookRef.current.rotation.z = Math.sin(t * 1.1) * 0.035
      bookRef.current.position.y = 0.62 + Math.sin(t * 1.35) * 0.035
    }
    if (glowRef.current) {
      const pulse = 1 + Math.sin(t * 4.1) * 0.08
      glowRef.current.scale.setScalar(pulse)
    }
  })

  return (
    <group
      ref={rootRef}
      onClick={(event) => {
        if (!canClickInteract) return
        event.stopPropagation()
        runInteraction()
      }}
    >
      <mesh castShadow receiveShadow position={[0, -0.58, 0]} scale={[1.55, 0.18, 1.15]}>
        <cylinderGeometry args={[1, 1.08, 1, 48]} />
        <meshStandardMaterial color="#1f2937" roughness={0.56} metalness={0.32} emissive="#4a2d0a" emissiveIntensity={0.18} />
      </mesh>
      <mesh castShadow receiveShadow position={[0, -0.16, 0]} rotation={[0, 0, 0]}>
        <cylinderGeometry args={[0.36, 0.46, 0.74, 6]} />
        <meshStandardMaterial color="#3f2a17" roughness={0.62} metalness={0.08} emissive="#1f1207" emissiveIntensity={0.12} />
      </mesh>
      <mesh castShadow receiveShadow position={[0, 0.28, 0.08]} rotation={[-0.32, 0, 0]}>
        <boxGeometry args={[1.72, 0.18, 1.04]} />
        <meshStandardMaterial color="#5b3517" roughness={0.5} metalness={0.16} emissive="#2d1608" emissiveIntensity={0.16} />
      </mesh>

      <group ref={bookRef} position={[0, 0.62, 0.2]} rotation={[-0.42, 0, 0]}>
        <mesh castShadow position={[-0.36, 0, 0]}>
          <boxGeometry args={[0.72, 0.08, 0.92]} />
          <meshStandardMaterial color="#7f1d1d" roughness={0.42} metalness={0.12} emissive={accent} emissiveIntensity={awakened ? 0.32 : 0.12} />
        </mesh>
        <mesh castShadow position={[0.36, 0, 0]}>
          <boxGeometry args={[0.72, 0.08, 0.92]} />
          <meshStandardMaterial color="#7f1d1d" roughness={0.42} metalness={0.12} emissive={accent} emissiveIntensity={awakened ? 0.32 : 0.12} />
        </mesh>
        <mesh position={[0, 0.055, 0]}>
          <boxGeometry args={[1.28, 0.035, 0.78]} />
          <meshStandardMaterial color="#fff7d6" roughness={0.7} metalness={0.02} emissive="#fff1a8" emissiveIntensity={0.12} />
        </mesh>
        <mesh position={[0, 0.09, 0.01]} rotation={[0, 0, Math.PI / 2]}>
          <boxGeometry args={[0.72, 0.025, 0.035]} />
          <meshBasicMaterial color="#92400e" />
        </mesh>
        <mesh ref={glowRef} position={[0, 0.16, 0.02]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.22, 0.28, 48]} />
          <meshBasicMaterial color={accent} transparent opacity={awakened ? 0.92 : 0.58} side={THREE.DoubleSide} />
        </mesh>
        {!isQuestLiteActive() && <pointLight color={accent} intensity={awakened ? 2.2 : canClickInteract ? 1.35 : 0.65} distance={5} position={[0, 0.55, 0.35]} />}
      </group>

      <EmbossedText position={[0, 1.42, 0.48]} fontSize={0.14} maxChars={18} maxLines={2} color="#fff7ed" sideColor="#3b1020">
        {object.label}
      </EmbossedText>
      <EmbossedText position={[0, 1.1, 0.5]} fontSize={0.07} maxChars={30} maxLines={2} color="#fde68a" sideColor="#451a03">
        {statusText}
      </EmbossedText>

      {interactionHint && (
        <group position={[0, 1.82, 0.54]}>
          <mesh>
            <boxGeometry args={[1.8, 0.28, 0.06]} />
            <meshStandardMaterial color="#020617" emissive={accent} emissiveIntensity={0.42} roughness={0.45} metalness={0.2} />
          </mesh>
          <EmbossedText position={[0, 0, 0.08]} fontSize={0.068} maxChars={16} color="#ffffff" sideColor="#111827">
            {promptText}
          </EmbossedText>
        </group>
      )}
    </group>
  )
}

export function SpatialWebObject3D({
  object,
  interactionHint: nearestHere = false,
}: {
  object: SpatialWebObject
  interactionHint?: boolean
}) {
  // Its E plate only while it holds the keys: an agent nearer than it keeps them (and shows its own T / E / F).
  const agentHasKeys = useOasisStore(s => Boolean(s.agentEngine.nearbyAgentId))
  const interactionHint = nearestHere && !agentHasKeys
  const [busy, setBusy] = useState(false)
  const [draggingSlider, setDraggingSlider] = useState(false)
  const sliderToken = useRef({}).current // this slider instance's identity in the drag-ownership record
  const groupRef = useRef<THREE.Group>(null)
  const { worldReadOnly } = useContext(SettingsContext)
  const interactSpatialWebObject = useOasisStore(s => s.interactSpatialWebObject)
  const setSpatialWebObjectValue = useOasisStore(s => s.setSpatialWebObjectValue)
  const spatialWebObjects = useOasisStore(s => s.spatialWebObjects)
  // In a Google Form world every click answers the form, so a click works with no free-mouse mode needed.
  const inFormWorld = isGoogleFormWorldObjects(spatialWebObjects)
  // A gift is taken by a plain click too, where E takes it; from farther off a click selects it, so it can be edited.
  const giftInReach = object.type === 'button' && object.action?.type === 'gift' && nearestHere
  const canClickInteract = worldReadOnly || inFormWorld || giftInReach
  const canRunDirectMeshInteraction = canClickInteract
  // A phone has no E or F key: its Interact button is the prompt, so the key plates stay off there.
  const showKeyPlate = interactionHint && !isProbablyMobileDevice()

  const accent = normalizeHex(object.accentColor, '#38bdf8')
  const isSelectorPanel = object.type === 'select' || object.type === 'multiselect'
  const width = object.width ?? (object.type === 'button' ? 2.2 : isSelectorPanel ? 4.8 : 2.6)
  const baseHeight = object.height ?? (object.type === 'output' || object.type === 'text' ? 1.05 : 0.82)
  const labelValue = valueForLabel(object)
  const selectorOptions = useMemo(() => selectorRowsFor(object), [object])
  const hasSelectorRows = isSelectorPanel && selectorOptions.rows.length > 0
  const isWidePanel = object.type === 'output' || object.type === 'text'
  const visualStyle = object.visualStyle
    || (object.type === 'button' ? 'arcade-button'
      : object.type === 'slider' ? 'glass-slider'
        : isWidePanel ? 'terminal-panel'
          : 'neon-panel')
  const isPortalButton = visualStyle === 'portal-zero-button'
  const isGoogleFormsAltar = visualStyle === 'google-form-altar'
  const isSpellbookPickup = visualStyle === 'spellbook-pickup' || object.id === PORTAL_ZERO_SPELLBOOK_PICKUP_ID
  const isSubmittedButton = object.type === 'button' && object.action?.type === 'submit_form' && Boolean(object.submittedAt)
  const depth = isPortalButton ? 0.34 : isGoogleFormsAltar ? 0.5 : visualStyle === 'arcade-button' ? 0.42 : visualStyle === 'terminal-panel' ? 0.18 : 0.24
  const labelText = isSubmittedButton ? 'Sent' : busy ? 'Sending...' : object.label
  const valueText = object.type === 'text' && !object.value ? object.placeholder || 'Empty' : labelValue
  const labelMaxChars = isWidePanel ? 36 : 30
  const valueMaxChars = object.type === 'output' ? 56 : isWidePanel ? 42 : 26
  const valueLineLimit = object.type === 'output'
    ? Math.min(14, Math.max(6, Math.ceil(valueText.length / Math.max(1, valueMaxChars)) + 2))
    : isWidePanel ? 5 : 3
  const valueFontSize = object.type === 'output' ? 0.082 : isWidePanel ? 0.095 : 0.18
  const labelLines = wrapText(labelText, labelMaxChars, 3)
  const valueLines = object.type === 'button' || hasSelectorRows ? [] : wrapText(valueText, valueMaxChars, valueLineLimit, object.type !== 'output')
  const height = Math.max(
    baseHeight,
    baseHeight + Math.max(0, labelLines.length - 1) * 0.18 + Math.max(0, valueLines.length - 1) * (isWidePanel ? 0.18 : 0.24),
    hasSelectorRows ? selectorOptions.totalHeight + 0.52 : baseHeight,
  )

  const material = useMemo(() => {
    const color = new THREE.Color(accent)
    const base = color.clone().multiplyScalar(visualStyle === 'arcade-button' || isPortalButton ? 0.76 : visualStyle === 'terminal-panel' ? 0.24 : 0.38)
    return {
      color: `#${base.getHexString()}`,
      emissive: accent,
      emissiveIntensity: visualStyle === 'arcade-button' || isPortalButton ? 0.9 : visualStyle === 'terminal-panel' ? 0.22 : 0.36,
    }
  }, [accent, isPortalButton, visualStyle])

  const sliderProgress = useMemo(() => {
    if (object.type !== 'slider') return 0
    const min = object.min ?? 0
    const max = object.max ?? 100
    const current = typeof object.value === 'number' ? object.value : min
    if (max <= min) return 0
    return Math.min(1, Math.max(0, (current - min) / (max - min)))
  }, [object])

  const runInteraction = () => {
    if (busy) return
    const waitsForNetwork = (object.type === 'button' && object.action?.type === 'submit_form' && !object.submittedAt)
      || (object.action?.type === 'create_world_from_google_form' && !object.generatedWorldUrl)
    if (waitsForNetwork) setBusy(true)
    void interactSpatialWebObject(object.id).finally(() => {
      if (waitsForNetwork) setBusy(false)
    })
  }

  const handleInteractClick = (event: { stopPropagation: () => void }) => {
    if (!canRunDirectMeshInteraction || object.type === 'slider') return
    event.stopPropagation()
    runInteraction()
  }

  const updateSliderFromPointer = (event: ThreeEvent<PointerEvent>) => {
    if (object.type !== 'slider' || !groupRef.current) return
    const min = object.min ?? 0
    const max = object.max ?? 100
    const step = object.step ?? 1
    // The pointer's CURRENT ray, projected onto the track's own plane: the knob follows the mouse along the track axis however far the cursor
    // drifts off the thin bar (event.point is the first hit on whatever mesh is under the cursor, stale or missing once it leaves the bar).
    groupRef.current.updateWorldMatrix(true, false)
    const progress = sliderProgressFromRay(event.ray, groupRef.current.matrixWorld, depth * 0.9, width * 0.72)
    if (progress === null) return
    setSpatialWebObjectValue(object.id, sliderSnap(progress, min, max, step))
  }

  // Only the pointer that pressed the knob owns the drag: another finger's move, release or cancel is not ours to act on.
  const endSliderDrag = (event?: ThreeEvent<PointerEvent>) => {
    if (event) {
      if (!isSliderDragOwner(sliderToken, event.pointerId)) return
      event.stopPropagation()
      releasePointerCapture(event)
      endSliderDragFor(sliderToken, event.pointerId)
    } else {
      endSliderDragFor(sliderToken)
    }
    setDraggingSlider(false)
  }

  // A button let go outside the canvas (or over a window) still ends the drag, but only the owner's release does. The same goes for the
  // owner losing its capture with no release (the browser takes it back) and the window losing focus mid-drag (alt-tab): both end THIS
  // slider's drag only, so the camera never stays locked.
  useEffect(() => {
    if (!draggingSlider) return
    const end = (e: PointerEvent) => {
      if (!endSliderDragFor(sliderToken, e.pointerId)) return
      setDraggingSlider(false)
    }
    const endOnBlur = () => {
      if (!endSliderDragFor(sliderToken)) return
      setDraggingSlider(false)
    }
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    window.addEventListener('lostpointercapture', end, true)
    window.addEventListener('blur', endOnBlur)
    return () => {
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      window.removeEventListener('lostpointercapture', end, true)
      window.removeEventListener('blur', endOnBlur)
    }
  }, [draggingSlider])

  // Unmounted mid-drag (world switch, object removed): hand the camera back.
  useEffect(() => () => { endSliderDragFor(sliderToken) }, [])

  const handleSliderPointerDown = (event: ThreeEvent<PointerEvent>) => {
    if (object.type !== 'slider') return
    event.stopPropagation()
    if (!beginSliderDrag(sliderToken, event.pointerId)) return // another pointer holds a slider drag
    try {
      useAudioManager.getState().play('modeSwitch')
    } catch {}
    setPointerCapture(event)
    setDraggingSlider(true)
    updateSliderFromPointer(event)
  }

  const handleSliderPointerMove = (event: ThreeEvent<PointerEvent>) => {
    if (!draggingSlider || !isSliderDragOwner(sliderToken, event.pointerId)) return
    event.stopPropagation()
    if (event.buttons === 0 && event.pointerType === 'mouse') { endSliderDrag(event); return }
    updateSliderFromPointer(event)
  }

  if (isGoogleFormsAltar && isFormsFrontDoorAltar(object)) {
    return <FormsFrontDoorAltar3D canClickInteract={canRunDirectMeshInteraction} runInteraction={runInteraction} />
  }

  if (isGoogleFormsAltar) {
    return (
      <GoogleFormsAltar
        object={object}
        busy={busy}
        accent={accent}
        canClickInteract={canRunDirectMeshInteraction}
        interactionHint={interactionHint}
        runInteraction={runInteraction}
      />
    )
  }

  if (isSpellbookPickup) {
    return (
      <SpellbookPickup3D
        object={object}
        accent={accent}
        canClickInteract={canRunDirectMeshInteraction}
        interactionHint={interactionHint}
        runInteraction={runInteraction}
      />
    )
  }

  // A select drawn as a dial (the Studio's captions / pacing / music): E or a click turns it to the next option.
  // A Studio station's off / on / auto control (Studio v2): a lamp; F (the focus key) or a click turns it.
  // The Studio's MAKE VIDEO and Pick a clip: domed push buttons on Architect's pedestals (1 Dec 14:07).
  if (isStudioButton(object)) {
    return <SpatialStudioButton3D object={object} canClickInteract={canRunDirectMeshInteraction} runInteraction={runInteraction} interactionHint={interactionHint} keyLabel={keyShort(controlCode('focus'))} />
  }
  // The Studio's output panels (its big screen, Tyler's Upload text) in Architect's plate system.
  if (isStudioOutput(object)) {
    return <SpatialStudioOutput3D object={object} accent={accent} />
  }
  // Show worlds, step 2: Shorts, Captions and Sound effects are a panel drawn as a page element at the station (a click
  // or a tap hits it; E frees the mouse for it), in Architect's look; the others keep their drum until step 4.
  if (object.type === 'select' && object.id === SHOW_SWITCH_ID) {
    return <ShowSwitch3D object={object} />
  }
  const panelKind = object.type === 'select' ? panelKindFor(stationById(object.id)?.key) : null
  if (panelKind) {
    return <StationPanelPair object={object} kind={panelKind} canClickInteract={canRunDirectMeshInteraction} />
  }
  if (object.type === 'select' && visualStyle === 'station') {
    // The owner, 1 Dec 12:42: the station's selector is a drum (Debugger); Wizard's console stays for any other use.
    return <SpatialDrum3D object={object} accent={accent} canClickInteract={canRunDirectMeshInteraction} runInteraction={runInteraction} interactionHint={interactionHint} keyLabel={keyShort(controlCode('focus'))} />
  }

  // Visa for my mind: physical border-crossing form controls (suitcases, walk-through scanners, luggage scale, visa paper, stamp + barrier).
  if (isVisaCrossingObject(object)) {
    return <VisaCrossingObject3D object={object} accent={accent} canClickInteract={canRunDirectMeshInteraction} runInteraction={runInteraction} interactionHint={interactionHint} />
  }

  // Forms v2 (Hall of Questions): a choice as an orb on a pedestal, and the slim plate that shows the chosen answer.
  if (isAnswerOrb(object)) {
    return <SpatialAnswerOrb3D object={object} accent={accent} canClickInteract={canRunDirectMeshInteraction} runInteraction={runInteraction} interactionHint={interactionHint} />
  }
  if (isAnswerReadout(object)) {
    return <SpatialAnswerReadout3D object={object} accent={accent} />
  }
  if (isFormReceipt(object)) {
    return <SpatialFormReceipt3D object={object} />
  }
  if (isFormFieldPanel(object)) {
    return <SpatialFormField3D object={object} accent={accent} canClickInteract={canRunDirectMeshInteraction} runInteraction={runInteraction} interactionHint={interactionHint} />
  }

  if (object.type === 'select' && visualStyle === 'dial') {
    return <SpatialDial3D object={object} accent={accent} canClickInteract={canRunDirectMeshInteraction} runInteraction={runInteraction} />
  }

  if (isPortalButton) {
    const isFormSubmit = object.action?.type === 'submit_form' && object.formStyle === 'observatory'
    const isSampleSubmit = isShowcaseResponseUrl(object.action?.destination?.responseUrl)
    const submittedLabel = isSampleSubmit ? SAMPLE_DONE_LABEL : SENT_GATE_LABEL
    const submittedNote = isSampleSubmit ? SAMPLE_DONE_NOTE : SENT_GATE_NOTE
    const buttonColor = isSubmittedButton ? '#64748b' : busy ? '#fecdd3' : object.type === 'toggle'
      ? object.value === true ? accent : '#94a3b8'
      : accent
    const emissive = new THREE.Color(buttonColor)
    return (
      <group
        ref={groupRef}
        userData={{ [CLICK_FIRST]: giftInReach }}
        onClick={(event) => {
          // Sent is sent: a click on a sent gate does nothing (no second send, no prompt).
          if (!canRunDirectMeshInteraction || isSubmittedButton) return
          event.stopPropagation()
          runInteraction()
        }}
      >
        {isFormSubmit ? (
          /* Forms Send button stands on a larger Observatory stone & brass pedestal from the same family as the orb stands. */
          <SculptedFormPedestal position={[0, -0.75, 0]} scale={[1.45, 1.18, 1.45]} />
        ) : (
          <mesh castShadow receiveShadow position={[0, -0.28, 0]} rotation={[0, 0, 0]}>
            <cylinderGeometry args={[0.64, 0.74, 0.2, 48]} />
            <meshStandardMaterial color="#1f2937" roughness={0.5} metalness={0.35} />
          </mesh>
        )}
        <mesh castShadow position={[0, isFormSubmit ? (busy ? 0.01 : 0.06) : (busy ? -0.12 : -0.05), 0]} scale={[1, busy ? 0.68 : 1, 1]}>
          <cylinderGeometry args={isFormSubmit ? [0.4, 0.47, 0.16, 48] : [0.42, 0.5, 0.18, 48]} />
          <meshStandardMaterial
            color={buttonColor}
            emissive={emissive}
            emissiveIntensity={isSubmittedButton ? 0.12 : canRunDirectMeshInteraction || busy ? 0.65 : 0.28}
            roughness={0.32}
            metalness={0.18}
          />
        </mesh>
        <mesh position={[0, isFormSubmit ? 0.005 : 0.07, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={isFormSubmit ? [0.49, 0.56, 64] : [0.52, 0.58, 64]} />
          <meshBasicMaterial color={buttonColor} transparent opacity={isSubmittedButton ? 0.28 : canRunDirectMeshInteraction ? 0.78 : 0.4} />
        </mesh>
        {!isQuestLiteActive() && <pointLight color={buttonColor} intensity={isSubmittedButton ? 0.18 : canRunDirectMeshInteraction ? 1.2 : 0.45} distance={4} position={[0, 0.55, 0]} />}
        <SubmitConfetti trigger={object.submittedAt} accent={accent} />
        <EmbossedText
          position={[0, isSubmittedButton ? 0.4 : 0.68, 0.36]}
          fontSize={0.16}
          maxChars={16}
          maxLines={2}
          color="#fff7ed"
          sideColor="#3b1020"
        >
          {busy ? 'Sending...' : isSubmittedButton ? submittedLabel : object.label}
        </EmbossedText>
        {isSubmittedButton ? (
          <EmbossedText position={[0, 0.18, 0.42]} fontSize={0.09} maxChars={24} maxLines={2} color="#bbf7d0" sideColor="#052e16">
            {submittedNote}
          </EmbossedText>
        ) : object.description && (
          <EmbossedText position={[0, 0.34, 0.42]} fontSize={0.07} maxChars={24} maxLines={2} color="#fecdd3" sideColor="#451a1f">
            {object.description}
          </EmbossedText>
        )}
        {showKeyPlate && !isSubmittedButton && (
          <EmbossedText position={[0, 1.02, 0.38]} fontSize={0.12} maxChars={3} color="#ffffff" sideColor="#111827">
            F
          </EmbossedText>
        )}
      </group>
    )
  }

  return (
    <group
      ref={groupRef}
      userData={{ [CLICK_FIRST]: giftInReach }}
      onClick={(event) => {
        if (object.type === 'slider') {
          event.stopPropagation()
          return
        }
        handleInteractClick(event)
      }}
      onPointerDown={object.type === 'slider' ? handleSliderPointerDown : undefined}
      onPointerMove={handleSliderPointerMove}
      onPointerUp={endSliderDrag}
    >
      <mesh castShadow receiveShadow position={[0, 0, -0.03]}>
        <boxGeometry args={[width + 0.16, height + 0.16, depth * 0.52]} />
        <meshStandardMaterial
          color={visualStyle === 'terminal-panel' ? '#031013' : '#020617'}
          emissive={accent}
          emissiveIntensity={0.08}
          roughness={0.7}
          metalness={0.28}
        />
      </mesh>

      <mesh castShadow receiveShadow position={[0, 0, depth * 0.08]}>
        <boxGeometry args={[width, height, depth]} />
        <meshStandardMaterial
          color={material.color}
          emissive={material.emissive}
          emissiveIntensity={material.emissiveIntensity}
          roughness={0.42}
          metalness={object.type === 'button' ? 0.28 : 0.14}
        />
      </mesh>

      <mesh position={[0, 0, depth * 0.62]}>
        <boxGeometry args={[width * 0.9, height * (hasSelectorRows ? 0.84 : 0.68), 0.035]} />
        <meshStandardMaterial
          color={visualStyle === 'terminal-panel' ? '#05202a' : '#08111f'}
          emissive={accent}
          emissiveIntensity={visualStyle === 'terminal-panel' ? 0.16 : 0.1}
          roughness={0.54}
          metalness={0.2}
        />
      </mesh>

      {visualStyle === 'arcade-button' && (
        <mesh castShadow position={[0, 0.03, depth * 0.82]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[Math.min(width, height) * 0.28, Math.min(width, height) * 0.38, 0.22, 32]} />
          <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={1.15} roughness={0.35} metalness={0.25} />
        </mesh>
      )}

      {visualStyle === 'terminal-panel' && (
        <mesh position={[-width * 0.42, height * 0.39, depth * 0.82]}>
          <boxGeometry args={[0.11, 0.11, 0.04]} />
          <meshBasicMaterial color="#22c55e" />
        </mesh>
      )}

      <mesh position={[0, height / 2 + 0.035, depth * 0.25]}>
        <boxGeometry args={[width * 0.92, 0.035, 0.035]} />
        <meshBasicMaterial color={accent} />
      </mesh>

      <mesh position={[0, -height / 2 - 0.035, depth * 0.25]}>
        <boxGeometry args={[width * 0.92, 0.035, 0.035]} />
        <meshBasicMaterial color={accent} />
      </mesh>

      {object.type === 'slider' && (
        <group
          onPointerDown={handleSliderPointerDown}
          onPointerMove={handleSliderPointerMove}
          onPointerUp={endSliderDrag}
        >
          {/* A generous invisible grab zone: the whole strip around the bar answers, so the knob is easy to catch and a click on the bar jumps it there. */}
          <mesh position={[0, -height * 0.19, depth * 0.9]}>
            <boxGeometry args={[width * 0.86, height * 0.62, 0.2]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
          </mesh>
          {/* The groove: a dark, glossy inset capsule with a thin lit rim */}
          <mesh position={[0, -height * 0.21, depth * 0.7]} rotation={[0, 0, Math.PI / 2]}>
            <capsuleGeometry args={[0.058, width * 0.72, 6, 16]} />
            <meshStandardMaterial color="#020617" emissive={accent} emissiveIntensity={0.1} roughness={0.25} metalness={0.5} />
          </mesh>
          {/* The charge: a glowing capsule filling the groove up to the knob */}
          <mesh position={[-width * 0.36 + (width * 0.72 * sliderProgress) / 2, -height * 0.21, depth * 0.88]} rotation={[0, 0, Math.PI / 2]}>
            <capsuleGeometry args={[0.04, Math.max(0.001, width * 0.72 * sliderProgress), 6, 16]} />
            <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={1.6} roughness={0.3} metalness={0.2} />
          </mesh>
          {/* Eleven ticks under the groove; the ones the charge has passed light up */}
          {Array.from({ length: 11 }, (_, index) => {
            const at = index / 10
            const lit = at <= sliderProgress + 1e-6
            const major = index % 5 === 0
            return (
              <mesh key={index} position={[(at - 0.5) * width * 0.72, -height * 0.21 - (major ? 0.2 : 0.18), depth * 0.7]}>
                <boxGeometry args={[major ? 0.03 : 0.02, major ? 0.11 : 0.07, 0.02]} />
                <meshBasicMaterial color={lit ? accent : '#334155'} />
              </mesh>
            )
          })}
          {/* The knob: a lit disc in a bright ring, a soft halo that swells while it is held */}
          <group position={[(sliderProgress - 0.5) * width * 0.72, -height * 0.21, depth * 0.9]} scale={draggingSlider ? 1.18 : 1}>
            <mesh position={[0, 0, -0.04]}>
              <circleGeometry args={[0.3, 32]} />
              <meshBasicMaterial color={accent} transparent opacity={draggingSlider ? 0.34 : 0.16} depthWrite={false} />
            </mesh>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.15, 0.15, 0.09, 32]} />
              <meshStandardMaterial color="#f8fafc" emissive={accent} emissiveIntensity={0.55} roughness={0.22} metalness={0.35} />
            </mesh>
            <mesh position={[0, 0, 0.0]}>
              <torusGeometry args={[0.15, 0.022, 12, 40]} />
              <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={1.8} roughness={0.3} />
            </mesh>
            <mesh position={[0, 0, 0.05]}>
              <circleGeometry args={[0.055, 20]} />
              <meshBasicMaterial color={accent} />
            </mesh>
          </group>
        </group>
      )}

      {object.type === 'toggle' && (
        <>
          <mesh position={[0, -height * 0.2, depth * 0.78]}>
            <boxGeometry args={[width * 0.46, 0.16, 0.1]} />
            <meshBasicMaterial color="#020617" />
          </mesh>
          <mesh position={[object.value === true ? width * 0.14 : -width * 0.14, -height * 0.2, depth * 0.94]}>
            <boxGeometry args={[0.22, 0.26, 0.16]} />
            <meshStandardMaterial color={object.value === true ? '#86efac' : '#94a3b8'} emissive={accent} emissiveIntensity={0.5} />
          </mesh>
        </>
      )}

      {hasSelectorRows && (
        <group position={[0, -height * 0.03, depth * 0.78]}>
          {selectorOptions.rows.map(row => (
            <group key={row.key} position={[0, row.centerY, 0]}>
              <mesh position={[0, 0, 0]}>
                <boxGeometry args={[width * 0.82, Math.max(0.08, row.height - 0.02), 0.06]} />
                <meshBasicMaterial color={row.selected ? colorTimes(accent, 0.72) : '#07111f'} transparent opacity={row.selected ? 0.96 : 0.82} />
              </mesh>
              <mesh position={[-width * 0.36, 0, 0.06]}>
                <boxGeometry args={[0.28, Math.min(0.18, Math.max(0.1, row.height - 0.06)), 0.08]} />
                <meshBasicMaterial color={row.selected ? accent : '#0f172a'} />
              </mesh>
              <EmbossedText position={[-width * 0.36, -0.01, 0.13]} fontSize={0.064} maxChars={3} maxLines={1} color={row.selected ? '#ffffff' : '#cbd5e1'}>
                {row.letter}
              </EmbossedText>
              <EmbossedText
                position={[0.22, 0, 0.13]}
                fontSize={SELECTOR_OPTION_FONT_SIZE}
                maxChars={SPATIAL_WEB_OPTION_WRAP_CHARS}
                maxLines={row.lineCount}
                color={row.selected ? '#ffffff' : '#e2e8f0'}
                sideColor="#020617"
                truncate={false}
              >
                {row.label}
              </EmbossedText>
            </group>
          ))}
        </group>
      )}

      <EmbossedText
        position={[0, height / 2 + 0.25 + Math.max(0, labelLines.length - 1) * 0.08, depth * 0.84]}
        fontSize={object.type === 'button' ? 0.18 : isWidePanel ? 0.115 : 0.14}
        maxChars={labelMaxChars}
        maxLines={3}
        color={busy ? '#fecdd3' : accent}
      >
        {labelText}
      </EmbossedText>

      {object.type !== 'button' && (
        <EmbossedText
          position={[
            0,
            isWidePanel ? 0 : object.type === 'slider' || object.type === 'toggle' ? height * 0.05 : -height * 0.02,
            depth * 0.78,
          ]}
          fontSize={valueFontSize}
          maxChars={valueMaxChars}
          maxLines={valueLineLimit}
          color="#e2e8f0"
          truncate={object.type !== 'output'}
        >
          {valueText}
        </EmbossedText>
      )}

      {object.description && object.type === 'button' && (
        <EmbossedText position={[0, -height * 0.28, depth * 0.78]} fontSize={0.075} maxChars={28} maxLines={2} color="#fecdd3">
          {object.description}
        </EmbossedText>
      )}

      {showKeyPlate && (
        <>
          <mesh position={[0, height / 2 + 0.62 + labelLines.length * 0.12, depth * 0.9]}>
            <boxGeometry args={[0.54, 0.24, 0.05]} />
            <meshStandardMaterial color="#020617" emissive={accent} emissiveIntensity={0.35} roughness={0.45} metalness={0.2} />
          </mesh>
          <EmbossedText position={[0, height / 2 + 0.62 + labelLines.length * 0.12, depth * 1.08]} fontSize={0.12} maxChars={2} color="#ffffff">
            {/* The Studio's objects are pressed with the focus key (F; E is down while flying: the owner, 1 Dec). */}
            {object.id.startsWith('studio-') ? keyShort(controlCode('focus')) : 'E'}
          </EmbossedText>
        </>
      )}
    </group>
  )
}
