export interface FieldLine { start: number; end: number; text: string }
export type MeasureFieldText = (text: string) => number

/** Positions use native input UTF-16 offsets; no character is dropped at soft wraps. */
export function layoutFieldLines(value: string, width: number, measure: MeasureFieldText): FieldLine[] {
  const lines: FieldLine[] = []
  let start = 0, text = '', offset = 0
  for (const char of value) {
    if (char === '\n') {
      lines.push({ start, end: offset, text })
      offset++; start = offset; text = ''
      continue
    }
    if (text && measure(text + char) > Math.max(1, width)) {
      lines.push({ start, end: offset, text })
      start = offset; text = ''
    }
    text += char; offset += char.length
  }
  lines.push({ start, end: offset, text })
  return lines
}

export function fieldIndexAt(line: FieldLine, x: number, measure: MeasureFieldText): number {
  let prefix = '', offset = line.start, previous = 0
  for (const char of line.text) {
    prefix += char
    const next = measure(prefix)
    if (x < (previous + next) / 2) return offset
    offset += char.length; previous = next
  }
  return line.end
}

export function fieldCaretLine(lines: readonly FieldLine[], caret: number): number {
  const index = lines.findIndex((line, i) => caret <= line.end && !(caret === line.end && lines[i + 1]?.start === caret))
  return index < 0 ? lines.length - 1 : index
}

export function visibleFieldStart(previous: number, caretLine: number, rows: number, total: number): number {
  const start = caretLine < previous ? caretLine : caretLine >= previous + rows ? caretLine - rows + 1 : previous
  return Math.max(0, Math.min(start, Math.max(0, total - rows)))
}
