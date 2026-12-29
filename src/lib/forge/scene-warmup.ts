// ░▒▓ SCENE WARM-UP — nothing should be drawn for the first time while the owner turns around ▓▒░
// The first time the renderer draws a thing it compiles that thing's shader, uploads its textures
// and its geometry to the graphics card. three does all of it lazily, inside the frame that first
// shows the thing: in Oasis Dusk, turning around at spawn froze single frames for 250 to 1700 ms
// (measured headless, 23 Nov). The warmer does that work ahead, in slices of a few milliseconds
// between frames: shaders through compile() and a wait for the browser to finish them on its own
// threads (KHR_parallel_shader_compile),
// textures through initTexture, and geometry by drawing the not-yet-drawn objects once into a
// 1x1 target that nobody sees. Objects added later (an agent arrives, a world object loads) are
// picked up the same way.

import {
  Frustum, Matrix4, PerspectiveCamera, Sphere, Vector3, WebGLRenderTarget,
  type BufferGeometry, type Camera, type Light, type Material, type Object3D, type Scene, type Texture, type ToneMapping, type WebGLRenderer,
} from 'three'
import { ArrivalGate, GATE_OPEN_MS } from './arrival-gate'
import { BIG_ON_SCREEN, LOADING_ROUND_YOU_M, LOADING_WITHIN_M, setOpeningView, thingsLoading, VILLAGE_GROUP, type OpeningView } from './opening-view'
import { isDrawable, materialsOf, type Drawable } from './scene-warmup-parts'

export { isDrawable, materialsOf }

/** The layer the warm draw uses: only the slice being warmed (and the lights) are on it. */
export const WARM_LAYER = 31
/** Milliseconds of warming per slot between frames. */
export const WARM_BUDGET_MS = 4
/** Vertices per warm draw: one draw uploads at most about this much geometry. */
export const WARM_CHUNK_VERTICES = 60_000
/** Objects per warm draw: the graphics driver readies each object's first draw too (17 at once took 211 ms, 23 Nov). */
export const WARM_CHUNK_OBJECTS = 4
/** How often to look for new things once everything is warm. */
export const WARM_IDLE_MS = 1000
/** The same while the world opens: new things wait for their shaders then. */
export const WARM_ARRIVAL_IDLE_MS = 50
/** Milliseconds per frame of compiling for a new environment, and how often to look for what arrived meanwhile. */
const ENVIRONMENT_BUDGET_MS = 8
const ENVIRONMENT_ROUNDS = 3
/** The arrival keeps its placeholder while shaders compile, with a bound on how long visuals can wait. */
const ARRIVAL_SHADER_WAIT_MS = 500

/** Every texture a material holds: its own maps and, for shader materials, the uniforms' values. */
export function texturesOf(material: Material): Texture[] {
  const found = new Set<Texture>()
  const take = (value: unknown) => { if (value && (value as Texture).isTexture) found.add(value as Texture) }
  for (const key of Object.keys(material)) take((material as unknown as Record<string, unknown>)[key])
  const uniforms = (material as unknown as { uniforms?: Record<string, { value?: unknown }> }).uniforms
  if (uniforms) for (const key of Object.keys(uniforms)) take(uniforms[key]?.value)
  return [...found]
}

export function vertexCountOf(geometry: BufferGeometry): number {
  const index = geometry.index
  if (index) return index.count
  const position = geometry.attributes?.position
  return position ? position.count : 0
}

/**
 * What a first draw costs, in vertices: a body with face shapes also has every shape written into a picture and
 * uploaded, so each shape counts as its vertices again. A heavy body therefore gets a warm draw of its own.
 */
export function warmCostOf(geometry: BufferGeometry): number {
  const shapes = geometry.morphAttributes?.position ?? geometry.morphAttributes?.normal
  return vertexCountOf(geometry) * (1 + (shapes?.length ?? 0))
}

/** Splits items into consecutive chunks of at most `maxVertices` and `maxItems` each (a bigger item gets a chunk of its own). */
export function planChunks(vertexCounts: number[], maxVertices: number, maxItems = Infinity): number[][] {
  const chunks: number[][] = []
  let current: number[] = []
  let sum = 0
  vertexCounts.forEach((count, i) => {
    if (current.length && (sum + count > maxVertices || current.length >= maxItems)) { chunks.push(current); current = []; sum = 0 }
    current.push(i)
    sum += count
  })
  if (current.length) chunks.push(current)
  return chunks
}

