'use client'
// Physical-prop form controls driven by the standard SpatialWebObject / Google Form store.
// Every prop loads a real shipped PBR GLB under /models/ (validated through sanitizeFormModelUrl)
// and animates live in response to player choices, walk-throughs, slider overload, typed declarations,
// and Send (Lord Piggington officer slam + dry dust puff + lifting striped boom barrier).

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Text, useGLTF } from '@react-three/drei'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'

import { useOasisStore } from '@/store/oasisStore'
import { useAudioManager } from '@/lib/audio-manager'
import { getPlayerAvatarPose } from '@/lib/player-avatar-runtime'
import { isProbablyMobileDevice } from '@/lib/mobile-controls'
import { sanitizeFormModelUrl, type SpatialWebObject, type SpatialWebValue } from '@/lib/spatial-web'
import { BorderOfficer3D } from '@/components/forms/BorderOfficer3D'
import { TextLoadGuard } from './TextLoadGuard'

export const PHYSICAL_FORM_STYLES = new Set([
  'answer-prop',
  'walk-gate',
  'dial-slider',
  'form-paper',
  'form-stamp',
  'form-state',
  // Legacy aliases kept for backward compatibility
  'visa-suitcase',
  'visa-scanner',
  'visa-scale',
  'visa-paper',
  'visa-stamp',
  'visa-state',
])

export function isVisaCrossingObject(object: SpatialWebObject): boolean {
  return Boolean(object.visualStyle && PHYSICAL_FORM_STYLES.has(object.visualStyle))
}

interface VisaPropProps {
  object: SpatialWebObject
  accent: string
  canClickInteract: boolean
  runInteraction: () => void
  interactionHint: boolean
}

function answerText(value: SpatialWebValue | undefined): string {
  if (Array.isArray(value)) return value.join(', ')
  if (value === null || value === undefined) return ''
  return String(value)
}

function playSound(name: 'buttonClick' | 'buttonHover' | 'select' | 'modeSwitch' | 'winner') {
  try {
    useAudioManager.getState().play(name)
  } catch { /* audio optional */ }
}

function GlbProp({ url, scale = 1 }: { url: string; scale?: number }) {
  const { scene } = useGLTF(url)
  const cloned = useMemo(() => scene.clone(true), [scene])
  return <primitive object={cloned} scale={scale} />
}

