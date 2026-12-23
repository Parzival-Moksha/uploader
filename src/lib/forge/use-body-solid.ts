'use client'

import { useLayoutEffect, type RefObject } from 'react'
import type { Object3D } from 'three'
import { useOasisStore } from '@/store/oasisStore'
import { effectiveWorldSceneKey, useCollabSession } from '../collab/collab-session'
import { registerBody } from './body-solids'

/** Register only rendered other bodies. Cleanup removes them on a leave, deletion or world switch. */
export function useBodySolid(ref: RefObject<Object3D>, enabled = true): void {
  const home = useOasisStore(state => state.activeWorldId)
  // The key the walk and the headset look bodies up by: in an Online World that is the visit, not the home under it.
  const world = useCollabSession(session => effectiveWorldSceneKey(home, session))
  useLayoutEffect(() => {
    if (!enabled || !world || !ref.current) return
    return registerBody(world, ref.current)
  }, [world, enabled, ref])
}
