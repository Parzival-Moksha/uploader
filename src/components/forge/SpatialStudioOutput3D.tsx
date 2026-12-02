'use client'
// ░▒▓ THE STUDIO'S OUTPUT PANELS IN THE PLATE SYSTEM — Architect, 1 Dec: "the last off-style things are BLUE panels at the
// back centre: the big screen's face (studio-screen, 'Your video plays here') and a new light-blue panel just right of
// it [Tyler's Upload text]. Please draw the spatial 'output' panels in the plate system: face ink-teal #10262a
// (emissive 0.18), brass bezel 0.045, the header like a plate's; when a video plays it fills the face."
// A Studio output (formId 'studio') is a StudioPlate standing straight (no lectern tilt), its header the label, its
// value as cream lines on the face. Plates are drawn for about a metre, so a big one (the 7.8 x 4 m screen) is drawn
// at 1.2 m tall and scaled up whole: its header, bezel and rivets grow with it.

import { Text } from '@react-three/drei'
import * as THREE from 'three'
import type { SpatialWebObject } from '@/lib/spatial-web'
import { plateLayout } from '@/lib/studio/drum'
import { StudioPlate } from './StudioPlate'

const FONT = '/fonts/inter-latin-700.woff'
const ONE_SIDED = { side: THREE.FrontSide } as unknown as Record<string, never>
const CREAM = '#f5e6c8'
const PLATE_UNIT_H = 1.2

export function isStudioOutput(object: SpatialWebObject): boolean {
  return object.type === 'output' && object.formId === 'studio'
}

export function SpatialStudioOutput3D({ object, accent }: { object: SpatialWebObject; accent: string }) {
  const lines = typeof object.value === 'string' && object.value.trim() ? object.value.split('\n').slice(0, 9) : []
  const width = object.width ?? 2.6
  const height = object.height ?? Math.max(1.05, 0.5 + lines.length * 0.16)
  const k = Math.max(1, height / PLATE_UNIT_H)
  const w = width / k
  const h = height / k
  const layout = plateLayout(h, w, object.label || '')
  const faceW = w - 0.14
  const fontSize = Math.min(0.075, (layout.faceHalf * 2 - 0.04) / Math.max(6, lines.length * 1.3))
  return (
    <group scale={[k, k, k]}>
      <StudioPlate width={w} height={h} accent={accent} title={object.label || ''} tilt={false}>
        {lines.length > 0 && (
          <Text font={FONT} {...ONE_SIDED} position={[-faceW / 2 + 0.04, layout.faceHalf - 0.02, 0.002]} fontSize={fontSize} lineHeight={1.3} maxWidth={faceW - 0.08} color={CREAM} anchorX="left" anchorY="top">
            {lines.join('\n')}
          </Text>
        )}
      </StudioPlate>
    </group>
  )
}
