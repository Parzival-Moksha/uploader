import * as THREE from 'three'
import { FOLLOW } from './village/village-follow'
import { frameCallbackValue } from './frame-callback-timing'

// VR defaults for a first headset try on a PC over Link / Air Link (Perf, 29 Nov, for the owner's Quest 3 on this
// laptop's GPU with ~30 agents working): two eyes at 72-90 frames a second, so the VR view draws less than the desktop.
// The numbers live here; OasisVR, FlopSaverDriver and VillageWorld apply them.

/** WebXR framebuffer scale: 0.8 of the runtime's recommended size per eye (36% fewer pixels). Link's recommended
 *  size for a Quest 3 is large, and pixels are the first thing a laptop GPU runs out of with two eyes. */
export const VR_FRAMEBUFFER_SCALE = 0.8
/** The 'faster' VR picture (graphics pref vrSharpness, the owner's sharper / faster switch, Anorak 6 Dec): 0.6 of the
 *  recommended size, (0.6/0.8)^2 = 56% of the default's pixels. */
export const VR_FRAMEBUFFER_SCALE_FAST = 0.6

/** The 'full' VR picture (the owner, 14 Dec): the runtime's recommended size as it is, (1.0/0.8)^2 = 156% of the default's pixels. */
export const VR_FRAMEBUFFER_SCALE_FULL = 1.0

export type VrPicture = 'faster' | 'sharper' | 'full'
/** The three pictures in the order the change button steps through them, with the scale each one asks of the runtime. */
export const VR_PICTURES: ReadonlyArray<{ id: VrPicture; label: string; scale: number }> = [
  { id: 'faster', label: 'Faster', scale: VR_FRAMEBUFFER_SCALE_FAST },
  { id: 'sharper', label: 'Sharper', scale: VR_FRAMEBUFFER_SCALE },
  { id: 'full', label: 'Full', scale: VR_FRAMEBUFFER_SCALE_FULL },
]

/** The picture after this one (Faster, Sharper, Full, then Faster again); anything unknown counts as the default, Sharper. */
export function vrNextPicture(current: VrPicture | undefined): VrPicture {
  const at = VR_PICTURES.findIndex(picture => picture.id === current)
  return VR_PICTURES[((at < 0 ? 1 : at) + 1) % VR_PICTURES.length].id
}

/** 'Full (1.0)', 'Sharper (0.8)', 'Faster (0.6)': the name and the scale, as the desktop's Picture chip shows them. */
export function vrPictureLabel(current: VrPicture | undefined): string {
  const picture = VR_PICTURES.find(item => item.id === current) ?? VR_PICTURES[1]
  return `${picture.label} (${picture.scale.toFixed(1)})`
}

