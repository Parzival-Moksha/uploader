// Forms v3 (Architect, 14 Dec 2026): the form-encoded body a Google Form's formResponse endpoint takes. Pure and server-safe:
// the route sends it, the tests read it. A date goes as three parts (entry.N_year / _month / _day), a time as two
// (entry.N_hour / _minute); everything else is entry.N=value, once per chosen value for a checkbox question.

import type { SpatialWebSubmissionPayload } from './spatial-web'

type PayloadField = SpatialWebSubmissionPayload['fields'][number]

const ENTRY_ID = /^entry\.\d+$/

// Own keys only (a label of "constructor" must not find Object's), and only a real Google entry id is ever a parameter
// name: the client never gets to send pageHistory, fvv, draftResponse or any other control parameter.
function fieldEntryId(fieldMap: Record<string, string>, field: PayloadField): string | null {
  for (const key of [field.id, field.label, field.label.toLowerCase()]) {
    if (!Object.prototype.hasOwnProperty.call(fieldMap, key)) continue
    const id = fieldMap[key]
    if (typeof id === 'string' && ENTRY_ID.test(id)) return id
  }
  return null
}

export function buildGoogleFormParams(
  fields: ReadonlyArray<PayloadField>,
  fieldMap: Record<string, string>,
): { params: URLSearchParams; mappedCount: number } {
  const params = new URLSearchParams()
  let mappedCount = 0
  for (const field of fields) {
    const entryId = fieldEntryId(fieldMap, field)
    if (!entryId) continue
    const values = Array.isArray(field.value) ? field.value : [field.value]
    const before = Array.from(params.keys()).length
    for (const value of values) {
      if (value === null || value === undefined) continue
      const text = String(value)
      if (field.inputKind === 'date') {
        const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/)
        if (!match || Number(match[2]) < 1 || Number(match[2]) > 12 || Number(match[3]) < 1 || Number(match[3]) > 31) continue
        params.append(`${entryId}_year`, String(Number(match[1])))
        params.append(`${entryId}_month`, String(Number(match[2])))
        params.append(`${entryId}_day`, String(Number(match[3])))
        continue
      }
      if (field.inputKind === 'time') {
        const match = text.match(/^(\d{2}):(\d{2})(?::\d{2})?$/)
        if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) continue
        params.append(`${entryId}_hour`, String(Number(match[1])))
        params.append(`${entryId}_minute`, String(Number(match[2])))
        continue
      }
      params.append(entryId, text)
    }
    // A field counts once however many parts or checked values it sent.
    if (Array.from(params.keys()).length > before) mappedCount += 1
  }
  return { params, mappedCount }
}
