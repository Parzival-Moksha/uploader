'use client'

// Visitors who kept a world before the offer was retired still have their personal
// door in the Commons and a save indicator inside their world. Neither initiates travel.

import { useEffect, useState } from 'react'
import { Html } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import { Vector3, type Camera, type Object3D } from 'three'
import { KitPanel, useKitStyle } from '@/components/ui-kit'
import { compactOffer, doorToKept, isSweptWorld, KEEP_LINES, keptWorld, offerPosition, sentIds, standingIds, WORLD_SAVED_EVENT, type WorldSavedDetail } from '@/lib/keep/keep-it'
import { questWorldIdOf, questWorldLoaded } from '@/lib/first-quests/quiet-worlds'
import { WORLD_Z_RANGE } from '@/lib/ui-kit/layers'
import { useOasisStore } from '@/store/oasisStore'

type V3 = [number, number, number]
const SAVED_TOO_MS = 3500

// Scale the kit's frame down for a small in-world sign. The face, colours, type and artwork follow the menu theme.
const panelCss = `
.kit-panel[data-compact].keep-panel .kit-panel-body { padding: 0; overflow: visible }
.kit-panel[data-compact].keep-panel[data-kit-style="forged"] {
  border-width: 9px 8px 7px; border-image-width: 9px 8px 7px;
  background-position: center; background-size: calc(100% - 3px) calc(100% - 5px);
}
.kit-panel[data-compact].keep-panel[data-kit-style="parchment"] { border-width: 7px; border-image-width: 7px }
`

const projected = new Vector3()
function besideThing(group: Object3D, camera: Camera, { width, height }: { width: number; height: number }) {
  const p = projected.setFromMatrixPosition(group.matrixWorld).project(camera)
  return offerPosition((p.x + 1) * width / 2, (1 - p.y) * height / 2, width, height)
}

type Store = ReturnType<typeof useOasisStore.getState>

/** Where one of their things stands, or null for one without a place of its own (a conjured asset still arriving). */
function placeOf(s: Store, id: string): V3 | null {
  const thing = [...s.placedCatalogAssets, ...s.craftedScenes, ...s.spatialWebObjects, ...s.text3dObjects, ...s.portalGates, ...s.worldLights].find(x => x.id === id)
  const points = s.paintStrokes.find(x => x.id === id)?.points
  return s.transforms[id]?.position ?? thing?.position ?? (points && points.length >= 3 ? [points[0], points[1], points[2]] : null)
}

function firstPosition(s: Store, ids: string[]): V3 | null {
  for (const id of ids) {
    const position = placeOf(s, id)
    if (position) return position
  }
  return null
}

export function KeepIt() {
  const kit = useKitStyle()
  const compact = useThree(s => compactOffer(s.size.width, s.size.height))
  const worldId = useOasisStore(questWorldIdOf)
  const loaded = useOasisStore(questWorldLoaded)
  const plaza = isSweptWorld(worldId) && loaded
  const busyHands = useOasisStore(s => s.craftingInProgress || Boolean(s.placementPending))
  const own = Boolean(loaded && worldId && keptWorld()?.id === worldId)
  const [savedToo, setSavedToo] = useState<V3 | null>(null)
  useEffect(() => {
    setSavedToo(null)
    if (!own || !worldId) return
    let known = new Set(standingIds(useOasisStore.getState()))
    const saved = (event: Event) => {
      const { worldId: where, sent } = (event as CustomEvent<WorldSavedDetail>).detail
      const s = useOasisStore.getState()
      // Still being made or placed: its own last save says it.
      if (where !== worldId || s.craftingInProgress || s.placementPending) return
      const ids = sentIds(sent), place = firstPosition(s, ids.filter(id => !known.has(id)).reverse())
      known = new Set(ids)
      if (place) setSavedToo(place)
    }
    window.addEventListener(WORLD_SAVED_EVENT, saved)
    return () => window.removeEventListener(WORLD_SAVED_EVENT, saved)
  }, [own, worldId])
  useEffect(() => {
    if (!savedToo) return
    const timer = window.setTimeout(() => setSavedToo(null), SAVED_TOO_MS)
    return () => window.clearTimeout(timer)
  }, [savedToo])

  // ── the door: only while the server still lists the world as theirs (a browser it no longer knows gets none) ──
  const kept = useOasisStore(s => {
    const own = plaza ? keptWorld() : null
    return own ? s.worldRegistry.find(w => w.id === own.id && w.ownedByViewer) : undefined
  })
  const gates = useOasisStore(s => kept ? s.portalGates : null)
  useEffect(() => {
    const own = keptWorld()
    if (!kept || !worldId || !gates || own?.id !== kept.id) return
    const store = useOasisStore.getState()
    const gate = doorToKept({ ...own, name: kept.name }, worldId, store.worldSpawn ?? { position: [0, 0, 3], yaw: Math.PI }, gates)
    store.addLocalPortalGate(gate)
    return () => { useOasisStore.getState().removeLocalPortalGate(gate.id) }
  }, [kept, worldId, gates])

  const lineStyle: React.CSSProperties = {
    textAlign: 'center', fontSize: compact ? 13 : 15, lineHeight: compact ? 1.1 : 1.3, userSelect: 'none', boxSizing: 'border-box',
    padding: kit === 'terminal' || kit === 'glass' ? 7 : 0,
  }
  return (
    <>
      {own && savedToo && !busyHands && (
        <Html position={[savedToo[0], savedToo[1] + 0.2, savedToo[2]]} calculatePosition={besideThing} zIndexRange={WORLD_Z_RANGE} style={{ pointerEvents: 'none' }}>
          <KitPanel role="status" data-keep-saved-too="" data-compact="" className="keep-panel" style={{ ...lineStyle, width: 'max-content', minWidth: 76 }}>
            <style>{panelCss}</style>
            <span>{KEEP_LINES.savedToo}</span>
          </KitPanel>
        </Html>
      )}
    </>
  )
}
