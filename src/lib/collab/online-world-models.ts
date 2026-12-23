'use client'

/**
 * Slice 3B, the visitor's side of a world's own models (Hacker's Step 0 for Slice 3, 22 Dec).
 *
 * A placement in an Online World names either a shipped model (a path every Oasis has) or `onlineAssetId`, a file of that
 * world on the room server. One WorldModelVisit per visit owns everything those files cost this page:
 * - fetched only from this page's own room server, with the seat in a header, never from an address in the world;
 * - checked in a worker with the server's own checks, parsed by a bare GLTFLoader, counted once more after parsing;
 * - two downloads and one parse at a time, and a ceiling for the bytes, triangles, memory and draws of the whole visit,
 *   where every placement and every node counts. What does not fit stays a plain box, and the page says so once;
 * - each file fetched and parsed once however often it stands there, freed when its last placement goes;
 * - nothing asked for while the line is broken: transfers are cut at once and wait for the next seat, what is loaded stays;
 * - all of it stopped when the seat ends. An answer that comes later is thrown away.
 */
import { useEffect, useState, useSyncExternalStore } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { readCapped } from './collab-avatar-client'
import { workWorldGlb } from './world-glb-work'
import type { WorldGlbAnswer, WorldGlbStats } from './world-glb-job'
import { COLLAB_WORLD_GLB_LIMITS } from '../../../packages/oasis-room-server/src/collab-world-glb'
import { isProbablyMobileDevice } from '../mobile-controls'

export const ONLINE_ASSET_ID = /^[A-Za-z0-9_-]{22}$/
const MiB = 1024 * 1024

export interface VisitLimits {
  downloadBytes: number
  triangles: number
  expandedTriangles: number
  geometryBytes: number
  textureBytes: number
  draws: number
  nodes: number
  /** Triangles a visit may turn into ground and walls (the tree for walking is built once per file). */
  walkTriangles: number
}
export const VISIT_LIMITS: VisitLimits = {
  downloadBytes: 96 * MiB, triangles: 1_500_000, expandedTriangles: 1_500_000, geometryBytes: 128 * MiB,
  textureBytes: 256 * MiB, draws: 512, nodes: 4096, walkTriangles: 1_000_000,
}
/** A phone or a tablet: less memory and a smaller graphics chip. */
export const VISIT_LIMITS_SMALL: VisitLimits = {
  downloadBytes: 48 * MiB, triangles: 700_000, expandedTriangles: 700_000, geometryBytes: 64 * MiB,
  textureBytes: 128 * MiB, draws: 256, nodes: 2048, walkTriangles: 700_000,
}

const FETCHES = 2
const FETCH_MS = 90_000
const TRIES = 5
/** The next try after "slow down" or "busy", in seconds, unless the server says how long. */
const WAIT_S = [3, 8, 20, 40]
/** A model whose last placement went is kept this long: a remount or an undo takes it back without a new download. */
const LINGER_MS = 2000
const SAY_AFTER_MS = 1500

export type ModelView =
  | { state: 'loading' }
  | { state: 'missing' }
  | { state: 'ready'; scene: THREE.Group; walk: boolean }
const LOADING: ModelView = { state: 'loading' }
const MISSING: ModelView = { state: 'missing' }

interface Placement { name: string; distance: number; granted: boolean; show: (view: ModelView) => void }
interface Asset {
  id: string
  state: 'waiting' | 'working' | 'ready' | 'missing'
  placements: Set<Placement>
  stop: AbortController
  /** Its download ended without a file: with a new seat it is asked for once more. */
  cut?: boolean
  linger: ReturnType<typeof setTimeout> | null
  stats?: WorldGlbStats
  scene?: THREE.Group
  walk?: boolean
}

export interface VisitDeps {
  fetch: typeof fetch
  check: (bytes: Uint8Array) => Promise<WorldGlbAnswer>
  parse: (bytes: Uint8Array) => Promise<THREE.Group>
  sleep: (ms: number, signal: AbortSignal) => Promise<void>
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new Error('stopped')); return }
    const stop = () => { clearTimeout(timer); reject(new Error('stopped')) }
    const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve() }, ms)
    signal.addEventListener('abort', stop, { once: true })
  })
}

