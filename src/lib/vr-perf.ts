// VR defaults for a first headset try on a PC over Link / Air Link (Perf, 29 Nov, for the owner's Quest 3 on this
// laptop's GPU with ~30 agents working): two eyes at 72-90 frames a second, so the VR view draws less than the desktop.
// The numbers live here; OasisVR, FlopSaverDriver and VillageWorld apply them.

/** WebXR framebuffer scale: 0.8 of the runtime's recommended size per eye (36% fewer pixels). Link's recommended
 *  size for a Quest 3 is large, and pixels are the first thing a laptop GPU runs out of with two eyes. */
export const VR_FRAMEBUFFER_SCALE = 0.8

/** FlopSaver never goes below this level in VR: tier 4 and under off (bloom and post effects, all shadows, world
 *  object shadows, the 4096 map, sharper ground, particles, beveled 3D letters, leaving effects). */
export const VR_FLOP_FLOOR = 4

/** Village bodies further than this from the head are not drawn in VR (their desks and tags stay). */
export const VR_BODY_DRAW_M = 25

/** The on-screen frame rate line: shown while the last second averaged under this, hidden again at HIDE or above. */
export const VR_FPS_WARN = 60
const VR_FPS_HIDE = 63

/** Frames per second over a sliding one-second window, from per-frame deltas (seconds). */
export class VrFrameMeter {
  private frames: number[] = []
  private sum = 0
  private showing = false

  /** Feed one frame; returns the average fps over the last second (0 until there is a frame). */
  frame(deltaSeconds: number): number {
    if (!(deltaSeconds > 0) || deltaSeconds > 1) return this.fps()
    this.frames.push(deltaSeconds)
    this.sum += deltaSeconds
    while (this.sum > 1 && this.frames.length > 1) this.sum -= this.frames.shift()!
    return this.fps()
  }

  fps(): number {
    return this.sum > 0 ? this.frames.length / this.sum : 0
  }

  /** The line to show, or null: shown under VR_FPS_WARN once a full second is measured, hidden at VR_FPS_HIDE. */
  line(): string | null {
    const fps = this.fps()
    if (this.sum < 0.95) return this.showing ? vrFpsText(fps) : null
    if (this.showing ? fps >= VR_FPS_HIDE : fps >= VR_FPS_WARN) { this.showing = false; return null }
    this.showing = true
    return vrFpsText(fps)
  }

  reset(): void {
    this.frames = []; this.sum = 0; this.showing = false
  }
}

/** "52 fps (under 60)"; between 60 and the hide point just "61 fps" (VR visionary, 29 Nov: it said "61 fps (under 60)"). */
export function vrFpsText(fps: number): string {
  const n = Math.round(fps)
  return n < VR_FPS_WARN ? `${n} fps (under ${VR_FPS_WARN})` : `${n} fps`
}

/** Is a body at (x, z) drawn for a head at (hx, hz)? */
export function vrBodyDrawn(hx: number, hz: number, x: number, z: number): boolean {
  const dx = x - hx, dz = z - hz
  return dx * dx + dz * dz <= VR_BODY_DRAW_M * VR_BODY_DRAW_M
}
