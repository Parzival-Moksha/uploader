export const UPLOAD_PARTS = ['Title', 'Description', 'Chapters'] as const
const ALL = (1 << UPLOAD_PARTS.length) - 1

export const UPLOAD_PART_VALUES = Array.from({ length: ALL }, (_, index) => `parts-${index + 1}`)
export const TITLE_PAIR_COUNTS = ['1', '2', '3', '4', '5'] as const

export function uploadPartMask(value: unknown): number {
  if (value === 'off') return 0
  const match = typeof value === 'string' && /^on:parts-([1-7])$/.exec(value)
  return match ? Number(match[1]) : ALL
}

export function toggleUploadPart(value: unknown, part: number): string {
  const mask = uploadPartMask(value) ^ (1 << part)
  return mask ? `on:parts-${mask}` : 'off'
}

export function uploadSections(text: string): Partial<Record<typeof UPLOAD_PARTS[number], string>> {
  const parts: Partial<Record<typeof UPLOAD_PARTS[number], string>> = {}
  let part: typeof UPLOAD_PARTS[number] | undefined
  for (const line of text.split(/\r?\n/)) {
    const heading = /^(TITLES?|DESCRIPTION|CHAPTERS|THUMBNAILS?):?$/.exec(line.trim().toUpperCase())
    if (heading) {
      part = UPLOAD_PARTS.find(p => p.toUpperCase() === heading[1]
        || p === 'Title' && heading[1] === 'TITLES')
    } else if (part) {
      parts[part] = (parts[part] ? `${parts[part]}\n` : '') + line
    }
  }
  for (const p of UPLOAD_PARTS) if (parts[p]) parts[p] = parts[p]?.trim()
  return parts
}