/** No Draco, KTX2 or meshopt decoder, and nothing but the file's own embedded pictures (blob:) is ever loaded. */
async function parseBare(bytes: Uint8Array): Promise<THREE.Group> {
  const manager = new THREE.LoadingManager()
  manager.setURLModifier(url => {
    if (!url.startsWith('blob:')) throw new Error('a world model may not load anything')
    return url
  })
  const buffer = (bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer) as ArrayBuffer
  const gltf = await new GLTFLoader(manager).parseAsync(buffer, '')
  // A file supplies shapes and pictures, never tags the world acts on.
  gltf.scene.traverse(child => { child.userData = {} })
  return gltf.scene
}

function resourcesOf(scene: THREE.Object3D): { geometries: Set<THREE.BufferGeometry>; materials: Set<THREE.Material>; textures: Set<THREE.Texture> } {
  const geometries = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>()
  const textures = new Set<THREE.Texture>()
  scene.traverse(child => {
    const mesh = child as THREE.Mesh
    if (!mesh.isMesh) return
    geometries.add(mesh.geometry)
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      materials.add(material)
      for (const value of Object.values(material)) if ((value as THREE.Texture | null)?.isTexture) textures.add(value as THREE.Texture)
    }
  })
  return { geometries, materials, textures }
}

export function disposeModel(scene: THREE.Object3D): void {
  const { geometries, materials, textures } = resourcesOf(scene)
  for (const g of geometries) g.dispose()
  for (const m of materials) m.dispose()
  for (const t of textures) {
    t.dispose()
    const image = t.image as { close?: () => void } | undefined
    try { image?.close?.() } catch { /* closed already */ }
  }
}

/** What came out of the parser is no more than what the check counted, and holds nothing that was not allowed. */
export function parsedAsCounted(scene: THREE.Object3D, stats: WorldGlbStats): boolean {
  let triangles = 0
  let draws = 0
  let plain = true
  scene.traverse(child => {
    const mesh = child as THREE.Mesh
    if ((child as THREE.SkinnedMesh).isSkinnedMesh || (child as THREE.Light).isLight || (child as THREE.Camera).isCamera) plain = false
    if (!mesh.isMesh) return
    draws += 1
    const g = mesh.geometry
    triangles += Math.floor((g.index ? g.index.count : (g.getAttribute('position')?.count ?? 0)) / 3)
  })
  for (const t of resourcesOf(scene).textures) {
    const image = t.image as { width?: number; height?: number } | undefined
    if ((image?.width ?? 0) > COLLAB_WORLD_GLB_LIMITS.maxImageSide || (image?.height ?? 0) > COLLAB_WORLD_GLB_LIMITS.maxImageSide) plain = false
  }
  return plain && triangles <= stats.expandedTriangles && draws <= stats.primitiveInstances
}

export class WorldModelVisit {
  private readonly assets = new Map<string, Asset>()
  private readonly deps: VisitDeps
  private ended = false
  private fetching = 0
  /** The transfers of this seat; `turn` goes up with each break, so that what an old seat left behind is told apart. */
  private transfers = new AbortController()
  private turn = 0
  private parsing: Promise<unknown> = Promise.resolve()
  private downloaded = 0
  private sayTimer: ReturnType<typeof setTimeout> | null = null
  private said = false
  private readonly used = { triangles: 0, geometryBytes: 0, textureBytes: 0, expandedTriangles: 0, draws: 0, nodes: 0, walkTriangles: 0 }

  constructor(
    private readonly at: { readonly base: string; seat: string | null },
    private readonly limits: VisitLimits = VISIT_LIMITS,
    private readonly say: (names: string[]) => void = () => {},
    deps: Partial<VisitDeps> = {},
  ) {
    this.deps = { fetch: (i, o) => globalThis.fetch(i, o), check: bytes => workWorldGlb({ kind: 'check', bytes }), parse: parseBare, sleep, ...deps }
  }

