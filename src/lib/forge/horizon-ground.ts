// The slide-stage ground follows the camera that is about to draw.
// The present eye is applied in the same frame, so this runs after that move
// and before the draw. The tile offset keeps the pattern fixed to the world.

import * as THREE from 'three'
import { GROUND_FADE_END, GROUND_FADE_START, groundFollowForSpan, groundOffsetForRepeat } from './ground-span'

export const HORIZON_VARYING = 'varying vec3 vOasisWorld;'
export const HORIZON_UNIFORMS = 'uniform float uFade0;\nuniform float uFade1;\nuniform vec2 uCamXZ;'
export const HORIZON_VERTEX = 'vOasisWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;'
/** Multiplies the fragment alpha by the camera-distance fade and drops what is gone. */
export const HORIZON_FRAGMENT = `{
  float oasisDist = distance(vOasisWorld.xz, uCamXZ);
  float oasisFade = 1.0 - smoothstep(uFade0, uFade1, oasisDist);
  gl_FragColor.a *= oasisFade;
  if (gl_FragColor.a < 0.002) discard;
}`

export function horizonUniformValues(): { uFade0: { value: number }; uFade1: { value: number }; uCamXZ: THREE.Vector2 } {
  return {
    uFade0: { value: GROUND_FADE_START },
    uFade1: { value: GROUND_FADE_END },
    uCamXZ: new THREE.Vector2(),
  }
}

export type HorizonGround = {
  group: THREE.Group | null
  map: { current: THREE.Texture | null }
  baseRepeat: number
  span: number
  camXZ: THREE.Vector2
}

let active: HorizonGround | null = null

export function bindHorizonGround(next: HorizonGround | null): void {
  active = next
}

/** Park the stage plane on the camera and lock its tiles to world metres. */
export function syncHorizonGround(camera: THREE.Camera): void {
  const ground = active
  if (!ground?.group) return
  const x = camera.position.x
  const z = camera.position.z
  ground.group.position.x = x
  ground.group.position.z = z
  ground.group.updateMatrixWorld(true)
  ground.camXZ.set(x, z)
  const map = ground.map.current
  if (map) {
    const fitted = groundFollowForSpan(ground.baseRepeat, ground.span, x, z)
    map.repeat.set(fitted.repeat, fitted.repeat)
  }
  // The current map and the one melting out both ride this group. Each keeps its own repeat.
  ground.group.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return
    const materials = Array.isArray(object.material) ? object.material : [object.material]
    for (const material of materials) {
      if (!(material instanceof THREE.MeshStandardMaterial)) continue
      const tex = material.map
      if (!tex || tex.wrapS !== THREE.RepeatWrapping || !(tex.repeat.x > 0)) continue
      const locked = groundOffsetForRepeat(tex.repeat.x, ground.span, x, z)
      tex.offset.set(locked.offsetX, locked.offsetZ)
    }
  })
}
