// A stream (local or received from a peer) may add a wall or a step across the player.
// Keep drawing and saving the exact model. Only this walker's collision and camera queries
// omit intersecting new pieces, and only until the walker clears their footprints.
import { craftedSolids, HEAD, RADIUS, topAt, type Solid } from './solids'
import { worldSolidIndex, type WorldSolidCache, type WorldSolidsInput } from './world-solids'

type Scenes = WorldSolidsInput['craftedScenes']
type Transforms = WorldSolidsInput['transforms']

export class CraftWalk {
  private world?: string
  private scenes?: Scenes
  private transforms?: Transforms
  private counts = new Map<string, number>()
  private inside = new Map<string, Map<number, Solid>>()
  private filtered?: Scenes
  private cache: WorldSolidCache = { current: null }

  get passing() { return this.inside.size > 0 }

  update(world: string, scenes: Scenes, transforms: Transforms, x: number, y: number, z: number) {
    const arrival = world !== this.world
    if (arrival) {
      this.world = world
      this.inside.clear()
    }
    let changed = arrival || this.scenes !== scenes
    if (changed || (this.passing && this.transforms !== transforms)) {
      const counts = new Map<string, number>()
      for (const scene of scenes) {
        if (!scene.id.startsWith('craft_')) continue
        const { id, objects } = scene
        counts.set(id, objects.length)
        if (arrival) continue // existing geometry belongs to the normal arrival and floor logic
        const previous = this.counts.get(id) ?? 0
        const held = this.inside.get(id)
        if (!held && previous >= objects.length) continue
        const check = (i: number) => {
          const [s] = craftedSolids([{ ...scene, objects: [objects[i]] }], transforms)
          if (!s || s.cy - s.hy >= y + HEAD || (topAt(s, x, z, RADIUS) ?? -Infinity) <= y + 1e-5) return
          if (!this.inside.has(id)) this.inside.set(id, new Map())
          this.inside.get(id)!.set(i, s)
        }
        // A reparse, save or unrelated geometry rebuild must not bring a wall back early.
        if (held) {
          this.inside.delete(id)
          for (const i of held.keys()) if (i < objects.length) check(i)
          changed = true
        }
        for (let i = previous; i < objects.length; i++) check(i)
      }
      for (const id of this.inside.keys()) if (!counts.has(id)) this.inside.delete(id)
      this.scenes = scenes
      this.transforms = transforms
      this.counts = counts
    }
    if (this.passing) {
      for (const [id, pieces] of this.inside) {
        for (const [i, solid] of pieces) {
          if (topAt(solid, x, z, RADIUS) !== null) continue
          pieces.delete(i)
          changed = true
        }
        if (!pieces.size) this.inside.delete(id)
      }
    }
    if (!changed) return
    this.cache.current = null
    this.filtered = this.passing ? scenes.map(scene => {
      const pieces = this.inside.get(scene.id)
      return pieces ? { ...scene, objects: scene.objects.filter((_, i) => !pieces.has(i)) } : scene
    }) : undefined
  }

  index(input: WorldSolidsInput) {
    return this.filtered
      ? worldSolidIndex({ ...input, craftedScenes: this.filtered }, Date.now(), this.cache)
      : worldSolidIndex(input)
  }
}