  /** What this visit holds now (tests and the proof read it). */
  get costs() { return { ...this.used, downloadBytes: this.downloaded, files: [...this.assets.values()].filter(a => a.scene).length } }

  /** One placement wants a model. Call what comes back when the placement goes. */
  want(assetId: string, placement: { name: string; distance: number }, show: (view: ModelView) => void): () => void {
    if (this.ended || !ONLINE_ASSET_ID.test(assetId)) { show(MISSING); return () => {} }
    let asset = this.assets.get(assetId)
    if (!asset) {
      asset = { id: assetId, state: 'waiting', placements: new Set(), stop: new AbortController(), linger: null }
      this.assets.set(assetId, asset)
    }
    if (asset.linger) { clearTimeout(asset.linger); asset.linger = null }
    const mine: Placement = { ...placement, granted: false, show }
    asset.placements.add(mine)
    const held = asset
    if (asset.state === 'ready') this.grant(asset)
    show(mine.granted ? this.ready(asset) : asset.state === 'waiting' || asset.state === 'working' ? LOADING : MISSING)
    this.pump()
    this.sayLater()
    let gone = false
    return () => {
      if (gone) return
      gone = true
      this.release(held, mine)
    }
  }

  /** The line broke: nothing is asked for until `reseat`. What was on its way waits, what is loaded stays. */
  rest(): void {
    if (this.ended || this.at.seat === null) return
    this.at.seat = null
    this.turn += 1
    this.transfers.abort()
    this.transfers = new AbortController()
  }

  /** The same person is back in the same world after a break: what stands here stays, and what the break cut goes on. */
  reseat(seat: string): void {
    if (this.ended) return
    this.rest()
    this.at.seat = seat
    this.downloaded = 0 // as for a visit that starts afresh; what is loaded keeps its own ceilings
    for (const asset of this.assets.values()) {
      if (asset.state !== 'missing' || !asset.cut) continue
      asset.state = 'waiting'
      asset.cut = false
      for (const p of asset.placements) p.show(LOADING)
    }
    this.pump()
  }

  /** The seat ended: every download stops, every placement loses its model, and what is shown is freed as it goes. */
  end(): void {
    if (this.ended) return
    this.ended = true
    if (this.sayTimer) clearTimeout(this.sayTimer)
    for (const asset of [...this.assets.values()]) {
      asset.stop.abort()
      for (const p of asset.placements) p.show(MISSING)
      if (!asset.placements.size) this.free(asset)
    }
  }

  private ready(asset: Asset): ModelView { return { state: 'ready', scene: asset.scene!, walk: asset.walk === true } }

  private release(asset: Asset, placement: Placement): void {
    if (!asset.placements.delete(placement)) return
    if (placement.granted && asset.stats) {
      this.used.expandedTriangles -= asset.stats.expandedTriangles
      this.used.draws -= asset.stats.primitiveInstances
      this.used.nodes -= asset.stats.expandedNodes
    }
    if (!asset.placements.size) {
      if (this.ended) this.free(asset)
      else asset.linger = setTimeout(() => this.free(asset), LINGER_MS)
    }
    // Room again: a loaded model that did not fit before may stand now. Nothing is downloaded for this.
    if (!this.ended) for (const other of this.assets.values()) if (other.state === 'ready' && this.grant(other)) this.showAll(other)
  }

  private free(asset: Asset): void {
    if (asset.linger) { clearTimeout(asset.linger); asset.linger = null }
    if (this.assets.get(asset.id) === asset) this.assets.delete(asset.id)
    asset.stop.abort()
    if (!asset.scene || !asset.stats) return
    disposeModel(asset.scene)
    asset.scene = undefined
    this.used.triangles -= asset.stats.triangles
    this.used.geometryBytes -= asset.stats.decodedGeometryBytes
    this.used.textureBytes -= asset.stats.gpuTextureBytes + asset.stats.morphTextureBytes
    if (asset.walk) this.used.walkTriangles -= asset.stats.expandedTriangles
  }

