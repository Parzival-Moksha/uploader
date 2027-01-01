'use client'
// Forms v3 (Architect, 14 Dec 2026): the receipt a Google Form world shows after Send. A Forged plate, left-aligned, at
// the panels' larger type: score/status headline in gold, smaller detail below, then Question (sage) beside Answer (cream)
// on desktop — or stacked (answer directly under its question) on narrow phone viewports so the full width fits in view.
// Before Send (or when a Required question is missing) it shows the plain line the store wrote. Origin = bottom edge.

import { Text } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import type { SpatialWebObject } from '@/lib/spatial-web'
import { TextLoadGuard } from './TextLoadGuard'
import {
  RECEIPT_FONT,
  RECEIPT_MAX_ANSWER_CHARS_NARROW,
  RECEIPT_MAX_ANSWER_CHARS_WIDE,
  RECEIPT_MAX_QUESTION_CHARS,
  RECEIPT_MAX_ROWS_NARROW,
  RECEIPT_MAX_ROWS_WIDE,
  RECEIPT_NARROW_VIEWPORT_PX,
  RECEIPT_NARROW_WIDTH,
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
  const viewportWidth = useThree(state => state.size.width)
  const narrow = viewportWidth > 0 && viewportWidth < RECEIPT_NARROW_VIEWPORT_PX
  const width = narrow ? RECEIPT_NARROW_WIDTH : (object.width ?? RECEIPT_WIDTH)
  const rows = object.receiptRows ?? []
  const status = rows.length > 0 ? (object.receiptStatus ?? '') : ''
  const layout = formReceiptLayout(rows, status, width, {
    stacked: narrow,
    maxRows: narrow ? RECEIPT_MAX_ROWS_NARROW : RECEIPT_MAX_ROWS_WIDE,
    maxAnswerChars: narrow ? RECEIPT_MAX_ANSWER_CHARS_NARROW : RECEIPT_MAX_ANSWER_CHARS_WIDE,
    maxQuestionChars: RECEIPT_MAX_QUESTION_CHARS,
    ...(!narrow ? { maxQuestionLines: 2, maxAnswerLines: 2 } : {}),
  })
  const plain = rows.length === 0 ? formAnswerText(object.value) : ''
  // A plain line (before Send, or the Required note) sits on a short plate.
  const plainHeight = plain ? Math.max(1.0, 0.5 + plain.split('\n').length * RECEIPT_FONT * 1.4) : 0
  const height = plain ? plainHeight : layout.height
  const textMaxWidth = width - (narrow ? 0.26 : 0.5)
  const rowLineHeight = narrow ? 1.15 : 1.25
  // On phone (< 640px), frame the compact stacked receipt cleanly centered below MENU / MAP / FPS
  // (with a slight +0.22 m right bias for the third-person camera) and +2.0 m closer so both bronze
  // borders, score, note, answers, and overflow footer stay 100% inside 390x844 at readable size.
  // On desktop, bring short receipts +1.05 m closer and ease taller receipts (3 long answers + score)
  // smoothly back toward z = 0 while keeping bottom clear of DONE, so the full top bronze border and
  // RECEIPT title stay cleanly inside 1280x800 from Send without shrinking the font.
  const groupX = narrow ? 0.22 : -0.35
  const desktopZ = Math.max(0, Number((1.05 - Math.max(0, height - 2.65) * 0.65).toFixed(3)))
  const groupY = height / 2 - (object.height ?? 1.95) / 2 + (narrow ? 0.08 : -0.18)
  const groupZ = narrow ? 2.0 : desktopZ
  return (
    <group position={[groupX, groupY, groupZ]}>
      <mesh>
        <boxGeometry args={[width + 0.12, height + 0.12, 0.06]} />
        <meshStandardMaterial color={FORGED_FRAME} metalness={0.7} roughness={0.4} emissive={FORGED_FRAME} emissiveIntensity={0.2} />
      </mesh>
      <mesh position={[0, 0, 0.035]}>
        <boxGeometry args={[width, height, 0.04]} />
        <meshStandardMaterial color={FORGED_PLATE} metalness={0.2} roughness={0.6} />
      </mesh>
      <group position={[0, -height / 2, 0.07]}>
        <TextLoadGuard>
          <Text position={[layout.questionX, plain ? height - 0.3 : layout.titleY, 0]} fontSize={narrow ? 0.125 : RECEIPT_TITLE_FONT} anchorX="left" anchorY="middle" letterSpacing={0.14}>
            RECEIPT
            <meshBasicMaterial color={FORGED_MUTED} toneMapped={false} />
          </Text>
        </TextLoadGuard>
        {plain ? (
          <TextLoadGuard>
            <Text position={[layout.questionX, height - 0.65, 0]} fontSize={narrow ? 0.16 : RECEIPT_FONT} maxWidth={textMaxWidth} lineHeight={1.25} textAlign="left" anchorX="left" anchorY="top">
              {plain}
              <meshBasicMaterial color={FORGED_CREAM} toneMapped={false} />
            </Text>
          </TextLoadGuard>
        ) : (
          <>
            {layout.headline ? (
              <TextLoadGuard>
                <Text position={[layout.questionX, layout.headlineY, 0]} fontSize={layout.headlineFont} maxWidth={textMaxWidth} lineHeight={1.16} textAlign="left" anchorX="left" anchorY="top">
                  {layout.headline}
                  <meshBasicMaterial color={GOLD_TEXT} toneMapped={false} />
                </Text>
              </TextLoadGuard>
            ) : null}
            {layout.note ? (
              <TextLoadGuard>
                <Text position={[layout.questionX, layout.noteY, 0]} fontSize={layout.noteFont} maxWidth={textMaxWidth} lineHeight={narrow ? 1.2 : 1.28} textAlign="left" anchorX="left" anchorY="top">
                  {layout.note}
                  <meshBasicMaterial color={FORGED_MUTED} toneMapped={false} />
                </Text>
              </TextLoadGuard>
            ) : null}
            {layout.rows.map((row, index) => (
              <group key={`${index}-${row.question}`}>
                <TextLoadGuard>
                  <Text position={[layout.questionX, row.questionY, 0]} fontSize={layout.questionFont} maxWidth={layout.questionWidth} lineHeight={rowLineHeight} textAlign="left" anchorX="left" anchorY="top">
                    {row.question}
                    <meshBasicMaterial color={QUESTION_COLOR} toneMapped={false} />
                  </Text>
                </TextLoadGuard>
                <TextLoadGuard>
                  <Text position={[layout.answerX, row.answerY, 0]} fontSize={layout.answerFont} maxWidth={layout.answerWidth} lineHeight={rowLineHeight} textAlign="left" anchorX="left" anchorY="top">
                    {row.answer}
                    <meshBasicMaterial color={FORGED_CREAM} toneMapped={false} />
                  </Text>
                </TextLoadGuard>
              </group>
            ))}
            {layout.moreLabel ? (
              <TextLoadGuard>
                <Text position={[layout.questionX, layout.moreY, 0]} fontSize={layout.noteFont} maxWidth={textMaxWidth} lineHeight={1.2} textAlign="left" anchorX="left" anchorY="top">
                  {layout.moreLabel}
                  <meshBasicMaterial color={FORGED_MUTED} toneMapped={false} />
                </Text>
              </TextLoadGuard>
            ) : null}
          </>
        )}
      </group>
    </group>
  )
}
