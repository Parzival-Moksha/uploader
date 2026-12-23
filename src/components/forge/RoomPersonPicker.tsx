'use client'

import { useThree } from '@react-three/fiber'
import { useEffect, type RefObject } from 'react'
import * as THREE from 'three'
import { selectPerson } from '@/lib/collab/room-people'
import { useInputManager } from '@/lib/input-manager'
import { SPELL_DEFS } from '@/lib/spellbook'
import { useOasisStore } from '@/store/oasisStore'

export type PersonBodies = Map<string, RefObject<THREE.Group>>

// Remote VRMs and their fallback bodies deliberately don't raycast. Use their interpolated
// feet and actual billboard, never their last network pose. No mesh or per-frame picker.
export function personAt(ray: THREE.Raycaster, bodies: PersonBodies, scene: THREE.Scene): string | null {
  let nearest: string | null = null
  let distance = Infinity
  const feet = new THREE.Vector3()
  const box = new THREE.Box3()
  const hit = new THREE.Vector3()
  const plateHits: THREE.Intersection[] = []
  for (const [sid, ref] of bodies) {
    const body = ref.current
    if (!body?.visible) continue
    body.getWorldPosition(feet)
    const plate = body.getObjectByName('remote-player-nameplate')
    const height = plate ? plate.getWorldPosition(hit).y - feet.y : 1.85
    box.min.set(feet.x - 0.39, feet.y, feet.z - 0.39)
    box.max.set(feet.x + 0.39, feet.y + Math.max(1.05, height), feet.z + 0.39)
    let d = ray.ray.intersectBox(box, hit) ? hit.distanceTo(ray.ray.origin) : Infinity
    if (plate instanceof THREE.Mesh && plate.visible) {
      plateHits.length = 0
      THREE.Mesh.prototype.raycast.call(plate, ray, plateHits)
      if (plateHits.length) d = Math.min(d, plateHits[0].distance)
    }
    if (d < distance) { nearest = sid; distance = d }
  }
  if (!nearest) return null
  ray.far = distance
  // A solid wall between the camera and a player takes precedence over that player's card.
  for (const { object } of ray.intersectObjects(scene.children, true)) {
    if (!(object instanceof THREE.Mesh)) continue
    let visible = true
    for (let node: THREE.Object3D | null = object; node; node = node.parent) {
      if (!node.visible) { visible = false; break }
    }
    const materials = Array.isArray(object.material) ? object.material : [object.material]
    if (visible && materials.some(m => m.visible && m.colorWrite && (!m.transparent || m.opacity > 0.5))) return null
  }
  return nearest
}

export function RoomPersonPicker({ bodies }: { bodies: PersonBodies }) {
  const { gl, camera, scene } = useThree()
  useEffect(() => {
    const canvas = gl.domElement
    let down: { x: number; y: number; drag: boolean } | null = null
    function pick(x: number, y: number, locked: boolean) {
      const input = useInputManager.getState()
      const s = useOasisStore.getState()
      const spell = s.selectedSpellId
      if (!bodies.size || input.hasActiveUILayer() || !['orbit', 'noclip', 'third-person'].includes(input.inputState)
        || s.placementPending || s.paintMode || s.terrainBrushPanelOpen || gl.xr.isPresenting
        || (spell && spell !== 'sky-leap' && SPELL_DEFS[spell]?.category === 'combat')) return false
      const rect = canvas.getBoundingClientRect()
      if (!rect.width || !rect.height) return false
      const ndc = locked ? new THREE.Vector2() : new THREE.Vector2(
        (x - rect.left) / rect.width * 2 - 1, 1 - (y - rect.top) / rect.height * 2,
      )
      const ray = new THREE.Raycaster()
      ray.setFromCamera(ndc, camera)
      const sid = personAt(ray, bodies, scene)
      return !!sid && selectPerson(sid)
    }
    const start = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY, drag: e.button !== 0 || !e.isPrimary } }
    const move = (e: MouseEvent) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) down.drag = true
    }
    const cancel = () => { down = null }
    const click = (e: MouseEvent) => {
      move(e)
      const tap = down && !down.drag && !e.defaultPrevented && e.button === 0
      down = null
      if (!tap || !pick(e.clientX, e.clientY, document.pointerLockElement === canvas)) return
      e.preventDefault()
      e.stopImmediatePropagation() // don't also lock the mouse or select the object behind them
    }
    const touch = (e: Event) => {
      const { clientX, clientY } = (e as CustomEvent).detail
      if (pick(clientX, clientY, false)) e.preventDefault()
    }
    canvas.addEventListener('pointerdown', start, true)
    canvas.addEventListener('pointermove', move, true)
    canvas.addEventListener('pointercancel', cancel, true)
    canvas.addEventListener('click', click, true)
    window.addEventListener('oasis:person-tap', touch)
    return () => {
      canvas.removeEventListener('pointerdown', start, true)
      canvas.removeEventListener('pointermove', move, true)
      canvas.removeEventListener('pointercancel', cancel, true)
      canvas.removeEventListener('click', click, true)
      window.removeEventListener('oasis:person-tap', touch)
    }
  }, [bodies, gl, camera, scene])
  return null
}