// ---------------------------------------------------------------------------
// 1. ANSWER PROP (SUITCASE) — "Purpose of your visit?"
//    Pick one: a bold red CLEARED stamp slaps on it and it glides forward down the belt.
// ---------------------------------------------------------------------------
function AnswerProp3D({ object, canClickInteract, runInteraction, interactionHint }: VisaPropProps) {
  const targetId = object.action?.targetObjectId
  const target = useOasisStore(s => (targetId ? s.spatialWebObjects.find(e => e.id === targetId) : undefined))
  const mine = object.action?.value
  const chosen = mine !== undefined && mine !== null && answerText(target?.value) === answerText(mine)
  const [hover, setHover] = useState(false)
  const bodyRef = useRef<THREE.Group>(null)
  const stampRef = useRef<THREE.Group>(null)
  const rollProgress = useRef(chosen ? 1 : 0)
  const stampBounce = useRef(chosen ? 1 : 0)

  useFrame((_, delta) => {
    const dt = Math.min(0.05, delta)
    rollProgress.current = THREE.MathUtils.lerp(rollProgress.current, chosen ? 1 : 0, dt * 4.2)
    stampBounce.current = THREE.MathUtils.lerp(stampBounce.current, chosen ? 1 : 0, dt * 10.0)
    if (bodyRef.current) {
      bodyRef.current.position.z = -rollProgress.current * 0.42
      bodyRef.current.position.y = (hover && !chosen ? 0.035 : 0) + Math.sin(rollProgress.current * Math.PI) * 0.025
      const s = chosen ? 1.07 : hover ? 1.04 : 1.0
      bodyRef.current.scale.setScalar(THREE.MathUtils.lerp(bodyRef.current.scale.x, s, dt * 8))
    }
    if (stampRef.current) {
      const b = stampBounce.current
      stampRef.current.visible = b > 0.05
      const overscale = b < 0.7 ? 1.5 - b * 0.7 : 1.0
      stampRef.current.scale.setScalar(Math.max(0.01, overscale))
    }
  })

  const modelUrl = sanitizeFormModelUrl(object.modelUrl) || '/models/visa/visa-suitcase-business.glb'
  return (
    <group
      onClick={(e) => {
        if (!canClickInteract) return
        e.stopPropagation()
        playSound('select')
        runInteraction()
      }}
      onPointerOver={() => {
        if (!canClickInteract) return
        setHover(true)
        playSound('buttonHover')
      }}
      onPointerOut={() => setHover(false)}
    >
      <mesh position={[0, 0.34, 0]} visible={false}>
        <boxGeometry args={[1.05, 0.85, 0.9]} />
        <meshBasicMaterial />
      </mesh>

      <group ref={bodyRef}>
        <Suspense fallback={null}>
          <GlbProp url={modelUrl} />
        </Suspense>

        <group ref={stampRef} position={[0, 0.30, 0.27]} rotation={[0, 0, -0.18]} visible={chosen}>
          <mesh>
            <boxGeometry args={[0.56, 0.19, 0.015]} />
            <meshBasicMaterial color="#991b1b" toneMapped={false} />
          </mesh>
          <mesh position={[0, 0, 0.01]}>
            <boxGeometry args={[0.52, 0.15, 0.01]} />
            <meshBasicMaterial color="#fef2f2" toneMapped={false} />
          </mesh>
          <TextLoadGuard>
            <Text position={[0, 0, 0.022]} fontSize={0.09} letterSpacing={0.1} anchorX="center" anchorY="middle">
              CLEARED
              <meshBasicMaterial color="#b91c1c" toneMapped={false} />
            </Text>
          </TextLoadGuard>
        </group>

        <group position={[0, 0.78, 0]}>
          <mesh position={[0, 0, -0.01]}>
            <boxGeometry args={[Math.max(0.86, object.label.length * 0.088 + 0.32), 0.26, 0.022]} />
            <meshStandardMaterial
              color={chosen ? '#14532d' : hover || interactionHint ? '#2b241c' : '#18181f'}
              roughness={0.55}
              emissive={chosen ? '#22c55e' : hover ? '#f59e0b' : '#000000'}
              emissiveIntensity={chosen ? 0.35 : hover ? 0.2 : 0}
            />
          </mesh>
          <mesh position={[0, -0.12, 0.008]}>
            <boxGeometry args={[Math.max(0.86, object.label.length * 0.088 + 0.32), 0.025, 0.012]} />
            <meshBasicMaterial color={chosen ? '#4ade80' : '#d9a441'} toneMapped={false} />
          </mesh>
          <TextLoadGuard>
            <Text
              position={[0, 0.01, 0.014]}
              fontSize={0.125}
              anchorX="center"
              anchorY="middle"
              outlineWidth={0.008}
              outlineColor="#05050a"
            >
              {chosen ? `✓ ${object.label}` : object.label}
              <meshBasicMaterial color={chosen ? '#ecfdf5' : '#f8f4e8'} toneMapped={false} />
            </Text>
          </TextLoadGuard>
        </group>
      </group>
    </group>
  )
}

