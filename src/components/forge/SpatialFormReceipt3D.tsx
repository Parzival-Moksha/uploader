'use client'
// Forms v3 (Architect, 14 Dec 2026): the receipt a Google Form world shows after Send. A Forged plate, left-aligned, at
// the panels' larger type: what Google said in gold, then a Question column (sage) beside an Answer column (cream).
// Before Send (or when a Required question is missing) it shows the plain line the store wrote. Origin = bottom edge.

import { Text } from '@react-three/drei'
import type { SpatialWebObject } from '@/lib/spatial-web'
import {
  RECEIPT_FONT,
  RECEIPT_TITLE_FONT,
  RECEIPT_WIDTH,
  formAnswerText,
  formReceiptLayout,
} from '@/lib/form-field-panel'
import { FORGED_CREAM, FORGED_FRAME, FORGED_MUTED, FORGED_PLATE } from './SpatialFormField3D'

const QUESTION_COLOR = '#9bc47a'
const GOLD_TEXT = '#f2c25b'

export function isFormReceipt(object: SpatialWebObject): boolean {
  return object.visualStyle === 'form-receipt' && object.type === 'output'
}

export function SpatialFormReceipt3D({ object }: { object: SpatialWebObject }) {
  const width = object.width ?? RECEIPT_WIDTH
  const rows = object.receiptRows ?? []
  const status = rows.length > 0 ? (object.receiptStatus ?? '') : ''
  const layout = formReceiptLayout(rows, status, width)
  const plain = rows.length === 0 ? formAnswerText(object.value) : ''
  // A plain line (before Send, or the Required note) sits on a short plate.
  const plainHeight = plain ? Math.max(1.0, 0.5 + plain.split('\n').length * RECEIPT_FONT * 1.4) : 0
  const height = plain ? plainHeight : layout.height
  return (
    <group position={[0, height / 2 - (object.height ?? 1.95) / 2, 0]}>
      <mesh>
        <boxGeometry args={[width + 0.12, height + 0.12, 0.06]} />
        <meshStandardMaterial color={FORGED_FRAME} metalness={0.7} roughness={0.4} emissive={FORGED_FRAME} emissiveIntensity={0.2} />
      </mesh>
      <mesh position={[0, 0, 0.035]}>
        <boxGeometry args={[width, height, 0.04]} />
        <meshStandardMaterial color={FORGED_PLATE} metalness={0.2} roughness={0.6} />
      </mesh>
      <group position={[0, -height / 2, 0.07]}>
        <Text position={[layout.questionX, plain ? height - 0.3 : layout.titleY, 0]} fontSize={RECEIPT_TITLE_FONT} anchorX="left" anchorY="middle" letterSpacing={0.14}>
          RECEIPT
          <meshBasicMaterial color={FORGED_MUTED} toneMapped={false} />
        </Text>
        {plain ? (
          <Text position={[layout.questionX, height - 0.65, 0]} fontSize={RECEIPT_FONT} maxWidth={width - 0.5} lineHeight={1.25} textAlign="left" anchorX="left" anchorY="top">
            {plain}
            <meshBasicMaterial color={FORGED_CREAM} toneMapped={false} />
          </Text>
        ) : (
          <>
            {status ? (
              <Text position={[layout.questionX, layout.statusY + (layout.statusLines > 1 ? (layout.statusLines - 1) * RECEIPT_FONT * 0.62 : 0), 0]} fontSize={RECEIPT_FONT} maxWidth={width - 0.5} lineHeight={1.25} textAlign="left" anchorX="left" anchorY="middle">
                {status}
                <meshBasicMaterial color={GOLD_TEXT} toneMapped={false} />
              </Text>
            ) : null}
            {layout.rows.map((row, index) => (
              <group key={`${index}-${row.question}`}>
                <Text position={[layout.questionX, row.y + RECEIPT_FONT * 0.62, 0]} fontSize={RECEIPT_FONT} maxWidth={layout.questionWidth} lineHeight={1.25} textAlign="left" anchorX="left" anchorY="top">
                  {row.question}
                  <meshBasicMaterial color={QUESTION_COLOR} toneMapped={false} />
                </Text>
                <Text position={[layout.answerX, row.y + RECEIPT_FONT * 0.62, 0]} fontSize={RECEIPT_FONT} maxWidth={layout.answerWidth} lineHeight={1.25} textAlign="left" anchorX="left" anchorY="top">
                  {row.answer}
                  <meshBasicMaterial color={FORGED_CREAM} toneMapped={false} />
                </Text>
              </group>
            ))}
          </>
        )}
      </group>
    </group>
  )
}
