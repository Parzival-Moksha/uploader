// ░▒▓ AVATAR COLOURS — a body keeps its colours however bright its world is ▓▒░
// The desktop picture has no tone mapping (the effects stack switches it off), so a pale body in full daylight went over
// 1.0 in every channel, was cut to white, and the glow spread the rest over it: a newcomer stood in Portal Zero as a
// plain white figure (Pirate and Hustler, 1 Jan 2027). The light a body sends back is now bent below the glow's
// threshold, all three channels by the same factor, so pink stays pink. Dim light is left as it is, a body's own glow
// (emissive) too, and nothing else in the world is touched.

import * as THREE from 'three'

/** Up to here (linear, the brightest channel) a body looks exactly as its light says. */
export const BODY_LIGHT_KNEE = 0.5
/** Never reached: under the glow's threshold (0.85, PostEffectsRig). */
export const BODY_LIGHT_TOP = 0.82

/** The bend itself, as the shader does it: brightest channel in, brightest channel out. */
export function bentBodyLight(brightest: number): number {
  if (brightest <= BODY_LIGHT_KNEE) return brightest
  const room = BODY_LIGHT_TOP - BODY_LIGHT_KNEE
  return BODY_LIGHT_KNEE + room * (1 - Math.exp(-(brightest - BODY_LIGHT_KNEE) / room))
}

/** The line of three's standard shader where a body's light comes together (pinned by avatar-colours.test.ts). */
export const BODY_LIGHT_LINE = 'vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;'
const knee = BODY_LIGHT_KNEE.toFixed(4), room = (BODY_LIGHT_TOP - BODY_LIGHT_KNEE).toFixed(4)
const BENT = `vec3 bodyLight = totalDiffuse + totalSpecular;
	float bodyBrightest = max( bodyLight.r, max( bodyLight.g, bodyLight.b ) );
	if ( bodyBrightest > ${knee} ) bodyLight *= ( ${knee} + ${room} * ( 1.0 - exp( ( ${knee} - bodyBrightest ) / ${room} ) ) ) / bodyBrightest;
	vec3 outgoingLight = bodyLight + totalEmissiveRadiance;`

type Shader = Parameters<THREE.Material['onBeforeCompile']>[0]
function bend(this: THREE.Material, shader: Shader, renderer: THREE.WebGLRenderer): void {
  THREE.Material.prototype.onBeforeCompile.call(this, shader, renderer) // the sun shadows' uniform (SunShadows.tsx)
  shader.fragmentShader = shader.fragmentShader.replace(BODY_LIGHT_LINE, BENT)
}
const key = () => 'oasis-avatar-colours'

/** Whether this material bends its light. */
export const keepsColours = (material: THREE.Material): boolean => material.onBeforeCompile === bend

/** A body's standard material bends its light from now on. One with a hook of its own, or of another kind, is left alone. */
export function keepColours(material: THREE.Material): void {
  if (!(material as THREE.MeshStandardMaterial).isMeshStandardMaterial || keepsColours(material)) return
  if (material.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) return
  material.onBeforeCompile = bend
  material.customProgramCacheKey = key
  material.needsUpdate = true
}
