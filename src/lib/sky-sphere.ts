// A sky picture on the inside of a sphere (the owner in Quest 3S, 14 Dec: the Dawn sky was pixelated; Merge Kid, 14
// Dec: drawing a 4096 px picture as scene.background through drei <Environment> costs ~256 MiB, as a half-float
// picture plus a 2048 px half-float cube; an sRGB picture on a sphere is 32 MiB plus its mips).

import * as THREE from 'three'

/**
 * A sphere whose uv is exactly three's equirectangular lookup of the direction to each vertex
 * (u = atan(z, x) / 2pi + 0.5, v = asin(y) / pi + 0.5): the same picture as scene.background shows, the same way round.
 * three's SphereGeometry already has v = asin(y) / pi + 0.5; its u runs the other way, so it is turned round. A
 * triangle never straddles the seam (the sphere repeats its seam vertices), so mipmaps show no line there.
 */
export function skySphereGeometry(widthSegments = 96, heightSegments = 48): THREE.SphereGeometry {
  const geometry = new THREE.SphereGeometry(1, widthSegments, heightSegments)
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute
  for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i))
  uv.needsUpdate = true
  return geometry
}

/** three's own equirectangular lookup (common.glsl equirectUv), for the test. */
export function equirectUv(direction: THREE.Vector3): [number, number] {
  const d = direction.clone().normalize()
  return [Math.atan2(d.z, d.x) / (2 * Math.PI) + 0.5, Math.asin(Math.min(1, Math.max(-1, d.y))) / Math.PI + 0.5]
}

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  // Direction only (the sky is infinitely far), drawn just inside the far plane whatever the view distance.
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = vec4(p.xy, p.w * 0.99999, p.w);
}
`

const FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform float intensity;
varying vec2 vUv;
void main() {
  gl_FragColor = vec4(texture2D(map, vUv).rgb * intensity, 1.0);
  #include <colorspace_fragment>
}
`

/** The sky material: the picture as it is (already tone mapped), under everything, never in fog or the depth buffer. */
export function skySphereMaterial(map: THREE.Texture, intensity = 1): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, intensity: { value: intensity } },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  })
}

// ─── Who owns a sky picture (Merge Kid, 14 Dec: R3F's useLoader keeps every URL's texture for good, so cycling the
// ten skies kept ~427 MiB on the GPU). A picture lives while a mounted sky holds it, or while it is the picture the
// world wants (its sky is still suspended, e.g. waiting for the preset's own light, however long that takes). The
// want is owned by SkyPictureIntent, mounted beside the sky's Suspense boundary, never inside it (a sky removed
// before it ever committed has no cleanup of its own: Merge Kid, 14 Dec). Releasing the last hold of a picture
// nobody wants, or withdrawing the want of one nobody holds, disposes it (three frees the GPU copy and uploads it
// again if the same object is drawn later) and forgets it (its decoded picture goes too). A load superseded or
// withdrawn while pending is dropped when it arrives. A load that failed is remembered only while its sky is the one
// wanted (React reads it again at once): left and picked again, it is loaded afresh (Academy's C102, 1 Jan 2027).

type SkyPicture = { promise?: Promise<void>; texture?: THREE.Texture; error?: unknown; holds: number }

const pictures = new Map<string, SkyPicture>()
let wanted: string | null = null

function drop(url: string, entry: SkyPicture) {
  entry.texture?.dispose()
  if (pictures.get(url) === entry) pictures.delete(url)
}

function dropUnwanted(keep?: string) {
  for (const [url, e] of Array.from(pictures)) if (url !== wanted && url !== keep && e.holds === 0 && (e.texture || e.error !== undefined)) drop(url, e)
}

/** The sky picture the world wants now (null: a sky without one, or no sky); every other picture nobody holds goes. */
export function wantSkyPicture(url: string | null) {
  if (url === wanted) return
  wanted = url
  dropUnwanted()
  // It failed after it was left (still on its way then, so not dropped): wanted anew, it gets a new try.
  const before = url === null ? undefined : pictures.get(url)
  if (url !== null && before && before.holds === 0 && before.error !== undefined) drop(url, before)
}

/** The sky that wanted url is gone: a finished picture nobody holds goes now; a held one goes on its release. */
export function withdrawSkyPicture(url: string | null) {
  if (wanted === url) wanted = null
  dropUnwanted()
}

/** For rendering (Suspense): the picture for url, or throws its pending load. */
export function readSkyPicture(url: string, load: (url: string) => Promise<THREE.Texture>): THREE.Texture {
  let entry = pictures.get(url)
  if (!entry) {
    const created: SkyPicture = { holds: 0 }
    created.promise = load(url).then(
      texture => {
        created.texture = texture
        if (created.holds === 0 && url !== wanted) drop(url, created) // superseded while it loaded
      },
      error => { created.error = error ?? new Error(`The sky picture ${url} did not load`) },
    )
    pictures.set(url, created)
    entry = created
  }
  if (entry.error !== undefined) throw entry.error
  if (!entry.texture) throw entry.promise
  return entry.texture
}

/** For a mounted sky: holds its picture until the returned release. */
export function holdSkyPicture(url: string, texture: THREE.Texture): () => void {
  let entry = pictures.get(url)
  if (!entry || entry.texture !== texture) {
    // Released and dropped already (React's strict remount): take the same object back.
    if (entry) drop(url, entry)
    entry = { texture, holds: 0 }
    pictures.set(url, entry)
  }
  const held = entry
  held.holds++
  dropUnwanted(url)
  let released = false
  return () => {
    if (released) return
    released = true
    held.holds--
    if (held.holds === 0 && url !== wanted) drop(url, held)
  }
}

/** For tests and the page check: what is kept now. */
export function keptSkyPictures(): { url: string; holds: number; loaded: boolean }[] {
  return Array.from(pictures, ([url, e]) => ({ url, holds: e.holds, loaded: !!e.texture }))
}
