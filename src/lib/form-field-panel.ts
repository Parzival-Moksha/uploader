// Forms v3 (Architect, 14 Dec 2026): the layout of a Forged form-field panel, as pure numbers so the hall's data and the
// 3D panel agree on how tall it is. The panel's origin is its BOTTOM edge: more text only adds height upward, so a long
// answer never sinks into the floor or slides under the gate.
import type { SpatialWebObject } from './spatial-web'

/** About 30% narrower than the old 4.8 m panel. */
export const FORM_PANEL_WIDTH = 3.4
/** Twice the old value text (0.095). */
export const FORM_VALUE_FONT = 0.19
export const FORM_QUESTION_FONT = 0.205
export const FORM_OPTION_FONT = 0.15
export const FORM_HINT_FONT = 0.12
export const FORM_BADGE_FONT = 0.11
const PAD = 0.2
const HEADER_HEIGHT = 0.74
const QUESTION_LINE_HEIGHT = 1.18
const QUESTION_MAX_LINES = 2
const OPTION_GAP = 0.07
const LINE_HEIGHT = 1.22
/** Average glyph width as a share of the font size (troika's default font). */
const GLYPH_WIDTH = 0.52

export type FormPanelObject = Pick<SpatialWebObject, 'type' | 'value' | 'options' | 'placeholder' | 'required' | 'inputKind' | 'min' | 'max'> & {
  label?: string
}

export interface FormPanelLayoutOptions {
  /** Observatory panels show the question itself inside the header (up to 2 lines) so it stays readable at any phone distance. */
  showQuestion?: boolean
}

export interface FormPanelRow {
  key: string
  label: string
  selected: boolean
  /** Centre x offset within the panel (0 for single-column, ±colOffset for 2-column long-choice panels). */
  x?: number
  /** Row card width (defaults to panel width - 0.4). */
  width?: number
  /** Centre height above the panel's bottom. */
  y: number
  height: number
  lines: number
}

export interface FormPanelLayout {
  width: number
  height: number
  /** Height of the header block above the body (grows cleanly when an Observatory panel displays a 1-2 line question). */
  headerHeight: number
  /** Bottom of the header (badge + hint/question) above the base. */
  headerY: number
  /** Height of the body (value area or option rows). */
  bodyHeight: number
  /** The value text's centre above the base (text-like fields). */
  valueY: number
  valueLines: number
  /** Wrapped question text shown inside Observatory panels (empty for legacy panels). */
  questionText: string
  questionLines: number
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

export function formPanelPlaceholder(object: Pick<SpatialWebObject, 'inputKind' | 'placeholder'>, touch = false): string {
  if (object.inputKind === 'date') return 'YYYY-MM-DD'
  if (object.inputKind === 'time') return 'HH:MM'
  return touch ? 'Tap to answer' : 'Press E or click to answer'
}

/** Wraps a question label for an Observatory panel header using Inter glyph metrics, capped to maxLines with word-boundary ellipsis. */
export function wrapPanelQuestion(
  label: string,
  maxWidth: number,
  fontSize = FORM_QUESTION_FONT,
  maxLines = QUESTION_MAX_LINES,
): { text: string; lines: number } {
  const clean = label.replace(/\s+/g, ' ').trim()
  if (!clean) return { text: '', lines: 0 }
  const limit = maxWidth * 2816 * 0.94 / fontSize
  const spaceAdv = INTER_ADVANCE[0]
  const ellipsisAdv = receiptAdvance('…')
  const measure = (s: string) => {
    let total = 0
    for (const ch of s) total += receiptAdvance(ch)
    return total
  }
  const splitLongWord = (word: string): string[] => {
    if (measure(word) <= limit) return [word]
    const chunks: string[] = []
    let cur = ''
    let adv = 0
    for (const ch of word) {
      const next = receiptAdvance(ch)
      if (adv + next > limit && cur) {
        chunks.push(cur)
        cur = ch
        adv = next
      } else {
        cur += ch
        adv += next
      }
    }
    if (cur) chunks.push(cur)
    return chunks
  }

  const tokens = clean.split(' ').flatMap(splitLongWord)
  const lines: string[] = []
  let current = ''
  let currentAdv = 0
  let truncated = false

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]
    const tokenAdv = measure(token)
    if (!current) {
      current = token
      currentAdv = tokenAdv
      continue
    }
    if (currentAdv + spaceAdv + tokenAdv <= limit) {
      current += ` ${token}`
      currentAdv += spaceAdv + tokenAdv
      continue
    }
    if (lines.length + 1 >= maxLines) {
      truncated = true
      break
    }
    lines.push(current)
    current = token
    currentAdv = tokenAdv
  }
  if (current) lines.push(current)

  if (truncated && lines.length > 0) {
    let last = lines[lines.length - 1].replace(/[,;:.\s]+$/, '')
    while (last.length > 1 && measure(last) + ellipsisAdv > limit) {
      const sp = last.lastIndexOf(' ')
      last = sp > 0 ? last.slice(0, sp).replace(/[,;:.\s]+$/, '') : last.slice(0, -1).replace(/[,;:.\s]+$/, '')
    }
    lines[lines.length - 1] = `${last}…`
  }

  return { text: lines.join('\n'), lines: lines.length }
}

