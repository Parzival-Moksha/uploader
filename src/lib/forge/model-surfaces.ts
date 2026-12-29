import * as THREE from 'three'
import type { MeshBVH } from 'three-mesh-bvh'
import { STEP, HEAD, type ModelSurfaces } from './solids'

const EPS = 1e-5
type Instance = { id?: string; tree: MeshBVH; world: THREE.Matrix4; inverse: THREE.Matrix4; bounds: THREE.Box3 }

// Clip the triangle to the player's vertical span before measuring horizontal
// clearance. This leaves an arch open, even under a pitched or scaled model.
// The two convex clips of one triangle have at most five vertices.
const a = Array.from({ length: 6 }, () => new THREE.Vector3())
const b = a.map(() => new THREE.Vector3())
function clip(input: THREE.Vector3[], count: number, output: THREE.Vector3[], y: number, lower: boolean) {
  let n = 0
  for (let i = 0, j = count - 1; i < count; j = i++) {
    const p = input[j], q = input[i]
    const before = lower ? p.y > y : p.y < y
    const after = lower ? q.y > y : q.y < y
    if (before !== after) output[n++].lerpVectors(p, q, (y - p.y) / (q.y - p.y))
    if (after) output[n++].copy(q)
  }
  return n
}

function pointInPolyXZ(poly: THREE.Vector3[], count: number, x: number, z: number): boolean {
  let inside = false
  for (let i = 0, j = count - 1; i < count; j = i++) {
    const xi = poly[i].x, zi = poly[i].z
    const xj = poly[j].x, zj = poly[j].z
    if (((zi > z) !== (zj > z)) && (x < ((xj - xi) * (z - zi)) / (zj - zi) + xi)) inside = !inside
  }
  return inside
}

const region = new THREE.Box3(), local = new THREE.Box3()
const ray = new THREE.Ray()
const nrm = new THREE.Vector3(), nMat = new THREE.Matrix3()
const originW = new THREE.Vector3(), hitW = new THREE.Vector3()
/** Flat upward exit threshold (|worldNormal.y| > 0.97 excludes dome/tent slopes). */
const FLAT_TOP_MIN_NY = 0.97
/** Steep vertical side-wall threshold (|worldNormal.y| < 0.12 excludes curved dome/tent shells). */
const STEEP_SIDE_MAX_NY = 0.12
export class WalkSurfaces implements ModelSurfaces {
  private models: Instance[] = []
  private cameraModels?: Instance[]

  add(tree: MeshBVH, matrix: THREE.Matrix4, id?: string) {
    if (!matrix.determinant()) return
    const world = matrix.clone(), inverse = matrix.clone().invert()
    const bounds = tree.getBoundingBox(new THREE.Box3()).applyMatrix4(world)
    this.models.push({ tree, world, inverse, bounds, id })
  }

  /** Camera-only copy during a drag. Keep the walking snapshot and the tree intact. */
  moveCameraModel(id: string, matrix: THREE.Matrix4) {
    this.cameraModels ??= this.models.slice()
    const models = this.cameraModels
    const i = models.findIndex(m => m.id === id)
    if (i < 0) return
    const { tree } = models[i]
    const bounds = tree.getBoundingBox(new THREE.Box3()).applyMatrix4(matrix)
    models[i] = { id, tree, bounds, world: matrix.clone(), inverse: matrix.clone().invert() }
  }

  /** Reuse the walking tree, from the player out. Double-sided even inside a shell.
   * Return the fraction in world space so non-uniformly scaled placements still agree. */
  cameraContact(from: THREE.Vector3, to: THREE.Vector3, skip?: ReadonlySet<string>): number {
    if (from.equals(to)) return Infinity
    let best = Infinity
    region.min.copy(from).min(to)
    region.max.copy(from).max(to)
    for (const { id, bounds, inverse, tree } of this.cameraModels ?? this.models) {
      if (!region.intersectsBox(bounds)) continue
      if (id && skip?.has(id)) continue
      ray.origin.copy(from).applyMatrix4(inverse)
      ray.direction.copy(to).applyMatrix4(inverse).sub(ray.origin)
      const length = ray.direction.length()
      if (!(length > 0)) continue
      ray.direction.normalize()
      const contact = tree.raycastFirst(ray, THREE.DoubleSide, 0, length)
      if (!contact) continue
      const walkOnly = tree.geometry.getAttribute('walkOnly')
      if (!walkOnly || !contact.face || !walkOnly.getX(contact.face.a)) {
        best = Math.min(best, contact.distance / length)
      } else {
        // A solid pane can share its tree with an opaque frame or a wall
        // behind it. Only pay for the extra hits when the first is glass.
        for (const h of tree.raycast(ray, THREE.DoubleSide, 0, length)) {
          if (h.face && !walkOnly.getX(h.face.a)) best = Math.min(best, h.distance / length)
        }
      }
    }
    return best
  }