export interface WarmStats {
  enabled: boolean
  /** Objects waiting to be drawn once. */
  waiting: number
  warmedObjects: number
  compiledMaterials: number
  uploadedTextures: number
  warmDraws: number
  /** Longest single slice so far, in ms, and the step it was. */
  longestSliceMs: number
  longestStep: string
}

/** The camera stands about this far behind the player: what reaches that near is under the player's feet. */
const BEHIND_PLAYER_M = 5
const eye = new Vector3()
const ball = new Sphere()
const view = new Frustum()
const toScreen = new Matrix4()

/** Uses `eye` and `view` as openingView set them. */
function isBigInView(object: Drawable): boolean {
  // An agent has its stand-in until its body comes: the picture waits for those near you by itself. Asked first: a body's
  // ball is worked out from every one of its points.
  for (let o: Object3D | null = object; o; o = o.parent) if (o.name === VILLAGE_GROUP) return false
  const own = object as Drawable & { boundingSphere?: Sphere | null; computeBoundingSphere?: () => void }
  if (own.computeBoundingSphere && !own.boundingSphere) own.computeBoundingSphere()
  else if (!own.boundingSphere && !object.geometry.boundingSphere) object.geometry.computeBoundingSphere()
  const local = own.boundingSphere ?? object.geometry.boundingSphere
  if (!local) return false
  ball.copy(local).applyMatrix4(object.matrixWorld)
  const metres = ball.center.distanceTo(eye)
  // The sky's own effects are drawn round you, but write no depth: a sky that changes hides nothing of the world.
  if (metres < ball.radius && materialsOf(object).every(m => !m.depthWrite)) return false
  // You stand on it or in it (the ground, a path, a hall): it counts wherever its middle lies.
  const underYou = metres < ball.radius + (ball.radius > BEHIND_PLAYER_M ? BEHIND_PLAYER_M : 0)
  // Else its middle must be in view, not only an edge of the ball around it: in Oasis Dusk one tree just outside the
  // picture held it for 1.5 s (27 Dec).
  if (!underYou && !(ball.radius >= BIG_ON_SCREEN * metres && view.containsPoint(ball.center))) return false
  return true
}

/**
 * The page's one arrival. A SceneWarmer can start again long after it (the headset came off, the scene got another
 * camera); a gate of its own would then take the whole world out of the picture until it had asked for every shader.
 */
let arrival: { startedAt: number; playable: boolean } | null = null
export function resetArrivalForTests() { arrival = null }

export class SceneWarmer {
  private warmed = new WeakMap<Object3D, BufferGeometry>()
  private compiled = new WeakSet<Material>()
  /** Texture → the version uploaded (a texture whose image arrives later has a new version). */
  private uploaded = new WeakMap<Texture, number>()
  private compiling: Promise<unknown> | null = null
  private target: WebGLRenderTarget | null | undefined = undefined
  private tiny: WebGLRenderTarget | null = null
  private warmCamera = new PerspectiveCamera()
  private drawing = false
  private stats: WarmStats = { enabled: true, waiting: 0, warmedObjects: 0, compiledMaterials: 0, uploadedTextures: 0, warmDraws: 0, longestSliceMs: 0, longestStep: '' }

  /** In the first seconds new things are drawn only once their shaders are ready. */
  private gate: ArrivalGate | null = null

  constructor(private renderer: WebGLRenderer, private scene: Scene, initialCamera?: Camera) {
    this.lastCamera = initialCamera ?? null
  }

  /** Starts holding new things until their shaders are ready; nothing happens where the browser can't compile beside the page. */
  openGate(): () => void {
    if (this.gate || !this.renderer.extensions.has('KHR_parallel_shader_compile')) return () => {}
    const now = performance.now()
    arrival ??= { startedAt: now, playable: false }
    if (now - arrival.startedAt > GATE_OPEN_MS) return () => {}
    const gate = this.gate = new ArrivalGate(this.renderer, this.scene, (batch, camera, lights, shadow) =>
      this.compile(batch as Drawable[], camera, lights, shadow ? null : undefined, undefined, shadow),
      () => (this.target ? 'effects' : 'screen'))
    gate.resume(arrival.startedAt, arrival.playable)
    return () => { gate.dispose(); if (this.gate === gate) this.gate = null }
  }