export function formPanelLayout(
  object: FormPanelObject,
  width = FORM_PANEL_WIDTH,
  columns = 1,
  options?: FormPanelLayoutOptions,
): FormPanelLayout {
  const inner = width - PAD * 2
  const cols = columns === 2 && (object.type === 'select' || object.type === 'multiselect') && (object.options?.length ?? 0) >= 6 ? 2 : 1
  let bodyHeight: number
  let valueLines = 1
  let rows: FormPanelRow[] = []
  if (object.type === 'select' || object.type === 'multiselect') {
    const chosen = Array.isArray(object.value) ? object.value : object.value ? [String(object.value)] : []
    const colGap = 0.14
    const cardWidth = cols === 2 ? (inner - colGap) / 2 : inner
    // Preserve exact legacy 1-column wrap width (inner - 0.7) and row padding (+ 0.22) so untagged saved forms never shift.
    const perLine = cols === 2
      ? charsPerLine(Math.max(0.7, cardWidth - 0.62), FORM_OPTION_FONT)
      : charsPerLine(inner - 0.7, FORM_OPTION_FONT)
    const rowPad = cols === 2 ? 0.2 : 0.22
    const entries = (object.options ?? []).map((option, index) => {
      const lines = wrappedLineCount(option.label, perLine)
      return { index, option, lines, height: lines * FORM_OPTION_FONT * LINE_HEIGHT + rowPad }
    })
    if (cols === 2) {
      const rowCount = Math.ceil(entries.length / 2)
      const pairHeights = Array.from({ length: rowCount }, (_, r) => {
        const left = entries[r * 2]
        const right = entries[r * 2 + 1]
        return Math.max(left?.height ?? 0, right?.height ?? 0)
      })
      const total = pairHeights.reduce((sum, h) => sum + h + OPTION_GAP, 0) - (pairHeights.length ? OPTION_GAP : 0)
      bodyHeight = Math.max(0.6, total + PAD * 2)
      let cursor = bodyHeight - PAD
      for (let r = 0; r < rowCount; r += 1) {
        const h = pairHeights[r]
        const y = cursor - h / 2
        cursor -= h + OPTION_GAP
        for (let c = 0; c < 2; c += 1) {
          const entry = entries[r * 2 + c]
          if (!entry) continue
          const x = c === 0 ? -(cardWidth + colGap) / 2 : (cardWidth + colGap) / 2
          rows.push({
            key: `${entry.index}-${entry.option.value}`,
            label: entry.option.label,
            selected: chosen.includes(entry.option.value),
            x,
            width: cardWidth,
            y,
            height: h,
            lines: entry.lines,
          })
        }
      }
    } else {
      const total = entries.reduce((sum, entry) => sum + entry.height + OPTION_GAP, 0) - (entries.length ? OPTION_GAP : 0)
      bodyHeight = Math.max(0.6, total + PAD * 2)
      let cursor = bodyHeight - PAD
      rows = entries.map(entry => {
        const y = cursor - entry.height / 2
        cursor -= entry.height + OPTION_GAP
        return {
          key: `${entry.index}-${entry.option.value}`,
          label: entry.option.label,
          selected: chosen.includes(entry.option.value),
          x: 0,
          width: cardWidth,
          y,
          height: entry.height,
          lines: entry.lines,
        }
      })
    }
  } else if (object.type === 'slider') {
    bodyHeight = 1.15
  } else {
    const text = formAnswerText(object.value) || formPanelPlaceholder(object)
    valueLines = wrappedLineCount(text, charsPerLine(inner, FORM_VALUE_FONT))
    const minLines = object.inputKind === 'paragraph' ? 3 : 1
    bodyHeight = Math.max(minLines, valueLines) * FORM_VALUE_FONT * LINE_HEIGHT + PAD * 2
  }
  let headerHeight = HEADER_HEIGHT
  let questionText = ''
  let questionLines = 0
  if (options?.showQuestion && object.label?.trim()) {
    const wrapped = wrapPanelQuestion(object.label, Math.max(1.2, width - 0.44), FORM_QUESTION_FONT, QUESTION_MAX_LINES)
    if (wrapped.lines > 0) {
      questionText = wrapped.text
      questionLines = wrapped.lines
      // Badge (0.10 top gap + 0.24 badge + 0.07 gap = 0.41) + 1-2 question lines + 0.11 breathing room above body.
      headerHeight = Number((0.41 + questionLines * FORM_QUESTION_FONT * QUESTION_LINE_HEIGHT + 0.11).toFixed(3))
    }
  }
  const height = bodyHeight + headerHeight
  return {
    width,
    height,
    headerHeight,
    headerY: bodyHeight,
    bodyHeight,
    valueY: bodyHeight - PAD - FORM_VALUE_FONT * LINE_HEIGHT * 0.5,
    valueLines,
    questionText,
    questionLines,
    rows,
  }
}

