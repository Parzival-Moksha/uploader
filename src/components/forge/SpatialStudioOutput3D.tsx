'use client'
// ░▒▓ THE STUDIO'S OUTPUT PANELS IN THE PLATE SYSTEM — Architect, 1 Dec: "the last off-style things are BLUE panels at the
// back centre: the big screen's face (studio-screen, 'Your video plays here') and a new light-blue panel just right of
// it [Tyler's Upload text]. Please draw the spatial 'output' panels in the plate system: face ink-teal #10262a
// (emissive 0.18), brass bezel 0.045, the header like a plate's; when a video plays it fills the face."
// A Studio output (formId 'studio') is a StudioPlate standing straight (no lectern tilt), its header the label, its
// value as cream lines on the face. Plates are drawn for about a metre, so a big one (the 7.8 x 4 m screen) is drawn
// at 1.2 m tall and scaled up whole: its header, bezel and rivets grow with it.

import { Text } from '@react-three/drei'
import { useState } from 'react'
import * as THREE from 'three'
import type { SpatialWebObject } from '@/lib/spatial-web'
import { plateLayout } from '@/lib/studio/drum'
import { StudioPlate } from './StudioPlate'
import { fitOutputFont, OUTPUT_LINE_HEIGHT } from '@/lib/studio/output-text-fit'

const FONT = '/fonts/inter-latin-700.woff'
const ONE_SIDED = { side: THREE.FrontSide } as unknown as Record<string, never>
const CREAM = '#f5e6c8'
const PLATE_UNIT_H = 1.2
/** An output panel's height before its scale, whatever its text (the line count only sets the type smaller). */
export const OUTPUT_PANEL_H = 1.6

export function isStudioOutput(object: SpatialWebObject): boolean {
  return object.type === 'output' && object.formId === 'studio'
}

export function SpatialStudioOutput3D({ object, accent }: { object: SpatialWebObject; accent: string }) {
  const maxLines = object.id === 'studio-result-text' ? 16 : 9
  const lines = typeof object.value === 'string' && object.value.trim() ? object.value.split('\n').filter(Boolean).slice(0, maxLines) : []
  const width = object.width ?? 2.6
  // Architect, 9 Dec (still 011041): a panel that grew with its lines (0.5 + 0.16 a line) climbed out of its wall, its
  // header behind the wall's brass rail. It keeps the size it was hung at; more lines set smaller instead.
  const height = object.height ?? (object.id === 'studio-result-text' ? 2.2 : OUTPUT_PANEL_H)
  const k = Math.max(1, height / PLATE_UNIT_H)
  const w = width / k
  const h = height / k
  const layout = plateLayout(h, w, object.label || '')
  const faceW = w - 0.14
  const textW = faceW - 0.08
  const textH = layout.faceHalf * 2 - 0.04
  // Sized to the wrapped rows (a long chapter wraps), then measured: if the laid-out block still runs past the face,
  // it shrinks to fit (Merge Kid's hold). The clip keeps anything left over on the face.
  const text = lines.join('\n')
  const estimate = fitOutputFont(lines, textW, textH)
  // The measured correction belongs to one text on one face (Merge Kid): new words or a new size start from the estimate
  // again, and a sync of an older layout (other text or another size) is ignored.
  const fitKey = `${textW.toFixed(4)}|${textH.toFixed(4)}|${text}`
  const [fix, setFix] = useState<{ key: string; scale: number }>({ key: fitKey, scale: 1 })
  const fontSize = Math.max(0.02, estimate * (fix.key === fitKey ? fix.scale : 1))
  const onSync = (troika: { text?: string; fontSize?: number; textRenderInfo?: { blockBounds?: number[] } }) => {
    if (troika.text !== text || Math.abs((troika.fontSize ?? 0) - fontSize) > 1e-6) return
    const b = troika.textRenderInfo?.blockBounds
    const tall = b ? b[3] - b[1] : 0
    if (tall > textH * 1.001) {
      const scale = (fix.key === fitKey ? fix.scale : 1) * (textH / tall) * 0.98
      setFix({ key: fitKey, scale })
    }
  }
  return (
    <group scale={[k, k, k]}>
      <StudioPlate fixedBoard width={w} height={h} accent={accent} title={object.label || ''} tilt={false}>
        {lines.length > 0 && (
          <Text font={FONT} {...ONE_SIDED} position={[-faceW / 2 + 0.04, layout.faceHalf - 0.02, 0.002]} fontSize={fontSize} lineHeight={OUTPUT_LINE_HEIGHT} maxWidth={textW} overflowWrap="break-word" clipRect={[-0.01, -textH, textW + 0.01, 0.01]} onSync={onSync} color={CREAM} anchorX="left" anchorY="top">
            {text}
          </Text>
        )}
      </StudioPlate>
    </group>
  )
}
