import type { PlayerAvatarPose } from '../player-avatar-runtime'

// The XR rig owns arrival. A gate can supply a landing pose once its destination loads.
export interface VrPortalTravel {
  readPose: () => PlayerAvatarPose | null
  go: (worldId: string, resolveArrival: () => PlayerAvatarPose | null) => void
}

let rigTravel: VrPortalTravel | null = null

export function registerVrPortalTravel(travel: VrPortalTravel): () => void {
  rigTravel = travel
  return () => {
    if (rigTravel === travel) rigTravel = null
  }
}

export function getVrPortalTravel(): VrPortalTravel | null {
  return rigTravel
}
