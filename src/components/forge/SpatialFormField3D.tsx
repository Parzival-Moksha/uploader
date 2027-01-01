'use client'
// Forms v3/v4: a Google Form field panel (text, slider, long-choice).
// - Untagged legacy saved forms render identically to the original Forged panel (LegacySpatialFormField3D).
// - Observatory forms (`formStyle === 'observatory'`) match the sculpted dark-slate & antique-bronze architectural family
//   of the signs and receipt, use a 2-column layout for 6+ options so 8-answer panels stay cleanly below the question sign,
//   and follow the exact Hall pass-the-gate handoff (staying visible & active while typing or dragging a slider).

import { Text } from '@react-three/drei'
import { TextLoadGuard } from './TextLoadGuard'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { useOasisStore } from '@/store/oasisStore'
import { useAudioManager } from '@/lib/audio-manager'
import { isProbablyMobileDevice } from '@/lib/mobile-controls'
import {
  computeGateFadeOpacity,
  getActiveSpatialTypingId,
  isSpatialGateOrbInteractive,
  type SpatialWebObject,
} from '@/lib/spatial-web'
import { getPlayerAvatarPose } from '@/lib/player-avatar-runtime'
import {
  FORM_BADGE_FONT,
  FORM_HINT_FONT,
  FORM_OPTION_FONT,
  FORM_QUESTION_FONT,
  FORM_VALUE_FONT,
  formAnswerText,
  formPanelHint,
  formPanelLayout,
  formPanelPlaceholder,
} from '@/lib/form-field-panel'

export const FORGED_FRAME = '#8a6a2f'
export const FORGED_PLATE = '#241b14'
export const FORGED_CREAM = '#f6ecd2'
export const FORGED_MUTED = '#a8977a'
const REQUIRED_COLOR = '#c2410c'
const OPTIONAL_COLOR = '#56743f'

// Shared Observatory sculpted sign palette (matches SpatialAnswerOrb3D signs & Forged receipt)
const OBS_SLATE_FACE = '#111621'
const OBS_SLATE_WELL = '#0b0f18'
const OBS_CARD_IDLE = '#192130'
const OBS_CARD_HOVER = '#232e42'
const OBS_CARD_SELECTED = '#243652'
const OBS_BRONZE_FRAME = '#c8a358'
const OBS_BRONZE_DARK = '#2a241b'
const OBS_STONE_FOOT = '#c8c2b4'
const OBS_CREAM_TEXT = '#f6f2e8'
const OBS_MUTED_TEXT = '#b8c0cf'
const OBS_GOLD_BADGE = '#f5cb69'

const NOOP_RAYCAST = () => {}

export function isFormFieldPanel(object: SpatialWebObject): boolean {
  return object.visualStyle === 'forged-field'
    && (object.type === 'text' || object.type === 'select' || object.type === 'multiselect' || object.type === 'slider')
}

function playSound(event: 'select' | 'buttonClick' | 'buttonHover' | 'modeSwitch') {
  try {
    useAudioManager.getState().play(event)
  } catch {}
}

type FormFieldProps = {
  object: SpatialWebObject
  accent: string
  canClickInteract: boolean
  runInteraction: () => void
  interactionHint: boolean
}

export function SpatialFormField3D(props: FormFieldProps) {
  if (props.object.formStyle !== 'observatory') {
    return <LegacySpatialFormField3D {...props} />
  }
  return <ObservatorySpatialFormField3D {...props} />
}