// ---------------------------------------------------------------------------
// 2. WALK GATE (BODY SCANNER) — "Are you human?" (Yes / No / Mostly)
//    Walk through the archway once to answer, or walk through another to change your mind (plus tap/click/VR).
// ---------------------------------------------------------------------------
function WalkGate3D({ object, canClickInteract, runInteraction, interactionHint }: VisaPropProps) {
  const targetId = object.action?.targetObjectId
  const target = useOasisStore(s => (targetId ? s.spatialWebObjects.find(e => e.id === targetId) : undefined))
  const mine = object.action?.value
  const chosen = mine !== undefined && mine !== null && answerText(target?.value) === answerText(mine)
  const [hover, setHover] = useState(false)
  const wasInsideRef = useRef(false)
  const scanBeamRef = useRef<THREE.Mesh>(null)
  const scanFlashRef = useRef(0)

  const laneColor = useMemo(() => {
    const lbl = object.label.toLowerCase()
    if (lbl === 'yes') return '#22c55e'
    if (lbl === 'no') return '#ef4444'
    return '#f59e0b'
  }, [object.label])

  useFrame(({ clock }, delta) => {
    const dt = Math.min(0.05, delta)
    const pose = getPlayerAvatarPose()
    if (pose) {
      const [px, , pz] = pose.position
      const [ox, , oz] = object.position
      const inside = Math.abs(px - ox) < 0.78 && Math.abs(pz - oz) < 0.56
      if (inside && !wasInsideRef.current) {
        wasInsideRef.current = true
        scanFlashRef.current = 1.0
        if (!chosen) {
          playSound('modeSwitch')
          runInteraction()
        }
      } else if (!inside && (Math.abs(px - ox) > 1.05 || Math.abs(pz - oz) > 0.85)) {
        wasInsideRef.current = false
      }
    }

    if (scanFlashRef.current > 0) {
      scanFlashRef.current = Math.max(0, scanFlashRef.current - dt * 1.1)
    }

    if (scanBeamRef.current) {
      const active = chosen || scanFlashRef.current > 0.05
      scanBeamRef.current.visible = active
      if (active) {
        const t = clock.elapsedTime * 1.8
        scanBeamRef.current.position.y = 1.35 + Math.sin(t) * 1.05
      }
    }
  })

  const modelUrl = sanitizeFormModelUrl(object.modelUrl) || '/models/visa/visa-body-scanner.glb'
  return (
    <group
      onClick={(e) => {
        if (!canClickInteract) return
        e.stopPropagation()
        scanFlashRef.current = 1.0
        playSound('modeSwitch')
        runInteraction()
      }}
      onPointerOver={() => {
        if (!canClickInteract) return
        setHover(true)
        playSound('buttonHover')
      }}
      onPointerOut={() => setHover(false)}
    >
      <Suspense fallback={null}>
        <GlbProp url={modelUrl} />
      </Suspense>

      {([-0.79, 0.79] as const).map(sx => (
        <mesh key={sx} position={[sx, 1.35, 0.44]}>
          <boxGeometry args={[0.045, 2.25, 0.03]} />
          <meshBasicMaterial color={chosen ? laneColor : hover || interactionHint ? '#f59e0b' : '#334155'} toneMapped={false} />
        </mesh>
      ))}

      <mesh ref={scanBeamRef} position={[0, 1.35, 0]} visible={chosen}>
        <boxGeometry args={[1.54, 0.045, 0.62]} />
        <meshBasicMaterial color={laneColor} transparent opacity={0.55} toneMapped={false} depthWrite={false} />
      </mesh>

      <mesh position={[0, 2.87, 0.51]}>
        <boxGeometry args={[1.86, 0.34, 0.02]} />
        <meshBasicMaterial color={chosen ? '#0f172a' : '#111318'} />
      </mesh>
      <mesh position={[0, 2.71, 0.52]}>
        <boxGeometry args={[1.86, 0.035, 0.02]} />
        <meshBasicMaterial color={chosen ? laneColor : '#64748b'} toneMapped={false} />
      </mesh>
      <TextLoadGuard>
        <Text
          position={[0, 2.89, 0.53]}
          fontSize={0.21}
          letterSpacing={0.08}
          anchorX="center"
          anchorY="middle"
          outlineWidth={0.008}
          outlineColor="#05050a"
        >
          {chosen ? `✓ ${object.label.toUpperCase()}` : object.label.toUpperCase()}
          <meshBasicMaterial color={chosen ? laneColor : '#f8fafc'} toneMapped={false} />
        </Text>
      </TextLoadGuard>
    </group>
  )
}

// ---------------------------------------------------------------------------
// 3. DIAL SLIDER (LUGGAGE SCALE) — "How many browser tabs do you have open?" (0..500)
//    Past 150 tabs the scale overloads: needle shudders, pan tilts crooked, brass spring pops out!
// ---------------------------------------------------------------------------
const OVERLOAD_THRESHOLD = 150

