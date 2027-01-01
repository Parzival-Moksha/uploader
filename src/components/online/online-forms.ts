import { settingsState } from '@/lib/collab/online-settings-state'
import type { OnlineAction, OnlineWorld, WorldOptions } from './online-ui'

/** Screen the format here. The adapter resolves the invitation, never a browser navigation. */
export function normalInvite(input: string, origin: string): string | null {
  const value = input.trim()
  if (/^[A-HJ-NP-Z2-9]{6}$/i.test(value)) return value.toUpperCase()
  try {
    const url = new URL(value)
    if (url.origin !== new URL(origin).origin || url.username || url.password) return null
    if (!/^https?:$/.test(url.protocol) || !/^#(?:(?:join|invite|world)=[A-Za-z0-9_-]{22}|code=[A-HJ-NP-Z2-9]{6})$/.test(url.hash)) return null
    return value
  } catch { return null }
}

export function roomPassword(raw: string): string | null {
  const password = raw.normalize('NFKC')
  const size = Array.from(password).length
  return size <= 128 ? password : null
}

/** Said under the field, blocks nothing except over 128 characters. */
export const passwordHint = (raw: string): string => {
  const size = Array.from(raw.normalize('NFKC')).length
  if (size > 128) return 'Use at most 128 characters for the password.'
  return size > 0 && size < 8 ? 'Short passwords are easy to guess.' : ''
}

export function cleanText(value: string, limit: number) {
  return Array.from(value.normalize('NFC').replace(/[\r\n\t]+/g, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '')).slice(0, limit).join('')
}

export function onlineWorldsFor(worlds: readonly OnlineWorld[], tab: 'mine' | 'public') {
  return worlds.filter(w => tab === 'mine' ? w.owned : w.visibility === 'public')
}

export function worldIdSuffix(id: string): string {
  const trimmed = id.trim()
  return trimmed.length <= 6 ? trimmed : trimmed.slice(-6)
}

export function hasDuplicateWorldName(
  world: Pick<OnlineWorld, 'id' | 'name'>,
  worlds: readonly Pick<OnlineWorld, 'id' | 'name'>[],
): boolean {
  const key = cleanText(world.name, 64).trim().toLowerCase()
  if (!key) return false
  return worlds.some(w => w.id !== world.id && cleanText(w.name, 64).trim().toLowerCase() === key)
}

export interface DeleteConfirmationSpec {
  id: string
  name: string
  suffix: string
  needsSuffix: boolean
  required: string
}

export function deleteConfirmationSpec(
  world: Pick<OnlineWorld, 'id' | 'name'>,
  worlds: readonly Pick<OnlineWorld, 'id' | 'name'>[] = [],
): DeleteConfirmationSpec {
  const name = cleanText(world.name, 64)
  const suffix = worldIdSuffix(world.id)
  const needsSuffix = hasDuplicateWorldName(world, worlds)
  const required = !name ? suffix : needsSuffix ? `${name} #${suffix}` : name
  return { id: world.id, name, suffix, needsSuffix, required }
}

export function deleteConfirmInputLabel(needsSuffix: boolean): string {
  return needsSuffix
    ? "Type the world's name and ID suffix to delete it"
    : "Type the world's name to delete it"
}

/** `editing` is the world as the form was opened on it; a draft that carries a number of its own was made from that one. */
export function worldCommand(draft: WorldOptions & Pick<OnlineWorld, 'settingsRev'>, editing: OnlineWorld | undefined, password: string, remove: boolean): OnlineAction | null {
  const { visibility, anyoneCanEdit, pvpEnabled, speak, voice } = draft
  const name = cleanText(draft.name, 64).trim()
  const normalized = roomPassword(password)
  if (!name || (editing && !editing.owned) || normalized === null) return null
  const options = {
    name,
    visibility,
    anyoneCanEdit,
    pvpEnabled,
    ...(speak ? { speak } : {}),
    ...(voice ? { voice } : {}),
    ...(editing?.owned && !voice && typeof draft.visitorVoice === 'boolean' ? { visitorVoice: draft.visitorVoice } : {}),
  }
  const change = normalized ? { password: normalized } : {}
  if (!editing) return { type: 'create', options, ...change }
  const from = { ...settingsState(editing), settingsRev: draft.settingsRev ?? editing.settingsRev }
  return { type: 'settings', id: editing.id, options, from, ...(remove && editing.hasPassword ? { password: null } : change) }
}