/** Exact pre-Observatory panel renderer so untagged already-saved forms draw completely untouched. */
function LegacySpatialFormField3D({ object, accent, canClickInteract, runInteraction, interactionHint }: FormFieldProps) {
  const setValue = useOasisStore(s => s.setSpatialWebObjectValue)
  const layout = formPanelLayout(object, object.width)
  const { width, height } = layout
  const groupRef = useRef<THREE.Group>(null)
  const [hover, setHover] = useState(false)
  const [hoverRow, setHoverRow] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const isChoice = object.type === 'select' || object.type === 'multiselect'
  const answered = object.type === 'slider' ? (!object.required || (object.interactionCount ?? 0) > 0) : formAnswerText(object.value).length > 0
  const required = object.required === true
  const innerWidth = width - 0.4

  const toggleOption = (value: string) => {
    if (!canClickInteract) return
    if (object.type === 'multiselect') {
      const current = Array.isArray(object.value) ? object.value : []
      setValue(object.id, current.includes(value) ? current.filter(entry => entry !== value) : [...current, value])
    } else {
      setValue(object.id, value)
    }
    playSound('select')
  }

  const sliderTrack = width * 0.76
  const min = object.min ?? 0
  const max = object.max ?? 100
  const step = object.step ?? 1
  const current = typeof object.value === 'number' ? object.value : min
  const progress = max > min ? Math.min(1, Math.max(0, (current - min) / (max - min))) : 0
  const updateSlider = (event: ThreeEvent<PointerEvent>) => {
    if (!groupRef.current) return
    const local = groupRef.current.worldToLocal(event.point.clone())
    const raw = Math.min(1, Math.max(0, (local.x + sliderTrack / 2) / sliderTrack))
    const rawValue = min + raw * (max - min)
    const snapped = step > 0 ? Math.round(rawValue / step) * step : rawValue
    setValue(object.id, Math.min(max, Math.max(min, Number(snapped.toFixed(4)))))
  }
  const steps = object.type === 'slider' && step > 0 ? Math.min(11, Math.round((max - min) / step) + 1) : 0

  return (
    <group
      ref={groupRef}
      onClick={(event) => {
        if (!canClickInteract || isChoice || object.type === 'slider') return
        event.stopPropagation()
        playSound('buttonClick')
        runInteraction()
      }}
      onPointerOver={() => { if (canClickInteract && !isChoice) { setHover(true); playSound('buttonHover') } }}
      onPointerOut={() => setHover(false)}
    >
      <mesh position={[0, height / 2, -0.05]} castShadow receiveShadow>
        <boxGeometry args={[width + 0.18, height + 0.18, 0.1]} />
        <meshStandardMaterial color={FORGED_FRAME} metalness={0.7} roughness={0.4} emissive={FORGED_FRAME} emissiveIntensity={hover || interactionHint ? 0.55 : 0.2} />
      </mesh>
      <mesh position={[0, height / 2, 0.005]}>
        <boxGeometry args={[width, height, 0.06]} />
        <meshStandardMaterial color={FORGED_PLATE} roughness={0.8} metalness={0.1} />
      </mesh>
      <mesh position={[0, height - 0.02, 0.04]}>
        <boxGeometry args={[width - 0.1, 0.04, 0.02]} />
        <meshBasicMaterial color={accent} toneMapped={false} />
      </mesh>

      <group position={[0, layout.headerY, 0.04]}>
        <mesh position={[-width / 2 + 0.85, 0.29, 0]}>
          <boxGeometry args={[1.3, 0.26, 0.03]} />
          <meshStandardMaterial color={required ? REQUIRED_COLOR : OPTIONAL_COLOR} roughness={0.55} />
        </mesh>
        <TextLoadGuard>
          <Text position={[-width / 2 + 0.85, 0.29, 0.03]} fontSize={FORM_BADGE_FONT} letterSpacing={0.1} anchorX="center" anchorY="middle">
            {required ? 'REQUIRED' : 'OPTIONAL'}
            <meshBasicMaterial color="#fff7ed" toneMapped={false} />
          </Text>
          <Text position={[-width / 2 + 0.2, 0.08, 0.03]} fontSize={FORM_HINT_FONT} maxWidth={innerWidth} anchorX="left" anchorY="middle">
            {formPanelHint(object)}
            <meshBasicMaterial color={FORGED_MUTED} toneMapped={false} />
          </Text>
          {required && !answered && (
            <Text position={[width / 2 - 0.2, 0.29, 0.03]} fontSize={FORM_HINT_FONT} anchorX="right" anchorY="middle">
              needed
              <meshBasicMaterial color="#fdba74" toneMapped={false} />
            </Text>
          )}
          {answered && (
            <Text position={[width / 2 - 0.2, 0.29, 0.03]} fontSize={FORM_HINT_FONT} anchorX="right" anchorY="middle">
              answered
              <meshBasicMaterial color="#bef264" toneMapped={false} />
            </Text>
          )}
        </TextLoadGuard>
      </group>

      {isChoice && layout.rows.map(row => {
        const hovered = hoverRow === row.key
        return (
          <group
            key={row.key}
            position={[0, row.y, 0.045]}
            onClick={(event) => {
              event.stopPropagation()
              const option = object.options?.[Number(row.key.split('-')[0])]
              if (option) toggleOption(option.value)
            }}
            onPointerOver={(event) => {
              event.stopPropagation()
              if (!canClickInteract) return
              setHoverRow(row.key)
              playSound('buttonHover')
            }}
            onPointerOut={() => setHoverRow(null)}
          >
            <mesh>
              <boxGeometry args={[width - 0.4, row.height, 0.03]} />
              <meshStandardMaterial
                color={row.selected ? '#6b4f1d' : hovered ? '#3a2c1d' : '#30241a'}
                emissive={accent}
                emissiveIntensity={row.selected ? 0.5 : hovered ? 0.3 : 0.04}
                roughness={0.7}
              />
            </mesh>
            <mesh position={[-width / 2 + 0.43, 0, 0.03]}>
              {object.type === 'multiselect' ? <boxGeometry args={[0.22, 0.22, 0.03]} /> : <cylinderGeometry args={[0.12, 0.12, 0.03, 20]} />}
              <meshStandardMaterial color={row.selected ? '#fbbf24' : '#120d09'} emissive={row.selected ? '#fbbf24' : '#000000'} emissiveIntensity={row.selected ? 0.8 : 0} />
            </mesh>
            <TextLoadGuard>
              <Text
                position={[-width / 2 + 0.7, 0, 0.035]}
                fontSize={FORM_OPTION_FONT}
                maxWidth={width - 1.2}
                lineHeight={1.15}
                anchorX="left"
                anchorY="middle"
              >
                {row.label}
                <meshBasicMaterial color={row.selected ? '#ffffff' : FORGED_CREAM} toneMapped={false} />
              </Text>
            </TextLoadGuard>
          </group>
        )
      })}

      {object.type === 'text' && (
        <TextLoadGuard>
          <Text
            position={[-width / 2 + 0.2, layout.valueY + (layout.valueLines - 1) * FORM_VALUE_FONT * 0.61, 0.045]}
            fontSize={FORM_VALUE_FONT}
            maxWidth={innerWidth}
            lineHeight={1.15}
            anchorX="left"
            anchorY="top"
          >
            {formAnswerText(object.value) || formPanelPlaceholder(object)}
            <meshBasicMaterial color={answered ? FORGED_CREAM : FORGED_MUTED} toneMapped={false} />
          </Text>
        </TextLoadGuard>
      )}

      {object.type === 'slider' && (
        <group
          position={[0, layout.bodyHeight / 2, 0.05]}
          onPointerDown={(event) => {
            if (!canClickInteract) return
            event.stopPropagation()
            try { (event.target as unknown as { setPointerCapture?: (id: number) => void }).setPointerCapture?.(event.pointerId) } catch {}
            setDragging(true)
            updateSlider(event)
            playSound('modeSwitch')
          }}
          onPointerMove={(event) => { if (dragging) { event.stopPropagation(); updateSlider(event) } }}
          onPointerUp={(event) => {
            if (!dragging) return
            event.stopPropagation()
            try { (event.target as unknown as { releasePointerCapture?: (id: number) => void }).releasePointerCapture?.(event.pointerId) } catch {}
            setDragging(false)
          }}
          onPointerCancel={(event) => {
            if (!dragging) return
            event.stopPropagation()
            try { (event.target as unknown as { releasePointerCapture?: (id: number) => void }).releasePointerCapture?.(event.pointerId) } catch {}
            setDragging(false)
          }}
        >
          <mesh position={[0, 0, -0.01]} visible={false}>
            <boxGeometry args={[width, layout.bodyHeight, 0.1]} />
            <meshBasicMaterial />
          </mesh>
          <mesh position={[0, -0.12, 0]}>
            <boxGeometry args={[sliderTrack, 0.08, 0.04]} />
            <meshStandardMaterial color="#120d09" />
          </mesh>
          <mesh position={[-sliderTrack / 2 + (sliderTrack * progress) / 2, -0.12, 0.02]}>
            <boxGeometry args={[Math.max(0.04, sliderTrack * progress), 0.07, 0.05]} />
            <meshStandardMaterial color="#fbbf24" emissive="#fbbf24" emissiveIntensity={0.5} />
          </mesh>
          {Array.from({ length: steps }, (_, index) => (
            <mesh key={index} position={[-sliderTrack / 2 + (sliderTrack * index) / Math.max(1, steps - 1), -0.12, 0.03]}>
              <boxGeometry args={[0.025, 0.2, 0.03]} />
              <meshStandardMaterial color={FORGED_MUTED} />
            </mesh>
          ))}
          <mesh position={[-sliderTrack / 2 + sliderTrack * progress, -0.12, 0.06]}>
            <boxGeometry args={[0.2, 0.34, 0.1]} />
            <meshStandardMaterial color="#fde68a" emissive="#fbbf24" emissiveIntensity={0.9} metalness={0.6} roughness={0.3} />
          </mesh>
          <TextLoadGuard>
            <Text position={[0, 0.27, 0.03]} fontSize={0.3} anchorX="center" anchorY="middle">
              {String(current)}
              <meshBasicMaterial color={FORGED_CREAM} toneMapped={false} />
            </Text>
            <Text position={[-sliderTrack / 2, -0.42, 0.03]} fontSize={0.14} anchorX="left" anchorY="middle">
              {String(min)}
              <meshBasicMaterial color={FORGED_MUTED} toneMapped={false} />
            </Text>
            <Text position={[sliderTrack / 2, -0.42, 0.03]} fontSize={0.14} anchorX="right" anchorY="middle">
              {String(max)}
              <meshBasicMaterial color={FORGED_MUTED} toneMapped={false} />
            </Text>
          </TextLoadGuard>
        </group>
      )}
    </group>
  )
}

