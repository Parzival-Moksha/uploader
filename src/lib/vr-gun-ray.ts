// ░▒▓ THE MACHINE GUN'S RAY IN VR — the right controller, read fresh at each round ▓▒░
// Anorak, 6 Dec: the machine gun on the controller's ray. While the right trigger is held with the gun in hand, OasisVR
// sets a source here (the controller's current pose); MachineGunLayer reads it at every round, so moving the hand moves
// the stream of bullets. Cleared on the trigger's release.
import type * as THREE from 'three'

export interface VrGunRay { origin: THREE.Vector3; direction: THREE.Vector3 }

let source: (() => VrGunRay | null) | null = null

/** OasisVR: the controller to fire along (null when the trigger is released). */
export function setVrGunRay(next: (() => VrGunRay | null) | null): void { source = next }

/** The ray to fire this round along, or null (not firing from a controller). */
export function getVrGunRay(): VrGunRay | null { return source ? source() : null }
