// Makes the Forms front door's lobby world the first time anyone asks for it (Architect, 15 Dec 2026).
// Server only (Prisma). Link-only and view-only: the owner is a system id no visitor session can have, so nobody can
// write to it and no nightly reset has anything to do. Two workers may race: the id is fixed and a second create that
// hits the unique key is ignored, never find-then-create.
import { prisma } from '@/lib/db'
import type { WorldState } from '@/lib/forge/world-persistence'
import { FORMS_LOBBY_ID, FORMS_LOBBY_NAME, FORMS_LOBBY_OWNER, buildFormsLobby } from '@/lib/forms-front-door'

let known = false

export function formsLobbyWorldState(now = new Date()): WorldState {
  const lobby = buildFormsLobby()
  return {
    version: 1,
    terrain: null,
    groundPresetId: lobby.groundPresetId,
    groundTiles: lobby.groundTiles,
    terrainHeights: [],
    craftedScenes: lobby.craftedScenes,
    conjuredAssetIds: [],
    catalogPlacements: [],
    portalGates: [],
    spatialWebObjects: lobby.spatialWebObjects,
    spawn: lobby.spawn,
    transforms: {},
    behaviors: {},
    lights: lobby.lights,
    skyBackgroundId: lobby.skyBackgroundId,
    agentWindows: [],
    agentAvatars: [],
    savedAt: now.toISOString(),
  } as unknown as WorldState
}

export async function ensureFormsLobby(): Promise<void> {
  if (known) return
  const found = await prisma.world.findUnique({ where: { id: FORMS_LOBBY_ID }, select: { id: true } })
  if (found) { known = true; return }
  const state = formsLobbyWorldState()
  try {
    await prisma.world.create({
      data: {
        id: FORMS_LOBBY_ID,
        userId: FORMS_LOBBY_OWNER,
        name: FORMS_LOBBY_NAME,
        icon: 'UI',
        visibility: 'unlisted',
        data: JSON.stringify(state),
        objectCount: (state.craftedScenes?.length ?? 0) + (state.spatialWebObjects?.length ?? 0),
      },
    })
  } catch (error) {
    // The other worker got there first (unique key): the world exists, which is all that was wanted.
    const code = (error as { code?: string } | null)?.code
    if (code !== 'P2002') throw error
  }
  known = true
}
