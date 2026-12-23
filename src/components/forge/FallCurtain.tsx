import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import type { Mesh } from 'three'
import type { FallReturn } from '../../lib/forge/fall-return'

const ignoreRay = () => {}

/** A clip-space veil without input, DOM focus or menu state. */
// Register after movement on the same rig so the teleport frame is dark.
export function useFallCurtain(fall: FallReturn) {
  const mesh = useRef<Mesh>(null)
  const uniforms = useMemo(() => ({ alpha: { value: 0 } }), [])
  useFrame(({ gl }) => {
    const alpha = gl.xr.isPresenting ? 0 : fall.opacity()
    if (mesh.current) mesh.current.visible = alpha > 0
    uniforms.alpha.value = alpha
  })
  return (
    <mesh ref={mesh} visible={false} frustumCulled={false} raycast={ignoreRay} renderOrder={1e6}>
      <planeGeometry args={[2, 2]} />
      <shaderMaterial transparent depthTest={false} depthWrite={false} uniforms={uniforms}
        vertexShader="void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }"
        fragmentShader="uniform float alpha; void main(){ gl_FragColor = vec4(0.0, 0.0, 0.0, alpha); }" />
    </mesh>
  )
}