const savedRaycasts = new WeakMap<THREE.Object3D, { hadOwn: boolean; fn: THREE.Object3D['raycast'] }>()

/** Toggle raycasting on an object without clobbering prototype/custom raycast implementations (e.g. drei Text). */
export function setObjectRaycastEnabled(obj: THREE.Object3D, enabled: boolean) {
  if (!enabled) {
    if (!savedRaycasts.has(obj)) {
      savedRaycasts.set(obj, {
        hadOwn: Object.prototype.hasOwnProperty.call(obj, 'raycast'),
        fn: obj.raycast,
      })
    }
    obj.raycast = NOOP_RAYCAST
    return
  }
  const saved = savedRaycasts.get(obj)
  if (!saved) return
  if (saved.hadOwn) obj.raycast = saved.fn
  else delete (obj as { raycast?: THREE.Object3D['raycast'] }).raycast
  savedRaycasts.delete(obj)
}

function setSubtreeRaycast(root: THREE.Object3D, enabled: boolean) {
  root.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      setObjectRaycastEnabled(child, enabled)
    }
  })
}

/** Observatory sculpted dark-slate & antique-bronze form panel (text, slider, 2-column long choice) with Hall gate handoff. */
function ObservatorySpatialFormField3D({ object, accent, canClickInteract, runInteraction, interactionHint }: FormFieldProps) {
  const setValue = useOasisStore(s => s.setSpatialWebObjectValue)
  const isChoice = object.type === 'select' || object.type === 'multiselect'
  const columns = isChoice && (object.options?.length ?? 0) >= 6 ? 2 : 1
  const layout = formPanelLayout(object, object.width, columns, { showQuestion: true })
  const { width, height } = layout
  const badgeY = layout.questionLines > 0 ? layout.headerHeight - 0.22 : 0.34
  const questionTopY = layout.headerHeight - 0.41
  const groupRef = useRef<THREE.Group>(null)
  const [hover, setHover] = useState(false)
  const [hoverRow, setHoverRow] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const draggingRef = useRef(false)
  draggingRef.current = dragging
  const hoverRef = useRef(false)
  hoverRef.current = hover
  const lastInteractiveRef = useRef<boolean | null>(null)
  const isTouch = isProbablyMobileDevice()

  // Clear slider drag reliably even if the browser cancels touch or loses pointer capture on the canvas.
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

  const fadePanel = object.gateFade?.fadeOrbs === true
  const answered = object.type === 'slider' ? (!object.required || (object.interactionCount ?? 0) > 0) : formAnswerText(object.value).length > 0
  const required = object.required === true
  const innerWidth = width - 0.44

  const isFieldCurrentlyActive = (pos: readonly [number, number, number] | null | undefined) => {
    if (getActiveSpatialTypingId() === object.id || draggingRef.current) return true
    if (!fadePanel) return true
    return isSpatialGateOrbInteractive(pos, object.gateFade, object.id)
  }

  const initialPos = getPlayerAvatarPose()?.position
  const initialVisible = !fadePanel
    || getActiveSpatialTypingId() === object.id
    || computeGateFadeOpacity(initialPos, object.gateFade) > 0.02

  useFrame(({ camera }) => {
    if (!fadePanel || !groupRef.current) return
    const pose = getPlayerAvatarPose()
    const pos: readonly [number, number, number] = pose ? pose.position : [camera.position.x, camera.position.y, camera.position.z]
    const pinned = getActiveSpatialTypingId() === object.id || draggingRef.current
    const alpha = pinned ? 1 : computeGateFadeOpacity(pos, object.gateFade)
    const visible = alpha > 0.02
    const interactive = pinned || isSpatialGateOrbInteractive(pos, object.gateFade, object.id)
    groupRef.current.visible = visible
    if (lastInteractiveRef.current !== interactive) {
      lastInteractiveRef.current = interactive
      setSubtreeRaycast(groupRef.current, interactive)
      if (!interactive && hoverRef.current) {
        setHover(false)
        setHoverRow(null)
      }
    }
  })

  const toggleOption = (value: string) => {
    if (!canClickInteract || !isFieldCurrentlyActive(getPlayerAvatarPose()?.position)) return
    if (object.type === 'multiselect') {
      const current = Array.isArray(object.value) ? object.value : []
      setValue(object.id, current.includes(value) ? current.filter(entry => entry !== value) : [...current, value])
    } else {
      setValue(object.id, value)
    }
    playSound('select')
  }

  const sliderTrack = width * 0.78
  const min = object.min ?? 0
  const max = object.max ?? 100
  const step = object.step ?? 1
  const current = typeof object.value === 'number' ? object.value : min
  const progress = max > min ? Math.min(1, Math.max(0, (current - min) / (max - min))) : 0
  const updateSlider = (event: ThreeEvent<PointerEvent>) => {
    if (!groupRef.current) return
    const local = groupRef.current.worldToLocal(event.point.clone())
    const raw = Math.min(1, Math.max(0, (local.x + sliderTrack / 2) / sliderTrack))
    const rawValue = min + raw * (max - min)
    const snapped = step > 0 ? Math.round(rawValue / step) * step : rawValue
    setValue(object.id, Math.min(max, Math.max(min, Number(snapped.toFixed(4)))))
  }
  const steps = object.type === 'slider' && step > 0 ? Math.min(11, Math.round((max - min) / step) + 1) : 0
  const cornerX = width / 2 + 0.04
  const cornerY = height / 2 + 0.04
  const footX = Math.max(0.85, width * 0.34)

  return (
    <group
      ref={groupRef}
      visible={initialVisible}
      onClick={(event) => {
        if (!canClickInteract || isChoice || object.type === 'slider') return
        if (!isFieldCurrentlyActive(getPlayerAvatarPose()?.position)) return
        event.stopPropagation()
        playSound('buttonClick')
        runInteraction()
      }}
      onPointerOver={() => {
        if (!canClickInteract || isChoice || !isFieldCurrentlyActive(getPlayerAvatarPose()?.position)) return
        setHover(true)
        playSound('buttonHover')
      }}
      onPointerOut={() => setHover(false)}
    >
      {/* Twin sculpted travertine & antique-bronze feet grounding the panel cleanly onto the floor (y = -0.30..0). */}
      {([-1, 1] as const).map(side => (
        <group key={side} position={[side * footX, -0.15, -0.02]}>
          <mesh castShadow receiveShadow>
            <boxGeometry args={[0.24, 0.3, 0.24]} />
            <meshStandardMaterial color={OBS_STONE_FOOT} roughness={0.74} metalness={0.08} />
          </mesh>
          <mesh position={[0, -0.125, 0]}>
            <boxGeometry args={[0.36, 0.06, 0.34]} />
            <meshStandardMaterial color={OBS_BRONZE_FRAME} metalness={0.74} roughness={0.34} />
          </mesh>
        </group>
      ))}

      {/* Stepped antique-bronze outer architectural frame (exact same family as the Observatory question signs & receipt). */}
      <mesh position={[0, height / 2, -0.035]} castShadow receiveShadow>
        <boxGeometry args={[width + 0.18, height + 0.18, 0.07]} />
        <meshStandardMaterial color={OBS_BRONZE_FRAME} metalness={0.72} roughness={0.34} emissive="#7d5f24" emissiveIntensity={hover || interactionHint ? 0.42 : 0.22} />
      </mesh>
      {/* Recessed dark-bronze inner bezel */}
      <mesh position={[0, height / 2, -0.005]}>
        <boxGeometry args={[width + 0.06, height + 0.06, 0.045]} />
        <meshStandardMaterial color={OBS_BRONZE_DARK} metalness={0.45} roughness={0.55} />
      </mesh>
      {/* Matte dark-slate face */}
      <mesh position={[0, height / 2, 0.022]}>
        <boxGeometry args={[width, height, 0.03]} />
        <meshStandardMaterial color={OBS_SLATE_FACE} metalness={0.14} roughness={0.65} />
      </mesh>
      {/* Sculpted bronze corner medallions */}
      {[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([sx, sy]) => (
        <mesh key={`${sx}-${sy}`} position={[sx * cornerX, height / 2 + sy * cornerY, 0.015]}>
          <boxGeometry args={[0.13, 0.13, 0.06]} />
          <meshStandardMaterial color={OBS_BRONZE_FRAME} metalness={0.78} roughness={0.28} emissive="#8c6c2d" emissiveIntensity={0.24} />
        </mesh>
      ))}
      {/* Thin question-colour accent rules along top and bottom inner bezel */}
      <mesh position={[0, height - 0.022, 0.042]}>
        <boxGeometry args={[width - 0.22, 0.024, 0.012]} />
        <meshBasicMaterial color={accent} toneMapped={false} />
      </mesh>
      <mesh position={[0, 0.022, 0.042]}>
        <boxGeometry args={[width - 0.22, 0.024, 0.012]} />
        <meshBasicMaterial color={accent} transparent opacity={0.72} toneMapped={false} />
      </mesh>

      {/* Header: badge, question (up to 2 lines in cream; falls back to hint if unlabeled), answered status */}
      <group position={[0, layout.headerY, 0.044]}>
        <mesh position={[-width / 2 + 0.84, badgeY, 0]}>
          <boxGeometry args={[1.24, 0.24, 0.024]} />
          <meshStandardMaterial color={required ? '#7c2d12' : '#1e3a2f'} roughness={0.55} />
        </mesh>
        <mesh position={[-width / 2 + 0.84, badgeY - 0.115, 0.014]}>
          <boxGeometry args={[1.24, 0.016, 0.01]} />
          <meshBasicMaterial color={required ? '#fb923c' : OBS_GOLD_BADGE} toneMapped={false} />
        </mesh>
        <TextLoadGuard>
          <Text position={[-width / 2 + 0.84, badgeY, 0.022]} fontSize={FORM_BADGE_FONT} letterSpacing={0.12} anchorX="center" anchorY="middle">
            {required ? 'REQUIRED' : 'OPTIONAL'}
            <meshBasicMaterial color={OBS_CREAM_TEXT} toneMapped={false} />
          </Text>
          {layout.questionText ? (
            <Text
              position={[-width / 2 + 0.22, questionTopY, 0.022]}
              fontSize={FORM_QUESTION_FONT}
              maxWidth={innerWidth}
              lineHeight={1.18}
              anchorX="left"
              anchorY="top"
              outlineWidth={0.008}
              outlineColor="#05070d"
            >
              {layout.questionText}
              <meshBasicMaterial color={OBS_CREAM_TEXT} toneMapped={false} />
            </Text>
          ) : (
            <Text position={[-width / 2 + 0.22, 0.09, 0.022]} fontSize={FORM_HINT_FONT} maxWidth={innerWidth} anchorX="left" anchorY="middle">
              {formPanelHint(object)}
              <meshBasicMaterial color={OBS_MUTED_TEXT} toneMapped={false} />
            </Text>
          )}
          {required && !answered && (
            <Text position={[width / 2 - 0.22, badgeY, 0.022]} fontSize={FORM_HINT_FONT} anchorX="right" anchorY="middle">
              needed
              <meshBasicMaterial color="#fdba74" toneMapped={false} />
            </Text>
          )}
          {answered && (
            <Text position={[width / 2 - 0.22, badgeY, 0.022]} fontSize={FORM_HINT_FONT} anchorX="right" anchorY="middle">
              ✓ answered
              <meshBasicMaterial color={OBS_GOLD_BADGE} toneMapped={false} />
            </Text>
          )}
        </TextLoadGuard>
      </group>

      {/* Long-choice option cards (1 column or 2 balanced columns for 6+ options) */}
      {isChoice && layout.rows.map(row => {
        const hovered = hoverRow === row.key
        const cardW = row.width ?? (width - 0.4)
        const cardX = row.x ?? 0
        return (
          <group
            key={row.key}
            position={[cardX, row.y, 0.044]}
            onClick={(event) => {
              if (!isFieldCurrentlyActive(getPlayerAvatarPose()?.position)) return
              event.stopPropagation()
              const option = object.options?.[Number(row.key.split('-')[0])]
              if (option) toggleOption(option.value)
            }}
            onPointerOver={(event) => {
              if (!canClickInteract || !isFieldCurrentlyActive(getPlayerAvatarPose()?.position)) return
              event.stopPropagation()
              setHoverRow(row.key)
              playSound('buttonHover')
            }}
            onPointerOut={() => setHoverRow(null)}
          >
            <mesh>
              <boxGeometry args={[cardW, row.height, 0.026]} />
              <meshStandardMaterial
                color={row.selected ? OBS_CARD_SELECTED : hovered ? OBS_CARD_HOVER : OBS_CARD_IDLE}
                roughness={0.62}
                metalness={0.18}
              />
            </mesh>
            {/* Thin bronze/gold left accent bar on selected or hovered option */}
            <mesh position={[-cardW / 2 + 0.03, 0, 0.018]}>
              <boxGeometry args={[0.04, row.height - 0.04, 0.012]} />
              <meshBasicMaterial color={row.selected ? OBS_GOLD_BADGE : hovered ? accent : OBS_BRONZE_DARK} toneMapped={false} />
            </mesh>
            {/* Radio circle (turned a quarter so its round face looks at the player) or checkbox square */}
            <mesh
              position={[-cardW / 2 + 0.24, 0, 0.022]}
              rotation={object.type === 'multiselect' ? [0, 0, 0] : [Math.PI / 2, 0, 0]}
            >
              {object.type === 'multiselect' ? <boxGeometry args={[0.18, 0.18, 0.024]} /> : <cylinderGeometry args={[0.09, 0.09, 0.024, 24]} />}
              <meshStandardMaterial
                color={row.selected ? OBS_GOLD_BADGE : OBS_SLATE_WELL}
                emissive={row.selected ? OBS_GOLD_BADGE : '#000000'}
                emissiveIntensity={row.selected ? 0.85 : 0}
              />
            </mesh>
            <TextLoadGuard>
              <Text
                position={[-cardW / 2 + 0.44, 0, 0.026]}
                fontSize={FORM_OPTION_FONT}
                maxWidth={Math.max(0.6, cardW - 0.56)}
                lineHeight={1.15}
                anchorX="left"
                anchorY="middle"
                outlineWidth={0.008}
                outlineColor="#05070d"
              >
                {row.label}
                <meshBasicMaterial color={row.selected ? '#ffffff' : OBS_CREAM_TEXT} toneMapped={false} />
              </Text>
            </TextLoadGuard>
          </group>
        )
      })}

      {/* Recessed slate text well */}
      {object.type === 'text' && (
        <group position={[0, layout.bodyHeight / 2, 0.042]}>
          <mesh position={[0, 0, -0.004]}>
            <boxGeometry args={[width - 0.32, Math.max(0.46, layout.bodyHeight - 0.16), 0.018]} />
            <meshStandardMaterial color={OBS_BRONZE_FRAME} metalness={0.62} roughness={0.4} opacity={0.9} />
          </mesh>
          <mesh position={[0, 0, 0.004]}>
            <boxGeometry args={[width - 0.38, Math.max(0.4, layout.bodyHeight - 0.22), 0.018]} />
            <meshStandardMaterial color={OBS_SLATE_WELL} roughness={0.8} metalness={0.08} />
          </mesh>
          <TextLoadGuard>
            <Text
              position={[-width / 2 + 0.28, 0, 0.02]}
              fontSize={FORM_VALUE_FONT}
              maxWidth={width - 0.56}
              lineHeight={1.18}
              anchorX="left"
              anchorY="middle"
              outlineWidth={0.008}
              outlineColor="#05070d"
            >
              {formAnswerText(object.value) || formPanelPlaceholder(object, isTouch)}
              <meshBasicMaterial color={answered ? OBS_CREAM_TEXT : OBS_MUTED_TEXT} toneMapped={false} />
            </Text>
          </TextLoadGuard>
        </group>
      )}

      {/* Observatory brass-and-slate slider */}
      {object.type === 'slider' && (
        <group
          position={[0, layout.bodyHeight / 2, 0.046]}
          onPointerDown={(event) => {
            if (!canClickInteract || !isFieldCurrentlyActive(getPlayerAvatarPose()?.position)) return
            event.stopPropagation()
            try { (event.target as unknown as { setPointerCapture?: (id: number) => void }).setPointerCapture?.(event.pointerId) } catch {}
            setDragging(true)
            updateSlider(event)
            playSound('modeSwitch')
          }}
          onPointerMove={(event) => { if (dragging) { event.stopPropagation(); updateSlider(event) } }}
          onPointerUp={(event) => {
            if (!dragging) return
            event.stopPropagation()
            try { (event.target as unknown as { releasePointerCapture?: (id: number) => void }).releasePointerCapture?.(event.pointerId) } catch {}
            setDragging(false)
          }}
          onPointerCancel={(event) => {
            if (!dragging) return
            event.stopPropagation()
            try { (event.target as unknown as { releasePointerCapture?: (id: number) => void }).releasePointerCapture?.(event.pointerId) } catch {}
            setDragging(false)
          }}
        >
          <mesh position={[0, 0, -0.01]} visible={false}>
            <boxGeometry args={[width, layout.bodyHeight, 0.1]} />
            <meshBasicMaterial />
          </mesh>
          <mesh position={[0, -0.1, 0]}>
            <boxGeometry args={[sliderTrack, 0.085, 0.036]} />
            <meshStandardMaterial color={OBS_SLATE_WELL} roughness={0.75} />
          </mesh>
          <mesh position={[-sliderTrack / 2 + (sliderTrack * progress) / 2, -0.1, 0.018]}>
            <boxGeometry args={[Math.max(0.05, sliderTrack * progress), 0.072, 0.042]} />
            <meshStandardMaterial color={OBS_GOLD_BADGE} emissive={OBS_GOLD_BADGE} emissiveIntensity={0.55} />
          </mesh>
          {Array.from({ length: steps }, (_, index) => (
            <mesh key={index} position={[-sliderTrack / 2 + (sliderTrack * index) / Math.max(1, steps - 1), -0.1, 0.026]}>
              <boxGeometry args={[0.026, 0.21, 0.024]} />
              <meshStandardMaterial color={OBS_BRONZE_FRAME} metalness={0.65} roughness={0.35} />
            </mesh>
          ))}
          <mesh position={[-sliderTrack / 2 + sliderTrack * progress, -0.1, 0.054]}>
            <boxGeometry args={[0.2, 0.34, 0.09]} />
            <meshStandardMaterial color="#fef08a" emissive={OBS_GOLD_BADGE} emissiveIntensity={0.9} metalness={0.65} roughness={0.28} />
          </mesh>
          <TextLoadGuard>
            <Text position={[0, 0.29, 0.026]} fontSize={0.32} anchorX="center" anchorY="middle" outlineWidth={0.01} outlineColor="#05070d">
              {String(current)}
              <meshBasicMaterial color={OBS_CREAM_TEXT} toneMapped={false} />
            </Text>
            <Text position={[-sliderTrack / 2, -0.4, 0.026]} fontSize={0.15} anchorX="left" anchorY="middle">
              {String(min)}
              <meshBasicMaterial color={OBS_MUTED_TEXT} toneMapped={false} />
            </Text>
            <Text position={[sliderTrack / 2, -0.4, 0.026]} fontSize={0.15} anchorX="right" anchorY="middle">
              {String(max)}
              <meshBasicMaterial color={OBS_MUTED_TEXT} toneMapped={false} />
            </Text>
          </TextLoadGuard>
        </group>
      )}
    </group>
  )
}
