'use client'

// ░▒▓ The circles of the summons that are playing now (summon-cast.ts), each where its agent will stand ▓▒░

import { useOasisStore } from '../../store/oasisStore'
import { mediaWorldNow } from '../../lib/vr/vr-media-controls'
import { sampleTerrainHeightAt } from '../../lib/forge/terrain-brush'
import { initialAgentHintY, resolveAgentSurfaceY, useVillageSolids } from '../../lib/village/agent-solids'
import { SummoningCircle } from './SummoningCircle'
import { castsInWorld, useSummonCasts } from './summon-cast'

export function SummonCastCircles() {
  const casts = useSummonCasts()
  const terrainHeights = useOasisStore(s => s.terrainHeights)
  const worldSpawn = useOasisStore(s => s.worldSpawn)
  const groundPresetId = useOasisStore(s => s.groundPresetId)
  const { solidsRef, version: _solidsVersion } = useVillageSolids()
  // Only the casts of the world on screen: coordinates mean nothing in another one.
  const here = useOasisStore(s => mediaWorldNow(s))
  const shown = castsInWorld(casts, here)
  if (shown.length === 0) return null
  const solids = solidsRef.current
  const groundless = groundPresetId === 'none'
  return (
    <>
      {shown.map(cast => {
        const terrainY = sampleTerrainHeightAt(terrainHeights, cast.x, cast.z)
        const hintY = typeof cast.y === 'number' && Number.isFinite(cast.y) ? cast.y : initialAgentHintY(worldSpawn, terrainY, groundPresetId)
        const y = resolveAgentSurfaceY(solids, cast.x, cast.z, hintY, terrainY, true, groundless)
        return (
          <group key={cast.id} position={[cast.x, y, cast.z]}>
            <SummoningCircle castAt={cast.at} held={cast.held} radius={1.5} />
          </group>
        )
      })}
    </>
  )
}