function DialSlider3D({ object, canClickInteract, interactionHint }: VisaPropProps) {
  const setValue = useOasisStore(s => s.setSpatialWebObjectValue)
  const [dragging, setDragging] = useState(false)
  const [hover, setHover] = useState(false)
  const groupRef = useRef<THREE.Group>(null)
  const needleRef = useRef<THREE.Group>(null)
  const panRef = useRef<THREE.Group>(null)
  const springRef = useRef<THREE.Group>(null)
  const beaconMatRef = useRef<THREE.MeshBasicMaterial>(null)

  const min = object.min ?? 0
  const max = object.max ?? 500
  const step = object.step ?? 25
  const current = typeof object.value === 'number' ? object.value : 25
  const progress = max > min ? Math.min(1, Math.max(0, (current - min) / (max - min))) : 0
  const overloaded = current > OVERLOAD_THRESHOLD
  const overloadRatio = overloaded ? Math.min(1, (current - OVERLOAD_THRESHOLD) / (max - OVERLOAD_THRESHOLD)) : 0
  const isTouch = isProbablyMobileDevice()

  useEffect(() => {
    if (!dragging || typeof window === 'undefined') return
    const stop = () => setDragging(false)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    window.addEventListener('lostpointercapture', stop, true)
    window.addEventListener('blur', stop)
    return () => {
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      window.removeEventListener('lostpointercapture', stop, true)
      window.removeEventListener('blur', stop)
    }
  }, [dragging])

  const updateFromEvent = (event: ThreeEvent<PointerEvent>) => {
    if (!groupRef.current) return
    const local = groupRef.current.worldToLocal(event.point.clone())
    const raw = Math.min(1, Math.max(0, (local.x + 0.65) / 1.3))
    const rawVal = min + raw * (max - min)
    const snapped = step > 0 ? Math.round(rawVal / step) * step : rawVal
    setValue(object.id, Math.min(max, Math.max(min, Math.round(snapped))))
  }

  useFrame(({ clock }, delta) => {
    const dt = Math.min(0.05, delta)
    const t = clock.elapsedTime
    const baseAngle = ((135 - progress * 270) * Math.PI) / 180
    const jitter = overloaded ? Math.sin(t * 42) * (0.04 + overloadRatio * 0.11) : 0
    if (needleRef.current) {
      needleRef.current.rotation.z = THREE.MathUtils.lerp(needleRef.current.rotation.z, baseAngle + jitter, dt * 14)
    }
    if (panRef.current) {
      const targetTilt = overloaded ? -0.17 - overloadRatio * 0.08 + Math.sin(t * 28) * 0.015 : 0
      const targetY = 0.21 - progress * 0.05
      panRef.current.rotation.z = THREE.MathUtils.lerp(panRef.current.rotation.z, targetTilt, dt * 10)
      panRef.current.position.y = THREE.MathUtils.lerp(panRef.current.position.y, targetY, dt * 10)
    }
    if (springRef.current) {
      springRef.current.visible = overloaded
      if (overloaded) {
        springRef.current.rotation.z = -0.55 + Math.sin(t * 16) * 0.22
      }
    }
    if (beaconMatRef.current) {
      const pulse = overloaded ? (Math.sin(t * 12) > 0 ? '#ff2a2a' : '#7f1d1d') : '#3f1d1d'
      beaconMatRef.current.color.set(pulse)
    }
  })

  const tabStacks = Math.max(1, Math.min(7, Math.ceil(progress * 7)))
  const modelUrl = sanitizeFormModelUrl(object.modelUrl) || '/models/visa/visa-luggage-scale.glb'

  return (
    <group
      ref={groupRef}
      onPointerDown={(e) => {
        if (!canClickInteract) return
        e.stopPropagation()
        try { (e.target as unknown as { setPointerCapture?: (id: number) => void }).setPointerCapture?.(e.pointerId) } catch {}
        setDragging(true)
        updateFromEvent(e)
        playSound('modeSwitch')
      }}
      onPointerMove={(e) => {
        if (!dragging) return
        e.stopPropagation()
        updateFromEvent(e)
      }}
      onPointerUp={(e) => {
        if (!dragging) return
        e.stopPropagation()
        try { (e.target as unknown as { releasePointerCapture?: (id: number) => void }).releasePointerCapture?.(e.pointerId) } catch {}
        setDragging(false)
      }}
      onPointerCancel={(e) => {
        if (!dragging) return
        e.stopPropagation()
        setDragging(false)
      }}
      onPointerOver={() => { if (canClickInteract) { setHover(true); playSound('buttonHover') } }}
      onPointerOut={() => setHover(false)}
    >
      <mesh position={[0, 1.4, 0.2]} visible={false}>
        <boxGeometry args={[1.65, 2.6, 1.2]} />
        <meshBasicMaterial />
      </mesh>

      <Suspense fallback={null}>
        <GlbProp url={modelUrl} />
      </Suspense>

      <mesh position={[0, 2.80, -0.36]}>
        <sphereGeometry args={[0.10, 16, 12]} />
        <meshBasicMaterial ref={beaconMatRef} color="#3f1d1d" toneMapped={false} />
      </mesh>

      <group ref={needleRef} position={[0, 1.98, -0.215]}>
        <mesh position={[0, 0.19, 0]}>
          <boxGeometry args={[0.036, 0.46, 0.02]} />
          <meshBasicMaterial color="#dc2626" toneMapped={false} />
        </mesh>
        <mesh position={[0, 0, 0.01]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.06, 0.06, 0.03, 16]} />
          <meshStandardMaterial color="#d9a441" metalness={0.8} roughness={0.25} />
        </mesh>
      </group>

      <group ref={panRef} position={[0, 0.21, 0.22]}>
        <mesh castShadow receiveShadow>
          <boxGeometry args={[1.24, 0.06, 0.96]} />
          <meshStandardMaterial color="#94a3b8" metalness={0.72} roughness={0.42} />
        </mesh>
        {Array.from({ length: tabStacks }, (_, i) => {
          const col = i % 2 === 0 ? -0.22 : 0.22
          const row = Math.floor(i / 2)
          const wobble = overloaded ? (i % 2 === 0 ? 0.14 : -0.18) : (i % 2 === 0 ? 0.03 : -0.04)
          return (
            <group key={i} position={[col, 0.11 + row * 0.17, (i % 3 - 1) * 0.12]} rotation={[0, wobble, 0]}>
              <mesh castShadow>
                <boxGeometry args={[0.42, 0.14, 0.30]} />
                <meshStandardMaterial color={i >= 3 ? '#7f1d1d' : '#1e293b'} roughness={0.5} metalness={0.2} />
              </mesh>
              <mesh position={[0, 0.072, 0]}>
                <boxGeometry args={[0.38, 0.012, 0.24]} />
                <meshBasicMaterial color={i >= 3 ? '#f87171' : '#38bdf8'} toneMapped={false} />
              </mesh>
            </group>
          )
        })}
      </group>

      <group ref={springRef} position={[0.68, 0.26, 0.18]} visible={overloaded}>
        {Array.from({ length: 5 }, (_, i) => (
          <mesh key={i} position={[i * 0.09, i * 0.04, 0]} rotation={[0, Math.PI / 2, 0]}>
            <torusGeometry args={[0.075, 0.016, 8, 18]} />
            <meshStandardMaterial color="#eab308" metalness={0.85} roughness={0.25} />
          </mesh>
        ))}
      </group>

      <group position={[0, 1.12, -0.16]}>
        <mesh>
          <boxGeometry args={[1.56, 0.44, 0.04]} />
          <meshStandardMaterial color={overloaded ? '#450a0a' : '#18181f'} roughness={0.6} />
        </mesh>
        <mesh position={[0, -0.21, 0.025]}>
          <boxGeometry args={[1.56, 0.03, 0.01]} />
          <meshBasicMaterial color={overloaded ? '#ef4444' : hover || interactionHint ? '#fbbf24' : '#38bdf8'} toneMapped={false} />
        </mesh>
        <TextLoadGuard>
          <Text position={[0, 0.06, 0.03]} fontSize={0.145} anchorX="center" anchorY="middle">
            {overloaded ? `${current} TABS · BROKEN!` : `${current} OPEN TABS`}
            <meshBasicMaterial color={overloaded ? '#fca5a5' : '#fef3c7'} toneMapped={false} />
          </Text>
          <Text position={[0, -0.10, 0.03]} fontSize={0.085} anchorX="center" anchorY="middle">
            {isTouch ? 'Drag scale to weigh' : 'Drag scale or press F'}
            <meshBasicMaterial color="#cbd5e1" toneMapped={false} />
          </Text>
        </TextLoadGuard>
      </group>
    </group>
  )
}