  private fitsOnce(s: WorldGlbStats): boolean {
    return this.used.triangles + s.triangles <= this.limits.triangles
      && this.used.geometryBytes + s.decodedGeometryBytes <= this.limits.geometryBytes
      && this.used.textureBytes + s.gpuTextureBytes + s.morphTextureBytes <= this.limits.textureBytes
  }

  private fitsAgain(s: WorldGlbStats): boolean {
    return this.used.expandedTriangles + s.expandedTriangles <= this.limits.expandedTriangles
      && this.used.draws + s.primitiveInstances <= this.limits.draws
      && this.used.nodes + s.expandedNodes <= this.limits.nodes
  }

  /** The nearest placements first. True when one more may stand. */
  private grant(asset: Asset): boolean {
    let more = false
    for (const p of [...asset.placements].sort((a, b) => a.distance - b.distance)) {
      if (p.granted || !this.fitsAgain(asset.stats!)) continue
      p.granted = true
      more = true
      this.used.expandedTriangles += asset.stats!.expandedTriangles
      this.used.draws += asset.stats!.primitiveInstances
      this.used.nodes += asset.stats!.expandedNodes
    }
    return more
  }

  private showAll(asset: Asset): void {
    for (const p of asset.placements) p.show(p.granted && asset.scene ? this.ready(asset) : MISSING)
  }

  private pump(): void {
    while (!this.ended && this.at.seat !== null && this.fetching < FETCHES) {
      let next: Asset | null = null
      let best = Infinity
      for (const asset of this.assets.values()) {
        if (asset.state !== 'waiting' || !asset.placements.size) continue
        const near = Math.min(...[...asset.placements].map(p => p.distance))
        if (!next || near < best) { next = asset; best = near }
      }
      if (!next) return
      const asset = next
      const { turn } = this
      asset.state = 'working'
      this.fetching += 1
      void this.download(asset, this.at.seat).catch(() => null).then(bytes => {
        this.fetching -= 1
        asset.cut = !bytes
        // One parse at a time, so what a file costs is taken before the next one is looked at.
        this.parsing = this.parsing.then(() => this.make(asset, bytes)).catch(() => {}).then(() => {
          // The break cut it, however long it stood in this line since: it is asked for again with the next seat.
          if (asset.state === 'working' && !bytes && turn !== this.turn && !asset.stop.signal.aborted) {
            asset.state = 'waiting'
            asset.cut = false
            this.pump()
            return
          }
          if (asset.state === 'working') asset.state = 'missing'
          if (!this.ended) this.showAll(asset)
          this.sayLater()
        })
        this.pump()
      })
    }
  }

  private async download(asset: Asset, seat: string): Promise<Uint8Array | null> {
    const { turn } = this
    const signal = AbortSignal.any([asset.stop.signal, this.transfers.signal])
    for (let attempt = 0; attempt < TRIES; attempt++) {
      const room = Math.min(COLLAB_WORLD_GLB_LIMITS.maxFileBytes, this.limits.downloadBytes - this.downloaded)
      if (room <= 0 || signal.aborted) return null
      const limit = AbortSignal.any([signal, AbortSignal.timeout(FETCH_MS)])
      const res = await this.deps.fetch(`${this.at.base}/${asset.id}`, {
        headers: { 'x-collab-seat': seat }, credentials: 'omit', redirect: 'error', cache: 'no-store', signal: limit,
      })
      if (res.status === 429 || res.status === 503) {
        void res.body?.cancel().catch(() => {})
        if (attempt === TRIES - 1) return null
        const said = Number(res.headers.get('retry-after'))
        await this.deps.sleep(1000 * (said > 0 && said <= 120 ? said : WAIT_S[attempt]), signal)
        continue
      }
      if (!res.ok) { void res.body?.cancel().catch(() => {}); return null }
      // Taken before the bytes come, so two downloads at once cannot pass the visit's ceiling together.
      const declared = Number(res.headers.get('content-length'))
      const reserve = declared > 0 ? declared : room
      if (reserve > room || this.downloaded + reserve > this.limits.downloadBytes) { void res.body?.cancel().catch(() => {}); return null }
      this.downloaded += reserve
      const bytes = await readCapped(res, reserve)
      if (bytes && turn === this.turn) this.downloaded -= reserve - bytes.byteLength
      return bytes
    }
    return null
  }

