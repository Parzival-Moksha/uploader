// The quest tracker still checks what this visitor built after the nightly sweep.
// Keep the stored world and door format for people who already made a private copy.

import type { SaveWorldResponse, WorldMeta, WorldState } from '../forge/world-persistence'
import { beforeTheRoll, type PortalGate } from '../portal-gates'

type V3 = [number, number, number]
type Saved = Omit<WorldState, 'version' | 'savedAt'>

export const KEEP_LINES = {
  savedToo: 'Saved',
  door: 'Your world is here',
  worldName: 'My world',
} as const

/** A short phone has only the strip between the building and the joystick, emote and dash. */
export function shortLandscape(width: number, height: number): boolean {
  return width >= 500 && height <= 500 && width > height
}

export function compactOffer(width: number, height: number): boolean {
  return (width < 660 && height < 740) || shortLandscape(width, height)
}

/** Leave the thing in view. Beside it on a wide screen, below its foot on a phone. */
export function offerPosition(x: number, y: number, width: number, height: number): [number, number] {
  if (shortLandscape(width, height)) return [Math.max(116, (width - 348) / 2), 54]
  if (compactOffer(width, height)) {
    return [Math.max(8, (width - 428) / 2), Math.max(8, Math.min(height - 275, y + 24))]
  }
  const left = width >= 660 ? (x + 308 <= width ? x + 96 : x - 296) : x - 22
  const top = width >= 660 ? y - 70 : y + 40
  return [Math.max(8, Math.min(width - 208, left)), Math.max(8, Math.min(height - 210, top))]
}

const BUILT_KEY = 'oasis-built-here-v2'
const KEPT_KEY = 'oasis-kept-world-v1'
const MOST_IDS = 500

/** The worlds the nightly reset puts back to their seed: the commons and its copies (scripts/demo/commons.mjs). */
export function isSweptWorld(worldId: string | null | undefined): worldId is `world-demo-commons${string}` {
  return /^world-demo-commons(-\d+)?$/.test(worldId ?? '')
}

export interface KeptWorld { id: string; name: string; ids: string[] }

/** The page asks on every change in the world: parsed again only when the text is another one. */
const parsed = new Map<string, { raw: string | null; value: unknown }>()
function read(store: 'localStorage' | 'sessionStorage', key: string): unknown {
  try {
    const raw = typeof window === 'undefined' ? null : window[store].getItem(key)
    const last = parsed.get(key)
    if (last && last.raw === raw) return last.value
    const value: unknown = JSON.parse(raw || 'null')
    parsed.set(key, { raw, value })
    return value
  } catch { return null }
}
function write(store: 'localStorage' | 'sessionStorage', key: string, value: unknown): void {
  try { if (typeof window !== 'undefined') window[store].setItem(key, JSON.stringify(value)) } catch { /* private mode: nothing is remembered */ }
}
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : [])

// Transforms and behaviours are shared by id across all object types. If two things have the same id we
// cannot safely attribute either of them. A different type replacing an object must not inherit its claim.
function kinds(s: Standing) {
  const found = new Map<string, keyof Standing | null>()
  const add = (id: string, kind: keyof Standing) => found.set(id, found.has(id) ? null : kind)
  for (const kind of ['placedCatalogAssets', 'craftedScenes', 'portalGates', 'spatialWebObjects', 'worldLights', 'paintStrokes', 'text3dObjects'] as const) {
    for (const item of s[kind]) add(item.id, kind)
  }
  for (const id of s.worldConjuredAssetIds) add(id, 'worldConjuredAssetIds')
  return found
}
function claims(plazaId: string, store: 'sessionStorage' | 'localStorage') {
  const items = read(store, BUILT_KEY + ':' + plazaId)
  return new Map<string, string>(Array.isArray(items) ? items.filter(x =>
    Array.isArray(x) && typeof x[0] === 'string' && typeof x[1] === 'string') : [])
}
/** Only this tab's visit can supply things to keep. Earlier visits count solely for the finished quest. */
export function builtIds(plazaId: string, store: 'sessionStorage' | 'localStorage' = 'sessionStorage', standing?: Standing): string[] {
  const built = claims(plazaId, store)
  if (!standing || !built.size) return [...built.keys()]
  const current = kinds(standing)
  return [...built.keys()].filter(id => current.get(id) === built.get(id))
}
export function noteBuilt(ids: readonly string[], plazaId: string, source: Standing): void {
  if (!ids.length) return
  const current = kinds(source)
  for (const store of ['sessionStorage', 'localStorage'] as const) {
    const built = claims(plazaId, store)
    for (const id of ids) {
      const kind = current.get(id)
      if (kind) built.set(id, kind)
    }
    write(store, BUILT_KEY + ':' + plazaId, [...built].slice(-MOST_IDS))
  }
}
export function keptWorld(): KeptWorld | null {
  const kept = read('localStorage', KEPT_KEY) as Partial<KeptWorld> | null
  return kept && typeof kept.id === 'string' ? { id: kept.id, name: String(kept.name || KEEP_LINES.worldName), ids: strings(kept.ids) } : null
}
export function noteKept(kept: KeptWorld): void { write('localStorage', KEPT_KEY, { ...kept, ids: kept.ids.slice(-MOST_IDS) }) }