// ---- Receipt (Forms v3): a table of Question | Answer, left-aligned, at the panel's larger type ----

export const RECEIPT_WIDTH = 6.6
export const RECEIPT_NARROW_WIDTH = 3.35
export const RECEIPT_NARROW_VIEWPORT_PX = 640
export const RECEIPT_MAX_ROWS_NARROW = 2
export const RECEIPT_MAX_ROWS_WIDE = 3
export const RECEIPT_MAX_MISSED_LABELS = 2
export const RECEIPT_MAX_ANSWER_CHARS_NARROW = 68
export const RECEIPT_MAX_ANSWER_CHARS_WIDE = 96
export const RECEIPT_MAX_QUESTION_CHARS = 54
export const RECEIPT_FONT = 0.22
export const RECEIPT_HEADLINE_FONT = 0.34
export const RECEIPT_NOTE_FONT = 0.175
export const RECEIPT_TITLE_FONT = 0.15
const RECEIPT_PAD = 0.25
const RECEIPT_QUESTION_SHARE = 0.44
const RECEIPT_LINE = 1.2 // line height in fonts
const RECEIPT_ROW_GAP = 0.12

export interface FormReceiptGradeSummary {
  correctCount?: number
  totalCount?: number
  details?: ReadonlyArray<{ label?: string; correct?: boolean }>
}

/** Cuts long receipt text cleanly at a word boundary with an ellipsis so one essay never blows the 3D plaque off-screen. */
export function truncateReceiptText(text: string, maxChars: number): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!maxChars || clean.length <= maxChars) return clean
  const slice = clean.slice(0, Math.max(1, maxChars - 1))
  const lastSpace = slice.lastIndexOf(' ')
  const cut = lastSpace > maxChars * 0.55 ? slice.slice(0, lastSpace) : slice
  return `${cut.replace(/[,;:.\s]+$/, '')}…`
}