  private async make(asset: Asset, bytes: Uint8Array | null): Promise<void> {
    if (!bytes || asset.stop.signal.aborted) return
    const checked = await this.deps.check(bytes)
    if (!checked.ok || asset.stop.signal.aborted) return
    const stats = checked.stats
    if (!this.fitsOnce(stats) || !this.fitsAgain(stats)) return
    this.used.triangles += stats.triangles
    this.used.geometryBytes += stats.decodedGeometryBytes
    this.used.textureBytes += stats.gpuTextureBytes + stats.morphTextureBytes
    let scene: THREE.Group | null = null
    try { scene = await this.deps.parse(checked.bytes) } catch { /* stays a box */ }
    if (!scene || asset.stop.signal.aborted || !parsedAsCounted(scene, stats)) {
      if (scene) disposeModel(scene)
      this.used.triangles -= stats.triangles
      this.used.geometryBytes -= stats.decodedGeometryBytes
      this.used.textureBytes -= stats.gpuTextureBytes + stats.morphTextureBytes
      return
    }
    asset.stats = stats
    asset.scene = scene
    asset.walk = this.used.walkTriangles + stats.expandedTriangles <= this.limits.walkTriangles
    if (asset.walk) this.used.walkTriangles += stats.expandedTriangles
    asset.state = 'ready'
    this.grant(asset)
  }

  /** Once a visit, when nothing is on its way any more: what does not stand here. */
  private sayLater(): void {
    if (this.said || this.ended) return
    if (this.sayTimer) clearTimeout(this.sayTimer)
    this.sayTimer = setTimeout(() => {
      this.sayTimer = null
      const all = [...this.assets.values()]
      if (this.said || this.ended || all.some(a => a.placements.size && (a.state === 'waiting' || a.state === 'working'))) return
      const names = all.flatMap(a => [...a.placements].filter(p => !p.granted).map(p => p.name))
      if (!names.length) return
      this.said = true
      this.say(names)
    }, SAY_AFTER_MS)
  }
}

// ─── The page's one visit ───────────────────────────────────────────────────────────────────────────────────────────

/** `seat` null: the line broke and the page is on its way back in. */
let visit: { seat: string | null; base: string; models: WorldModelVisit } | null = null
let notice: ((text: string) => void) | null = null
const listeners = new Set<() => void>()

export function setOnlineModelNotice(fn: ((text: string) => void) | null): void { notice = fn }

/** "Crane, Big tree and 5 more are shown as boxes here: ..." */
export function missingModelsLine(names: readonly string[]): string {
  const once = [...new Set(names.map(n => n.trim().slice(0, 40) || 'an object'))]
  const more = once.length - 3
  const list = more > 0 ? `${once.slice(0, 3).join(', ')} and ${more} more` : once.length > 1 ? `${once.slice(0, -1).join(', ')} and ${once[once.length - 1]}` : once[0]
  return `Shown as a box here: ${list}. This world is too heavy to show whole, or a model did not load.`
}

