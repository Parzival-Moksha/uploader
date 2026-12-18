'use client'

// ░▒▓ The circles of the summons that are playing now (summon-cast.ts), each where its agent will stand ▓▒░

import { useOasisStore } from '../../store/oasisStore'
import { mediaWorldNow } from '../../lib/vr/vr-media-controls'
import { sampleTerrainHeightAt } from '../../lib/forge/terrain-brush'
import { SummoningCircle } from './SummoningCircle'
import { castsInWorld, useSummonCasts } from './summon-cast'

export function SummonCastCircles() {
  const casts = useSummonCasts()
  const terrainHeights = useOasisStore(s => s.terrainHeights)
  // Only the casts of the world on screen: coordinates mean nothing in another one.
  const here = useOasisStore(s => mediaWorldNow(s))
  const shown = castsInWorld(casts, here)
  if (shown.length === 0) return null
  return (
    <>
      {shown.map(cast => (
        <group key={cast.id} position={[cast.x, sampleTerrainHeightAt(terrainHeights, cast.x, cast.z), cast.z]}>
          <SummoningCircle castAt={cast.at} radius={1.5} />
        </group>
      ))}
    </>
  )
}
