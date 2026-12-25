'use client'

import { useThree } from '@react-three/fiber'
import { useEffect, type RefObject } from 'react'
import * as THREE from 'three'
import { selectPerson, selectRemoteAgent, useRoomPeople, type SelectedRemoteAgent } from '@/lib/collab/room-people'
import { useInputManager, type InputState } from '@/lib/input-manager'
import { SPELL_DEFS } from '@/lib/spellbook'
import { useOasisStore } from '@/store/oasisStore'

export type PersonBodies = Map<string, RefObject<THREE.Group>>
export type RemoteAgentBodies = Map<string, { ref: RefObject<THREE.Group>; agent: SelectedRemoteAgent }>

// Remote VRMs and their fallback bodies deliberately don't raycast. Use their interpolated
// feet and actual billboard, never their last network pose. No mesh or per-frame picker.
function closestHit(
  ray: THREE.Raycaster,
  entries: Iterable<[string, RefObject<THREE.Group>]>,
): { id: string; distance: number } | null {
  let nearest: string | null = null
  let distance = Infinity
  const feet = new THREE.Vector3()
  const box = new THREE.Box3()
  const hit = new THREE.Vector3()
  const plateHits: THREE.Intersection[] = []
  for (const [id, ref] of entries) {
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
    if (d < distance) { nearest = id; distance = d }
  }
  return nearest ? { id: nearest, distance } : null
}

function occludedByWall(ray: THREE.Raycaster, distance: number, scene: THREE.Scene): boolean {
  ray.far = distance
  // A solid wall between the camera and a player takes precedence over that player's card.
  for (const { object } of ray.intersectObjects(scene.children, true)) {
    if (!(object instanceof THREE.Mesh)) continue
    let visible = true
    for (let node: THREE.Object3D | null = object; node; node = node.parent) {
      if (!node.visible) { visible = false; break }
    }
    const materials = Array.isArray(object.material) ? object.material : [object.material]
    if (visible && materials.some(m => m.visible && m.colorWrite && (!m.transparent || m.opacity > 0.5))) return true
  }
  return false
}

export function personAt(ray: THREE.Raycaster, bodies: PersonBodies, scene: THREE.Scene): string | null {
  const hit = closestHit(ray, bodies)
  if (!hit) return null
  return occludedByWall(ray, hit.distance, scene) ? null : hit.id
}

const PICKABLE_CAMERA_STATES = new Set<InputState>(['orbit', 'noclip', 'third-person'])

/** Allow direct tap/click switching between avatars when either no UI layer is open in normal play,
 *  or ONLY a Person / Remote Agent card is open (so tapping Pip while Parzival's card is open switches directly). */
export function canPickRoomTarget(
  input: { inputState: InputState; _previousCameraState: InputState | null; _uiLayerStack: readonly string[] },
  roomPeople: { selected: string | null; selectedAgent: SelectedRemoteAgent | null },
): boolean {
  if (input._uiLayerStack.length === 0) return PICKABLE_CAMERA_STATES.has(input.inputState)
  const cardOnly = input._uiLayerStack.length === 1 && input._uiLayerStack[0] === 'world-chat'
  if (!cardOnly) return false
  if (!roomPeople.selected && !roomPeople.selectedAgent) return false
  return PICKABLE_CAMERA_STATES.has(input._previousCameraState ?? 'orbit')
}

export function RoomPersonPicker({ bodies, agents }: { bodies: PersonBodies; agents?: RemoteAgentBodies }) {
  const { gl, camera, scene } = useThree()
  useEffect(() => {
    const canvas = gl.domElement
    let down: { x: number; y: number; drag: boolean; pointerId: number; touch: boolean } | null = null
    function pick(x: number, y: number, locked: boolean) {
      const input = useInputManager.getState()
      const s = useOasisStore.getState()
      const spell = s.selectedSpellId
      const hasAgents = Boolean(agents && agents.size > 0)
      if ((!bodies.size && !hasAgents) || !canPickRoomTarget(input, useRoomPeople.getState())
        || s.placementPending || s.paintMode || s.terrainBrushPanelOpen || gl.xr.isPresenting
        || (spell && spell !== 'sky-leap' && SPELL_DEFS[spell]?.category === 'combat')) return false
      const rect = canvas.getBoundingClientRect()
      if (!rect.width || !rect.height) return false
      const ndc = locked ? new THREE.Vector2() : new THREE.Vector2(
        (x - rect.left) / rect.width * 2 - 1, 1 - (y - rect.top) / rect.height * 2,
      )
      const ray = new THREE.Raycaster()
      ray.setFromCamera(ndc, camera)
      const personHit = bodies.size ? closestHit(ray, bodies) : null
      const agentEntries: Array<[string, RefObject<THREE.Group>]> = agents
        ? [...agents.entries()].map(([id, entry]) => [id, entry.ref])
        : []
      const agentHit = agentEntries.length ? closestHit(ray, agentEntries) : null
      if (!personHit && !agentHit) return false
      const usePerson = Boolean(personHit && (!agentHit || personHit.distance <= agentHit.distance))
      const chosen = usePerson ? personHit! : agentHit!
      if (occludedByWall(ray, chosen.distance, scene)) return false
      if (usePerson) return selectPerson(chosen.id)
      const entry = agents?.get(chosen.id)
      return entry ? selectRemoteAgent(entry.agent) : false
    }
    const start = (e: PointerEvent) => {
      down = {
        x: e.clientX,
        y: e.clientY,
        drag: e.button !== 0 || !e.isPrimary,
        pointerId: e.pointerId,
        touch: e.pointerType === 'touch' || e.pointerType === 'pen',
      }
    }
    const move = (e: PointerEvent | MouseEvent) => {
      if (!down) return
      if ('pointerId' in e && e.pointerId !== down.pointerId) return
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) down.drag = true
    }
    const cancel = () => { down = null }
    const up = (e: PointerEvent) => {
      if (!down || !down.touch || e.pointerId !== down.pointerId) return
      // Check card-only state BEFORE touching `down` so native pen/touch taps in normal play (when touch-look is absent)
      // still reach the `click` handler with `down` intact (Merge Kid 5296).
      const input = useInputManager.getState()
      const people = useRoomPeople.getState()
      const cardOnly = input._uiLayerStack.length === 1 && input._uiLayerStack[0] === 'world-chat'
        && Boolean(people.selected || people.selectedAgent)
      if (!cardOnly) return
      move(e)
      const tap = !down.drag && !e.defaultPrevented
      down = null
      if (!tap) return
      if (pick(e.clientX, e.clientY, false)) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
    }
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
    canvas.addEventListener('pointerup', up, true)
    canvas.addEventListener('pointercancel', cancel, true)
    canvas.addEventListener('click', click, true)
    window.addEventListener('oasis:person-tap', touch)
    return () => {
      canvas.removeEventListener('pointerdown', start, true)
      canvas.removeEventListener('pointermove', move, true)
      canvas.removeEventListener('pointerup', up, true)
      canvas.removeEventListener('pointercancel', cancel, true)
      canvas.removeEventListener('click', click, true)
      window.removeEventListener('oasis:person-tap', touch)
    }
  }, [bodies, agents, gl, camera, scene])
  return null
}
