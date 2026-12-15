// Forms v3 (Architect, 14 Dec 2026): the layout of a Forged form-field panel, as pure numbers so the hall's data and the
// 3D panel agree on how tall it is. The panel's origin is its BOTTOM edge: more text only adds height upward, so a long
// answer never sinks into the floor or slides under the gate.
import type { SpatialWebObject } from './spatial-web'

/** About 30% narrower than the old 4.8 m panel. */
export const FORM_PANEL_WIDTH = 3.4
/** Twice the old value text (0.095). */
export const FORM_VALUE_FONT = 0.19
export const FORM_OPTION_FONT = 0.15
export const FORM_HINT_FONT = 0.12
export const FORM_BADGE_FONT = 0.11
const PAD = 0.2
const HEADER_HEIGHT = 0.74
const OPTION_GAP = 0.07
const LINE_HEIGHT = 1.22
/** Average glyph width as a share of the font size (troika's default font). */
const GLYPH_WIDTH = 0.52

export type FormPanelObject = Pick<SpatialWebObject, 'type' | 'value' | 'options' | 'placeholder' | 'required' | 'inputKind' | 'min' | 'max'>

export interface FormPanelRow {
  key: string
  label: string
  selected: boolean
  /** Centre height above the panel's bottom. */
  y: number
  height: number
  lines: number
}

export interface FormPanelLayout {
  width: number
  height: number
  /** Bottom of the header (badge + hint) above the base. */
  headerY: number
  /** Height of the body (value area or option rows). */
  bodyHeight: number
  /** The value text's centre above the base (text-like fields). */
  valueY: number
  valueLines: number
  rows: FormPanelRow[]
}

export function charsPerLine(widthMetres: number, fontSize: number): number {
  return Math.max(6, Math.floor(widthMetres / (fontSize * GLYPH_WIDTH)))
}

/** How many lines a word-wrapped text takes at n characters a line (a long word breaks). */
export function wrappedLineCount(text: string, perLine: number): number {
  if (!text) return 1
  let lines = 0
  for (const paragraph of text.split('\n')) {
    let current = 0
    let count = 1
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      let remaining = word.length
      while (remaining > perLine) {
        if (current > 0) { count += 1; current = 0 }
        remaining -= perLine
        count += 1
      }
      const need = current === 0 ? remaining : current + 1 + remaining
      if (need > perLine) { count += 1; current = remaining } else { current = need }
    }
    lines += count
  }
  return lines
}

export function formAnswerText(value: SpatialWebObject['value']): string {
  if (Array.isArray(value)) return value.join(', ')
  if (value === null || value === undefined) return ''
  return String(value)
}

/** What the panel says to do while it is empty. */
export function formPanelHint(object: Pick<SpatialWebObject, 'type' | 'inputKind'>): string {
  if (object.type === 'multiselect') return 'Pick any that apply'
  if (object.type === 'select') return 'Pick one'
  if (object.type === 'slider') return 'Slide to your answer'
  if (object.inputKind === 'date') return 'Type a date'
  if (object.inputKind === 'time') return 'Type a time'
  if (object.inputKind === 'paragraph') return 'Write your answer'
  return 'Type your answer'
}

export function formPanelPlaceholder(object: Pick<SpatialWebObject, 'inputKind' | 'placeholder'>): string {
  if (object.inputKind === 'date') return 'YYYY-MM-DD'
  if (object.inputKind === 'time') return 'HH:MM'
  return 'Press E or click to answer'
}