/**
 * Formats a receipt's status as "headline\nnote" so the score or result reads large on line 1
 * ("3 of 4 right", "Just a sample", "Sent to Google Forms") and any detail sits small on its own lines below.
 */
export function formatFormReceiptHeader({
  status,
  grade,
  isSample,
  submitSucceeded,
}: {
  status: string
  grade?: FormReceiptGradeSummary | null
  isSample?: boolean
  submitSucceeded?: boolean
}): string {
  const clean = status.trim()
  if (grade && typeof grade.totalCount === 'number' && grade.totalCount > 0) {
    const correct = grade.correctCount ?? 0
    const headline = `${correct} of ${grade.totalCount} right`
    const allMissed = (grade.details ?? [])
      .filter(detail => detail.correct === false && detail.label)
      .map(detail => truncateReceiptText(detail.label!, 36))
    const lines: string[] = []
    if (allMissed.length > 0) {
      const shown = allMissed.slice(0, RECEIPT_MAX_MISSED_LABELS)
      const extra = allMissed.length - shown.length
      if (extra > 0) {
        lines.push(`Missed: ${shown.join('; ')} (+${extra} more).`)
      } else {
        const joined = shown.join('; ')
        lines.push(`Missed: ${/[.!?…]$/.test(joined) ? joined : `${joined}.`}`)
      }
    } else {
      lines.push('Every answer right.')
    }
    if (isSample) lines.push('Sample only — paste your own Google Form for real answers.')
    return `${headline}\n${lines.join('\n')}`
  }
  if (isSample && submitSucceeded !== false) {
    return 'Just a sample\nNothing was sent — paste your own Google Form to collect real answers.'
  }
  if (submitSucceeded === false) {
    return clean ? `Could not send\n${clean}` : 'Could not send'
  }
  if (!clean) return 'Sent to Google Forms'
  if (clean.length <= 44 && !clean.includes('\n')) return clean
  return `Sent to Google Forms\n${clean}`
}

export interface FormReceiptLayoutOptions {
  /** Narrow/phone viewports stack each answer directly under its question so the full width stays in view. */
  stacked?: boolean
  /** Cap visible rows and append an "and N more" footer when a form has many questions. */
  maxRows?: number
  /** Cap long answers on the 3D plaque (the full text was still sent). */
  maxAnswerChars?: number
  maxQuestionChars?: number
  /** Cap rendered line count per answer/question (word-boundary ellipsis via Inter glyph metrics) so desktop plaques never overflow the top of the viewport. */
  maxAnswerLines?: number
  maxQuestionLines?: number
}

export interface FormReceiptRowLayout {
  question: string
  answer: string
  /** Centre of the row's first line, measured from the panel's bottom edge. */
  y: number
  /** Top edge of the question text (anchorY="top"). */
  questionY: number
  /** Top edge of the answer text (anchorY="top"). */
  answerY: number
  height: number
}

export interface FormReceiptLayout {
  width: number
  height: number
  stacked: boolean
  titleY: number
  /** Top edge of the large headline (anchorY="top"). */
  headline: string
  headlineY: number
  headlineLines: number
  headlineFont: number
  /** Top edge of the small muted note below the headline (anchorY="top"). */
  note: string
  noteY: number
  noteLines: number
  noteFont: number
  questionFont: number
  answerFont: number
  /** Legacy aliases kept for compatibility with callers reading statusY / statusLines. */
  statusY: number
  statusLines: number
  questionX: number
  answerX: number
  questionWidth: number
  answerWidth: number
  rows: FormReceiptRowLayout[]
  hiddenCount: number
  moreLabel: string
  moreY: number
}

