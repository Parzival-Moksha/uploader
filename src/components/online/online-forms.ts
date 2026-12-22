import type { OnlineAction, OnlineWorld, WorldOptions } from './online-ui'

/** Screen the format here. The adapter resolves the invitation, never a browser navigation. */
export function normalInvite(input: string, origin: string): string | null {
  const value = input.trim()
  if (/^[A-HJ-NP-Z2-9]{6}$/i.test(value)) return value.toUpperCase()
  try {
    const url = new URL(value)
    if (url.origin !== new URL(origin).origin || url.username || url.password) return null
    if (!/^https?:$/.test(url.protocol) || !/^#join=[A-Za-z0-9_-]{22}$/.test(url.hash)) return null
    return value
  } catch { return null }
}

export function roomPassword(raw: string): string | null {
  const password = raw.normalize('NFKC')
  const size = Array.from(password).length
  return !size || (size >= 8 && size <= 128) ? password : null
}

export function cleanText(value: string, limit: number) {
  return Array.from(value.normalize('NFC').replace(/[\r\n\t]+/g, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '')).slice(0, limit).join('')
}

export function onlineWorldsFor(worlds: readonly OnlineWorld[], tab: 'mine' | 'public') {
  return worlds.filter(w => tab === 'mine' ? w.owned : w.visibility === 'public')
}

export function worldCommand(draft: WorldOptions, editing: OnlineWorld | undefined, password: string, remove: boolean): OnlineAction | null {
  const { visibility, anyoneCanEdit, pvpEnabled } = draft
  const name = cleanText(draft.name, 64).trim()
  const normalized = roomPassword(password)
  if (!name || (editing && !editing.owned) || normalized === null) return null
  const options = { name, visibility, anyoneCanEdit, pvpEnabled }
  const change = normalized ? { password: normalized } : {}
  if (!editing) return { type: 'create', options, ...change }
  return { type: 'settings', id: editing.id, options, ...(remove && editing.hasPassword ? { password: null } : change) }
}
