'use client'

import { useLayoutEffect, type RefObject } from 'react'
import type { Object3D } from 'three'
import { useOasisStore } from '@/store/oasisStore'
import { registerBody } from './body-solids'

/** Register only rendered other bodies. Cleanup removes them on a leave, deletion or world switch. */
export function useBodySolid(ref: RefObject<Object3D>, enabled = true): void {
  const world = useOasisStore(state => state.activeWorldId)
  useLayoutEffect(() => {
    if (!enabled || !world || !ref.current) return
    return registerBody(world, ref.current)
  }, [world, enabled, ref])
}
