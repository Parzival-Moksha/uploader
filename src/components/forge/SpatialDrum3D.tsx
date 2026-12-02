'use client'
// ░▒▓ A Studio station's selector as a drum on a Studio plate (the owner, 1 Dec 12:42; lib/studio/drum.ts has the rules) ▓▒░
// "the one option that's selected, actually bigger, with a rectangle on top of it... the next option lifts up from
// below, with a perfect acceleration and deceleration... and grows to the size of the selected one... the further away
// they are, the smaller... a little transparent... 2x narrower, but maybe a bit taller... in 3D... smooth."
// Architect's Studio plate (StudioPlate.tsx) holds it: the chosen option large in the accent window; the ones after it
// below, the ones before above, smaller and fainter with distance, fading out at the face's edge, round the wheel. F or
// a click on the chosen one turns it on (the next eases up from below, a third of a second a step; presses during a
// turn add up); a click on a neighbour goes straight to it. The values and ids are the select's own, so Tyler reads
// them as before. A station whose skill is missing here is see-through (F then opens its sheet). Faces local +z.
// Per frame: only while the wheel turns (and the plate's light easing).

import { Text } from '@react-three/drei'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import type { SpatialWebObject } from '@/lib/spatial-web'
import { useOasisStore } from '@/store/oasisStore'
import { drumAt, drumClip, drumOffset, drumSlot, drumStill, drumTurnTo, DRUM_SPACING, insideStationRing, optionFontSize, stationTurnHeard, type DrumMotion } from '@/lib/studio/drum'
import { getPlayerAvatarPose } from '@/lib/player-avatar-runtime'
import { STATION_ACCENTS, STATION_TURN_SOUND, optionMood, stationById, stationExplain, stationMode, stationStatus } from '@/lib/studio/studio-ids'
import { useAudioManager } from '@/lib/audio-manager'
import { useStudioStationLocked, useStudioStationWhy } from '@/lib/studio/use-studio'
import { StudioPlate, plateLayout } from './StudioPlate'

const FONT = '/fonts/inter-latin-700.woff'
/** Troika text is double-sided by default; one-sided, nothing reads mirrored from behind (Architect). drei's types do not
 *  list `side`, but it reaches the text mesh. */
const ONE_SIDED = { side: THREE.FrontSide } as unknown as Record<string, never>
const PLATE_W = 0.9
const PLATE_H = 1.3
const WINDOW_H = 0.3
/** Architect, 1 Dec 14:39: the plate 1.4 times larger (1.26 x 1.82 m) with its centre at y 1.5, so a station's
 *  state reads from the arrival; its floor ring shows the state too. Sizes in world metres (the select's scale is
 *  divided out). */
const PLATE_SCALE = 1.4
const PLATE_CENTRE_Y = 1.5
/** The station's floor ring, from the selector: centre (+2.0, -0.9) on its x / z, at world y 0.102, 2.08 to 2.16 m. */
const RING = { x: 2.0, z: -0.9, y: 0.102, inner: 2.08, outer: 2.16 }
const ROW_HALF = 0.11
const CREAM = '#ffe8c2'
const BRASS_TEXT = '#e8c88a'
const PLAQUE_W = 0.8 // world 1.12 m at the plate's 1.4
const PLAQUE_H = 0.214 // world 0.3 m
const WALNUT_INK = '#2a1a0e'
/** The turn's spell (Anorak 15:17: the placement burst read as glitch): small soft glows rising round the plate and the
 *  floor ring in the station's colour, gone in under half a second. */
