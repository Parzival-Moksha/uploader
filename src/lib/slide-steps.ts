import type { PictureView } from './present-frame'

// One vocabulary for saved worlds, the live picker and the upload studio.
export const STEPS = [
  { id: 'fly-through', group: 'Camera', name: 'Fly through', hint: 'Follow the path between the pictures' },
  { id: 'orbit-swoop', group: 'Camera', name: 'Swoop', hint: 'Skim the floor and bank up to the board' },
  { id: 'rise-reveal', group: 'Camera', name: 'Rise', hint: 'Lift above the stand' },
  { id: 'crane', group: 'Camera', name: 'Crane', hint: 'Arch above both frames and look down' },
  { id: 'orbit', group: 'Camera', name: 'Orbit', hint: 'Swing around the face of the picture' },
  { id: 'dive', group: 'Camera', name: 'Dive', hint: 'Push into the print and emerge on the next one' },
  { id: 'atlas', group: 'Camera', name: 'Atlas', hint: 'Pull out to a wide aerial view and descend' },
  { id: 'turntable', group: 'Camera', name: 'Turntable', hint: 'Pivot the gallery around the lens' },
  { id: 'whip', group: 'Camera', name: 'Whip', hint: 'Snap sideways through a streak of colour' },
  { id: 'truck', group: 'Camera', name: 'Track', hint: 'Slide close along the frame edge' },
  { id: 'vertigo', group: 'Lens', name: 'Vertigo', hint: 'Dolly back while zooming in' },
  { id: 'rack-focus', group: 'Lens', name: 'Rack focus', hint: 'Throw the picture out of focus and resolve the next' },
  { id: 'speed-streak', group: 'Lens', name: 'Speed streak', hint: 'Stretch the light with the speed of the move' },
  { id: 'prism', group: 'Lens', name: 'Prism', hint: 'Split the edges into spectral bands' },
  { id: 'cut', group: 'Film', name: 'Cut', hint: 'Switch instantly' },
  { id: 'flare', group: 'Film', name: 'Flare', hint: 'Sweep amber light across the lens' },
  { id: 'shutter', group: 'Film', name: 'Shutter', hint: 'Close angled shutter blades across the screen' },
  { id: 'cyanotype', group: 'Film', name: 'Cyanotype', hint: 'Pass through an indigo photographic negative' },
  { id: 'iris', group: 'Film', name: 'Iris', hint: 'Close to a pinhole and open on the next frame' },
] as const
export type StepId = (typeof STEPS)[number]['id']

type Vec = [number, number, number]
function mix(a: Vec, b: Vec, t: number): Vec {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}
function smooth(t: number) {
  const x = Math.max(0, Math.min(1, t))
  return x * x * (3 - 2 * x)
}
function offset(p: Vec, yaw: number, right: number, up: number, back: number): Vec {
  const s = Math.sin(yaw), c = Math.cos(yaw)
  return [p[0] + c * right + s * back, p[1] + up, p[2] - s * right + c * back]
}
function axis(v: PictureView) {
  return Math.atan2(v.eye[0] - v.look[0], v.eye[2] - v.look[2])
}

/**
 * Modify the eye only. Feet and board references stay with the stage so a second
 * keypress can interrupt at the exact rendered view, including in rebased Places.
 * Both endpoints come from the stage's own framing at the current aspect and zoom.
 */
