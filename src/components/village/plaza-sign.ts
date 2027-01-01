import { isSlideDeckWorld } from '../../lib/presentation-mode'
import { STUDIO_IDS } from '../../lib/studio/studio-ids'

/** Both empty-village signs can cover a slide, even while walking the deck. Keep the plaza itself active. */
export function allowsPlazaSign(
  objects: readonly { id: string }[],
  placements: Parameters<typeof isSlideDeckWorld>[0],
): boolean {
  return !objects.some(o => o.id === STUDIO_IDS.shrine) && !isSlideDeckWorld(placements)
}
