// ░▒▓ ARRIVAL GATE — in the first seconds nothing is drawn before its shaders are ready ▓▒░
// A thing drawn while its shader still compiles stops the whole picture until the graphics driver is done: opening
// Oasis Dusk had 28 to 33 frames over 150 ms after the loading picture had gone (27 Dec). The browser can compile on its
// own threads (KHR_parallel_shader_compile), but only if nobody asks for the result yet. So while the world opens, a new
// thing is left out of the drawing until its shaders are ready, its shadow's shader too, at most HOLD_MAX_MS.
// It is left out only between the renderer's onBeforeRender and onAfterRender, through its layers: for all other code
// (clicks, walking, the scene's own logic) it is there and visible the whole time.
// Effects that live only a moment are never left out (DRAWN_AT_ONCE).

import {
  BackSide, DoubleSide, FrontSide, MeshDepthMaterial, RGBADepthPacking,
  type Camera, type InstancedMesh, type Light, type Material, type Object3D, type Scene, type Side, type Texture, type WebGLRenderer,
} from 'three'
import { isDrawable, isDrawnAtOnce, materialsOf, type Drawable } from './scene-warmup-parts'

/** How long after the scene starts new things are held. */
export const GATE_OPEN_MS = 45_000
/** The longest one thing is left out: after that it is drawn as it always was. */
export const HOLD_MAX_MS = 3000
/** Milliseconds of handing out shaders between two frames. */
export const GATE_BUDGET_MS = 8
/** The same while the loading picture still covers the world: nobody sees a longer frame. */
export const GATE_COVERED_BUDGET_MS = 40
/** Things per hand-over: small, so that a slow one ends the slice soon. */
const BATCH = 3

/** Compiles the objects' materials as the real frame (or its shadow pass) would; resolves when they are ready. */
export type GateCompile = (batch: Object3D[], camera: Camera, lights: Light[], shadow: boolean) => Promise<unknown>

/** What about an object, apart from its material, decides which shader it gets. */
export function shapeKeyOf(object: Drawable): string {
  const o = object as Drawable & { isSkinnedMesh?: boolean; isInstancedMesh?: boolean; isBatchedMesh?: boolean; isPoints?: boolean }
  const g = o.geometry
  const morph = g.morphAttributes?.position ?? g.morphAttributes?.normal ?? g.morphAttributes?.color
  const instanced = o as unknown as InstancedMesh & { morphTexture?: unknown }
  return [
    o.isSkinnedMesh ? 's' : '', o.isBatchedMesh ? 'b' : '', o.isPoints ? 'p' : '',
    o.isInstancedMesh ? `i${instanced.instanceColor ? 'c' : ''}${instanced.morphTexture ? 'm' : ''}` : '',
    morph?.length ?? 0, g.morphAttributes?.normal ? 'n' : '', g.morphAttributes?.color ? 'c' : '',
    g.attributes?.tangent ? 't' : '', g.attributes?.color?.itemSize === 4 ? 'a' : '', o.isPoints && g.attributes?.uv ? 'u' : '',
  ].join('')
}

/** The lights as a shader sees them: how many of each kind, and how many cast a shadow. */
export function lightsKeyOf(lights: Light[]): string {
  const count = new Map<string, number>()
  for (const light of lights) {
    const key = light.type + (light.castShadow ? '+' : '')
    count.set(key, (count.get(key) ?? 0) + 1)
  }
  return [...count].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, n]) => k + n).join()
}

function distanceSquared(object: Object3D, camera: Camera): number {
  const a = object.matrixWorld.elements
  const b = camera.matrixWorld.elements
  return (a[12] - b[12]) ** 2 + (a[13] - b[13]) ** 2 + (a[14] - b[14]) ** 2
}

const SHADOW_SIDE: Record<number, Side> = { [FrontSide]: BackSide, [BackSide]: FrontSide, [DoubleSide]: DoubleSide }

type Mapped = Material & { map?: Texture | null; alphaMap?: Texture | null; displacementMap?: Texture | null }

/** The same choice three makes for the shadow pass (WebGLShadowMap getDepthMaterial). */
function shadowSettings(material: Mapped) {
  return {
    side: material.shadowSide ?? SHADOW_SIDE[material.side],
    map: material.map ?? null, alphaMap: material.alphaMap ?? null, alphaTest: material.alphaTest,
    displacementMap: material.displacementMap ?? null,
  }
}

/**
 * Straight to the screen or into the effects' picture: three makes another shader for each. The first frames go to the
 * screen, then the effects come up and everything drawn so far needs its other shader (27 Dec: 0.6 s in one frame).
 */
type Output = 'screen' | 'effects'

export interface GateStats { held: number; longestHoldMs: number; letThrough: number }

