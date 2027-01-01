import { useOasisStore } from '../store/oasisStore'
import { setActiveWorldId } from './forge/world-persistence'
import { isHostedBuild } from './hosted-build'

/**
 * Open `worldId` the same way a placed door or direct `/w/` link does: in hosted mode, a
 * destination outside the visitor's registry opens as a visit (`enterViewMode`) so it loads
 * the public metadata response and stays read-only; otherwise it switches via `switchWorld`.
 */
export function openWorldDestination(worldId: string): void {
  const store = useOasisStore.getState()
  if (isHostedBuild() && !store.worldRegistry.some(world => world.id === worldId)) {
    store.enterViewMode(worldId)
    if (useOasisStore.getState().viewingWorldId === worldId) setActiveWorldId(worldId, { publish: true })
  } else {
    store.switchWorld(worldId)
  }
}
