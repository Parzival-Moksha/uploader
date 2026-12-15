'use client'
// Forms v3 (Architect, 14 Dec 2026): a Google Form field drawn as a Forged panel. Sandstone frame, gold edge, a dark
// umber plate with cream text at twice the old size, a REQUIRED / OPTIONAL badge, and a base you can count on: the
// panel's origin is its bottom edge, so long answers grow UPWARD (never into the floor). Layout numbers live in
// lib/form-field-panel.ts so the hall's data and this panel agree on the height.
// Text-like fields open the Oasis's dialog on E or a click; option rows are clickable (a dropdown picks one, a checkbox
// list toggles each row on its own); a slider drags.

import { Text } from '@react-three/drei'
import type { ThreeEvent } from '@react-three/fiber'
import { useRef, useState } from 'react'
import * as THREE from 'three'
import { useOasisStore } from '@/store/oasisStore'
import { useAudioManager } from '@/lib/audio-manager'
import type { SpatialWebObject } from '@/lib/spatial-web'
import {
  FORM_BADGE_FONT,
  FORM_HINT_FONT,
  FORM_OPTION_FONT,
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

export function isFormFieldPanel(object: SpatialWebObject): boolean {
  return object.visualStyle === 'forged-field'
    && (object.type === 'text' || object.type === 'select' || object.type === 'multiselect' || object.type === 'slider')
}

function playSound(event: 'select' | 'buttonClick' | 'buttonHover' | 'modeSwitch') {
  try {
    useAudioManager.getState().play(event)
  } catch {}
}

export function SpatialFormField3D({ object, accent, canClickInteract, runInteraction, interactionHint }: {
  object: SpatialWebObject
  accent: string
  canClickInteract: boolean
  runInteraction: () => void
  interactionHint: boolean
}) {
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
      {/* Frame, then plate. Both span 0..height above the base. */}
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

      {/* Header: the badge and what to do. */}
      <group position={[0, layout.headerY, 0.04]}>
        <mesh position={[-width / 2 + 0.85, 0.29, 0]}>
          <boxGeometry args={[1.3, 0.26, 0.03]} />
          <meshStandardMaterial color={required ? REQUIRED_COLOR : OPTIONAL_COLOR} roughness={0.55} />
        </mesh>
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
      </group>

      {/* Body. */}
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
            {/* Round for one choice, square for ticks. */}
            <mesh position={[-width / 2 + 0.43, 0, 0.03]}>
              {object.type === 'multiselect' ? <boxGeometry args={[0.22, 0.22, 0.03]} /> : <cylinderGeometry args={[0.12, 0.12, 0.03, 20]} />}
              <meshStandardMaterial color={row.selected ? '#fbbf24' : '#120d09'} emissive={row.selected ? '#fbbf24' : '#000000'} emissiveIntensity={row.selected ? 0.8 : 0} />
            </mesh>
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
          </group>
        )
      })}

      {object.type === 'text' && (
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
        </group>
      )}
    </group>
  )
}