// ---------------------------------------------------------------------------
// 4. FORM PAPER — "Anything to declare?" (live clipboard on the customs desk)
// ---------------------------------------------------------------------------
function FormPaper3D({ object, canClickInteract, runInteraction, interactionHint }: VisaPropProps) {
  const formObjects = useOasisStore(s => s.spatialWebObjects)
  const [hover, setHover] = useState(false)
  const [inkStamped, setInkStamped] = useState(false)
  const isTouch = isProbablyMobileDevice()

  const summary = useMemo(() => {
    const siblings = formObjects.filter(o => o.formId && o.formId === object.formId)
    const purpose = answerText(siblings.find(o => o.id.endsWith('-purpose'))?.value) || '—'
    const human = answerText(siblings.find(o => o.id.endsWith('-human'))?.value) || '—'
    const tabsObj = siblings.find(o => o.id.endsWith('-tabs'))
    const tabs = tabsObj && typeof tabsObj.value === 'number' ? String(tabsObj.value) : '—'
    const submitObj = siblings.find(o => o.action?.type === 'submit_form')
    const stamped = Boolean(submitObj?.submittedAt)
    return { purpose, human, tabs, stamped }
  }, [formObjects, object.formId])

  useEffect(() => {
    if (!summary.stamped) {
      setInkStamped(false)
      return
    }
    const onImpact = (event: Event) => {
      const detail = (event as CustomEvent<{ formId?: string }> | undefined)?.detail
      if (object.formId && detail?.formId && detail.formId !== object.formId) return
      setInkStamped(true)
    }
    window.addEventListener('oasis:form-stamp-impact', onImpact)
    // Fallback if page reloaded already stamped or VRM hadn't mounted yet
    const fallback = setTimeout(() => setInkStamped(true), 1200)
    return () => {
      window.removeEventListener('oasis:form-stamp-impact', onImpact)
      clearTimeout(fallback)
    }
  }, [summary.stamped, object.formId])

  const declared = answerText(object.value)
  return (
    <group
      onClick={(e) => {
        if (!canClickInteract) return
        e.stopPropagation()
        playSound('buttonClick')
        runInteraction()
      }}
      onPointerOver={() => { if (canClickInteract) { setHover(true); playSound('buttonHover') } }}
      onPointerOut={() => setHover(false)}
    >
      <mesh position={[0, 0.25, 0]} visible={false}>
        <boxGeometry args={[0.92, 0.55, 0.72]} />
        <meshBasicMaterial />
      </mesh>

      <group position={[0, 0.08, 0]} rotation={[-0.78, 0, 0]}>
        <mesh position={[0, 0, -0.014]} castShadow>
          <boxGeometry args={[0.78, 0.62, 0.022]} />
          <meshStandardMaterial
            color="#5c3d24"
            roughness={0.68}
            emissive={hover || interactionHint ? '#b45309' : '#000000'}
            emissiveIntensity={hover || interactionHint ? 0.35 : 0}
          />
        </mesh>
        <mesh position={[0, 0.28, 0.01]}>
          <boxGeometry args={[0.24, 0.06, 0.03]} />
          <meshStandardMaterial color="#d9a441" metalness={0.8} roughness={0.28} />
        </mesh>
        <mesh position={[0, -0.01, 0]}>
          <boxGeometry args={[0.70, 0.54, 0.008]} />
          <meshStandardMaterial color="#f5eedc" roughness={0.88} />
        </mesh>
        <TextLoadGuard>
          <Text position={[0, 0.21, 0.01]} fontSize={0.044} letterSpacing={0.1} anchorX="center" anchorY="middle">
            MIND ENTRY VISA
            <meshBasicMaterial color="#1f2937" toneMapped={false} />
          </Text>
          <Text position={[-0.31, 0.13, 0.01]} fontSize={0.033} anchorX="left" anchorY="middle">
            {`Purpose: ${summary.purpose}`}
            <meshBasicMaterial color="#334155" toneMapped={false} />
          </Text>
          <Text position={[-0.31, 0.07, 0.01]} fontSize={0.033} anchorX="left" anchorY="middle">
            {`Human: ${summary.human}   ·   Tabs: ${summary.tabs}`}
            <meshBasicMaterial color="#334155" toneMapped={false} />
          </Text>
          <Text position={[-0.31, 0.00, 0.01]} fontSize={0.032} anchorX="left" anchorY="middle">
            ANYTHING TO DECLARE:
            <meshBasicMaterial color="#7c2d12" toneMapped={false} />
          </Text>
          <Text position={[-0.31, -0.07, 0.01]} fontSize={0.042} maxWidth={0.62} lineHeight={1.18} anchorX="left" anchorY="top">
            {declared || (isTouch ? 'Tap here to declare...' : 'Click or press F to declare...')}
            <meshBasicMaterial color={declared ? '#0f172a' : '#64748b'} toneMapped={false} />
          </Text>
        </TextLoadGuard>

        {inkStamped ? (
          <group position={[0.10, -0.14, 0.018]} rotation={[0, 0, 0.22]}>
            <mesh>
              <boxGeometry args={[0.38, 0.12, 0.005]} />
              <meshBasicMaterial color="#b91c1c" transparent opacity={0.92} toneMapped={false} />
            </mesh>
            <mesh position={[0, 0, 0.004]}>
              <boxGeometry args={[0.34, 0.088, 0.005]} />
              <meshBasicMaterial color="#fef2f2" transparent opacity={0.92} toneMapped={false} />
            </mesh>
            <TextLoadGuard>
              <Text position={[0, 0, 0.01]} fontSize={0.055} letterSpacing={0.1} anchorX="center" anchorY="middle">
                APPROVED
                <meshBasicMaterial color="#b91c1c" toneMapped={false} />
              </Text>
            </TextLoadGuard>
          </group>
        ) : null}
      </group>
    </group>
  )
}

