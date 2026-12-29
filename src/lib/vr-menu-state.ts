import { HOSTED_MENU_TILES, MENU_TILES } from '@/components/game-menu/GameMenuTileArt'
import type { VrMenuView } from '@/lib/vr/vr-menu-draw'
import { VR_CONFIG_PAGES, VR_VOLUME_KEYS, type VrConfigPage, type VrVolumeKey } from '@/lib/vr/vr-settings'

export type VrMenuAction =
  | { kind: 'page'; view: VrMenuView }
  | { kind: 'config-page'; page: VrConfigPage }
  | { kind: 'volume'; key: VrVolumeKey; dir: -1 | 1 }
  | { kind: 'continue' | 'picture' | 'fps' | 'always-sprint' | 'turning' | 'dom-test' | 'shadows' | 'view-distance' | 'agent' | 'exit' | 'copy-invite' | 'copy-own' }

/** Use the desktop menu's definitions; never dispatch its DOM-only panel openers from an XR ray. */
export function vrMenuAction(id: string, view: VrMenuView | 'world' | 'spells' | 'agents' | 'upgrade', hosted: boolean): VrMenuAction | null {
  const entries = hosted ? HOSTED_MENU_TILES : MENU_TILES
  if (view === 'tiles') {
    const tile = entries.find(tile => tile.id === id)
    if (tile) return tile.id === 'continue' ? { kind: 'continue' } : { kind: 'page', view: tile.id }
  } else if (id === 'menu-back') return { kind: 'page', view: 'tiles' }
  if (id === 'agent-panel' && !hosted) return { kind: 'agent' }
  if (id === 'exit-vr') return { kind: 'exit' }
  if (view === 'config' && id === 'vr-sharpness') return { kind: 'picture' }
  if (view === 'config' && id === 'vr-fps') return { kind: 'fps' }
  if (view === 'config') {
    const tab = VR_CONFIG_PAGES.find(p => id === 'cfg-' + p)
    if (tab) return { kind: 'config-page', page: tab }
    for (const key of VR_VOLUME_KEYS) {
      if (id === 'vol-' + key + '-down') return { kind: 'volume', key, dir: -1 }
      if (id === 'vol-' + key + '-up') return { kind: 'volume', key, dir: 1 }
    }
    if (id === 'vr-shadows') return { kind: 'shadows' }
    if (id === 'vr-view-distance') return { kind: 'view-distance' }
  }
  if (view === 'config' && id === 'vr-dom-test') return { kind: 'dom-test' }
  if (view === 'config' && id === 'vr-always-sprint') return { kind: 'always-sprint' }
  if ((view === 'config' || view === 'tiles') && id === 'vr-turning') return { kind: 'turning' }
  if (view === 'invite' && id === 'copy-invite') return { kind: 'copy-invite' }
  if (hosted && view === 'own' && id === 'copy-own') return { kind: 'copy-own' }
  return null
}

/** Quest Touch profile: Menu is index 7 IF the browser exposes it. Reserved buttons may be absent; Y always works. */
export function vrMenuShortcut(source: Pick<XRInputSource, 'handedness' | 'profiles' | 'gamepad'>, rising: readonly number[]): boolean {
  if (source.handedness !== 'left') return false
  if (rising.includes(5)) return true
  return source.gamepad?.mapping === 'xr-standard' && source.gamepad.buttons.length > 7 &&
    source.profiles.some(profile => profile === 'meta-quest-touch-plus' || /^oculus-touch(?:-v[23])?$/.test(profile)) && rising.includes(7)
}