  floor(x: number, z: number, limit: number, above = false) {
    let best: number | null = null
    for (const { bounds, world, inverse, tree } of this.models) {
      if (x < bounds.min.x || x > bounds.max.x || z < bounds.min.z || z > bounds.max.z ||
          (above ? bounds.max.y < limit - EPS : bounds.min.y > limit + EPS)) continue
      ray.origin.set(x, limit + (above ? -EPS : EPS), z)
      ray.direction.set(0, above ? 1 : -1, 0)
      ray.applyMatrix4(inverse)
      const hit = tree.raycastFirst(ray, above ? THREE.BackSide : THREE.FrontSide)
      if (!hit) continue
      const y = hit.point.applyMatrix4(world).y
      if (best === null || (above ? y < best : y > best)) best = y
    }
    return best
  }

  obstructed(x: number, z: number, feetY: number, radius: number): boolean {
    const minHeadY = feetY + 0.08
    const maxHeadY = feetY + HEAD - 0.04
    const midY = feetY + HEAD * 0.5
    for (const { bounds, world, inverse, tree } of this.models) {
      if (x < bounds.min.x || x > bounds.max.x || z < bounds.min.z || z > bounds.max.z ||
          bounds.max.y < minHeadY || bounds.min.y > maxHeadY) continue
      ray.origin.set(x, minHeadY, z)
      ray.direction.set(0, 1, 0)
      ray.applyMatrix4(inverse)
      const upHit = tree.raycastFirst(ray, THREE.DoubleSide)
      if (!upHit) continue
      const yHit = hitW.copy(upHit.point).applyMatrix4(world).y
      if (yHit > minHeadY && yHit < maxHeadY) return true
      // Closed-solid enclosure heuristic (Wizard): an exiting flat top (|worldNormal.y| > 0.97)
      // paired with >= 2 exiting steep vertical sides (|worldNormal.y| < 0.12), where either the
      // top is within 2*HEAD or a qualifying side wall is within HEAD horizontally. Catches thick
      // walls, Moon ring corners, and tall 10 m pillars while keeping 3.2 m / 5 m domes, cone tents,
      // sky spheres, high arches, and open canopies clear.
      if (upHit.face && upHit.face.normal.dot(ray.direction) > EPS) {
        nMat.getNormalMatrix(world)
        nrm.copy(upHit.face.normal).applyMatrix3(nMat).normalize()
        if (Math.abs(nrm.y) > FLAT_TOP_MIN_NY) {
          const topNear = yHit - feetY <= 2 * HEAD
          let exits = 0
          let closeSide = false
          originW.set(x, midY, z)
          const checkSide = (dx: number, dz: number) => {
            ray.origin.set(x, midY, z)
            ray.direction.set(dx, 0, dz)
            ray.applyMatrix4(inverse)
            const h = tree.raycastFirst(ray, THREE.DoubleSide)
            if (!h?.face || h.face.normal.dot(ray.direction) <= EPS) return
            nrm.copy(h.face.normal).applyMatrix3(nMat).normalize()
            if (Math.abs(nrm.y) >= STEEP_SIDE_MAX_NY) return
            exits++
            if (!closeSide) {
              const dist = hitW.copy(h.point).applyMatrix4(world).distanceTo(originW)
              if (dist <= HEAD) closeSide = true
            }
          }
          checkSide(1, 0)
          checkSide(-1, 0)
          if (exits < 2 || (!topNear && !closeSide)) checkSide(0, 1)
          if (exits < 2 || (!topNear && !closeSide)) checkSide(0, -1)
          if (exits >= 2 && (topNear || closeSide)) return true
        }
      }
    }
    const bottom = feetY + STEP + EPS
    const top = feetY + HEAD - EPS
    region.min.set(x - radius, bottom, z - radius)
    region.max.set(x + radius, top, z + radius)
    const r2 = radius * radius
    for (const { bounds, world, inverse, tree } of this.models) {
      if (!bounds.intersectsBox(region)) continue
      local.copy(region).applyMatrix4(inverse)
      let hit = false
      tree.shapecast({
        intersectsBounds: box => box.intersectsBox(local),
        intersectsTriangle: tri => {
          a[0].copy(tri.a).applyMatrix4(world)
          a[1].copy(tri.b).applyMatrix4(world)
          a[2].copy(tri.c).applyMatrix4(world)
          const count = clip(b, clip(a, 3, b, bottom, true), a, top, false)
          if (count < 3) return false
          if (pointInPolyXZ(a, count, x, z)) { hit = true; return true }
          for (let i = 0, j = count - 1; i < count; j = i++) {
            const p = a[j], q = a[i], ex = q.x - p.x, ez = q.z - p.z
            const len = ex * ex + ez * ez
            const t = len ? Math.max(0, Math.min(1, ((x - p.x) * ex + (z - p.z) * ez) / len)) : 0
            const vx = x - p.x - t * ex, vz = z - p.z - t * ez
            if (vx * vx + vz * vz < r2) { hit = true; return true }
          }
          return false
        },
      })
      if (hit) return true
    }
    return false
  }