/** Dry desert dust puff rising off the timber counter when Lord Piggington slams the stamp (no confetti!). */
const DUST_ANGLES = [0, 0.78, 1.57, 2.35, 3.14, 3.92, 4.71, 5.50]

function StampDustPuff3D({ triggeredAt }: { triggeredAt: number }) {
  const groupRef = useRef<THREE.Group>(null)
  const startRef = useRef<number | null>(null)

  useEffect(() => {
    if (triggeredAt > 0) startRef.current = performance.now()
  }, [triggeredAt])

  useFrame(() => {
    if (!groupRef.current) return
    if (startRef.current === null) {
      groupRef.current.visible = false
      return
    }
    const elapsed = (performance.now() - startRef.current) / 1000
    if (elapsed > 0.95) {
      groupRef.current.visible = false
      startRef.current = null
      return
    }
    groupRef.current.visible = true
    const p = elapsed / 0.95
    groupRef.current.children.forEach((child, idx) => {
      const ang = DUST_ANGLES[idx] ?? 0
      const dist = 0.06 + p * 0.42
      child.position.set(Math.cos(ang) * dist, 0.04 + p * 0.22 + (idx % 2) * 0.05 * p, Math.sin(ang) * dist)
      const s = 0.55 + p * 1.4
      child.scale.setScalar(s)
      const mat = (child as THREE.Mesh).material as THREE.MeshBasicMaterial
      if (mat) mat.opacity = Math.max(0, (1 - p) * 0.48)
    })
  })

  return (
    <group ref={groupRef} position={[0.40, 0.04, 0.07]} visible={false}>
      {DUST_ANGLES.map((ang, idx) => (
        <mesh key={idx} position={[Math.cos(ang) * 0.08, 0.05, Math.sin(ang) * 0.08]}>
          <sphereGeometry args={[0.065, 8, 6]} />
          <meshBasicMaterial color="#d6c2a1" transparent opacity={0.45} depthWrite={false} />
        </mesh>
      ))}
    </group>
  )
}

