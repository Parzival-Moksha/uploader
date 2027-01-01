// ░▒▓ BODY FADE — a body's opacity without touching its shared materials ▓▒░
// The leaving and arriving effects fade a body through copies of its materials (another agent wearing the same avatar must never
// fade with it). A body can grow meshes while it fades: the real model replaces its loading placeholder a moment after the effect
// starts. `adopt` is called at the start and every frame, so a late mesh gets its copies at the current opacity before it is
// ever drawn. `restore` puts every original back, late ones included. Three only: no React, no store.

import * as THREE from 'three'
import { keepColours, keepsColours } from '../forge/avatar-colours'

interface Swap { mesh: THREE.Mesh; original: THREE.Material | THREE.Material[]; copies: THREE.Material[]; base: number[] }

export interface BodyFade {
  /** Copies of the materials of every mesh under `root` not seen yet, at the opacity last set. Returns how many were new. */
  adopt: (root: THREE.Object3D) => number
  /** Opacity 0..1 for every copy (and for those adopted after). */
  setOpacity: (value: number) => void
  /** The originals back on their meshes, copies disposed. */
  restore: () => void
  /** For tests: how many meshes are swapped. */
  size: () => number
}

const fadeCopies = new WeakSet<THREE.Material>()
/** Does this mesh wear see-through copies right now? Whoever changes a body's look waits for the fade's end: it puts the originals back. */
export function wearsFade(mesh: THREE.Mesh): boolean {
  return Array.isArray(mesh.material) ? mesh.material.some(m => fadeCopies.has(m)) : fadeCopies.has(mesh.material)
}

export function createBodyFade(skip: (mesh: THREE.Mesh) => boolean = () => false): BodyFade {
  let seen = new WeakSet<THREE.Object3D>()
  let swaps: Swap[] = []
  let opacity: number | null = null
  return {
    adopt(root) {
      let added = 0
      root.traverse(object => {
        const mesh = object as THREE.Mesh
        if (!mesh.isMesh || !mesh.material || seen.has(mesh) || skip(mesh)) return
        seen.add(mesh)
        const original = mesh.material
        const list = Array.isArray(original) ? original : [original]
        const copies = list.map(material => {
          const copy = material.clone()
          if (keepsColours(material)) keepColours(copy) // three's clone leaves a material's hook behind
          copy.transparent = true
          fadeCopies.add(copy)
          return copy
        })
        mesh.material = Array.isArray(original) ? copies : copies[0]
        const base = list.map(material => material.opacity ?? 1)
        swaps.push({ mesh, original, copies, base })
        if (opacity !== null) copies.forEach((copy, i) => { copy.opacity = base[i] * opacity! })
        added++
      })
      return added
    },
    setOpacity(value) {
      opacity = value
      for (const swap of swaps) swap.copies.forEach((copy, i) => { copy.opacity = swap.base[i] * value })
    },
    restore() {
      for (const swap of swaps) {
        swap.mesh.material = swap.original
        swap.copies.forEach(copy => copy.dispose())
      }
      swaps = []
      seen = new WeakSet()
      opacity = null
    },
    size: () => swaps.length,
  }
}