export function directSlideStep(
  base: PictureView, from: PictureView, to: PictureView, progress: number, id: string, direction: 1 | -1,
): PictureView {
  if (progress <= 0) return from
  if (progress >= 1) return to
  const t = progress
  const pulse = Math.sin(Math.PI * t) ** 2
  const u = smooth(t)
  const start = axis(from)
  const delta = axis(to) - start
  // Opposite faces (a two-slide Ring, or a retarget across the ring)
  // have no preferred turn. Follow the key and keep the eye on an arc.
  const opposed = Math.cos(delta) < -0.999999
  const turn = Math.atan2(Math.sin(delta), Math.cos(delta))
  const yaw = start + (opposed && turn * direction < 0 ? turn + direction * 2 * Math.PI : turn) * u
  const size = Math.max(1, (from.board.height + to.board.height) / 2)
  const centre = mix(from.look, to.look, u)
  let track = mix(from.eye, to.eye, u)
  if (opposed && (id === 'vertigo' || id === 'truck')) {
    const radius = (v: PictureView) => Math.hypot(v.eye[0] - v.look[0], v.eye[2] - v.look[2])
    track = offset(centre, yaw, 0, track[1] - centre[1], radius(from) * (1 - u) + radius(to) * u)
  }
  const side = direction * pulse
  const lens = (eye: Vec, look: Vec, fov = base.fov): PictureView => ({ ...base, eye, look, fov })
  switch (id) {
    case 'orbit-swoop': {
      const skim = Math.max(0.35, base.feet[1] + 0.45)
      return lens(offset(track, yaw, -side * size * 0.78, (skim - track[1]) * pulse, pulse * size * 0.45),
        mix(centre, to.look, pulse * 0.45), base.fov + (94 - base.fov) * pulse * 0.45)
    }
    case 'crane':
      return lens(offset(track, yaw, 0, pulse * size * 1.65, pulse * size * 0.65), centre)
    case 'atlas':
      return lens(offset(track, yaw, 0, pulse * size * 5, pulse * size * 4),
        centre, base.fov + (86 - base.fov) * pulse)
    case 'orbit': {
      // Stay outside the frame plane even on tight phone zooms.
      const angle = side * 1.04
      const target = mix(from.look, to.look, smooth((t - 0.19) / 0.62))
      const radius = Math.max(size, Math.hypot(track[0] - centre[0], track[2] - centre[2]))
      return lens(offset(track, yaw, Math.sin(angle) * radius, size * pulse * 0.16,
        (Math.cos(angle) - 1) * radius * 0.54 + pulse * size * 0.25), target)
    }
    case 'vertigo': {
      // Hold the print against a receding background. Only truck across
      // between the two holds. The optical relation is tan(fov/2) * distance.
      const shift = opposed ? u : smooth((t - 0.36) / 0.28)
      const focus = mix(from.look, to.look, shift)
      const eye = opposed ? track : mix(from.eye, to.eye, shift)
      const pull = 1 + 1.95 * pulse
      const angle = from.fov + (to.fov - from.fov) * shift
      const fov = Math.atan(Math.tan(angle * Math.PI / 360) / pull) * 360 / Math.PI
      return lens(mix(focus, eye, pull), focus, fov)
    }
    case 'truck':
      return lens(mix(track, centre, 0.46 * pulse), offset(centre, yaw, -side * size * 0.18, 0, 0))
    case 'dive':
    case 'iris':
    case 'shutter':
    case 'turntable':
    case 'whip': {
      // Hide the edit at peak motion or under the closed aperture. These
      // shots need no line of sight between two physically separate rooms.
      const first = t < 0.5
      const endpoint = first ? from : to
      const sign = first ? direction : -direction
      const facing = axis(endpoint)
      if (id === 'dive') {
        return lens(mix(endpoint.eye, endpoint.look, pulse * 0.82), endpoint.look, endpoint.fov)
      }
      if (id === 'whip') {
        const amount = pulse ** 4
        const angle = sign * amount * 1.18
        const eye = endpoint.eye
        const focus = offset(eye, facing - angle, 0, 0, -size)
        return lens(eye, mix(endpoint.look, focus, Math.min(1, amount * 3)), endpoint.fov)
      }
      if (id === 'turntable') return lens(offset(endpoint.eye, facing, 0, 0, size * pulse * 0.55), endpoint.look, endpoint.fov)
      return lens(mix(endpoint.eye, endpoint.look, 0.12 * pulse), endpoint.look, endpoint.fov)
    }
    default: return base
  }
}
