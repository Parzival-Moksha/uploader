// VR defaults for a first headset try on a PC over Link / Air Link (Perf, 29 Nov, for the owner's Quest 3 on this
// laptop's GPU with ~30 agents working): two eyes at 72-90 frames a second, so the VR view draws less than the desktop.
// The numbers live here; OasisVR, FlopSaverDriver and VillageWorld apply them.

/** WebXR framebuffer scale: 0.8 of the runtime's recommended size per eye (36% fewer pixels). Link's recommended
 *  size for a Quest 3 is large, and pixels are the first thing a laptop GPU runs out of with two eyes. */
export const VR_FRAMEBUFFER_SCALE = 0.8
/** The 'faster' VR picture (graphics pref vrSharpness, the owner's sharper / faster switch, Anorak 6 Dec): 0.6 of the
 *  recommended size, (0.6/0.8)^2 = 56% of the default's pixels. */
export const VR_FRAMEBUFFER_SCALE_FAST = 0.6

/** The framebuffer scale for the next VR entry (a session's layer keeps the scale it started with). */
export function vrFramebufferScale(prefs: { vrSharpness?: 'sharper' | 'faster' }): number {
  return prefs.vrSharpness === 'faster' ? VR_FRAMEBUFFER_SCALE_FAST : VR_FRAMEBUFFER_SCALE
}

/** FlopSaver never goes below this level in VR: tier 2 (glow and post effects, world-object shadows, the 4096 shadow
 *  map). Was 4 until 5 Dec: tier 4 turned all shadows off at the moment of entry, which flips gl.shadowMap.enabled and
 *  recompiles every lit material, and tier 3 rebuilt every 3D label; in Oasis Dusk (~220 shader programs) that hung the
 *  page in the owner's first real VR entry (Chrome: "the page isn't responding"). Tier 2 changes nothing that recompiles. */
export const VR_FLOP_FLOOR = 2
/** ...and never above it either: tiers 3 and 4 rebuild the labels and recompile every lit material, the same freeze
 *  mid-session on a slow GPU (Merge Goat, 5 Dec). In VR the lever for a slow machine is the framebuffer scale. */
export const VR_FLOP_CEILING = 2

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

/** Per-frame timing in VR, to tell a pixel limit from our own frame work from an outside pace (Perf, 6 Dec: the first
 *  real entry held 56-59 fps whether a second drew 28 or 824 draw calls). begin() at the start of one XR frame's work,
 *  end() after its render call; report() once a second gives the CPU time of that work and the interval between frames
 *  (average and 95th percentile, ms), then starts a new second. Pure: pass performance.now(). */
export class VrFrameTiming {
  private cpu: number[] = []
  private intervals: number[] = []
  private started = -1
  private lastBegin = -1

  begin(now: number): void {
    if (this.lastBegin >= 0) this.intervals.push(now - this.lastBegin)
    this.lastBegin = now
    this.started = now
  }

  end(now: number): void {
    if (this.started < 0) return
    this.cpu.push(now - this.started)
    this.started = -1
  }

  /** null instead of 0 where a second had no finished frame (or no interval): a zero would read as a measurement. */
  report(): { frames: number; cpuAvgMs: number | null; cpuP95Ms: number | null; intervalAvgMs: number | null; intervalP95Ms: number | null } {
    const out = {
      frames: this.cpu.length,
      cpuAvgMs: stat(this.cpu, average), cpuP95Ms: stat(this.cpu, v => percentile(v, 0.95)),
      intervalAvgMs: stat(this.intervals, average), intervalP95Ms: stat(this.intervals, v => percentile(v, 0.95)),
    }
    this.cpu = []; this.intervals = []
    return out
  }
}

function stat(values: number[], f: (values: number[]) => number): number | null {
  return values.length ? round1(f(values)) : null
}

function average(values: number[]): number {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0
}

function percentile(values: number[], p: number): number {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

/** GPU time of the work between begin() and end(), from EXT_disjoint_timer_query_webgl2 (one query in flight at a time;
 *  a frame is skipped while the previous result is pending). null where the browser does not offer the extension.
 *  take() returns the GPU milliseconds gathered since the last take (average, or null with no finished sample) and
 *  starts over. Never throws: a GL error or a lost context switches the timer off for good. dispose() ends and deletes
 *  a pending query (call it at session end). Time queries can't nest: no other TIME_ELAPSED query between begin and end. */
export interface VrGpuTimer {
  begin(): void
  end(): void
  take(): { gpuAvgMs: number | null; gpuFrames: number }
  dispose(): void
}

export function createVrGpuTimer(context: WebGL2RenderingContext | WebGLRenderingContext): VrGpuTimer | null {
  if (typeof WebGL2RenderingContext === 'undefined' || !(context instanceof WebGL2RenderingContext)) return null
  const gl: WebGL2RenderingContext = context
  type TimerExt = { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number }
  const found = (() => { try { return gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExt | null } catch { return null } })()
  if (!found) return null
  const e: TimerExt = found
  let query: WebGLQuery | null = null
  let running = false
  let off = false
  let sum = 0
  let count = 0
  const fail = () => {
    off = true
    try { if (running) gl.endQuery(e.TIME_ELAPSED_EXT) } catch { /* lost */ }
    try { if (query) gl.deleteQuery(query) } catch { /* lost */ }
    running = false; query = null
  }
  const poll = () => {
    if (off || !query || running) return
    if (gl.isContextLost()) { fail(); return }
    try {
      if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) return
      const disjoint = gl.getParameter(e.GPU_DISJOINT_EXT)
      if (!disjoint) { sum += Number(gl.getQueryParameter(query, gl.QUERY_RESULT)) / 1e6; count += 1 }
      gl.deleteQuery(query)
      query = null
    } catch { fail() }
  }
  return {
    begin() {
      if (off || running) return
      poll()
      if (off || query) return
      if (gl.isContextLost()) { fail(); return }
      try {
        query = gl.createQuery()
        if (!query) return
        gl.beginQuery(e.TIME_ELAPSED_EXT, query)
        running = true
      } catch { fail() }
    },
    end() {
      if (off || !running) return
      try { gl.endQuery(e.TIME_ELAPSED_EXT) } catch { fail(); return }
      running = false
    },
    take() {
      poll()
      const out = { gpuAvgMs: count ? round1(sum / count) : null, gpuFrames: count }
      sum = 0; count = 0
      return out
    },
    dispose() {
      fail()
    },
  }
}
