import * as THREE from 'three'

// A single dynamic mesh. Quads can face the eye, run along a velocity
// vector in the world or lie flat. No objects are mounted per particle.
export function createBoltBatch(limit: number, name: string, vertexShader: string, fragmentShader: string) {
  const geo = new THREE.BufferGeometry()
  const position = new THREE.BufferAttribute(new Float32Array(limit * 12), 3).setUsage(THREE.DynamicDrawUsage)
  const effect = new THREE.BufferAttribute(new Float32Array(limit * 16), 4).setUsage(THREE.DynamicDrawUsage)
  const uv = new THREE.BufferAttribute(new Float32Array(limit * 8), 2)
  const index = []
  for (let i = 0; i < limit * 4; i += 4) {
    uv.setXY(i, -1, -1).setXY(i + 1, 1, -1).setXY(i + 2, 1, 1).setXY(i + 3, -1, 1)
    index.push(i, i + 1, i + 2, i, i + 2, i + 3)
  }
  geo.setIndex(index)
  geo.setAttribute('position', position)
  geo.setAttribute('uv', uv)
  geo.setAttribute('effect', effect)
  const material = new THREE.ShaderMaterial({
    vertexShader, fragmentShader,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  })
  material.forceSinglePass = true
  const mesh = new THREE.Mesh(geo, material)
  mesh.frustumCulled = false
  mesh.raycast = () => {}
  mesh.name = name
  mesh.renderOrder = 2
  // Submit one degenerate quad on mount so even a first-shot spark
  // uses an existing program. No idle draws after that.
  geo.setDrawRange(0, 6)
  let count = 0
  function quad(shape: number, centre: THREE.Vector3, x: THREE.Vector3, y: THREE.Vector3,
    width: number, height: number, age: number, style: number, alpha: number) {
    if (count >= limit || alpha <= 0) return
    const base = count++ * 4
    for (let i = base; i < base + 4; i++) {
      const u = uv.getX(i) * width, v = uv.getY(i) * height
      position.setXYZ(i, centre.x + x.x * u + y.x * v, centre.y + x.y * u + y.y * v, centre.z + x.z * u + y.z * v)
      effect.setXYZW(i, shape, age, style, alpha)
    }
  }
  function flush() {
    mesh.visible = count > 0
    geo.setDrawRange(0, count * 6)
    if (count) {
      for (const attr of [position, effect]) {
        attr.clearUpdateRanges()
        attr.addUpdateRange(0, count * 4 * attr.itemSize)
        attr.needsUpdate = true
      }
    }
    count = 0
  }
  return { mesh, quad, flush, dispose: () => { geo.dispose(); material.dispose() } }
}
