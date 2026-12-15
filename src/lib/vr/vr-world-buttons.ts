// ░▒▓ BUTTONS STANDING IN THE WORLD, PRESSED WITH A CONTROLLER RAY IN VR — the floating -5s / Play / +15s over a
// loudspeaker or a video (components/vr/VRMediaControls.tsx) and anything like them. They live outside OasisVR: a
// component registers its button meshes here, and OasisVR asks at the trigger.
//
//   selectstart  claimVrWorldPress(controller)  → a press token for the button on the ray, or null (the world gets it)
//   select       releaseVrWorldPress(controller, token) → runs the button only if the same button, bound to the same
//                thing, is still on the ray
//
// A button that acts on something that can change under it (the media buttons follow the nearest speaker) names that
// binding in `bound`. A press held on Play over speaker A and let go after the buttons moved to speaker B (or to B and
// back to A) is cancelled, not run on B (Merge Kid, 14 Dec).
//
// A claimed press never falls through to a teleport, a cast, the gun or an agent pick, even when it slides off the
// button (the press is then cancelled, like a panel press). Wizard, 14 Dec: "floating media controls should claim a
// press before the world action."

import * as THREE from 'three'

/** How far a controller reaches a world button, as OasisVR's own ray (setRay: 12 m). */
export const VR_WORLD_BUTTON_REACH_M = 12

export interface VrWorldButton {
  /** Unique while registered. */
  key: string
  /** The mesh (or group) the ray must hit. Hidden (itself or a parent) means not pressable. */
  object: THREE.Object3D
  action: () => void
  /** What the button acts on now (a generation, not just an id, so A, B and back to A is a change). */
  bound?: () => string
}

function pressToken(button: VrWorldButton): string {
  return JSON.stringify([button.key, button.bound?.() ?? ''])
}

const buttons = new Map<string, VrWorldButton>()

/** Add a button; the returned function removes it (only if it is still this one). */
export function registerVrWorldButton(button: VrWorldButton): () => void {
  buttons.set(button.key, button)
  return () => {
    if (buttons.get(button.key) === button) buttons.delete(button.key)
  }
}

export function vrWorldButtonCount(): number {
  return buttons.size
}

function shown(object: THREE.Object3D): boolean {
  for (let o: THREE.Object3D | null = object; o; o = o.parent) if (!o.visible) return false
  return true
}

const ray = new THREE.Raycaster()
const origin = new THREE.Vector3()
const quat = new THREE.Quaternion()
const direction = new THREE.Vector3()

/** The controller's ray, as OasisVR aims it: from the grip forward along its -Z, 12 m. */
export function aimVrWorldRay(controller: THREE.Object3D, raycaster: THREE.Raycaster = ray): THREE.Raycaster {
  controller.updateWorldMatrix(true, false)
  controller.getWorldPosition(origin)
  controller.getWorldQuaternion(quat)
  direction.set(0, 0, -1).applyQuaternion(quat).normalize()
  raycaster.set(origin, direction)
  raycaster.near = 0
  raycaster.far = VR_WORLD_BUTTON_REACH_M
  return raycaster
}

/** The nearest shown button the ray hits, or null. */
export function vrWorldButtonOnRay(raycaster: THREE.Raycaster): VrWorldButton | null {
  let best: VrWorldButton | null = null
  let bestDistance = Infinity
  for (const button of buttons.values()) {
    if (!shown(button.object)) continue
    const hit = raycaster.intersectObject(button.object, true)[0]
    if (hit && hit.distance < bestDistance) { best = button; bestDistance = hit.distance }
  }
  return best
}

/** The button this controller points at now, or null. */
export function vrWorldButtonUnder(controller: THREE.Object3D): VrWorldButton | null {
  if (!buttons.size) return null
  return vrWorldButtonOnRay(aimVrWorldRay(controller))
}

/** At selectstart: a token for the button this controller presses, or null when the world should get the press. */
export function claimVrWorldPress(controller: THREE.Object3D): string | null {
  const button = vrWorldButtonUnder(controller)
  return button ? pressToken(button) : null
}

/**
 * At select: run the claimed button if the ray is still on it. Either way the press is spent (true: it ran).
 * The world never gets a claimed press.
 */
export function releaseVrWorldPress(controller: THREE.Object3D, token: string): boolean {
  const under = vrWorldButtonUnder(controller)
  if (!under || pressToken(under) !== token) return false
  under.action()
  return true
}