export class ArrivalGate {
  /** Things that were drawn once, and into what: once the world is playable they are never taken away again. */
  private drawn = new WeakMap<Object3D, Output>()
  /** Things whose maker readied them and decides when they show, and for what they were readied. */
  private vouched = new WeakMap<Object3D, Output>()
  private playable = false
  private since = new WeakMap<Object3D, number>()
  private state = new WeakMap<Material, Map<string, 'compiling' | 'ready'>>()
  private shadowState = new Map<string, 'compiling' | 'ready'>()
  /** Keeps the shadow shaders alive: three frees a shader nobody uses. */
  private shadowMaterials: Material[] = []
  private masked: { object: Object3D; mask: number }[] = []
  private waiting: Drawable[] = []
  private lights: Light[] = []
  private heldNow = new Set<Object3D>()
  private startedAt: number | null = null
  /** Renders inside each other: a mirror draws the scene again while the scene is being drawn. */
  private depth = 0
  private closed = false
  readonly stats: GateStats = { held: 0, longestHoldMs: 0, letThrough: 0 }

  constructor(
    private renderer: WebGLRenderer, private scene: Scene, private compile: GateCompile,
    private output: () => Output, private now: () => number = () => performance.now(),
  ) {}

  get open(): boolean { return !this.closed }
  isHeld(object: Object3D): boolean { return this.heldNow.has(object) }
  /** What the last frame was drawn without. */
  heldObjects(): ReadonlySet<Object3D> { return this.heldNow }
  /** Frames drawn since it opened. */
  frames = 0
  /** From now on somebody sees the world: what was drawn once stays, whatever changes. */
  worldPlayable(): void { this.playable = true }

  /**
   * A gate that takes over in the middle (the headset came off, the scene got another camera): the arrival still counts
   * from its first start, and with the world in view everything in it was seen already, so nothing of it is held again.
   */
  resume(startedAt: number, playable: boolean): void {
    this.startedAt = startedAt
    if (!playable) return
    this.playable = true
    const output = this.output()
    this.scene.traverse(object => { if (isDrawable(object)) this.drawn.set(object, output) })
  }

  private mayShow(object: Object3D): boolean {
    const output = this.output()
    const before = this.drawn.get(object)
    return before !== undefined && (this.playable || before === output) || this.vouched.get(object) === output
  }

  /** Before three collects what it draws: leaves out what is not ready. */
  before(camera: Camera): void {
    if (this.closed || ++this.depth > 1) return
    this.frames++
    const now = this.now()
    this.startedAt ??= now
    if (now - this.startedAt > GATE_OPEN_MS || this.renderer.xr?.isPresenting) { this.close(); return }
    this.waiting = []
    this.lights = []
    this.heldNow.clear()
    const fresh: Drawable[] = []
    const output = this.output()
    this.scene.traverseVisible(object => {
      if ((object as Light).isLight) { if (object.layers.test(camera.layers)) this.lights.push(object as Light); return }
      if (!isDrawable(object) || !object.layers.test(camera.layers)) return
      if (!this.mayShow(object)) {
        if (this.drawn.delete(object)) this.since.delete(object) // it waits for its other shader: a new wait
        fresh.push(object)
      } else if (!this.drawn.has(object)) this.drawn.set(object, output)
    })
    const place = this.placeKey()
    for (const object of fresh) {
      if (!this.since.has(object) && isDrawnAtOnce(object)) { this.drawn.set(object, output); continue }
      const first = this.since.get(object) ?? now
      if (this.isReady(object, place)) {
        this.stats.longestHoldMs = Math.max(this.stats.longestHoldMs, now - first)
        this.drawn.set(object, output)
        continue
      }
      if (now - first > HOLD_MAX_MS) { this.stats.letThrough++; this.drawn.set(object, output); continue }
      this.since.set(object, first)
      this.waiting.push(object)
      this.heldNow.add(object)
      this.masked.push({ object, mask: object.layers.mask })
      object.layers.mask = 0
    }
    this.stats.held = this.waiting.length
  }

  /** After the frame: everything is as it was. */
  after(): void {
    if (this.depth > 0 && --this.depth > 0) return
    this.restore()
  }

  private restore(): void {
    this.depth = 0
    for (const { object, mask } of this.masked) object.layers.mask = mask
    this.masked.length = 0
  }

  /** Between frames: hands the browser the shaders of what waits. True while something waits. */
  tick(camera: Camera): boolean {
    if (this.depth) this.restore() // a frame that threw
    if (this.closed || !this.waiting.length) return false
    const start = this.now()
    const budget = this.playable ? GATE_BUDGET_MS : GATE_COVERED_BUDGET_MS
    // The nearest first: that is the player's own figure, then the ground and what stands around it. In the scene's own
    // order the figure came last, and was still missing when the loading picture had gone (27 Dec).
    const near = this.waiting.map(object => ({ object, m: distanceSquared(object, camera) })).sort((a, b) => a.m - b.m).map(x => x.object)
    for (let i = 0; i < near.length; i += BATCH) {
      if (this.ask(near.slice(i, i + BATCH), camera) && this.now() - start > budget) break
    }
    return true
  }

