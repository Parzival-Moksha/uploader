import { HOSTED_MENU_TILES, MENU_TILES } from '@/components/game-menu/GameMenuTileArt'
import type { VrMenuView } from '@/lib/vr/vr-menu-draw'

export type VrMenuAction =
  | { kind: 'page'; view: VrMenuView }
  | { kind: 'continue' | 'picture' | 'walking' | 'turning' | 'agent' | 'exit' | 'copy-invite' }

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
  if ((view === 'config' || view === 'tiles') && id === 'vr-walking') return { kind: 'walking' }
  if ((view === 'config' || view === 'tiles') && id === 'vr-turning') return { kind: 'turning' }
  if (view === 'invite' && id === 'copy-invite') return { kind: 'copy-invite' }
  return null
}

/** Quest Touch profile: Menu is index 7 IF the browser exposes it. Reserved buttons may be absent; Y always works. */
export function vrMenuShortcut(source: Pick<XRInputSource, 'handedness' | 'profiles' | 'gamepad'>, rising: readonly number[]): boolean {
  if (source.handedness !== 'left') return false
  if (rising.includes(5)) return true
  return source.gamepad?.mapping === 'xr-standard' && source.gamepad.buttons.length > 7 &&
    source.profiles.some(profile => profile === 'meta-quest-touch-plus' || /^oculus-touch(?:-v[23])?$/.test(profile)) && rising.includes(7)
}
