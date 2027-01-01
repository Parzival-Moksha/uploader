// Film mode, on (the key in Scene.tsx, the main menu's entry). Apart from lib/film-mode.ts: that one is imported by the
// layers this closes.

import { useOasisStore } from '../store/oasisStore'
import { controlCode } from './controls/keybindings'
import { useInputManager } from './input-manager'
import { setFilmMode } from './film-mode'
import { pushNotice } from './notices'
import { closeOpenLayers } from './ui-kit/layers'

/** What holds the keys from inside the 3D picture, with a way out of its own, or the main menu on its way out. */
const STAYS = ['studio-station-panel', 'mindcraft-gallery-focus', 'game-menu']

/** A panel that is no registered layer stays open behind the hiding, as after a click on
 *  the world (CameraController.tsx): it lets go of the keys, or he could not walk and would not see why. */
function giveKeysToTheWorld(): void {
  for (const id of [...useInputManager.getState()._uiLayerStack]) if (!STAYS.includes(id)) useInputManager.getState().popUILayer(id)
  const input = useInputManager.getState()
  if (input.inputState === 'ui-focused' && !input.hasActiveUILayer()) input.returnToPrevious()
}

/** Closes what is open over the world and lets go of the selected object (its handles are not the world). False while a
 *  question waits for an answer, or while no key is set that would bring everything back: it says so, and stays off. */
export function startFilmMode(): boolean {
  if (!controlCode('film-mode')) {
    pushNotice('Film mode needs a key to bring everything back. Choose one in Settings > Controls.', 'info', { hint: true })
    return false
  }
  if (!closeOpenLayers()) {
    pushNotice('Answer the open question first, then Film mode.', 'info', { hint: true })
    return false
  }
  giveKeysToTheWorld()
  const store = useOasisStore.getState()
  if (store.selectedObjectId) store.selectObject(null)
  if (store.inspectedObjectId) store.setInspectedObject(null)
  setFilmMode(true)
  return true
}
