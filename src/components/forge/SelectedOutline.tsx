'use client'

// A quiet line round the thing he clicked, and nothing else (the owner, 1 Jan 2027: a newcomer "just clicked on random
// stuff with her left click. And that would ... display the ring and this placement thing. I'm wondering if we actually
// need that at all"). The thing alone is drawn in white into a small picture, and its edge is laid over the world: a real
// outline on any model, also one in motion. Costs nothing while nothing is selected.

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { isPlacementSurface } from '../../lib/forge/placement-surface'
import type { MenuStyleId } from '../../lib/ui-kit/menu-look'

/** A layer no camera looks at: what the outline draws. */
const OUTLINE_LAYER = 29
const noRays = () => {}
const LINE: Record<MenuStyleId, string> = { forged: '#d9b168', terminal: '#3fbf6c', parchment: '#d8bd84', glass: '#a9cbe0' }

/** What of a thing makes its shape: no pick boxes, no glow that is seen through. */
export function outlined(node: THREE.Object3D): boolean {
  if (!isPlacementSurface(node)) return false
  return [(node as THREE.Mesh).material].flat().some(m => m && m.visible !== false && !(m.transparent && (m.opacity < 0.5 || !m.depthWrite)))
}

/** Marks the drawn parts of a thing for the outline; what loads later is found at the next call. Returns how many. */
export function markOutlined(root: THREE.Object3D, marked: Set<THREE.Object3D>): number {
  root.traverse(node => {
    if (marked.has(node) || !outlined(node)) return
    node.layers.enable(OUTLINE_LAYER)
    marked.add(node)
  })
  return marked.size
}

export function unmarkOutlined(marked: Set<THREE.Object3D>): void {
  for (const node of marked) node.layers.disable(OUTLINE_LAYER)
  marked.clear()
}

function createOutline(style: MenuStyleId) {
  const target = new THREE.WebGLRenderTarget(1, 1, { samples: 4, depthBuffer: true })
  const white = new THREE.MeshBasicMaterial({ color: '#ffffff', fog: false, toneMapped: false, side: THREE.DoubleSide })
  const stage = new THREE.Scene()
  stage.overrideMaterial = white
  // The thing stays where it is in the world: it is only lent to this scene for the draw, and its places are known.
  stage.matrixWorldAutoUpdate = false
  const material = new THREE.ShaderMaterial({
    uniforms: { uShape: { value: target.texture }, uDot: { value: new THREE.Vector2(1, 1) }, uHere: { value: 1 }, uLine: { value: new THREE.Color(LINE[style]) } },
    vertexShader: 'varying vec2 vAt; uniform float uHere; void main(){ vAt = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, uHere > 0.5 ? 0.0 : 2.0, 1.0); }',
    fragmentShader: `
      varying vec2 vAt; uniform sampler2D uShape; uniform vec2 uDot; uniform vec3 uLine;
      float near(float r){
        float most = 0.0;
        for (int i = 0; i < 12; i++) { float a = float(i) * 0.5235988; most = max(most, texture2D(uShape, vAt + vec2(cos(a), sin(a)) * r * uDot).r); }
        return most;
      }
      void main(){
        float own = texture2D(uShape, vAt).r;
        float shade = near(3.6);
        if (shade <= 0.01 || own >= 0.99) discard;
        float line = near(2.0) * (1.0 - own);
        // A dark breath outside the line keeps it readable on a bright sky.
        gl_FragColor = vec4(mix(vec3(0.03), uLine, line), max(line * 0.9, shade * (1.0 - own) * 0.3));
        #include <colorspace_fragment>
      }`,
    transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
  })
  let seenBy: THREE.Camera | null = null
  const size = new THREE.Vector2(), clear = new THREE.Color()
  return {
    material,
    /** Only in the picture it was made for: never over a photo, a map or a portal drawn with another camera. */
    onlyHere: (camera: THREE.Camera) => { material.uniforms.uHere.value = camera === seenBy ? 1 : 0 },
    draw(gl: THREE.WebGLRenderer, node: THREE.Object3D, camera: THREE.Camera) {
      seenBy = camera
      gl.getSize(size)
      const [w, h] = [Math.max(1, Math.round(size.x)), Math.max(1, Math.round(size.y))]
      if (target.width !== w || target.height !== h) target.setSize(w, h)
      material.uniforms.uDot.value.set(1 / w, 1 / h)
      camera.updateMatrixWorld()
      node.updateWorldMatrix(true, true)
      const before = { target: gl.getRenderTarget(), alpha: gl.getClearAlpha(), layers: camera.layers.mask, xr: gl.xr.enabled, shadows: gl.shadowMap.autoUpdate, auto: gl.autoClear }
      gl.getClearColor(clear)
      try {
        gl.xr.enabled = false
        gl.shadowMap.autoUpdate = false
        gl.autoClear = true
        camera.layers.set(OUTLINE_LAYER)
        stage.children = [node]
        gl.setRenderTarget(target)
        gl.setClearColor('#000000', 1)
        gl.render(stage, camera)
      } finally {
        stage.children = []
        camera.layers.mask = before.layers
        gl.setRenderTarget(before.target)
        gl.setClearColor(clear, before.alpha)
        gl.autoClear = before.auto
        gl.shadowMap.autoUpdate = before.shadows
        gl.xr.enabled = before.xr
      }
    },
    dispose() { target.dispose(); white.dispose(); material.dispose() },
  }
}

export function SelectedOutline({ target, style }: { target: React.RefObject<THREE.Object3D | null>; style: MenuStyleId }) {
  const quad = useRef<THREE.Mesh>(null)
  const marked = useRef(new Set<THREE.Object3D>())
  const looked = useRef(-Infinity)
  const outline = useMemo(() => createOutline(style), [style])
  useEffect(() => () => outline.dispose(), [outline])
  useEffect(() => { const all = marked.current; return () => unmarkOutlined(all) }, [])

  useFrame(({ gl, camera }) => {
    const mesh = quad.current, node = target.current
    if (!mesh) return
    mesh.visible = false
    if (!node || gl.xr.isPresenting) return
    const now = performance.now()
    if (now - looked.current > 500) { looked.current = now; markOutlined(node, marked.current) }
    if (!marked.current.size) return
    outline.draw(gl, node, camera)
    mesh.visible = true
  })

  return (
    <mesh ref={quad} visible={false} material={outline.material} frustumCulled={false} raycast={noRays} onBeforeRender={(_gl, _scene, camera) => outline.onlyHere(camera)} renderOrder={9e5} userData={{ noPlacementSurface: true }}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  )
}
