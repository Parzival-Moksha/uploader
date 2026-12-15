'use client'

// A sky's sharp picture drawn on a sphere behind everything (lib/sky-sphere.ts); the sky's lighting is separate.
// The picture is held while this sky is mounted and disposed when it goes (not R3F's useLoader, which keeps every
// URL's texture for good: Merge Kid, 14 Dec).

import { useEffect, useLayoutEffect, useMemo } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'

import {
  holdSkyPicture,
  readSkyPicture,
  skySphereGeometry,
  skySphereMaterial,
  wantSkyPicture,
  withdrawSkyPicture,
} from '../../lib/sky-sphere'

function loadSkyPicture(url: string): Promise<THREE.Texture> {
  return new THREE.TextureLoader().loadAsync(url).then(texture => {
    texture.colorSpace = THREE.SRGBColorSpace
    return texture
  })
}

/**
 * Says which sky picture the world wants (url, or null for a sky without one). Mount it next to the sky's Suspense
 * boundary, not inside: it commits in the same synchronous pass that starts the picture's load (so the want is in
 * before the picture can arrive), and its cleanup runs even if the sky never committed.
 */
export function SkyPictureIntent({ url }: { url: string | null }) {
  useLayoutEffect(() => {
    wantSkyPicture(url)
    return () => withdrawSkyPicture(url)
  }, [url])
  return null
}

export function SkyPictureSphere({ url }: { url: string }) {
  const texture = readSkyPicture(url, loadSkyPicture)
  const maxAnisotropy = useThree(s => s.gl.capabilities.getMaxAnisotropy())
  const geometry = useMemo(() => skySphereGeometry(), [])
  const material = useMemo(() => skySphereMaterial(texture), [texture])
  useEffect(() => {
    const anisotropy = Math.min(4, maxAnisotropy)
    if (texture.anisotropy === anisotropy) return
    texture.anisotropy = anisotropy
    texture.needsUpdate = true
  }, [texture, maxAnisotropy])
  useEffect(() => holdSkyPicture(url, texture), [url, texture])
  useEffect(() => () => geometry.dispose(), [geometry])
  useEffect(() => () => material.dispose(), [material])
  return <mesh geometry={geometry} material={material} frustumCulled={false} renderOrder={-1e6} raycast={() => null} />
}
