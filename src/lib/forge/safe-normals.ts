// A single (0,0,0) corner can make a whole triangle non-finite on D3D11.
// Bloom then spreads it over the screen. Guard Three's shared vertex normal
// after skinning and transforms, before interpolation or any lighting.
// A missing direction faces the camera in view space. Valid normals keep
// Three's normalization. No mesh walk, texture read or extra render pass.
import { ShaderChunk } from 'three'

export function safeNormals(chunk: string): string {
  return chunk.replace(
    'vNormal = normalize( transformedNormal );',
    `vNormal = dot( transformedNormal, transformedNormal ) > 0.0
      ? normalize( transformedNormal )
      : vec3( 0.0, 0.0, 1.0 );`,
  )
}

if (ShaderChunk?.normal_vertex) ShaderChunk.normal_vertex = safeNormals(ShaderChunk.normal_vertex)