  blocker(x: number, z: number, nx: number, nz: number, feetY: number, radius: number) {
    const ceiling = feetY + HEAD - EPS
    const hit = this.contact(x, z, nx, nz, radius, feetY + STEP + EPS, ceiling)
    if (!hit) return null
    // A tread can be shorter than the body's radius. The second riser may
    // already touch the toes while the centre is still on the previous stair.
    // Require a genuine intermediate tread, and never raise the feet here.
    const toe = Math.max(this.floor(nx, nz, feetY + STEP) ?? -Infinity,
      this.floor(nx - hit[0] * radius * 0.5, nz - hit[1] * radius * 0.5, feetY + STEP) ?? -Infinity)
    if (toe <= feetY + EPS) return hit
    return this.contact(x, z, nx, nz, radius, toe + STEP + EPS, ceiling)
  }

  private contact(x: number, z: number, nx: number, nz: number, radius: number, bottom: number, top: number): [number, number] | null {
    region.min.set(nx - radius, bottom, nz - radius)
    region.max.set(nx + radius, top, nz + radius)
    const dx = nx - x, dz = nz - z
    let best = radius * radius, normal: [number, number] | null = null
    for (const { bounds, world, inverse, tree } of this.models) {
      if (!bounds.intersectsBox(region)) continue
      local.copy(region).applyMatrix4(inverse)
      tree.shapecast({
        intersectsBounds: box => box.intersectsBox(local),
        intersectsTriangle: tri => {
          a[0].copy(tri.a).applyMatrix4(world)
          a[1].copy(tri.b).applyMatrix4(world)
          a[2].copy(tri.c).applyMatrix4(world)
          const count = clip(b, clip(a, 3, b, bottom, true), a, top, false)
          for (let i = 0, j = count - 1; i < count; j = i++) {
            const p = a[j], q = a[i], ex = q.x - p.x, ez = q.z - p.z
            const len = ex * ex + ez * ez
            const t = len ? Math.max(0, Math.min(1, ((nx - p.x) * ex + (nz - p.z) * ez) / len)) : 0
            const vx = nx - p.x - t * ex, vz = nz - p.z - t * ez
            const distance = vx * vx + vz * vz
            if (distance >= best) continue
            // Use the side the feet came from, even across a paper-thin wall.
            const from = len ? Math.max(0, Math.min(1, ((x - p.x) * ex + (z - p.z) * ez) / len)) : 0
            const ox = x - p.x - from * ex, oz = z - p.z - from * ez
            if (ox * dx + oz * dz >= -1e-9) continue
            const length = Math.hypot(ox, oz)
            normal = [ox / length, oz / length]
            best = distance
          }
          return false
        },
      })
    }
    return normal
  }
}