/** What stands in a world, by id: the parts of the store the undo snapshot has too. */
export interface Standing {
  placedCatalogAssets: readonly { id: string }[]
  craftedScenes: readonly { id: string }[]
  worldConjuredAssetIds: readonly string[]
  portalGates: readonly { id: string }[]
  spatialWebObjects: readonly { id: string }[]
  worldLights: readonly { id: string }[]
  paintStrokes: readonly { id: string }[]
  text3dObjects: readonly { id: string }[]
}
export function standingIds(s: Standing): string[] {
  return [...kinds(s).keys()]
}
/** The ids in a world as it was sent to the server. */
export function sentIds(world: Partial<Saved>): string[] {
  const lists = [world.catalogPlacements, world.craftedScenes?.filter(s => s.objects.length > 0), world.spatialWebObjects, world.paintStrokes, world.text3dObjects, world.portalGates, world.lights]
  return [...lists.flatMap(list => (list ?? []).map(x => x.id)), ...(world.conjuredAssetIds ?? [])]
}
/** The store says this once the server has a save of the world on screen, with the very world that was sent. */
export const WORLD_SAVED_EVENT = 'oasis:world-saved'
export interface WorldSavedDetail { worldId: string; sent: Partial<Saved> }

/** The ids one local action added. */
export function addedIds(before: Standing, after: Standing): string[] {
  const had = new Set(standingIds(before))
  return standingIds(after).filter(id => !had.has(id))
}

/** The visitor's own things out of a world's saved shape, and nothing else of it. */
export function onlyMine(world: Saved, mine: ReadonlySet<string>): Saved {
  const own = <T extends { id: string }>(list: readonly T[] | undefined): T[] => (list ?? []).filter(x => mine.has(x.id))
  const byId = <T,>(map: Record<string, T> | undefined): Record<string, T> => Object.fromEntries(Object.entries(map ?? {}).filter(([id]) => mine.has(id)))
  return {
    terrain: null,
    craftedScenes: own(world.craftedScenes),
    conjuredAssetIds: (world.conjuredAssetIds ?? []).filter(id => mine.has(id)),
    catalogPlacements: own(world.catalogPlacements),
    // A gate they opened comes along one-way: its partner stands in, and leads back to, the plaza.
    portalGates: own(world.portalGates).map(({ linkedPortalId: _partner, sourceWorldId: _from, ...gate }) => ({ ...gate, direction: 'one-way' as const })),
    spatialWebObjects: own(world.spatialWebObjects),
    paintStrokes: own(world.paintStrokes),
    text3dObjects: own(world.text3dObjects),
    lights: own(world.lights),
    transforms: byId(world.transforms),
    behaviors: byId(world.behaviors),
  }
}

/** An uploaded file (/u/…) is deleted 14 days after its upload, whatever world still shows it (Innkeeper, 27 Dec). */
export function usesUploads(things: Saved): boolean {
  return /"(?:https?:\/\/[^"/]+)?\/u\//.test(JSON.stringify(things))
}

/** Where the visitor appears: where they stood, a few steps from their thing at least, facing it. (Yaw 0 faces +z.) */
export function facingSpawn(player: V3 | null, thing: V3): { position: V3; yaw: number } {
  const from = player ?? [thing[0], 0, thing[2] + 5]
  const dx = thing[0] - from[0], dz = thing[2] - from[2]
  const away = Math.hypot(dx, dz)
  const yaw = away > 0.01 ? Math.atan2(dx, dz) : Math.PI
  const near = Math.min(9, Math.max(4, away))
  return { position: [thing[0] - Math.sin(yaw) * near, 0.05, thing[2] - Math.cos(yaw) * near], yaw }
}

