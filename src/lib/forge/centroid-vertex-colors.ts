// Vertex colours read inside the triangle (27 Dec: black and white points on the lotus fountains of Oasis Dusk).
// With MSAA a pixel that a triangle only touches is shaded at its centre, which can lie outside that triangle. On thin
// shapes whose colour changes strongly from corner to corner the colour is then extrapolated: below 0 or above 1, and
// the effects' half-float buffer keeps such a value. `centroid` reads it at a point that is covered.
// Import this before the first material compiles: three puts these chunks into every shader with vertex colours.

import * as THREE from 'three'

const DECLARATION = /(?<!centroid )\bvarying (?=vec[34] vColor;)/g

/** Both stages must say the same, so either both texts are as three 0.162 has them and both change, or neither does. */
export function centroidColors(vertex: unknown, fragment: unknown): [string, string] | null {
  const known = (text: unknown): text is string => typeof text === 'string'
    && ['vec3', 'vec4'].every(kind => text.split(`varying ${kind} vColor;`).length === 2)
  if (!known(vertex) || !known(fragment)) return null
  return [vertex.replace(DECLARATION, 'centroid varying '), fragment.replace(DECLARATION, 'centroid varying ')]
}

const colors = centroidColors(THREE.ShaderChunk?.color_pars_vertex, THREE.ShaderChunk?.color_pars_fragment)
if (colors) [THREE.ShaderChunk.color_pars_vertex, THREE.ShaderChunk.color_pars_fragment] = colors
