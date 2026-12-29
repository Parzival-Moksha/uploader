import { PerspectiveCamera, Vector3 } from 'three'
import type { SolidIndex } from '../forge/solids'
import { computeFocusPose, type FocusFramingInput, type FocusPose, type Vec3 } from './village-layout'
import { TAG } from './village-tags'

/** A new place for the lens, not just the last decimals of the same one. */
export function lensMoved(a: FocusPose, b: FocusPose): boolean {
  const apart = (p: Vec3, q: Vec3) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
  return apart(a.position, b.position) > 0.05 || apart(a.target, b.target) > 0.05
}

/** Where the menu buttons at the top left end, with a small gap (the rail in Scene.tsx). */
export const MENU_RAIL_PX = 168

export interface TalkFramingInput extends FocusFramingInput {
  /** The menu buttons' right edge in view coordinates (-1 is the left edge of the picture, 1 the right one). */
  menuEdge?: number
  /** The name over the head, and the size chosen for names in Settings. */
  name?: string
  tagSize?: number
}

/** E only. In a room, frame both speakers in the space beside the session panel. */
export function talkView(input: TalkFramingInput, player: Vec3 | undefined, faceHeight: number, index: SolidIndex | null): FocusPose {
  const usual = computeFocusPose(input)
  if (!index || (!index.walls && !index.surfaces)) return usual
  const { walls, surfaces } = index
  const lens = new Vector3()
  function clear(from: Vector3, to: Vector3) {
    // Leave room behind the lens so a beam doesn't graze the near plane.
    lens.lerpVectors(from, to, 1 + 0.16 / Math.max(0.1, from.distanceTo(to)))
    return (walls?.contact(from, lens) ?? Infinity) > 1 && (surfaces?.cameraContact?.(from, lens) ?? Infinity) > 1
  }
  const face = new Vector3(...input.anchor)
  face.y += faceHeight
  const guest = new Vector3(...(player ?? input.anchor))
  guest.y += 1.65
  // A distant selection from the roster should still frame just the agent.
  const nearby = player && guest.distanceTo(face) < 3.6
  if (!nearby) guest.copy(face)
  const eye = new Vector3(...usual.position)
  const chest = face.clone().setY(face.y - 0.25)
  // Include headroom for tall player bodies, even when the agent sits on the floor.
  const crown = guest.clone().setY(guest.y + (nearby ? 0.65 : 0))
  const open = clear(face, eye) && clear(guest, eye) && clear(crown, eye)
  // Without a ceiling, leave a clear outdoor conversation exactly where it was.
  if (open && (!nearby || clear(face, face.clone().setY(face.y + 5)))) return usual

  const view = new PerspectiveCamera(input.fov, input.aspect)
  const right = input.panel === 'right' ? 1 - 2 * input.panelFraction : 1
  const bottom = input.panel === 'bottom' ? 2 * input.panelFraction - 1 : -1
  // The agent's head and name stay between the menu buttons and the panel. On a phone the sheet leaves no such column.
  const left = input.panel === 'right' ? Math.max(-0.8, input.menuEdge ?? -1) : -0.8
  const tagSize = input.tagSize ?? 1
  // About three quarters of the letter size per letter. A name too long for the free part may still be covered.
  const free = (right - left) * TAG.shrinkWithin * Math.tan((input.fov * Math.PI) / 360) * input.aspect
  const nameHalf = Math.min((input.name ?? '').length * TAG.nameSize * 0.75 * tagSize, free * 0.35) / 2
  /** The head and both ends of the name, where the tag really hangs: from above it leans away from the head. */
  function nameClear() {
    // Only a wish: in a very narrow window no shot may pass, and then a shot without it is still the right one.
    if (face.clone().project(view).x <= left) return false
    if (input.panel !== 'right' || !nameHalf) return true
    const depth = -face.clone().applyMatrix4(view.matrixWorldInverse).z
    const scale = Math.min(1, depth / TAG.shrinkWithin)
    const tag = face.clone().setY(face.y + 0.25 + (TAG.nameAt + TAG.nameSize / 2) * tagSize * scale)
    const along = new Vector3(eye.z - tag.z, 0, tag.x - eye.x).normalize().multiplyScalar(nameHalf * scale)
    return [tag.clone().add(along), tag.sub(along)].every(end => {
      const x = end.project(view).x
      return x > left && x < right
    })
  }
  function fits(target: Vec3, gap = 0.12) {
    view.position.copy(eye)
    view.lookAt(...target)
    view.updateMatrixWorld()
    const a = face.clone().project(view), b = guest.clone().project(view)
    const visible = (p: Vector3) => p.z < 1 && p.x > -0.8 && p.x < right - gap && p.y > bottom + 0.12 && p.y < 0.8
    return visible(a) && visible(b) && visible(crown.clone().project(view))
      && (!nearby || Math.abs(a.x - b.x) > 0.22)
  }
  if (open && faceHeight >= 1 && fits(usual.target) && nameClear() && clear(chest, eye)) return usual

  const mid = guest.clone().lerp(face, 0.5)
  mid.y -= input.panel === 'bottom' ? 0.05 : 0.25
  // Try the side facing the agent first. Shorten the shot before switching sides.
  // Three kinds of shot, the best first: the agent from the front, only its face, through a doorway.
  const found: FocusPose[][] = [[], [], []]
  const across = Math.atan2(guest.x - face.x, guest.z - face.z) - Math.PI / 2
  const first = !nearby ? input.rotationY : Math.cos(across - input.rotationY) >= 0 ? across : across + Math.PI
  // Scale toward the pair. Look over the desk first for a low seat.
  const shots = [[1, 0], [0.76, 0.65], [0.76, 0], [0.56, 0.45], [0.42, 0.35], [0.31, 0]]
  if (faceHeight < 1) shots.unshift([1, 0.85])
  for (const turn of [0, -0.55, 0.55, -1.05, Math.PI, Math.PI - 0.55, Math.PI + 0.55]) {
    const shot = computeFocusPose({ ...input, rotationY: first + turn, anchor: [mid.x, mid.y - 1.2, mid.z] })
    for (const [scale, rise] of shots) {
      eye.lerpVectors(mid, new Vector3(...shot.position), scale)
      eye.y += rise
      const target = mid.clone().lerp(new Vector3(...shot.target), scale).toArray()
      if (!fits(target) || !clear(face, eye) || !clear(guest, eye) || !clear(crown, eye)) continue
      const angle = Math.atan2(eye.x - face.x, eye.z - face.z)
      const side = new Vector3(Math.cos(angle), 0, -Math.sin(angle)).multiplyScalar(0.23)
      const kind = !clear(mid, eye) ? 2 // Talking through a doorway, the point between the two can lie inside the wall.
        : Math.cos(angle - input.rotationY) > Math.SQRT1_2 && clear(chest, eye)
          && clear(face.clone().add(side), eye) && clear(face.clone().sub(side), eye) ? 0 : 1
      found[kind].push({ position: eye.toArray(), target })
    }
  }
  // Stay at the best place and turn the lens until the name is clear. Only if that fails, try the next place.
  const shotsFound = found.flat()
  for (const { position, target } of shotsFound) {
    eye.set(...position)
    for (const nudge of [0, -0.06, -0.12, -0.18, -0.24, -0.3, 0.06, 0.12]) {
      const aside: Vec3 = [target[0] + (eye.z - target[2]) * nudge, target[1], target[2] - (eye.x - target[0]) * nudge]
      if (fits(aside, 0.04) && nameClear()) return { position, target: aside }
    }
  }
  if (shotsFound.length) return shotsFound[0]
  // A narrow viewport may not fit two people. Give the agent the available space.
  return nearby && !open ? talkView(input, undefined, faceHeight, index) : usual
}