const SPARK_S = 0.45
const PLATE_SPARKS = 22
const RING_SPARKS = 30
let glowTexture: THREE.Texture | null = null
function softGlow(): THREE.Texture | null {
  if (glowTexture || typeof document === 'undefined') return glowTexture
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const g = canvas.getContext('2d')
  if (!g) return null
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(0.35, 'rgba(255,255,255,0.55)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 64, 64)
  glowTexture = new THREE.CanvasTexture(canvas)
  return glowTexture
}
const DETAIL = '#d9c7a6'

/** What an option says: its detail big ('PUNCH') with 'on' under it; else its word ('AUTO', 'OFF'). */
function optionWords(option: { value: string; label?: string }): { main: string; detail: string } {
  const label = option.label || option.value
  const detail = label.includes('·') ? label.split('·').slice(1).join('·').trim() : ''
  if (detail) return { main: detail.toUpperCase(), detail: 'on' }
  return { main: label.toUpperCase(), detail: '' }
}

type TextMesh = { fillOpacity: number } | null

/** A rounded rectangle's outline (outer corners r, a line `line` thick), centred on the origin. */
function roundedOutline(w: number, h: number, r: number, line: number): THREE.Shape {
  const rect = (path: THREE.Shape | THREE.Path, hw: number, hh: number, rr: number) => {
    path.moveTo(-hw + rr, -hh)
    path.lineTo(hw - rr, -hh); path.quadraticCurveTo(hw, -hh, hw, -hh + rr)
    path.lineTo(hw, hh - rr); path.quadraticCurveTo(hw, hh, hw - rr, hh)
    path.lineTo(-hw + rr, hh); path.quadraticCurveTo(-hw, hh, -hw, hh - rr)
    path.lineTo(-hw, -hh + rr); path.quadraticCurveTo(-hw, -hh, -hw + rr, -hh)
  }
  const shape = new THREE.Shape()
  rect(shape, w / 2, h / 2, r)
  const hole = new THREE.Path()
  rect(hole, w / 2 - line, h / 2 - line, Math.max(0.001, r - line))
  shape.holes.push(hole)
  return shape
}

export function SpatialDrum3D({ object, accent, canClickInteract, runInteraction, interactionHint, keyLabel }: {
  object: SpatialWebObject
  accent: string
  canClickInteract: boolean
  runInteraction: () => void
  interactionHint: boolean
  keyLabel: string
}) {
  const options = useMemo(() => object.options || [], [object.options])
  const n = options.length
  const index = Math.max(0, options.findIndex(option => option.value === object.value))
  const station0 = stationById(object.id)
  // What Tyler's job does with it (Anorak, 1 Dec 15:03): SOON and ALWAYS ON plates have no wheel; SOON wins over NEEDS A KEY.
  const status = station0 ? stationStatus(station0.key) : 'works'
  const needsLocked = useStudioStationLocked(object.id)
  const locked = needsLocked && status === 'works'
  // The one line F shows at a SOON or ALWAYS ON plate, for a few seconds (the store sends it: oasis:studio-station-line).
  const [line, setLine] = useState('')
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    const onLine = (event: Event) => {
      const detail = (event as CustomEvent<{ id?: string; line?: string }>).detail
      if (detail?.id !== object.id || !detail.line) return
      setLine(detail.line)
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => setLine(''), 6000)
    }
    window.addEventListener('oasis:studio-station-line', onLine)
    return () => { window.removeEventListener('oasis:studio-station-line', onLine); if (timer) clearTimeout(timer) }
  }, [object.id])
  const why = useStudioStationWhy(object.id)
  const station = stationById(object.id)
  const tint = (station && STATION_ACCENTS[station.key]) || accent
  const tintColor = useMemo(() => new THREE.Color(tint), [tint])
  const faceHalf = plateLayout(PLATE_H, PLATE_W, object.label || '').faceHalf
  // Architect's brass plaque under the header with the station's one-line explainer (Tyler's list); the rows move down.
  const explain = station0 ? stationExplain(station0.key) : ''
  const plaqueH = explain ? PLAQUE_H : 0
  const rowsHalf = faceHalf - (plaqueH ? (plaqueH + 0.02) / 2 : 0)
  const rowsY = plaqueH ? -(plaqueH + 0.02) / 2 : 0
  const yaw = Array.isArray(object.rotation) ? object.rotation[1] || 0 : 0
  const keyHint = useRef<THREE.Group>(null)
  const sparks = useRef<THREE.Points>(null)
  const sparkMat = useRef<THREE.PointsMaterial>(null)
  const sparkBase = useMemo(() => {
    // Where each glow starts (world metres from the selector): a ring round the plate's foot, and one on the floor ring.
    const base: number[] = []
    for (let i = 0; i < PLATE_SPARKS; i++) { const a = (i / PLATE_SPARKS) * Math.PI * 2; base.push(Math.cos(a) * 0.95, PLATE_CENTRE_Y - (PLATE_H * PLATE_SCALE) / 2, Math.sin(a) * 0.25) }
    for (let i = 0; i < RING_SPARKS; i++) { const a = (i / RING_SPARKS) * Math.PI * 2; base.push(RING.x + Math.cos(a) * 2.12, RING.y, RING.z + Math.sin(a) * 2.12) }
    return base
  }, [])
  const sparkPositions = useMemo(() => new Float32Array(sparkBase.length), [sparkBase])
  const windowShape = useMemo(() => roundedOutline(PLATE_W - 0.2, WINDOW_H, 0.02, 0.008), [])
  const motion = useRef<DrumMotion>(drumStill(index))
  const turning = useRef(true)
  const rows = useRef<Array<THREE.Group | null>>([])
  const texts = useRef<TextMesh[][]>([])
  const windowMats = useRef<THREE.MeshStandardMaterial[]>([])
  const clock = useRef(0)
  const glow = useRef(0.8)
  const ringMat = useRef<THREE.MeshStandardMaterial>(null)
  const ringFlash = useRef<number | null>(null)
  const firstPress = useRef(object.lastInteractionAt)
  const mode = stationMode(object.value)
  const scale = typeof object.scale === 'number' ? object.scale : Array.isArray(object.scale) ? object.scale[0] : 1
  const unscale = scale > 0 ? 1 / scale : 1
  // Two fixed lines filling the window (Architect: one line would need under 0.08 m in it), 'press F' below the window.
  const needsWord = /key/i.test(why) ? 'NEEDS\nA KEY' : 'NEEDS\nSETUP'
  useEffect(() => {
    if (object.lastInteractionAt === firstPress.current) return
    firstPress.current = object.lastInteractionAt
    ringFlash.current = -1
    // The one turn sound, whoever turned it (his F or click, Tyler's set_studio_station): the ring flashes, the glows
    // rise and this plays together, so an agent's turn looks and sounds like his own (Anorak, 1 Dec 15:25).
    if (stationTurnHeard(getPlayerAvatarPose()?.position, object.position)) {
      try { useAudioManager.getState().playUrl(STATION_TURN_SOUND) } catch { /* no sound */ }
    }
  }, [object.lastInteractionAt, object.position])

  // The value moved (F, a click, another viewer, an agent): the wheel turns the nearest way to it.
  useEffect(() => {
    motion.current = drumTurnTo(motion.current, clock.current, index, n)
    turning.current = true
  }, [index, n])
  useEffect(() => { turning.current = true }, [locked, options])

  useFrame(({ clock: c }, delta) => {
    clock.current = c.elapsedTime
    // The window round the chosen one: 0.8, or 1.4 in reach (Architect: never past 1.4).
    glow.current += ((interactionHint ? 1.4 : 0.8) - glow.current) * Math.min(1, delta / 0.15)
    const windowGlow = status === 'soon' ? 0.6 : status === 'always' ? 1 : glow.current * (locked ? 0.5 : 1)
    for (const m of windowMats.current) if (m) m.emissiveIntensity = windowGlow
    // The floor ring: on 1.2, off 0.12, auto a slow pulse 0.35 <-> 0.9 over 2.4 s; a press flashes 1.5 for 0.15 s.
    if (ringMat.current) {
      if (ringFlash.current === -1) ringFlash.current = c.elapsedTime
      const flashing = ringFlash.current !== null && c.elapsedTime - ringFlash.current < 0.15
      const pulse = 0.625 + 0.275 * Math.sin((c.elapsedTime * 2 * Math.PI) / 2.4)
      ringMat.current.emissiveIntensity = status === 'soon' ? 0.3 : status === 'always' ? 1.2 : flashing ? 1.5 : mode === 'on' ? 1.2 : mode === 'off' ? 0.12 : pulse
    }
    // The spell: small soft glows rising, gone in SPARK_S (it starts with the ring's flash, on a press).
    if (sparks.current && sparkMat.current) {
      const since = ringFlash.current === null ? Infinity : c.elapsedTime - ringFlash.current
      const t = since / SPARK_S
      sparks.current.visible = t < 1
      if (t < 1) {
        const rise = 1 - (1 - t) * (1 - t)
        for (let i = 0; i < sparkBase.length; i += 3) {
          const onPlate = i < PLATE_SPARKS * 3
          sparkPositions[i] = sparkBase[i]
          sparkPositions[i + 1] = sparkBase[i + 1] + (onPlate ? 1.7 : 0.55) * rise - object.position[1]
          sparkPositions[i + 2] = sparkBase[i + 2]
        }
        const attr = sparks.current.geometry.getAttribute('position') as THREE.BufferAttribute | undefined
        if (attr) attr.needsUpdate = true
        sparkMat.current.opacity = 1 - t
      }
    }
    // The key above the plate: shown while he stands inside the station's floor ring (there F is the station's).
    if (keyHint.current) {
      const pose = getPlayerAvatarPose()
      keyHint.current.visible = Boolean(pose && insideStationRing(pose.position, object.position, yaw))
    }
    if (!turning.current) return
    const shown = drumAt(motion.current, c.elapsedTime)
    for (let i = 0; i < n; i++) {
      const row = rows.current[i]
      if (!row) continue
      const slot = drumSlot(drumOffset(i, shown, n), n)
      const clip = drumClip(slot.y, ROW_HALF * slot.scale, rowsHalf)
      row.visible = slot.visible && clip > 0
      row.position.y = slot.y
      row.scale.setScalar(slot.scale)
      const fade = slot.opacity * clip * (locked ? 0.45 : 1)
      const [main, detail] = texts.current[i] || []
      if (main) main.fillOpacity = fade
      if (detail) detail.fillOpacity = fade * 0.85
    }
    if (c.elapsedTime >= motion.current.start + motion.current.duration) turning.current = false
  })

  const pressChosen = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation()
    if (canClickInteract) runInteraction()
  }
  const pressOption = (event: ThreeEvent<MouseEvent>, value: string) => {
    event.stopPropagation()
    if (!canClickInteract) return
    if (value === object.value) { runInteraction(); return }
    void useOasisStore.getState().interactSpatialWebObject(object.id, 'change', value)
  }

  const windowW = PLATE_W - 0.2
  return (
    <group scale={[unscale, unscale, unscale]}>
      {/* the station's floor ring, its state in light (Architect's rule: drawn over his ring's visible edge) */}
      <mesh position={[RING.x, RING.y - object.position[1], RING.z]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[RING.inner, RING.outer, 96]} />
        <meshStandardMaterial ref={ringMat} color={tintColor} emissive={tintColor} emissiveIntensity={0.6} toneMapped={false} />
      </mesh>
      {/* the turn's spell: small soft glows in the station's colour */}
      <points ref={sparks} visible={false} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[sparkPositions, 3]} />
        </bufferGeometry>
        <pointsMaterial ref={sparkMat} color={tintColor} size={0.09} sizeAttenuation map={softGlow() || undefined} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </points>
      <group position={[0, PLATE_CENTRE_Y - object.position[1], 0]} scale={[PLATE_SCALE, PLATE_SCALE, PLATE_SCALE]}>
      {/* the key that acts on this station, floating above the plate while he stands in its ring (the owner, 15:13) */}
      <group ref={keyHint} visible={false} position={[0, PLATE_H / 2 + 0.16, 0.05]}>
        <mesh>
          <circleGeometry args={[0.075, 32]} />
          <meshStandardMaterial color="#0b1a1d" emissive={tintColor} emissiveIntensity={0.5} side={THREE.FrontSide} />
        </mesh>
        <Text font={FONT} {...ONE_SIDED} position={[0, 0, 0.003]} fontSize={0.09} color={CREAM} anchorX="center" anchorY="middle">{keyLabel}</Text>
      </group>
    <StudioPlate width={PLATE_W} height={PLATE_H} accent={tint} title={object.label || ''} hot={interactionHint} pressedAt={object.lastInteractionAt ?? null} standHeight={PLATE_CENTRE_Y / PLATE_SCALE} dim={locked} light={status === 'soon' ? [0.6, 1] : [1, 1.4]}>
      {/* Architect's brass plaque under the header: the station's one-line explainer, engraved in dark walnut */}
      {explain && (
        <group position={[0, faceHalf - plaqueH / 2, 0.002]}>
          <mesh position={[0, 0, 0.005]}>
            <boxGeometry args={[PLAQUE_W, plaqueH, 0.01]} />
            <meshStandardMaterial color="#c9a463" metalness={0.55} roughness={0.35} />
          </mesh>
          <Text font={FONT} {...ONE_SIDED} position={[0, 0, 0.012]} fontSize={0.044} lineHeight={1.15} maxWidth={PLAQUE_W - 0.06} textAlign="center" color={WALNUT_INK} anchorX="center" anchorY="middle">
            {explain}
          </Text>
        </group>
      )}
      <group position={[0, rowsY, 0]}>
      {/* a click anywhere on the face turns it on */}
      <mesh position={[0, 0, -0.001]} onClick={pressChosen}>
        <planeGeometry args={[PLATE_W - 0.1, rowsHalf * 2]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      {/* the window round the chosen one: a line with rounded corners, like the plate's own (Architect) */}
      <mesh position={[0, 0, 0.001]}>
        <shapeGeometry args={[windowShape]} />
        <meshStandardMaterial ref={el => { if (el) windowMats.current[0] = el }} color={tintColor} emissive={tintColor} emissiveIntensity={0.8} toneMapped={false} side={THREE.FrontSide} transparent={locked} opacity={locked ? 0.5 : 1} />
      </mesh>
      {/* a solid station still offers its skill's sheet (the XP): a small 'i' at the corner (Anorak, 1 Dec 13:41) */}
      {status === 'works' && !locked && station?.skill && (
        <group position={[windowW / 2 - 0.02, rowsHalf - 0.045, 0.003]} onClick={(event: ThreeEvent<MouseEvent>) => { event.stopPropagation(); if (canClickInteract) window.dispatchEvent(new CustomEvent('oasis:open-skill-sheet', { detail: { skillId: station.skill } })) }}>
          <mesh>
            <circleGeometry args={[0.05, 24]} />
            <meshStandardMaterial color="#0b1a1d" emissive={tintColor} emissiveIntensity={0.25} side={THREE.FrontSide} />
          </mesh>
          <Text font={FONT} {...ONE_SIDED} position={[0, 0, 0.002]} fontSize={0.045} color={CREAM} anchorX="center" anchorY="middle">i</Text>
        </group>
      )}
      {/* SOON (Tyler's job cannot do it yet): one word in the station's colour, a sign that says 'coming' (Architect) */}
      {status === 'soon' && (
        <group>
          <Text font={FONT} {...ONE_SIDED} position={[0, 0, 0.003]} fontSize={0.2} letterSpacing={0.1} color={tint} anchorX="center" anchorY="middle">
            SOON
          </Text>
          <Text font={FONT} {...ONE_SIDED} position={[0, -WINDOW_H / 2 - 0.07, 0.003]} fontSize={line ? 0.042 : 0.06} lineHeight={1.15} maxWidth={windowW} textAlign="center" color={DETAIL} anchorX="center" anchorY="top">
            {line || `press ${keyLabel}`}
          </Text>
        </group>
      )}
      {/* ALWAYS ON (transcription): it runs on every clip, nothing to set */}
      {status === 'always' && (
        <group>
          <Text font={FONT} {...ONE_SIDED} position={[0, 0.085, 0.003]} fontSize={0.07} letterSpacing={0.12} color={BRASS_TEXT} anchorX="center" anchorY="middle">
            ALWAYS
          </Text>
          <Text font={FONT} {...ONE_SIDED} position={[0, -0.03, 0.003]} fontSize={0.2} letterSpacing={0.04} color={CREAM} anchorX="center" anchorY="middle">
            ON
          </Text>
          <Text font={FONT} {...ONE_SIDED} position={[0, -WINDOW_H / 2 - 0.07, 0.003]} fontSize={line ? 0.042 : 0.05} lineHeight={1.15} maxWidth={windowW} textAlign="center" color={DETAIL} anchorX="center" anchorY="top">
            {line || 'runs on every clip'}
          </Text>
        </group>
      )}
      {/* a locked station keeps a solid plate (Architect): one large line and 'press F'; F opens how to get it */}
      {locked && (
        <group>
          <Text font={FONT} {...ONE_SIDED} position={[0, 0, 0.003]} fontSize={0.11} lineHeight={1.05} letterSpacing={0.03} textAlign="center" color={CREAM} anchorX="center" anchorY="middle">
            {needsWord}
          </Text>
          <Text font={FONT} {...ONE_SIDED} position={[0, -WINDOW_H / 2 - 0.07, 0.003]} fontSize={0.05} letterSpacing={0.08} color={DETAIL} anchorX="center" anchorY="middle">
            {`press ${keyLabel}`}
          </Text>
        </group>
      )}
      {/* the options on the wheel */}
      {status === 'works' && !locked && options.map((option, i) => {
        const words = optionWords(option)
        texts.current[i] = texts.current[i] || []
        return (
          <group key={option.value} ref={el => { rows.current[i] = el }} onClick={(event: ThreeEvent<MouseEvent>) => pressOption(event, option.value)}>
            <Text ref={el => { texts.current[i][0] = el as unknown as TextMesh }} font={FONT} {...ONE_SIDED} position={[0, words.detail ? 0.02 : 0, 0.002]} fontSize={optionFontSize(words.main, windowW)} letterSpacing={0.04} color={CREAM} anchorX="center" anchorY="middle">
              {words.main}
            </Text>
            {words.detail && (() => {
              // A music bed says its mood under its name (Tyler's library), small enough to fit the window.
              const mood = station0 ? optionMood(station0.key, option.value) : ''
              return (
                <Text ref={el => { texts.current[i][1] = el as unknown as TextMesh }} font={FONT} {...ONE_SIDED} position={[0, -0.09, 0.002]} fontSize={mood ? Math.min(0.045, optionFontSize(mood, windowW, 0.045)) : 0.06} maxWidth={windowW - 0.06} textAlign="center" color={DETAIL} anchorX="center" anchorY="middle">
                  {mood || words.detail}
                </Text>
              )
            })()}
            {/* a hit area per option: a click on a neighbour goes straight to it */}
            <mesh position={[0, 0, 0.0015]}>
              <planeGeometry args={[windowW, DRUM_SPACING * 0.9]} />
              <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            </mesh>
          </group>
        )
      })}
      {/* the key that turns it, on the face's foot */}
      {interactionHint && status === 'works' && !locked && (
        <Text font={FONT} {...ONE_SIDED} position={[0, -rowsHalf - 0.02, 0.003]} fontSize={0.05} letterSpacing={0.1} color={DETAIL} anchorX="center" anchorY="middle">
          {`${keyLabel} · TURN`}
        </Text>
      )}
      </group>
    </StudioPlate>
      </group>
    </group>
  )
}