// hmtx advances of printable ASCII (U+0020..007E) in public/fonts/inter-regular-400.woff.
// Layout runs before Troika loads the font. Use its 2816 units/em, leaving 4% for shaping.
const INTER_ADVANCE = [
  792, 784, 1136, 1776, 1796, 2288, 1800, 624, 1020, 1020, 1408, 1856, 788, 1296, 776, 1004,
  1760, 1308, 1704, 1792, 1808, 1712, 1756, 1608, 1736, 1756, 776, 788, 1856, 1856, 1856, 1428,
  2636, 1904, 1832, 2048, 2024, 1684, 1652, 2092, 2084, 744, 1528, 1836, 1584, 2504, 2120, 2144,
  1788, 2144, 1800, 1796, 1808, 2088, 1904, 2672, 1808, 1872, 1760, 1020, 1004, 1020, 1320, 1272,
  1400, 1588, 1748, 1572, 1748, 1640, 1016, 1716, 1664, 668, 668, 1532, 668, 2448, 1648, 1680,
  1716, 1716, 1048, 1472, 1024, 1636, 1568, 2288, 1520, 1570, 1524, 1020, 920, 1020, 1856,
]

function receiptAdvance(ch: string): number {
  // Accented Hungarian vowels have their base letter's advance in this font.
  if (ch === '…') return 2312
  if (ch === '—') return 2816
  if (ch === '–') return 1408
  const code = ch.normalize('NFD').charCodeAt(0)
  return INTER_ADVANCE[code - 32] ?? 3 * 2816 // also covers Inter's widest symbol
}

function phoneReceiptText(text: string, width: number, font: number) {
  const limit = width * 2816 * 0.96 / font
  let lines = 0
  // Troika soft-wraps at spaces. A single overwide word also needs hard breaks
  // in the actual string. Preserve paragraph breaks, including empty lines.
  const paragraphs = text.split(/\r\n?|\n/).map(paragraph => {
    lines++
    let used = 0
    return paragraph.split(/\s+/).filter(Boolean).map(word => {
      let advance = 0
      let result = ''
      for (const ch of word) {
        const next = receiptAdvance(ch)
        if (advance + next > limit && advance > 0) {
          if (used > 0) lines++ // the long word starts on a fresh line
          lines++
          result += '\n'
          used = 0
          advance = 0
        }
        advance += next
        result += ch
      }
      if (used > 0) {
        used += INTER_ADVANCE[0]
        if (used + advance > limit) {
          lines++
          used = 0
        }
      }
      used += advance
      return result
    }).join(' ')
  })
  return { text: paragraphs.join('\n'), lines }
}

