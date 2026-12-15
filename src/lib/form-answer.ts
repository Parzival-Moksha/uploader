// Forms v3 (Architect, 14 Dec 2026): what counts as an answer. Pure, shared by the store (before Send), the receipt and the tests.

import type { SpatialWebObject, SpatialWebValue } from './spatial-web'

export type FormInputKind = NonNullable<SpatialWebObject['inputKind']>

/** Is there an answer in this value (a non-blank string, a number, a toggle, or a non-empty list)? */
export function hasFormAnswer(value: SpatialWebValue | undefined): boolean {
  if (value === null || value === undefined) return false
  if (Array.isArray(value)) return value.length > 0
  if (typeof value === 'string') return value.trim().length > 0
  return true
}

/**
 * A typed answer as Google wants it: a date as YYYY-MM-DD, a time as HH:MM (24 h). Returns null when the text is not
 * one (the prompt asks again). Short answers and paragraphs are taken as typed (trimmed).
 */
export function normalizeFormAnswer(kind: FormInputKind | undefined, text: string): string | null {
  const raw = text.trim()
  if (kind === 'date') {
    const match = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/)
    if (!match) return null
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
    const probe = new Date(Date.UTC(year, month - 1, day))
    if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null
    return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  }
  if (kind === 'time') {
    const match = raw.toLowerCase().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/)
    if (!match) return null
    let hour = Number(match[1])
    const minute = match[2] === undefined ? 0 : Number(match[2])
    if (match[2] === undefined && !match[3]) return null // a bare "15" is not clearly a time
    if (minute > 59) return null
    if (match[3]) {
      if (hour < 1 || hour > 12) return null
      hour = (hour % 12) + (match[3] === 'pm' ? 12 : 0)
    }
    if (hour > 23) return null
    return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
  }
  return raw
}

/** What the prompt tells the visitor when a date or time was not understood. */
export function formAnswerFormatHint(kind: FormInputKind | undefined): string {
  if (kind === 'date') return 'Type the date as YYYY-MM-DD, for example 2026-12-24'
  if (kind === 'time') return 'Type the time as HH:MM, for example 18:30 (or 6:30pm)'
  return ''
}

/** The labels of this form's Required questions that still have no answer, in hall order. */
export function missingRequiredLabels(objects: ReadonlyArray<SpatialWebObject>, formId: string): string[] {
  return objects
    .filter(object => object.formId === formId && object.required && !['button', 'output'].includes(object.type))
    .filter(object => (object.type === 'slider' ? (object.interactionCount ?? 0) === 0 : !hasFormAnswer(object.value)))
    .map(object => object.label)
}

/** The question/answer rows of a receipt, from the fields as they were sent (a dash for no answer). */
export function formReceiptRowsFromFields(fields: ReadonlyArray<{ label: string; value?: SpatialWebValue }>): Array<{ question: string; answer: string }> {
  return fields.map(field => ({
    question: field.label,
    answer: Array.isArray(field.value)
      ? field.value.join(', ')
      : field.value === null || field.value === undefined || field.value === '' ? '-' : String(field.value),
  }))
}

/** The same rows from the live objects of a form (nothing for a button or the receipt itself). */
export function formReceiptRows(objects: ReadonlyArray<SpatialWebObject>, formId: string): Array<{ question: string; answer: string }> {
  return formReceiptRowsFromFields(objects.filter(object => object.formId === formId && !['button', 'output'].includes(object.type)))
}
