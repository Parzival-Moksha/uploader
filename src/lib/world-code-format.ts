// What a world's short code looks like: /<code> and /j/<code>. Safe for the browser (no database, no secrets).
//
// Two kinds of new code:
// - a number, 4 to 6 digits: worlds anybody may find anyway.
// - six letters and digits: worlds only for who has the link. No signs people mix up (0 O, 1 I L), capitals and small
//   letters are the same, and always at least one letter and one digit, so it is never a number and never a word (or a
//   page of ours).
import { normalizeWorldKind } from './forge/world-access'

export const WORLD_NUMBER_RE = /^\d{4,6}$/
export const WORLD_LINK_CODE_LENGTH = 6
export const WORLD_LINK_CODE_ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz'
const WORLD_LINK_CODE_RE = new RegExp(`^(?=.*\\d)(?=.*[a-z])[${WORLD_LINK_CODE_ALPHABET}]{${WORLD_LINK_CODE_LENGTH}}$`)

export function isWorldNumber(value: string | null | undefined): boolean {
  return WORLD_NUMBER_RE.test(value || '')
}

/** The code as it is stored, or null when the text is no code. */
export function normalizeWorldShortCode(value: string | null | undefined): string | null {
  const code = (value || '').trim().toLowerCase()
  return WORLD_NUMBER_RE.test(code) || WORLD_LINK_CODE_RE.test(code) ? code : null
}

/** Open to whoever has the link, and in no list. */
export function isLinkOnlyVisibility(visibility: string | null | undefined): boolean {
  const kind = normalizeWorldKind(visibility)
  return kind === 'only-with-link' || kind === 'link-ffa'
}

/**
 * A code safe to copy, or null for the direct /w/<id>. Never put an unlisted world's legacy number
 * in a new link. Previously shared numbers can be retired independently.
 */
export function addressBarCode(world: { visibility?: string | null; shortCode?: string | null }): string | null {
  const code = normalizeWorldShortCode(world.shortCode)
  if (!code || normalizeWorldKind(world.visibility) === 'private') return null
  return isLinkOnlyVisibility(world.visibility) && isWorldNumber(code) ? null : code
}