function placesIn(world: Saved): V3[] {
  const all = [...(world.catalogPlacements ?? []), ...(world.craftedScenes ?? []), ...(world.spatialWebObjects ?? []), ...(world.text3dObjects ?? []), ...(world.portalGates ?? [])]
  return [...all.map(x => world.transforms?.[x.id]?.position ?? x.position), ...Object.values(world.transforms ?? {}).map(t => t.position)].filter((p): p is V3 => Array.isArray(p))
}

/** The gate back stands in view on arrival (it was behind them; Quentin, 27 Dec): past the thing and a little to the right,
 *  or to the left where something of theirs stands already. The same angle as the plaza's own door: a phone shows it. */
export function wayBack(spawn: { position: V3; yaw: number }, toThing: number, taken: readonly V3[]): V3 {
  const f = [Math.sin(spawn.yaw), Math.cos(spawn.yaw)]
  const places = [toThing + 3, toThing + 6].flatMap(ahead => [1, -1].map((side): V3 => {
    const right = side * ahead * 0.28
    return [spawn.position[0] + f[0] * ahead - f[1] * right, 0, spawn.position[2] + f[1] * ahead + f[0] * right]
  }))
  const room = (p: V3) => Math.min(99, ...taken.map(t => Math.hypot(t[0] - p[0], t[2] - p[2])))
  return places.find(p => room(p) >= 2.5) ?? places.reduce((a, b) => (room(b) > room(a) ? b : a))
}

/** A new world of their own: their things, the plaza's sky, plain ground, and one gate back in view. */
export function ownWorld(world: Saved, mine: ReadonlySet<string>, at: { player: V3 | null; thing: V3 }, plaza: { id: string; name: string }, lights: Saved['lights']): Saved {
  const things = onlyMine(world, mine)
  const spawn = facingSpawn(at.player, at.thing)
  const door = wayBack(spawn, Math.hypot(at.thing[0] - spawn.position[0], at.thing[2] - spawn.position[2]), placesIn(things))
  const back: PortalGate = {
    id: 'portal-back-to-the-plaza', variant: 'void-door', label: plaza.name,
    position: door, rotationY: Math.atan2(spawn.position[0] - door[0], spawn.position[2] - door[2]), scale: 1, width: 2.4, height: 3.2, direction: 'one-way',
    targetWorldId: plaza.id, targetWorldName: plaza.name, action: { type: 'load_world', worldId: plaza.id, worldName: plaza.name },
    // Back through the plaza's door the roll out of it ends where they first arrived, not right before this gate with
    // their backs to it all.
    spawnPose: { position: beforeTheRoll(spawn.position, spawn.yaw), rotationY: spawn.yaw },
  }
  return { ...things, groundPresetId: 'grass', skyBackgroundId: world.skyBackgroundId, spawn, lights: [...(lights ?? []), ...(things.lights ?? [])], portalGates: [...(things.portalGates ?? []), back] }
}

/** More of their things into the world they have already. What is there (moved or changed since) stays as it is. */
export function addToOwnWorld(own: Saved, things: Saved): Saved {
  const join = <T extends { id: string }>(a: readonly T[] | undefined, b: readonly T[] | undefined): T[] => {
    const there = new Set((a ?? []).map(x => x.id))
    return [...(a ?? []), ...(b ?? []).filter(x => !there.has(x.id))]
  }
  return {
    ...own,
    craftedScenes: join(own.craftedScenes, things.craftedScenes),
    conjuredAssetIds: [...new Set([...(own.conjuredAssetIds ?? []), ...(things.conjuredAssetIds ?? [])])],
    catalogPlacements: join(own.catalogPlacements, things.catalogPlacements),
    portalGates: join(own.portalGates, things.portalGates),
    spatialWebObjects: join(own.spatialWebObjects, things.spatialWebObjects),
    paintStrokes: join(own.paintStrokes, things.paintStrokes),
    text3dObjects: join(own.text3dObjects, things.text3dObjects),
    lights: join(own.lights, things.lights),
    transforms: { ...things.transforms, ...own.transforms },
    behaviors: { ...things.behaviors, ...own.behaviors },
  }
}