  /**
   * For whoever readies a thing before showing it (a body behind its stand-in): asks for its shaders now, the shadow's too.
   * Once it is ready, or the caller has waited long enough, `letShow` makes sure it appears in the frame it is shown.
   */
  prepare(objects: Drawable[], camera: Camera): Promise<unknown> {
    if (this.closed) return Promise.resolve()
    const jobs: Promise<unknown>[] = []
    for (let i = 0; i < objects.length; i += BATCH) {
      const job = this.ask(objects.slice(i, i + BATCH), camera)
      if (job) jobs.push(job)
    }
    return Promise.all(jobs)
  }

  letShow(objects: Object3D[]): void { for (const object of objects) this.vouched.set(object, this.output()) }

  /** Hands over what nobody asked for yet; null when there is nothing. */
  private ask(objects: Drawable[], camera: Camera): Promise<unknown> | null {
    const place = this.placeKey()
    const shadowLights = this.castsShadows()
    const lightKey = this.lightKey()
    const batch: Drawable[] = []
    const shadows: Object3D[] = []
    const settle: (() => void)[] = []
    for (const object of objects) {
      const key = place + shapeKeyOf(object)
      const missing = materialsOf(object).filter(m => !this.state.get(m)?.has(key))
      for (const material of missing) {
        const known = this.state.get(material) ?? new Map<string, 'compiling' | 'ready'>()
        known.set(key, 'compiling')
        this.state.set(material, known)
        settle.push(() => known.set(key, 'ready'))
      }
      if (missing.length) batch.push(object)
      if (shadowLights && object.castShadow) for (const material of materialsOf(object)) {
        const shadowKey = this.shadowKeyOf(object, material, lightKey)
        if (this.shadowState.has(shadowKey)) continue
        this.shadowState.set(shadowKey, 'compiling')
        settle.push(() => this.shadowState.set(shadowKey, 'ready'))
        shadows.push(this.shadowStandIn(object, material))
      }
    }
    if (!settle.length) return null
    const ready = () => settle.forEach(f => f())
    const jobs: Promise<unknown>[] = []
    // A shader that cannot be built must not hold anything back: it is then drawn (and reported) as before.
    try {
      if (batch.length) jobs.push(this.compile(batch, camera, this.lights, false))
      if (shadows.length) jobs.push(this.compile(shadows, camera, this.lights, true))
    } catch { /* ready() below */ }
    return Promise.all(jobs).then(ready, ready)
  }

  close(): void {
    this.restore()
    this.closed = true
    this.waiting = []
    this.heldNow.clear()
    this.stats.held = 0
  }

  dispose(): void {
    this.close()
    for (const material of this.shadowMaterials) material.dispose()
    this.shadowMaterials = []
  }

  private castsShadows(): boolean { return !!this.renderer.shadowMap?.enabled && this.lights.some(l => l.castShadow) }

  /** What the scene adds to every shader: where it is drawn, its lights, whether shadows are on, its environment and fog. */
  private placeKey(): string {
    const { scene } = this
    return `${this.output()}|${this.lightKey()}|${scene.environment?.uuid ?? '-'}|${scene.fog ? ((scene.fog as { isFogExp2?: boolean }).isFogExp2 ? 'fog2' : 'fog') : '-'}|`
  }

  /** The part the shadow's shader knows of: environment and fog are not in it. */
  private lightKey(): string { return `${lightsKeyOf(this.lights)}|${this.castsShadows() ? this.renderer.shadowMap.type : '-'}` }

  private isReady(object: Drawable, place: string): boolean {
    const key = place + shapeKeyOf(object)
    const materials = materialsOf(object)
    if (!materials.every(m => this.state.get(m)?.get(key) === 'ready')) return false
    if (!object.castShadow || !this.castsShadows()) return true
    const lights = this.lightKey()
    return materials.every(m => this.shadowState.get(this.shadowKeyOf(object, m, lights)) === 'ready')
  }

  private shadowKeyOf(object: Drawable, material: Material, lightKey: string): string {
    const s = shadowSettings(material)
    const own = (object as { customDepthMaterial?: Material }).customDepthMaterial
    return [lightKey, shapeKeyOf(object), own?.uuid ?? '', s.side, s.map?.channel ?? '', s.alphaMap?.channel ?? '', s.alphaTest > 0, s.displacementMap?.channel ?? ''].join('|')
  }

  /** The object as the shadow pass sees it: itself, with the material three will take there. */
  private shadowStandIn(object: Drawable, material: Material): Object3D {
    let depth = (object as { customDepthMaterial?: Material }).customDepthMaterial
    if (!depth) {
      depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking })
      this.shadowMaterials.push(depth)
    }
    Object.assign(depth, shadowSettings(material))
    return Object.create(object, { material: { value: depth } }) as Object3D
  }
}
