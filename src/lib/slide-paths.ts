// Shared path and deck-id helpers for slide uploads and presenter audience plans.
// Kept in a small leaf module so slide-upload.ts and slide-audience-plan.ts never form a circular import.

import { join } from 'node:path'

const DECK_ID = /^[a-f0-9]{16}$/

export function isDeckId(value: unknown): value is string {
  return typeof value === 'string' && DECK_ID.test(value)
}

export function slidesRoot(): string {
  if (process.env.OASIS_SLIDES_DIR) return process.env.OASIS_SLIDES_DIR
  if (process.env.OASIS_DATA_DIR) return join(process.env.OASIS_DATA_DIR, 'slides')
  return join(process.cwd(), 'data', 'slides')
}