export function formReceiptLayout(
  rows: ReadonlyArray<{ question: string; answer: string }>,
  status: string,
  width = RECEIPT_WIDTH,
  options: FormReceiptLayoutOptions = {},
): FormReceiptLayout {
  const stacked = options.stacked === true
  const pad = stacked ? 0.13 : RECEIPT_PAD
  const inner = width - pad * 2
  const headlineFont = stacked ? 0.29 : RECEIPT_HEADLINE_FONT
  const noteFont = stacked ? 0.165 : RECEIPT_NOTE_FONT
  const questionFont = stacked ? 0.15 : RECEIPT_FONT
  const answerFont = stacked ? 0.165 : RECEIPT_FONT
  const questionWidth = stacked ? inner : inner * RECEIPT_QUESTION_SHARE - 0.1
  const answerWidth = stacked ? inner : inner * (1 - RECEIPT_QUESTION_SHARE) - 0.1
  const rowLineMult = stacked ? 1.15 : RECEIPT_LINE
  const qLineHeight = questionFont * rowLineMult
  const aLineHeight = answerFont * rowLineMult
  const headlineLineHeight = headlineFont * 1.16
  const noteLineHeight = noteFont * (stacked ? 1.2 : 1.28)
  const titleStep = stacked ? 0.16 : 0.28
  const stackedAnswerGap = 0.02

  const maxRows = options.maxRows && options.maxRows > 0 ? options.maxRows : rows.length
  const visibleSource = rows.slice(0, maxRows).map(row => ({
    question: options.maxQuestionChars ? truncateReceiptText(row.question, options.maxQuestionChars) : row.question,
    answer: options.maxAnswerChars ? truncateReceiptText(row.answer, options.maxAnswerChars) : row.answer,
  }))
  const hiddenCount = Math.max(0, rows.length - visibleSource.length)
  const moreLabel = hiddenCount > 0 ? `and ${hiddenCount} more` : ''

  const measure = (text: string, w: number, font: number, maxLines?: number) => {
    if (maxLines && maxLines > 0) {
      const wrapped = wrapPanelQuestion(text, w, font, maxLines)
      return { text: wrapped.text, lines: Math.max(1, wrapped.lines) }
    }
    return stacked
      ? phoneReceiptText(text, w, font)
      : { text, lines: wrappedLineCount(text, charsPerLine(w, font)) }
  }

  const rowMetrics = visibleSource.map(row => {
    const question = measure(row.question, questionWidth, questionFont, options.maxQuestionLines)
    const answer = measure(row.answer, answerWidth, answerFont, options.maxAnswerLines)
    const qLines = question.lines
    const aLines = answer.lines
    if (stacked) {
      const qHeight = qLines * qLineHeight
      const aHeight = aLines * aLineHeight
      return { question, answer, qHeight, height: qHeight + stackedAnswerGap + aHeight + 0.06 }
    }
    const lines = Math.max(qLines, aLines)
    return { question, answer, qHeight: 0, height: lines * aLineHeight + RECEIPT_ROW_GAP }
  })

  const trimmed = status.trim()
  const nl = trimmed.indexOf('\n')
  const title = measure(nl >= 0 ? trimmed.slice(0, nl).trim() : trimmed, inner, headlineFont)
  const detail = measure(nl >= 0 ? trimmed.slice(nl + 1).trim() : '', inner, noteFont)
  const headline = title.text
  const note = detail.text
  const headlineLines = headline ? title.lines : 0
  const noteLines = note ? detail.lines : 0
  const headlineBlock = headlineLines > 0 ? headlineLines * headlineLineHeight + (stacked ? 0.04 : 0.07) : 0
  const noteBlock = noteLines > 0 ? noteLines * noteLineHeight + (stacked ? 0.07 : 0.14) : (headlineLines > 0 ? 0.1 : 0)
  const statusHeight = headlineBlock + noteBlock
  const bodyHeight = rowMetrics.reduce((sum, m) => sum + m.height, 0)
  const moreHeight = hiddenCount > 0 ? noteLineHeight + (stacked ? 0.06 : 0.08) : 0
  const height = pad + bodyHeight + moreHeight + statusHeight + titleStep * 2 + pad * 0.5

  // Top-down from the title: title strip, large headline, small note, rows, optional "and N more".
  let cursor = height - pad * 0.5 - titleStep
  const titleY = cursor
  cursor -= titleStep
  const headlineY = cursor
  const statusY = cursor - (headlineLines > 0 ? headlineLineHeight / 2 : 0)
  cursor -= headlineBlock
  const noteY = cursor
  cursor -= noteBlock
  const laid = rowMetrics.map(m => {
    const questionY = cursor
    const answerY = stacked ? cursor - m.qHeight - stackedAnswerGap : cursor
    const y = cursor - aLineHeight / 2
    cursor -= m.height
    return { question: m.question.text, answer: m.answer.text, y, questionY, answerY, height: m.height }
  })
  const moreY = cursor
  return {
    width,
    height,
    stacked,
    titleY,
    headline,
    headlineY,
    headlineLines,
    headlineFont,
    note,
    noteY,
    noteLines,
    noteFont,
    questionFont,
    answerFont,
    statusY,
    statusLines: headlineLines + noteLines,
    questionX: -width / 2 + pad,
    answerX: stacked ? -width / 2 + pad : -width / 2 + pad + inner * RECEIPT_QUESTION_SHARE,
    questionWidth,
    answerWidth,
    rows: laid,
    hiddenCount,
    moreLabel,
    moreY,
  }
}