export interface KeepCalls {
  createWorld(name: string, icon: string, options: { visibility: 'private' }): Promise<WorldMeta>
  getWorldRegistry(options: { failures: 'throw' }): Promise<WorldMeta[]>
  loadWorld(id: string, options: { failures: 'throw' }): Promise<WorldState | null>
  saveWorld(state: Saved, id: string, options?: { clientLoadedAt?: string | null }): Promise<SaveWorldResponse | null>
}
/** A world made whose save failed: the next try fills it instead of making another (they are counted per day). */
let unfilled: Pick<WorldMeta, 'id' | 'lastSavedAt'> | null = null

/** Makes the world, or adds to the one they have, and answers with it once the server has it. Throws when it has not. */
export async function keepThings(world: Saved, mine: readonly string[], at: { player: V3 | null; thing: V3 }, plaza: { id: string; name: string }, lights: Saved['lights'], calls: KeepCalls): Promise<KeptWorld> {
  const ids = new Set(mine)
  const before = keptWorld()
  // The visitor can rename or share their world, or the browser's session can change. A remembered id alone
  // must never direct a private save. Recheck even a retry, and do not treat a failed read as a missing world.
  const registry = before || unfilled ? await calls.getWorldRegistry({ failures: 'throw' }) : []
  const privateWorld = (id?: string) => registry.find(w => w.id === id && w.ownedByViewer && w.visibility === 'private')
  const previous = privateWorld(before?.id) ?? privateWorld(unfilled?.id)
  const meta = previous ?? await calls.createWorld(KEEP_LINES.worldName, '🏠', { visibility: 'private' })
  if (!meta.ownedByViewer || meta.visibility !== 'private' || !meta.lastSavedAt) throw new Error('the world is not private')
  let state: Saved
  if (!previous || (unfilled?.id === meta.id && unfilled.lastSavedAt === meta.lastSavedAt)) {
    unfilled = { id: meta.id, lastSavedAt: meta.lastSavedAt }
    state = ownWorld(world, ids, at, plaza, lights)
  } else {
    // A lost save reply can mean the first write succeeded. Preserve any edits since, including on a retry.
    const own = await calls.loadWorld(meta.id, { failures: 'throw' })
    if (!own || own.savedAt !== meta.lastSavedAt) throw new Error('the world changed')
    const { version: _v, savedAt: _at, ...rest } = own
    state = addToOwnWorld(rest, onlyMine(world, ids))
  }
  const answer = await calls.saveWorld(state, meta.id, { clientLoadedAt: meta.lastSavedAt })
  if (!answer?.saved) throw new Error('the world was not saved')
  unfilled = null
  const previousIds = before?.id === meta.id ? before.ids : []
  const kept = { id: meta.id, name: meta.name, ids: [...new Set([...previousIds, ...mine])] }
  noteKept(kept)
  return kept
}

const KEPT_DOOR_ID = 'portal-to-my-kept-world'

/** Only this personal gate opens on a tap. A saved plaza object with the same id is still an ordinary object. */
export function isKeptDoor(gate: PortalGate, personal: readonly PortalGate[], worldId: string): boolean {
  return (gate.id === KEPT_DOOR_ID || gate.id.startsWith(KEPT_DOOR_ID + '-')) && personal.includes(gate)
    && isSweptWorld(worldId) && gate.sourceWorldId === worldId
    && gate.action?.type === 'load_world' && !!gate.targetWorldId && gate.action.worldId === gate.targetWorldId
}

/** The door to it in the plaza: ahead of where a visitor lands, a little to the right (a phone's menu is on the left). */
export function doorToKept(kept: KeptWorld, plazaId: string, spawn: { position: V3; yaw: number }, gates: readonly PortalGate[] = []): PortalGate {
  const taken = new Set(gates.map(g => g.id))
  let id = KEPT_DOOR_ID
  for (let n = 1; taken.has(id); n++) id = KEPT_DOOR_ID + '-' + n
  const f = [Math.sin(spawn.yaw), Math.cos(spawn.yaw)], ahead = 7.5, right = 2.1
  const position: V3 = [spawn.position[0] + f[0] * ahead - f[1] * right, spawn.position[1], spawn.position[2] + f[1] * ahead + f[0] * right]
  return {
    id, variant: 'void-door', label: kept.name, position,
    rotationY: Math.atan2(spawn.position[0] - position[0], spawn.position[2] - position[2]), scale: 0.9, width: 2.4, height: 3.2, direction: 'one-way',
    sourceWorldId: plazaId, targetWorldId: kept.id, targetWorldName: kept.name, action: { type: 'load_world', worldId: kept.id, worldName: kept.name },
  }
}
