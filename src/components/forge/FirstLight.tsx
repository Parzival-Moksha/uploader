'use client'

// ░▒▓ FIRST LIGHT — sky colour and light from the first frame, before the world's own have arrived ▓▒░
// Until 24 Nov the sky sat directly under the Canvas's one Suspense boundary: while the world's sky files
// loaded (60-115 s on a busy page server) the whole scene was suspended and the owner saw black for a
// minute. The sky now has its own boundary, with SkyStandIn as its fallback, and FirstLight lights the
// world while it has no lights of its own yet (they come with the world's data).

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'

import { useFrameWhen } from '../../lib/use-frame-when'
import { useOasisStore } from '../../store/oasisStore'
import { isCollabWorldFenced, useCollabSession } from '../../lib/collab/collab-session'
import { skyPreviewPath } from '../../lib/sky-backgrounds'

/** A dusk blue, so the ground and the avatars read against it while the real sky loads. */
const STAND_IN_SKY = '#33405c'

/** The background colour while the world's sky is loading (or not known yet). */
export function SkyStandIn({ backgroundId }: { backgroundId?: string | null }) {
  const scene = useThree(s => s.scene)
  // Layout effect: when the real sky mounts, this one's cleanup runs before the sky's own layout effect sets its background.
  // With a generated sky, its tiny preview (~1 KB) is painted as soon as it is in (Perf, 4 Dec: a stranger's first second
  // showed a dark sky with glowing blobs until the 0.4 MB picture and 0.5 MB light arrived); the intro waits for it on the
  // deployed Oasis ('oasis:sky-preview').
  useLayoutEffect(() => {
    const before = scene.background
    const color = new THREE.Color(STAND_IN_SKY)
    scene.background = color
    let preview: THREE.Texture | null = null
    let gone = false
    const url = skyPreviewPath(backgroundId)
    if (url) {
      new THREE.TextureLoader().load(url, texture => {
        if (gone) { texture.dispose(); return }
        texture.mapping = THREE.EquirectangularReflectionMapping
        texture.colorSpace = THREE.SRGBColorSpace
        preview = texture
        if (scene.background === color) scene.background = texture
        window.dispatchEvent(new CustomEvent('oasis:sky-preview', { detail: { backgroundId } }))
      }, undefined, () => window.dispatchEvent(new CustomEvent('oasis:sky-preview', { detail: { backgroundId, failed: true } })))
    } else {
      window.dispatchEvent(new CustomEvent('oasis:sky-preview', { detail: { backgroundId, none: true } }))
    }
    return () => {
      gone = true
      if (scene.background === color || (preview && scene.background === preview)) scene.background = before
      preview?.dispose()
    }
  }, [scene, backgroundId])
  return null
}

const FIRST_LIGHT = 'oasisFirstLight'

/** The world's lights are looked for every frame this long, then now and then (a world whose only lights are hidden). */
const EAGER_MS = 10_000
const CHECK_MS = 500

/** Is there a light in view that is not one of the stand-ins? */
export function hasOwnLight(scene: THREE.Object3D): boolean {
  let found = false
  scene.traverseVisible(o => { if (!found && (o as THREE.Light).isLight && !o.userData[FIRST_LIGHT]) found = true })
  return found
}

/**
 * A sky light and a sun while the world has no lights of its own in the scene (not yet in its data, or still loading).
 * They leave in the frame the world's lights arrive, before it is drawn: the number of lights is part of every shader,
 * so one frame with both compiled the world's first materials for lights that were about to go (27 Dec, Oasis Dusk:
 * five materials, 0.9 s, with the world already in view).
 */
export function FirstLight() {
  const hasWorldLights = useOasisStore(s => s.worldLights.length > 0)
  const scene = useThree(s => s.scene)
  const group = useRef<THREE.Group>(null)
  const [lit, setLit] = useState(false)
  const search = useRef({ since: 0, last: 0 })
  useEffect(() => {
    search.current = { since: performance.now(), last: 0 }
    if (hasWorldLights) return
    setLit(false)
    // The world's lights went just as the stand-ins were leaving: the same group stays, so it must show again.
    if (group.current) group.current.visible = true
  }, [hasWorldLights])
  useFrameWhen(hasWorldLights && !lit, () => {
    const now = performance.now()
    if (now - search.current.since > EAGER_MS && now - search.current.last < CHECK_MS) return
    search.current.last = now
    if (!hasOwnLight(scene)) return
    if (group.current) group.current.visible = false
    setLit(true)
  })
  if (hasWorldLights && lit) return null
  return (
    <group ref={group}>
      <hemisphereLight args={['#c9d8ff', '#5a4632', 1.4]} userData={{ [FIRST_LIGHT]: true }} />
      <directionalLight position={[30, 50, 20]} intensity={1.6} color="#fff1dc" userData={{ [FIRST_LIGHT]: true }} />
    </group>
  )
}

// ── The world's look before its data: sky and ground remembered from the last visit ─────────────────

const LOOK_KEY = 'oasis-world-look'
type WorldLook = { sky: string; ground: string }

function readLooks(): Record<string, WorldLook> {
  try { return JSON.parse(window.localStorage.getItem(LOOK_KEY) || '{}') as Record<string, WorldLook> } catch { return {} }
}

/**
 * On a busy page server the world's data (its sky and ground) arrives 20-40 s after the canvas. A world
 * seen before shows the sky and ground it had last time straight away; its data then confirms or
 * corrects them. Nothing is saved meanwhile: saves wait for the world to be ready (world-persistence).
 */
/** Runs one look-priming pass: syncs local world sky/ground cache when local, and no-ops during Online/guest visits. */
export function primeWorldLookNow(): void {
  // Never leak a local world's cached ground/sky into an Online World or guest room (nor record remote look under local activeWorldId).
  if (isCollabWorldFenced()) return
  const s = useOasisStore.getState()
  if (s.isViewMode || !s.activeWorldId) return
  if (s._worldReady) {
    if (!s.worldSkyBackground && s.groundPresetId === 'none') return
    const looks = readLooks()
    const known = looks[s.activeWorldId]
    if (known && known.sky === s.worldSkyBackground && known.ground === s.groundPresetId) return
    looks[s.activeWorldId] = { sky: s.worldSkyBackground, ground: s.groundPresetId }
    const ids = Object.keys(looks)
    if (ids.length > 40) delete looks[ids[0]]
    try { window.localStorage.setItem(LOOK_KEY, JSON.stringify(looks)) } catch { /* full: no priming next time */ }
    return
  }
  const look = readLooks()[s.activeWorldId]
  if (!look) return
  const patch: Partial<{ worldSkyBackground: string; groundPresetId: string }> = {}
  if (!s.worldSkyBackground && look.sky) patch.worldSkyBackground = look.sky
  if (s.groundPresetId === 'none' && look.ground && look.ground !== 'none') patch.groundPresetId = look.ground
  if (Object.keys(patch).length) useOasisStore.setState(patch)
}

export function WorldLookPrimer() {
  useEffect(() => {
    primeWorldLookNow()
    const unsubStore = useOasisStore.subscribe((state, before) => {
      if (state._worldReady !== before._worldReady || state.activeWorldId !== before.activeWorldId
        || state.worldSkyBackground !== before.worldSkyBackground || state.groundPresetId !== before.groundPresetId) primeWorldLookNow()
    })
    const unsubCollab = useCollabSession.subscribe((state, before) => {
      if (state.role !== before.role || state.restoringLocal !== before.restoringLocal) primeWorldLookNow()
    })
    return () => { unsubStore(); unsubCollab() }
  }, [])
  return null
}