/** The room server's address for a world's models, from the room's own WebSocket endpoint and nothing else. */
export function onlineModelBase(endpoint: string, worldId: string): string | null {
  if (!ONLINE_ASSET_ID.test(worldId)) return null
  let url: URL
  try { url = new URL(endpoint) } catch { return null }
  if (url.protocol === 'wss:') url.protocol = 'https:'
  else if (url.protocol === 'ws:') url.protocol = 'http:'
  else return null
  url.search = ''
  url.hash = ''
  url.username = ''
  url.password = ''
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/worlds/${worldId}/assets`
  return url.toString()
}

function setVisit(next: typeof visit): void {
  const before = visit
  visit = next
  before?.models.end()
  for (const tell of listeners) tell()
}

/** At the welcome of an Online World. */
export function openOnlineModels(endpoint: string, seat: unknown, worldId: string): void {
  const base = onlineModelBase(endpoint, worldId)
  if (!base || typeof seat !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(seat)) { setVisit(null); return }
  // Back after a break: the ground somebody stands on stays where it is (23 Dec: a phone that woke up fell through it).
  if (visit && visit.seat === null && visit.base === base) {
    visit.seat = seat
    visit.models.reseat(seat)
    return
  }
  setVisit({
    seat,
    base,
    models: new WorldModelVisit({ base, seat }, isProbablyMobileDevice() ? VISIT_LIMITS_SMALL : VISIT_LIMITS, names => notice?.(missingModelsLine(names))),
  })
}

/** When the seat goes, however it goes (only the seat that opened it closes it). */
export function closeOnlineModels(seat?: unknown): void {
  if (!visit || (seat !== undefined && visit.seat !== seat)) return
  setVisit(null)
}

/** The line broke, and this page tries to come in again: its models stay until it is back or has given up. */
export function restOnlineModels(seat: unknown): void {
  if (!visit || visit.seat !== seat) return
  visit.seat = null
  visit.models.rest()
}

/** It does not come back. A visit with a seat is not touched. */
export function closeRestingModels(): void {
  if (visit && visit.seat === null) setVisit(null)
}

export function currentOnlineModels(): WorldModelVisit | null { return visit?.models ?? null }

const subscribe = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell) } }

/** A placement's model in this visit. `distance` is read once, when the placement appears. */
export function useOnlineModel(assetId: string, name: string, distance: () => number): ModelView {
  const models = useSyncExternalStore(subscribe, currentOnlineModels, () => null)
  const [view, setView] = useState<{ of: WorldModelVisit | null; id: string; view: ModelView }>({ of: null, id: '', view: LOADING })
  useEffect(() => {
    if (!models) return
    return models.want(assetId, { name, distance: distance() }, next => setView({ of: models, id: assetId, view: next }))
    // The name and the distance only order the downloads and word the notice; a change of them must not start one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [models, assetId])
  if (!models) return MISSING
  // A view of another visit or another model is never drawn, not even for the one render before the effect runs.
  return view.of === models && view.id === assetId ? view.view : LOADING
}

// ─── What a room may put into this page's world ─────────────────────────────────────────────────────────────────────

const OWNERS_OWN = /^\/(?:conjured|models\/imported)\//i

/**
 * A placement as it came from an Online World: the path of a file on somebody's own PC is never looked up here (this PC
 * may have another file of that name), and every placement has a text where the page expects a path.
 */
export function cleanRoomPlacement(p: Record<string, unknown>, whole: boolean): void {
  if ('onlineAssetId' in p && !(typeof p.onlineAssetId === 'string' && ONLINE_ASSET_ID.test(p.onlineAssetId))) delete p.onlineAssetId
  if (typeof p.glbPath === 'string' ? OWNERS_OWN.test(p.glbPath) : whole || 'glbPath' in p) p.glbPath = ''
}

export function cleanRoomWorld(world: Record<string, unknown>): void {
  if (!Array.isArray(world.catalogPlacements)) return
  for (const p of world.catalogPlacements) if (p && typeof p === 'object') cleanRoomPlacement(p as Record<string, unknown>, true)
}

export function cleanRoomMutation(m: { kind: string; payload: Record<string, unknown> }): void {
  if (m.kind === 'object_added') cleanRoomPlacement(m.payload, true)
  else if (m.kind === 'object_updated' && m.payload.updates && typeof m.payload.updates === 'object') cleanRoomPlacement(m.payload.updates as Record<string, unknown>, false)
}