/** The framebuffer scale for the next VR entry (a session's layer keeps the scale it started with). */
export function vrFramebufferScale(prefs: { vrSharpness?: VrPicture }): number {
  return (VR_PICTURES.find(picture => picture.id === prefs.vrSharpness) ?? VR_PICTURES[1]).scale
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

/** Frames per second over a sliding one-second window, from per-frame deltas (seconds). */
export class VrFrameMeter {
  private frames: number[] = []
  private sum = 0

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

  line(): string { return vrFpsText(this.fps()) }

  reset(): void {
    this.frames = []; this.sum = 0
  }
}

/** Show the same rounded number that selects the band, including at the 45 and 72 Hz boundaries. */
export function vrFpsText(fps: number): string {
  return fps > 0 ? `${Math.round(fps)} fps` : '— fps'
}

export function vrFpsColor(fps: number): string {
  const hz = Math.round(fps)
  return hz >= 72 ? '#86efac' : hz >= 45 ? '#fbbf24' : '#fca5a5'
}

// New arrivals need the head clearance check on their first frame, even during world travel.
const villageBodies = new WeakMap<THREE.Scene, Set<THREE.Object3D>>()
export function vrBodies(scene: THREE.Scene): Set<THREE.Object3D> {
  let bodies = villageBodies.get(scene)
  if (!bodies) {
    bodies = new Set()
    villageBodies.set(scene, bodies)
  }
  return bodies
}

export function registerVrBody(scene: THREE.Scene, body: THREE.Object3D) {
  const bodies = vrBodies(scene)
  bodies.add(body)
  return () => {
    body.visible = true
    bodies.delete(body)
  }
}

/** Is a body at (x, z) drawn for a head at (hx, hz)? */
export function vrBodyDrawn(hx: number, hz: number, x: number, z: number, headAboveFeet = 1.65): boolean {
  const dx = x - hx, dz = z - hz
  // Room-scale movement can bypass stick collision, even while a conversation pins the body.
  const d2 = dx * dx + dz * dz
  const inside = d2 < FOLLOW.overlap * FOLLOW.overlap && headAboveFeet >= 0 && headAboveFeet <= 2.1
  return !inside && d2 <= VR_BODY_DRAW_M * VR_BODY_DRAW_M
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

type ShadowMap = Pick<THREE.WebGLRenderer['shadowMap'], 'enabled' | 'autoUpdate' | 'needsUpdate' | 'render'>
type RenderCounters = { calls: number; triangles: number }

/** Measure CPU time and draws before Three resets its counters for the colour pass. */
export function profileVrShadowPass(
  map: ShadowMap,
  getCounters: () => RenderCounters,
  shouldMeasure: (scene: THREE.Scene) => boolean,
  now = () => performance.now(),
) {
  const render = map.render
  let cpu: number[] = []
  let draws = 0
  let triangles = 0

  const wrapped: typeof map.render = function (this: ShadowMap, lights, scene, camera) {
    if (!map.enabled || (!map.autoUpdate && !map.needsUpdate) || !shouldMeasure(scene) ||
      !lights.some(light => light.shadow && (light.shadow.autoUpdate || light.shadow.needsUpdate))) {
      return render.call(this, lights, scene, camera)
    }
    const counters = getCounters()
    const beforeCalls = counters.calls
    const beforeTriangles = counters.triangles
    const start = now()
    render.call(this, lights, scene, camera)
    cpu.push(now() - start)
    draws += counters.calls - beforeCalls
    triangles += counters.triangles - beforeTriangles
  }
  map.render = wrapped
  return {
    report() {
      const result = {
        shadowPasses: cpu.length,
        shadowDraws: draws,
        shadowTriangles: triangles,
        shadowCpuAvgMs: stat(cpu, average),
        shadowCpuP95Ms: stat(cpu, v => percentile(v, 0.95)),
      }
      cpu = []; draws = 0; triangles = 0
      return result
    },
    stop() {
      if (map.render === wrapped) map.render = render
    },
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

// ── What a VR frame draws, by part of the scene (Perf, 6 Dec: Oasis Dusk sits at 30 fps in VR, Blank Slate at ~55;
// Anorak: "measure each part's cost in his real session"). One traversal, called now and then (not every frame):
// every visible mesh / points / line / sprite whose layers the camera sees, counted as drawn when its bounds meet the
// camera's frustum (or it is never culled). A draw is one material group; the totals are per view (two eyes in VR
// draw each twice). Parts are named by the first two named ancestors below the scene. Lights: what every lit pixel
// pays for (point / spot / directional counts, shadow-casting ones).

/** The minimal object shape the breakdown reads (three's Object3D satisfies it; tests pass plain objects). */
export interface DrawNode {
  name?: string
  type?: string
  visible?: boolean
  children?: DrawNode[]
  frustumCulled?: boolean
  castShadow?: boolean
  isMesh?: boolean; isPoints?: boolean; isLine?: boolean; isSprite?: boolean; isLight?: boolean
  isSkinnedMesh?: boolean; isInstancedMesh?: boolean
  isPointLight?: boolean; isSpotLight?: boolean; isDirectionalLight?: boolean
  count?: number
  material?: { transparent?: boolean } | Array<{ transparent?: boolean }>
  geometry?: { groups?: unknown[]; index?: { count: number } | null; attributes?: { position?: { count: number } } }
}

export interface DrawPart { part: string; draws: number; meshes: number; triangles: number; skinned: number; transparent: number }
export interface DrawBreakdown {
  draws: number; drawsCulled: number; meshes: number; triangles: number; transparent: number
  pointLights: number; spotLights: number; directionalLights: number; shadowLights: number
  parts: DrawPart[]
}

function drawsOf(node: DrawNode): number {
  if (Array.isArray(node.material)) return Math.max(1, node.geometry?.groups?.length || node.material.length)
  return 1
}

function trianglesOf(node: DrawNode): number {
  const g = node.geometry
  if (!g || !node.isMesh) return 0
  const n = g.index ? g.index.count : (g.attributes?.position?.count ?? 0)
  return Math.floor(n / 3) * (node.isInstancedMesh ? Math.max(1, node.count ?? 1) : 1)
}

/**
 * Walks `root` (the scene) and counts what one view draws, by part. `inView(node)` says whether a cullable node's
 * bounds meet the camera's frustum (three: frustum.intersectsObject / intersectsSprite); `seen(node)` whether the
 * camera's layers include it. Pure apart from those two.
 */
export function vrDrawBreakdown(root: DrawNode, inView: (node: DrawNode) => boolean, seen: (node: DrawNode) => boolean = () => true, top = 15): DrawBreakdown {
  const out: DrawBreakdown = { draws: 0, drawsCulled: 0, meshes: 0, triangles: 0, transparent: 0, pointLights: 0, spotLights: 0, directionalLights: 0, shadowLights: 0, parts: [] }
  const parts = new Map<string, DrawPart>()
  const walk = (node: DrawNode, names: string[]) => {
    if (node.visible === false) return
    if (node.isLight) {
      if (node.isPointLight) out.pointLights++
      else if (node.isSpotLight) out.spotLights++
      else if (node.isDirectionalLight) out.directionalLights++
      if (node.castShadow && (node.isPointLight || node.isSpotLight || node.isDirectionalLight)) out.shadowLights++
    }
    const renderable = node.isMesh || node.isPoints || node.isLine || node.isSprite
    if (renderable && seen(node)) {
      const draws = drawsOf(node)
      if (node.frustumCulled !== false && !inView(node)) out.drawsCulled += draws
      else {
        const key = names.length ? names.slice(0, 2).join(' > ') : '(unnamed)'
        let part = parts.get(key)
        if (!part) { part = { part: key, draws: 0, meshes: 0, triangles: 0, skinned: 0, transparent: 0 }; parts.set(key, part) }
        const tris = trianglesOf(node)
        const transparent = Array.isArray(node.material) ? node.material.some(m => m?.transparent) : !!node.material?.transparent
        part.draws += draws; part.meshes++; part.triangles += tris
        if (node.isSkinnedMesh) part.skinned++
        if (transparent) { part.transparent++; out.transparent++ }
        out.draws += draws; out.meshes++; out.triangles += tris
      }
    }
    const below = node.name && names.length < 2 ? [...names, node.name.slice(0, 40)] : names
    for (const child of node.children ?? []) walk(child, below)
  }
  // An unnamed top-level group is named by its place and type, so the biggest parts still have a handle.
  ;(root.children ?? []).forEach((child, i) => walk(child, child.name ? [] : [`#${i} ${child.type ?? '?'}`]))
  out.parts = [...parts.values()].sort((a, b) => b.draws - a.draws || b.triangles - a.triangles).slice(0, top)
  return out
}

/** The same for a three scene seen by `camera` (in VR: renderer.xr.getCamera(), whose matrices cover both eyes). */
export function vrDrawBreakdownOf(scene: THREE.Object3D, camera: THREE.Camera, top = 15): DrawBreakdown {
  camera.updateMatrixWorld()
  const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
  return vrDrawBreakdown(scene as unknown as DrawNode, node => {
    const o = node as unknown as THREE.Object3D
    return (o as THREE.Sprite).isSprite ? frustum.intersectsSprite(o as THREE.Sprite) : frustum.intersectsObject(o)
  }, node => camera.layers.test((node as unknown as THREE.Object3D).layers), top)
}

// ── Which per-frame hooks cost the processor's time outside three's render (Perf, 6 Dec: of ~11 ms per VR frame, ~7 are
// three's render and ~4 run in useFrame hooks). Times every R3F frame subscriber by wrapping its callback IN PLACE
// (ref.current; never the ref, which R3F compares to unsubscribe). A component that re-renders puts its fresh callback
// back, so wrap() runs again each second; unwrap() at the session's end restores the originals. A hook is named by
// the start of its source with whitespace collapsed (a production build's names are short, but its property names and
// strings survive). `now` is injectable for tests.

// never[] parameters: any callback (R3F's (state, delta, frame) => void) fits; the wrapper passes its arguments on untouched.
type FrameCallback = (...args: never[]) => unknown
export interface FrameSubscriber { ref: { current: FrameCallback } }
export interface VrHookReport { hooks: number; frames: number; hookMsPerFrame: number | null; top: Array<{ hook: string; msPerFrame: number; share: number }> }

export class VrHookTimer {
  private readonly originals = new WeakMap<FrameCallback, FrameCallback>()
  private readonly wrappers = new WeakMap<FrameCallback, FrameCallback>()
  private readonly names = new WeakMap<FrameCallback, string>()
  private readonly ms = new Map<string, number>()
  private subs: FrameSubscriber[] = []
  constructor(private readonly now: () => number = () => performance.now()) {}

  private nameOf(fn: FrameCallback): string {
    let name = this.names.get(fn)
    if (!name) {
      let source = ''
      try { source = Function.prototype.toString.call(fn) } catch { /* native */ }
      name = (fn.name ? fn.name + ': ' : '') + source.replace(/\s+/g, ' ').slice(0, 90)
      this.names.set(fn, name)
    }
    return name
  }

  /** Wraps every subscriber's current callback that isn't wrapped yet. */
  wrap(subscribers: FrameSubscriber[]): void {
    this.subs = subscribers
    for (const sub of subscribers) {
      // The desktop profiler's getter returns a new outer wrapper after every write. Read its stored callback instead:
      // wrapping the getter result once a second nests both profilers forever (and double-counts the same work).
      const fn = sub?.ref && frameCallbackValue(sub.ref)
      if (typeof fn !== 'function' || this.originals.has(fn)) continue
      let wrapper = this.wrappers.get(fn)
      if (!wrapper) {
        const name = this.nameOf(fn)
        const timer = this
        wrapper = function (this: unknown, ...args: never[]) {
          const t = timer.now()
          try { return fn.apply(this, args) } finally { timer.ms.set(name, (timer.ms.get(name) ?? 0) + timer.now() - t) }
        }
        this.wrappers.set(fn, wrapper)
        this.originals.set(wrapper, fn)
      }
      sub.ref.current = wrapper
    }
  }

  /** The costliest hooks since the last report, per frame drawn (`frames` from the caller), then starts again. */
  report(frames: number, top = 10): VrHookReport {
    const entries = [...this.ms.entries()]
    const total = entries.reduce((n, [, v]) => n + v, 0)
    this.ms.clear()
    const per = (v: number) => Math.round((v / Math.max(1, frames)) * 100) / 100
    return {
      hooks: this.subs.length, frames,
      hookMsPerFrame: frames > 0 ? per(total) : null,
      top: entries.sort((a, b) => b[1] - a[1]).slice(0, top).map(([hook, v]) => ({ hook, msPerFrame: per(v), share: total > 0 ? Math.round((v / total) * 100) / 100 : 0 })),
    }
  }

  /** Puts every original callback back. */
  unwrap(): void {
    for (const sub of this.subs) {
      const current = sub?.ref && frameCallbackValue(sub.ref)
      const original = current && this.originals.get(current)
      if (original) sub.ref.current = original
    }
    this.subs = []
    this.ms.clear()
  }
}