  /** The loading picture is about to go: nothing drawn so far may disappear any more. */
  worldPlayable() { if (arrival) arrival.playable = true; this.gate?.worldPlayable() }

  /** Is the gate still holding new things back, and how many right now? */
  gateStats() { return this.gate ? { open: this.gate.open, ...this.gate.stats } : null }

  private lastCamera: Camera | null = null

  /** For the loading picture at home: is something big in view still loading, or held back for its shaders? */
  openingView(): OpeningView | null {
    const camera = this.lastCamera
    if (!camera) return null
    const gate = this.gate?.open ? this.gate : null
    const frame = gate ? gate.frames : this.renderer.info.render.frame
    eye.setFromMatrixPosition(camera.matrixWorld)
    view.setFromProjectionMatrix(toScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    for (const place of thingsLoading()) {
      let top: Object3D = place
      while (top.parent) top = top.parent
      if (top !== this.scene) continue // its model has just taken its place: it would read as the world's centre
      place.updateWorldMatrix(true, false)
      ball.center.setFromMatrixPosition(place.matrixWorld)
      const metres = ball.center.distanceTo(eye)
      // A model made for a whole world (its paths, its trees) stands at the world's centre, wherever you are in it.
      const wholeWorld = Math.hypot(ball.center.x, ball.center.z) < 1
      if (wholeWorld || metres <= LOADING_ROUND_YOU_M || metres <= LOADING_WITHIN_M && view.containsPoint(ball.center)) return { coming: true, frame }
    }
    if (gate) for (const object of gate.heldObjects()) if (isBigInView(object as Drawable)) return { coming: true, frame }
    return { coming: false, frame }
  }

  setEnabled(on: boolean) { this.stats.enabled = on }

  /**
   * Readies one object that is not drawn yet (an avatar held hidden until it can show without a freeze):
   * compiles its shaders under the scene's lights and the real frame's target, waits for the browser to
   * finish them, then uploads its textures one per frame. Resolves when done (at once when warming is off).
   */
  precompile(object: Object3D, shadersOnly = false, waitMs?: number): Promise<void> {
    const camera = this.lastCamera
    if (!this.stats.enabled || !camera || this.target === undefined) return Promise.resolve()
    if (shadersOnly && !this.renderer.extensions.has('KHR_parallel_shader_compile')) return Promise.resolve()
    const drawables: Drawable[] = []
    object.traverse(o => { if (isDrawable(o)) drawables.push(o) })
    if (!drawables.length) return Promise.resolve()
    const lights: Light[] = []
    this.scene.traverseVisible(o => { if ((o as Light).isLight && o.layers.test(camera.layers)) lights.push(o as Light) })
    for (const d of drawables) for (const m of materialsOf(d)) if (!this.compiled.has(m)) { this.compiled.add(m); this.stats.compiledMaterials++ }
    if (shadersOnly) {
      const wait = waitMs ?? ARRIVAL_SHADER_WAIT_MS
      try { return this.withGate(drawables, camera, wait, this.compile(drawables, camera, lights, undefined, wait)) }
      catch { return Promise.resolve() }
    }
    const textures: Texture[] = []
    for (const d of drawables) for (const m of materialsOf(d)) for (const t of texturesOf(m)) textures.push(t)
    return this.withGate(drawables, camera, READY_TIMEOUT_MS, this.compile(drawables, camera, lights)).then(() => new Promise<void>(resolve => {
      const next = () => {
        const texture = textures.shift()
        if (!texture) { resolve(); return }
        const isTarget = (texture as Texture & { isRenderTargetTexture?: boolean }).isRenderTargetTexture
        if (!isTarget && texture.version > 0 && texture.image && this.uploaded.get(texture) !== texture.version) {
          this.uploaded.set(texture, texture.version)
          try { this.renderer.initTexture(texture) } catch { /* drawn later as before */ }
          this.stats.uploadedTextures++
          requestAnimationFrame(next)
        } else next()
      }
      next()
    }), () => undefined)
  }

  /** Whoever readies a thing decides when it shows: the gate gets its shadow's shader ready too and never holds it after. */
  private async withGate(drawables: Drawable[], camera: Camera, waitMs: number, compiled: Promise<unknown>): Promise<void> {
    const gate = this.gate?.open ? this.gate : null
    const prepared = gate ? Promise.race([gate.prepare(drawables, camera), new Promise(resolve => window.setTimeout(resolve, waitMs))]) : null
    try { await Promise.all([compiled, prepared]) } catch { /* drawn as before */ }
    gate?.letShow(drawables)
  }

  getStats(): WarmStats { return { ...this.stats } }

  /**
   * A new scene environment (the sky's lighting) changes the shader of every lit material at once: drawn
   * straight away, that compiled for 5.9 s in one frame in the village (24 Nov). The scene keeps showing the
   * environment it has while every material's shader for the new one compiles on the browser's threads, then
   * switches. Returns the undo.
   *
   * drei's <Environment> takes its picture off and puts the same one back at every render of the scene. That is no new
   * sky: it compiled all 78 materials again and stood still for 2.1 s when Bloom was switched off by hand (27 Dec).
   */
  watchEnvironment(): () => void {
    const scene = this.scene
    let shown = scene.environment
    let asked = 0
    let wanted = 0
    /** The picture last asked for: the one shown, or the one still compiling. */
    let goal = shown
    /** How things stood before the first change in this task. */
    let before: { shown: Texture | null; wanted: number; goal: Texture | null } | null = null
    Object.defineProperty(scene, 'environment', {
      configurable: true,
      enumerable: true,
      get: () => shown,
      set: (next: Texture | null) => {
        if (before && next && next === before.goal) { ({ shown, wanted, goal } = before); return }
        if (!before) { before = { shown, wanted, goal }; queueMicrotask(() => { before = null }) }
        goal = next
        const mine = wanted = ++asked
        const camera = this.lastCamera
        if (!next || next === shown || !this.stats.enabled || !camera || this.target === undefined) { shown = next; return }
        this.readyFor(next, camera, () => wanted === mine).catch(() => undefined).then(() => { if (wanted === mine) shown = next })
      },
    })
    return () => {
      delete (scene as unknown as { environment?: unknown }).environment
      // Not what is shown: stopped while a new sky still compiles (the headset goes on), that one would never come.
      scene.environment = goal
    }
  }

  /**
   * The headset draws the world straight out, not into the effects' buffer, so every material needs another shader
   * there. Made in the first headset frame, that froze Oasis Dusk for many seconds (27 Dec). This readies them while the
   * desktop picture keeps running: a few milliseconds of asking per frame, the building on the browser's own threads.
   * `toneMapping` is what the headset's frames will have (the effects' buffer switches it off while it is up).
   * Resolves early when `stopped()` says so, and after `capMs` at the latest: then the rest is made on sight, as before.
   */
  async precompileDirect(toneMapping: ToneMapping, stopped: () => boolean = () => false, capMs = DIRECT_WAIT_MS): Promise<number> {
    const camera = this.lastCamera
    // No buffer in use: the frames go straight out already, and their shaders are the ones the headset uses.
    if (!this.stats.enabled || !camera || !this.target || !this.renderer.extensions.has('KHR_parallel_shader_compile')) return 0
    const started = performance.now()
    const over = () => stopped() || performance.now() - started > capMs
    const drawables: Drawable[] = []
    const lights: Light[] = []
    this.scene.traverseVisible(o => {
      if ((o as Light).isLight) { if (o.layers.test(camera.layers)) lights.push(o as Light) }
      else if (isDrawable(o)) drawables.push(o)
    })
    const programs = new Set<ReadyProgram>()
    for (let i = 0; i < drawables.length && !over();) {
      const slice = performance.now()
      while (i < drawables.length && performance.now() - slice < WARM_BUDGET_MS) {
        const batch = drawables.slice(i, i + 8)
        i += batch.length
        // Kept here and not read off the material later: the next desktop frame puts the material back on its own shader.
        try { for (const m of this.request(batch, camera, lights, undefined, null, toneMapping)) for (const p of programsOf(this.renderer, m)) programs.add(p) }
        catch { /* made on sight, as before */ }
      }
      await nextTask()
    }
    while (!over()) {
      // Only a plain "no" is worth waiting for: a shader thrown away meanwhile answers with nothing, for ever.
      for (const p of programs) if (p.isReady() !== false) programs.delete(p)
      if (!programs.size) break
      await nextTask(10)
    }
    return drawables.length
  }

  /** Compiles every material for another environment, a few per frame; what arrives meanwhile (a body) comes along. */
  private async readyFor(next: Texture, camera: Camera, wanted: () => boolean): Promise<void> {
    const done = new WeakSet<Object3D>()
    for (let round = 0; round < ENVIRONMENT_ROUNDS; round++) {
      const drawables: Drawable[] = []
      this.scene.traverse(o => { if (isDrawable(o) && !done.has(o)) drawables.push(o) })
      if (!drawables.length) return
      const jobs: Promise<unknown>[] = []
      let start = performance.now()
      while (drawables.length) {
        const batch = drawables.splice(0, 8)
        batch.forEach(o => done.add(o))
        const lights: Light[] = []
        this.scene.traverseVisible(o => { if ((o as Light).isLight && o.layers.test(camera.layers)) lights.push(o as Light) })
        jobs.push(this.compile(batch, camera, lights, next))
        if (drawables.length && performance.now() - start > ENVIRONMENT_BUDGET_MS) {
          await new Promise(resolve => window.setTimeout(resolve, 16))
          if (!wanted()) return
          start = performance.now()
        }
      }
      await Promise.all(jobs)
      if (!wanted()) return
    }
  }

  /** Records which target the real frames draw the world into (the composer's buffer or the screen): shaders differ between the two. */
  watchTarget(): () => void {
    const scene = this.scene
    // three calls a Scene's onBeforeRender(renderer, scene, camera, renderTarget); the type is Object3D's.
    type SceneHook = (...args: unknown[]) => void
    const host = scene as unknown as { onBeforeRender: SceneHook; onAfterRender: SceneHook }
    let watching = true
    const own = host.onBeforeRender
    const before = (...args: unknown[]) => {
      if (!watching) { own.apply(scene, args); return }
      if (!this.drawing) this.target = (args[3] as WebGLRenderTarget | null | undefined) ?? null
      own.apply(scene, args)
      if (!this.drawing && this.stats.enabled) this.gate?.before(args[2] as Camera)
    }
    const ownAfter = host.onAfterRender
    const after = (...args: unknown[]) => {
      if (watching && !this.drawing) this.gate?.after()
      ownAfter.apply(scene, args)
    }
    host.onBeforeRender = before
    host.onAfterRender = after
    // Somebody may have hooked in on top meanwhile (OasisVR does, for its frame counts): taking ours out from below would
    // throw theirs away, so then ours stays and only passes on (Merge Kid, 27 Dec).
    return () => {
      watching = false
      if (host.onBeforeRender === before) host.onBeforeRender = own
      if (host.onAfterRender === after) host.onAfterRender = ownAfter
    }
  }

  dispose() {
    this.tiny?.dispose()
    this.tiny = null
  }

  /** One slice of warming. Returns true while there is more to do. */
  tick(camera: Camera, budgetMs = WARM_BUDGET_MS): boolean {
    this.lastCamera = camera
    if (!this.stats.enabled || this.target === undefined) return false
    const holding = this.gate?.tick(camera) ?? false
    if (this.compiling) return true
    const start = performance.now()
    const lights: Light[] = []
    const waiting: Drawable[] = []
    this.scene.traverseVisible(object => {
      if ((object as Light).isLight) { lights.push(object as Light); return }
      if (!isDrawable(object) || !object.frustumCulled || !object.layers.test(camera.layers)) return
      if (this.warmed.get(object) === object.geometry || this.gate?.isHeld(object)) return
      waiting.push(object)
    })
    const held = this.gate?.stats.held ?? 0
    this.stats.waiting = waiting.length + held
    if (!waiting.length) return holding

    // 1. Shaders: compile what has not been compiled, then wait for the browser to finish them.
    const uncompiled = waiting.filter(o => materialsOf(o).some(m => !this.compiled.has(m)))
    if (uncompiled.length) {
      const batch: Drawable[] = []
      for (const object of uncompiled) {
        batch.push(object)
        for (const material of materialsOf(object)) if (!this.compiled.has(material)) { this.compiled.add(material); this.stats.compiledMaterials++ }
        if (performance.now() - start > budgetMs / 2 || batch.length >= 8) break
      }
      this.compiling = this.compile(batch, camera, lights).catch(() => undefined).finally(() => { this.compiling = null })
      this.note(start, `compile ${batch.length}`)
      return true
    }

    // 2. Textures.
    for (const object of waiting) {
      for (const material of materialsOf(object)) {
        for (const texture of texturesOf(material)) {
          if ((texture as Texture & { isRenderTargetTexture?: boolean }).isRenderTargetTexture) continue
          if (texture.version === 0 || !texture.image || this.uploaded.get(texture) === texture.version) continue
          this.uploaded.set(texture, texture.version)
          this.renderer.initTexture(texture)
          this.stats.uploadedTextures++
          if (performance.now() - start > budgetMs) { this.note(start, `texture ${texture.image?.width ?? '?'}px`); return true }
        }
      }
    }

    // 3. Geometry: draw one chunk once, unseen. With the world drawn straight to the screen there is no
    // unseen target with the same shaders, so the geometry then uploads on first sight as before.
    const chunk = planChunks(waiting.map(o => warmCostOf(o.geometry)), WARM_CHUNK_VERTICES, WARM_CHUNK_OBJECTS)[0].map(i => waiting[i])
    if (this.target) this.drawUnseen(chunk, camera, lights)
    for (const object of chunk) { this.warmed.set(object, object.geometry); this.stats.warmedObjects++ }
    // These wait no longer, and the next look is up to a second away. Counted until then, a gate's lightning (some five
    // new lines a second) kept every trip waiting to its 6-second cap (Perf, 24 Dec).
    this.stats.waiting = waiting.length - chunk.length + held
    this.note(start, `draw ${chunk.length} objects, ${chunk.reduce((n, o) => n + vertexCountOf(o.geometry), 0)} vertices`)
    return holding || waiting.length > chunk.length
  }

  private note(start: number, step: string) {
    const ms = Math.round(performance.now() - start)
    if (ms > this.stats.longestSliceMs) { this.stats.longestSliceMs = ms; this.stats.longestStep = step }
  }

  /** Compiles a few objects' shaders under the same lights, fog, environment and target as the real frame;
   *  resolves once the browser has finished them (not three's compileAsync: that throws inside a timer when a
   *  material is disposed before its shader is ready, and never resolves). */
  private compile(batch: Drawable[], camera: Camera, lights: Light[], environment?: Texture | null, waitMs?: number, shadow = false): Promise<unknown> {
    if (shadow && !this.tiny) this.tiny = new WebGLRenderTarget(1, 1)
    const target = (shadow ? this.tiny : this.target) ?? null
    return waitReady(this.renderer, this.request(batch, camera, lights, environment, target, undefined, shadow), waitMs)
  }

  /** Asks for the shaders and returns at once; `toneMapping` only where it differs from the renderer's of this moment. */
  private request(batch: Drawable[], camera: Camera, lights: Light[], environment: Texture | null | undefined, target: WebGLRenderTarget | null, toneMapping?: ToneMapping, shadow = false): Set<Material> {
    const scene = this.scene
    // compile() walks `group` for its materials and (as it is not the target) for lights too: the lights come from `lit`.
    const group = { traverse: (visit: (o: Object3D) => void) => batch.forEach(visit), traverseVisible: () => {} } as unknown as Object3D
    const lit = {
      isScene: true,
      get fog() { return shadow ? null : scene.fog },
      get environment() { return environment !== undefined ? environment : scene.environment },
      get environmentRotation() { return (scene as Scene & { environmentRotation?: unknown }).environmentRotation },
      traverseVisible: (visit: (o: Object3D) => void) => lights.forEach(visit),
    } as unknown as Scene
    const renderer = this.renderer
    const before = renderer.getRenderTarget()
    const beforeTone = renderer.toneMapping
    renderer.setRenderTarget(target)
    if (toneMapping !== undefined) renderer.toneMapping = toneMapping
    try {
      return renderer.compile(group, camera, lit) as Set<Material>
    } finally {
      renderer.setRenderTarget(before)
      renderer.toneMapping = beforeTone
    }
  }

  private drawUnseen(chunk: Drawable[], camera: Camera, lights: Light[]) {
    const renderer = this.renderer
    const scene = this.scene
    if (!this.tiny) this.tiny = new WebGLRenderTarget(1, 1)
    const cam = this.warmCamera
    if ((camera as PerspectiveCamera).isPerspectiveCamera) cam.copy(camera as PerspectiveCamera, false)
    else cam.projectionMatrix.copy(camera.projectionMatrix)
    camera.matrixWorld.decompose(cam.position, cam.quaternion, cam.scale)
    cam.layers.set(WARM_LAYER)
    cam.updateMatrixWorld(true)
    for (const light of lights) light.layers.enable(WARM_LAYER)
    const marked = chunk.map(o => ({ o, had: o.layers.isEnabled(WARM_LAYER) }))
    for (const { o } of marked) { o.layers.enable(WARM_LAYER); o.frustumCulled = false }
    const shadowMap = renderer.shadowMap
    const autoUpdate = shadowMap.autoUpdate
    const needsUpdate = shadowMap.needsUpdate
    const sceneAuto = scene.matrixWorldAutoUpdate
    const before = renderer.getRenderTarget()
    this.drawing = true
    try {
      shadowMap.autoUpdate = false
      shadowMap.needsUpdate = false
      scene.matrixWorldAutoUpdate = false
      renderer.setRenderTarget(this.tiny)
      renderer.render(scene, cam)
      this.stats.warmDraws++
    } finally {
      renderer.setRenderTarget(before)
      shadowMap.autoUpdate = autoUpdate
      shadowMap.needsUpdate = needsUpdate
      scene.matrixWorldAutoUpdate = sceneAuto
      this.drawing = false
      for (const { o, had } of marked) { if (!had) o.layers.disable(WARM_LAYER); o.frustumCulled = true }
    }
  }
}

/** Longest wait for the browser to finish a batch of shaders. */
const READY_TIMEOUT_MS = 10_000
/** Longest wait for the whole scene's shaders before a headset draws it. */
const DIRECT_WAIT_MS = 20_000

type ReadyProgram = { isReady: () => boolean | null }
/** Every shader three holds for a material (one per output, light set and kind of object). */
function programsOf(renderer: WebGLRenderer, material: Material): ReadyProgram[] {
  const held = renderer.properties.get(material) as { programs?: Map<string, ReadyProgram> }
  return [...(held.programs?.values() ?? [])]
}
const nextTask = (ms = 0) => new Promise<void>(resolve => { setTimeout(resolve, ms) })

function waitReady(renderer: WebGLRenderer, materials: Set<Material>, timeoutMs = READY_TIMEOUT_MS): Promise<void> {
  const started = performance.now()
  type Program = { isReady?: () => boolean; program?: unknown }
  // One material can have several shaders (on a body and on a plain mesh): wait for all of them. One that three has
  // freed meanwhile has no `program` any more.
  const programs = new Set<Program>()
  for (const material of materials) {
    const known = renderer.properties.get(material) as { currentProgram?: Program; programs?: Map<string, Program> }
    if (known.currentProgram) programs.add(known.currentProgram)
    known.programs?.forEach(program => programs.add(program))
  }
  return new Promise(resolve => {
    const check = () => {
      for (const program of programs) {
        if (program.program !== undefined && program.isReady && !program.isReady()) break
        programs.delete(program)
      }
      if (!programs.size || performance.now() - started > timeoutMs) resolve()
      else window.setTimeout(check, 10)
    }
    check()
  })
}

// ── The page's warmer, for code that readies an object before showing it ────────────────────────

let activeWarmer: SceneWarmer | null = null

export function setActiveWarmer(warmer: SceneWarmer | null) {
  activeWarmer = warmer
  setOpeningView(warmer ? () => warmer.openingView() : null)
}

/** Objects in view still waiting to be warmed (0 without a warmer or with warming off); travel-ready.ts waits for 0. */
export function warmWaiting(): number {
  const stats = activeWarmer?.getStats()
  return stats && stats.enabled ? stats.waiting : 0
}

/** Readies the shaders a headset needs, before its first frame; resolves at once without a warmer or without need. */
export function precompileForHeadset(toneMapping: ToneMapping, stopped?: () => boolean): Promise<number> {
  return activeWarmer ? activeWarmer.precompileDirect(toneMapping, stopped) : Promise.resolve(0)
}

/** Compiles an object's shaders and uploads its textures before it is shown; resolves at once without a warmer. */
export function precompileObject(object: Object3D): Promise<void> {
  return activeWarmer ? activeWarmer.precompile(object) : Promise.resolve()
}

/** Prepare first-view shaders in parallel with body setup, without synchronously uploading any textures. */
export function precompileArrivalShaders(object: Object3D, waitMs?: number): Promise<void> {
  return activeWarmer ? activeWarmer.precompile(object, true, waitMs) : Promise.resolve()
}