export function formPanelLayout(object: FormPanelObject, width = FORM_PANEL_WIDTH): FormPanelLayout {
  const inner = width - PAD * 2
  let bodyHeight: number
  let valueLines = 1
  let rows: FormPanelRow[] = []
  if (object.type === 'select' || object.type === 'multiselect') {
    const chosen = Array.isArray(object.value) ? object.value : object.value ? [String(object.value)] : []
    const perLine = charsPerLine(inner - 0.7, FORM_OPTION_FONT)
    const heights = (object.options ?? []).map(option => {
      const lines = wrappedLineCount(option.label, perLine)
      return { option, lines, height: lines * FORM_OPTION_FONT * LINE_HEIGHT + 0.22 }
    })
    const total = heights.reduce((sum, entry) => sum + entry.height + OPTION_GAP, 0) - (heights.length ? OPTION_GAP : 0)
    bodyHeight = Math.max(0.6, total + PAD * 2)
    let cursor = bodyHeight - PAD
    rows = heights.map((entry, index) => {
      const y = cursor - entry.height / 2
      cursor -= entry.height + OPTION_GAP
      return {
        key: `${index}-${entry.option.value}`,
        label: entry.option.label,
        selected: chosen.includes(entry.option.value),
        y,
        height: entry.height,
        lines: entry.lines,
      }
    })
  } else if (object.type === 'slider') {
    bodyHeight = 1.15
  } else {
    const text = formAnswerText(object.value) || formPanelPlaceholder(object)
    valueLines = wrappedLineCount(text, charsPerLine(inner, FORM_VALUE_FONT))
    const minLines = object.inputKind === 'paragraph' ? 3 : 1
    bodyHeight = Math.max(minLines, valueLines) * FORM_VALUE_FONT * LINE_HEIGHT + PAD * 2
  }
  const height = bodyHeight + HEADER_HEIGHT
  return {
    width,
    height,
    headerY: bodyHeight,
    bodyHeight,
    valueY: bodyHeight - PAD - FORM_VALUE_FONT * LINE_HEIGHT * 0.5,
    valueLines,
    rows,
  }
}

// ---- Receipt (Forms v3): a table of Question | Answer, left-aligned, at the panel's larger type ----

export const RECEIPT_WIDTH = 6.6
export const RECEIPT_FONT = 0.17
export const RECEIPT_TITLE_FONT = 0.13
const RECEIPT_PAD = 0.25
const RECEIPT_QUESTION_SHARE = 0.4
const RECEIPT_LINE = 1.25 // line height in fonts
const RECEIPT_ROW_GAP = 0.12

export interface FormReceiptRowLayout {
  question: string
  answer: string
  /** Centre of the row's first line, measured from the panel's bottom edge. */
  y: number
  height: number
}

export interface FormReceiptLayout {
  width: number
  height: number
  titleY: number
  statusY: number
  statusLines: number
  questionX: number
  answerX: number
  questionWidth: number
  answerWidth: number
  rows: FormReceiptRowLayout[]
}

export function formReceiptLayout(
  rows: ReadonlyArray<{ question: string; answer: string }>,
  status: string,
  width = RECEIPT_WIDTH,
): FormReceiptLayout {
  const inner = width - RECEIPT_PAD * 2
  const questionWidth = inner * RECEIPT_QUESTION_SHARE - 0.1
  const answerWidth = inner * (1 - RECEIPT_QUESTION_SHARE) - 0.1
  const lineHeight = RECEIPT_FONT * RECEIPT_LINE
  const heights = rows.map(row => {
    const lines = Math.max(
      wrappedLineCount(row.question, charsPerLine(questionWidth, RECEIPT_FONT)),
      wrappedLineCount(row.answer, charsPerLine(answerWidth, RECEIPT_FONT)),
    )
    return lines * lineHeight + RECEIPT_ROW_GAP
  })
  const statusLines = status ? wrappedLineCount(status, charsPerLine(inner, RECEIPT_FONT)) : 0
  const statusHeight = statusLines > 0 ? statusLines * lineHeight + 0.14 : 0
  const bodyHeight = heights.reduce((sum, value) => sum + value, 0)
  const height = RECEIPT_PAD + bodyHeight + statusHeight + 0.5 + RECEIPT_PAD * 0.5
  // Top-down from the title: title strip, status, then rows.
  let cursor = height - RECEIPT_PAD * 0.5 - 0.25
  const titleY = cursor
  cursor -= 0.25
  const statusY = cursor - (statusLines > 0 ? lineHeight / 2 : 0)
  cursor -= statusHeight
  const laid = rows.map((row, index) => {
    const y = cursor - lineHeight / 2
    cursor -= heights[index]
    return { question: row.question, answer: row.answer, y, height: heights[index] }
  })
  return {
    width,
    height,
    titleY,
    statusY,
    statusLines,
    questionX: -width / 2 + RECEIPT_PAD,
    answerX: -width / 2 + RECEIPT_PAD + inner * RECEIPT_QUESTION_SHARE,
    questionWidth,
    answerWidth,
    rows: laid,
  }
}
