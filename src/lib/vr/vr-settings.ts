// What VR Settings offers, page by page (the owner, 14 Dec: the desktop's settings in the headset, readable, no wall of
// text). Pure helpers: the menu draws them, OasisVR applies them to the same stores the desktop Settings use.

import { VIEW_DISTANCES, type ViewDistance } from '@/lib/forge/camera-range'
import type { ShadowMode } from '@/lib/graphics-prefs'

export const VR_CONFIG_PAGES = ['picture', 'moving', 'sound', 'lab'] as const
export type VrConfigPage = (typeof VR_CONFIG_PAGES)[number]
export const VR_CONFIG_PAGE_LABEL: Record<VrConfigPage, string> = { picture: 'Picture', moving: 'Moving', sound: 'Sound', lab: 'Lab' }

export const VR_VOLUME_KEYS = ['master', 'music', 'ambient', 'sfx'] as const
export type VrVolumeKey = (typeof VR_VOLUME_KEYS)[number]
export const VR_VOLUME_LABEL: Record<VrVolumeKey, string> = { master: 'Master', music: 'Music', ambient: 'Ambience', sfx: 'Effects' }
export type VrVolumes = Record<VrVolumeKey, number>

const SHADOW_CYCLE: readonly ShadowMode[] = ['off', 'avatars', 'all']
export const nextShadows = (current: ShadowMode): ShadowMode => SHADOW_CYCLE[(Math.max(0, SHADOW_CYCLE.indexOf(current)) + 1) % SHADOW_CYCLE.length]
export const shadowsLabel = (m: ShadowMode): string => m === 'off' ? 'Off' : m === 'all' ? 'All' : 'Avatars'

export const nextViewDistance = (current: number): ViewDistance => VIEW_DISTANCES[(Math.max(0, (VIEW_DISTANCES as readonly number[]).indexOf(current)) + 1) % VIEW_DISTANCES.length]
export const viewDistanceLabel = (m: number): string => m >= 1000 ? `${m / 1000} km` : `${m} m`

/** One press of - or + moves a volume by a tenth, kept on the tenths and inside 0..1. */
export function stepVolume(value: number, dir: -1 | 1): number {
  return Math.min(1, Math.max(0, Math.round((value + dir * 0.1) * 10) / 10))
}
export const volumeLabel = (v: number): string => `${Math.round(v * 100)}%`