// ---------------------------------------------------------------------------
// 5. FORM STAMP + BORDER OFFICER + STRIPED BOOM BARRIER — Send!
//    - Mounts Animator's CC0 BorderOfficer3D (Lord Piggington) right behind the 1.00 m booth counter.
//    - Mounts "MIND BORDER CONTROL · PAPERS, PLEASE." stencil directly onto the booth's front lintel.
//    - Uses Animator's animated wooden-and-brass stamp + crimson shockwave + dry dust puff + heavy thud (zero confetti!).
//    - Striped boom barrier swings smoothly upright at exact stamp impact (t = 1.02 s)!
// ---------------------------------------------------------------------------
function FormStampBarrier3D({ object, canClickInteract, runInteraction, interactionHint }: VisaPropProps) {
  const [hover, setHover] = useState(false)
  const stamped = Boolean(object.submittedAt)
  const [barrierOpen, setBarrierOpen] = useState(stamped)
  const [dustNonce, setDustNonce] = useState(0)
  const armPivotRef = useRef<THREE.Group>(null)
  const openAngleRef = useRef(stamped ? -1.43 : 0)

  const handleStampImpact = useCallback(() => {
    setBarrierOpen(true)
    setDustNonce(n => n + 1)
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('oasis:form-stamp-impact', {
        detail: { formId: object.formId, submitId: object.id },
      }))
    }
  }, [object.formId, object.id])

  // Safety fallback: if already stamped on reload, or if officer VRM is still loading, still lift barrier after 1.35 s
  useEffect(() => {
    if (!stamped) {
      setBarrierOpen(false)
      return
    }
    const timer = setTimeout(() => {
      setBarrierOpen(true)
      setDustNonce(n => (n === 0 ? 1 : n))
    }, 1350)
    return () => clearTimeout(timer)
  }, [stamped])

  useFrame((_, delta) => {
    const dt = Math.min(0.05, delta)
    const target = barrierOpen ? -1.43 : 0
    openAngleRef.current = THREE.MathUtils.lerp(openAngleRef.current, target, dt * 4.5)
    if (armPivotRef.current) {
      armPivotRef.current.rotation.z = openAngleRef.current
    }
  })

  // Barrier pylon sits at world [+3.40, 1.15, -13.50]; this object sits at [-3.00, 1.00, -12.95]
  const barrierOffset: [number, number, number] = [
    3.40 - object.position[0],
    1.15 - object.position[1],
    -13.50 - object.position[2],
  ]

  // Officer stands at world [-2.70, 0.00, -13.37] relative to stampPadWorld [-3.00, 1.00, -12.95]
  const officerOffset: [number, number, number] = [
    -2.70 - object.position[0],
    0.00 - object.position[1],
    -13.37 - object.position[2],
  ]

  // Booth front fascia plaque at world [-2.70, 2.50, -12.76] relative to stampPadWorld [-3.00, 1.00, -12.95]
  const fasciaOffset: [number, number, number] = [
    -2.70 - object.position[0],
    2.50 - object.position[1],
    -12.76 - object.position[2],
  ]

  return (
    <group>
      {/* Animator's CC0 Border Officer (Lord Piggington) behind the 1.00 m booth counter */}
      <BorderOfficer3D
        position={officerOffset}
        rotationY={0}
        deskHeight={1.00}
        stampRestLocal={[-0.30, 1.00, 0.42]}
        stampTargetLocal={[0.10, 1.01, 0.49]}
        stamped={stamped}
        formId={object.formId}
        showDeskProps={true}
        showVisaPaper={false}
        onStampImpact={handleStampImpact}
      />

      {/* Dry desert dust puff at the visa paper on stamp impact (zero confetti!) */}
      <StampDustPuff3D triggeredAt={dustNonce} />

      {/* Stenciled customs title mounted directly onto the booth front lintel */}
      <group position={fasciaOffset}>
        <mesh position={[0, 0, -0.015]}>
          <boxGeometry args={[2.76, 0.36, 0.025]} />
          <meshStandardMaterial color="#1f2720" roughness={0.62} metalness={0.25} />
        </mesh>
        <mesh position={[0, -0.175, -0.002]}>
          <boxGeometry args={[2.76, 0.022, 0.012]} />
          <meshBasicMaterial color="#d9a441" toneMapped={false} />
        </mesh>
        <TextLoadGuard>
          <Text position={[0, 0.06, 0.006]} fontSize={0.115} letterSpacing={0.12} anchorX="center" anchorY="middle">
            MIND BORDER CONTROL
            <meshBasicMaterial color="#f5e6c8" toneMapped={false} />
          </Text>
          <Text position={[0, -0.08, 0.006]} fontSize={0.082} letterSpacing={0.14} anchorX="center" anchorY="middle">
            PAPERS, PLEASE.
            <meshBasicMaterial color="#d9a441" toneMapped={false} />
          </Text>
        </TextLoadGuard>
      </group>

      {/* Clickable hit target + compact floating action tag above the officer's ink pad / stamp */}
      <group
        onClick={(e) => {
          if (!canClickInteract) return
          e.stopPropagation()
          playSound('buttonClick')
          runInteraction()
        }}
        onPointerOver={() => { if (canClickInteract) { setHover(true); playSound('buttonHover') } }}
        onPointerOut={() => setHover(false)}
      >
        <mesh position={[0, 0.22, 0]} visible={false}>
          <boxGeometry args={[0.68, 0.56, 0.68]} />
          <meshBasicMaterial />
        </mesh>

        {/* Compact prompt on the front-left edge of the counter before stamp; hides once stamped so Lord Piggington stays 100% clear */}
        {!barrierOpen ? (
          <group position={[-0.06, 0.24, 0.22]}>
            <mesh>
              <boxGeometry args={[0.74, 0.17, 0.02]} />
              <meshStandardMaterial
                color={hover || interactionHint ? '#991b1b' : '#7f1d1d'}
                roughness={0.55}
              />
            </mesh>
            <TextLoadGuard>
              <Text position={[0, 0.004, 0.016]} fontSize={0.08} letterSpacing={0.08} anchorX="center" anchorY="middle">
                STAMP VISA
                <meshBasicMaterial color="#fefce8" toneMapped={false} />
              </Text>
            </TextLoadGuard>
          </group>
        ) : null}
      </group>

      {/* Striped Red-and-White Boom Barrier Arm + Traffic Signal mounted on the right pylon */}
      <group position={barrierOffset}>
        <mesh position={[0, 0.36, 0.24]}>
          <sphereGeometry args={[0.11, 16, 12]} />
          <meshBasicMaterial color={barrierOpen ? '#22c55e' : '#ef4444'} toneMapped={false} />
        </mesh>

        <group ref={armPivotRef} position={[0, 0, 0.30]}>
          <mesh position={[0.35, 0, 0]} castShadow>
            <boxGeometry args={[0.72, 0.14, 0.10]} />
            <meshStandardMaterial color="#374151" metalness={0.7} roughness={0.4} />
          </mesh>
          {Array.from({ length: 10 }, (_, i) => (
            <mesh key={i} position={[-0.225 - i * 0.45, 0, 0]} castShadow>
              <boxGeometry args={[0.45, 0.12, 0.06]} />
              <meshStandardMaterial
                color={i % 2 === 0 ? '#dc2626' : '#f8fafc'}
                emissive={i % 2 === 0 ? '#991b1b' : '#475569'}
                emissiveIntensity={0.22}
                roughness={0.38}
                metalness={0.2}
              />
            </mesh>
          ))}
          <mesh position={[-2.2, -0.22, 0.01]}>
            <boxGeometry args={[0.92, 0.30, 0.025]} />
            <meshStandardMaterial color={barrierOpen ? '#14532d' : '#991b1b'} roughness={0.5} />
          </mesh>
          <TextLoadGuard>
            <Text position={[-2.2, -0.22, 0.03]} fontSize={0.13} letterSpacing={0.1} anchorX="center" anchorY="middle">
              {barrierOpen ? 'WELCOME' : 'STOP'}
              <meshBasicMaterial color="#ffffff" toneMapped={false} />
            </Text>
          </TextLoadGuard>
        </group>
      </group>
    </group>
  )
}

export function VisaCrossingObject3D(props: VisaPropProps) {
  switch (props.object.visualStyle) {
    case 'answer-prop':
    case 'visa-suitcase':
      return <AnswerProp3D {...props} />
    case 'walk-gate':
    case 'visa-scanner':
      return <WalkGate3D {...props} />
    case 'dial-slider':
    case 'visa-scale':
      return <DialSlider3D {...props} />
    case 'form-paper':
    case 'visa-paper':
      return <FormPaper3D {...props} />
    case 'form-stamp':
    case 'visa-stamp':
      return <FormStampBarrier3D {...props} />
    default:
      return null
  }
}
