'use client'

/**
 * Slice 3B, the owner's side: a local world's own models go up with it (Import, and the settings of the online world for what is missing in it).
 *
 * Only from the owner's saved local world, only on their click, and only the models they left ticked in the list: that list
 * opens before every sending, with the last ticks in it. What they ticked last is only a start for the list: it sends nothing
 * by itself, so a model that came into the world later (a guest's, an imported one) is neither read nor sent unseen. A file is rebuilt in this page first, so what leaves this
 * PC holds shapes and pictures and nothing else (no names, no paths, no picture metadata). The room server rebuilds it
 * again. What stands online is noted here, so the same call goes on where the last one stopped.
 */
import { isSafeStaticPath } from '../../../packages/oasis-room-server/src/collab-sanitize'
import { COLLAB_WORLD_GLB_LIMITS } from '../../../packages/oasis-room-server/src/collab-world-glb'
import { readCapped } from './collab-avatar-client'
import { OnlineApiError, type OnlineApiClient } from './collab-online-api'
import { OWN_MODEL_ROOT } from './collab-online-types'
import { goesOnline } from './own-files'
import { workWorldGlb } from './world-glb-work'
import type { WorldGlbAnswer } from './world-glb-job'

/** The room server's caps for one world (collab-world-assets.ts WORLD_ASSET_LIMITS; a test compares them). */
export const WORLD_MODELS_MAX = { files: 48, bytes: 64 * 1024 * 1024 }
/** Sent models are put into the world in groups: each group is one signed request, and a sent model waits 10 min at most. */
const ATTACH_EVERY = 10
const ATTACH_AFTER_MS = 4 * 60_000
/** The server throws a sent model away after 10 min outside the world; a minute less, for the requests around it. */
const WAITS_AT_MOST_MS = 9 * 60_000
/** The longest one upload may take (collab-world-assets.ts WORLD_ASSET_LIMITS.upload*; a test compares them). */
export const uploadTakesAtMost = (bytes: number) => Math.min(8 * 60_000, 60_000 + Math.ceil(bytes / 50_000 * 1000))
const WAIT_S = [4, 10, 25]
/** One attach request takes 200 placements and 16 KB (collab-online.ts); the assertion and the wrapping fit in the rest. */
const ATTACH_ROWS = 200
const ATTACH_BYTES = 14_000
/** A signed request is left over for the owner's next click. */
const KEEP_SIGNED = 1

export interface ModelToSend { path: string; name: string; placementIds: string[] }

export function modelsToSend(world: Record<string, unknown>): ModelToSend[] {
  const listed = world.catalogPlacements ?? world.placedCatalogAssets
  const placements = Array.isArray(listed) ? listed : []
  const byPath = new Map<string, ModelToSend>()
  for (const raw of placements) {
    if (!raw || typeof raw !== 'object') continue
    const p = raw as Record<string, unknown>
    if (typeof p.id !== 'string' || !p.id || p.id.length > 200 || p.imageUrl || p.videoUrl) continue
    if (typeof p.glbPath !== 'string' || !OWN_MODEL_ROOT.test(p.glbPath) || !/\.glb$/i.test(p.glbPath) || !isSafeStaticPath(p.glbPath)) continue
    const known = byPath.get(p.glbPath)
    if (known) known.placementIds.push(p.id)
    else byPath.set(p.glbPath, { path: p.glbPath, name: typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 40) : 'an object', placementIds: [p.id] })
  }
  return [...byPath.values()]
}

/** Pictures, videos and sounds are not sent yet, only the ones the Oasis ships are there for everybody.
 *  "4 pictures and videos and 1 sound stay on this PC; visitors do not get them." Nothing when none do. */
export function staysHereLine(world: Record<string, unknown>): string {
  const listed = world.catalogPlacements ?? world.placedCatalogAssets
  let seen = 0
  let heard = 0
  for (const raw of Array.isArray(listed) ? listed : []) {
    const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
    const own = (v: unknown) => typeof v === 'string' && v !== '' && !goesOnline(v)
    if (own(p.imageUrl) || own(p.videoUrl)) seen++
    else if (own(p.audioUrl)) heard++
  }
  const parts = [seen && `${seen} ${seen === 1 ? 'picture or video' : 'pictures and videos'}`, heard && `${heard} ${heard === 1 ? 'sound' : 'sounds'}`].filter(Boolean)
  if (!parts.length) return ''
  return `${parts.join(' and ')} ${seen + heard === 1 ? 'stays' : 'stay'} on this PC; visitors do not get ${seen + heard === 1 ? 'it' : 'them'}.`
}

export interface SendResult {
  total: number
  sent: number
  /** Models that cannot go, with why. Trying again does not help. */
  refused: { name: string; why: string }[]
  /** Stopped before the end; calling again goes on. */
  paused: boolean
  /** It stopped because the connection broke, not because the server said wait. */
  broken?: true
  /** It stopped because no place for an upload got free, not because of what was sent in the last hour. */
  full?: true
}

export interface SendDeps {
  api: Pick<OnlineApiClient, 'prepareWorldModel' | 'uploadWorldModel' | 'attachWorldModels' | 'signedLeft'>
  fetchLocal: typeof fetch
  rebuild: (bytes: Uint8Array) => Promise<WorldGlbAnswer>
  sleep: (ms: number) => Promise<void>
  now: () => number
  basePath: string
}

const defaults = (): Omit<SendDeps, 'api'> => ({
  fetchLocal: (i, o) => globalThis.fetch(i, o),
  rebuild: bytes => workWorldGlb({ kind: 'rebuild', bytes }),
  sleep: ms => new Promise(done => setTimeout(done, ms)),
  now: () => Date.now(),
  basePath: process.env.NEXT_PUBLIC_BASE_PATH || '',
})

class Pause extends Error {}
/** No answer of the room server: the line was cut, by the server that refused the file early or by a line too slow for it. The browser does not say which. */
const noAnswer = (e: unknown) => e instanceof OnlineApiError && (e.status === 0 || e.status === 408 || e.status === 502)
const noPlace = (e: unknown) => e instanceof OnlineApiError && (e.status === 503 || (e.status === 429 && e.code === 'busy'))
const askedToWait = (e: unknown) => e instanceof OnlineApiError && (e.status === 429 || e.status === 503)

interface Row { model: ModelToSend; sha: string; placementId: string; assetId: string }
const rowBytes = (placementId: string, assetId: string) => new TextEncoder().encode(JSON.stringify({ placementId, assetId })).length + 1

/** Rows in the size of one request. */
function requestsOf(rows: readonly Row[]): Row[][] {
  const out: Row[][] = []
  let bytes = 0
  for (const row of rows) {
    const size = rowBytes(row.placementId, row.assetId)
    if (!out.length || out[out.length - 1].length >= ATTACH_ROWS || bytes + size > ATTACH_BYTES) { out.push([]); bytes = 0 }
    out[out.length - 1].push(row)
    bytes += size
  }
  return out
}

/**
 * Never rejects: what went, what cannot go, and whether to come back. `chosen`: the paths the owner left ticked.
 * `only`: the placements that stand there without a model. Another copy that has one keeps it, also when the file on this
 * PC has changed since.
 */
export async function sendWorldModels(
  worldId: string,
  world: Record<string, unknown>,
  chosen: readonly string[],
  given: Pick<SendDeps, 'api'> & Partial<SendDeps> & { only?: readonly string[] },
  progress: (done: number, total: number) => void = () => {},
): Promise<SendResult> {
  const deps: SendDeps = { ...defaults(), ...given }
  const { only } = given
  const models = modelsToSend(world).filter(m => chosen.includes(m.path))
    .map(m => only ? { ...m, placementIds: m.placementIds.filter(id => only.includes(id)) } : m).filter(m => m.placementIds.length)
  const result: SendResult = { total: models.length, sent: 0, refused: [], paused: false }
  const placed = sentOf(worldId)
  let waiting: Row[] = []
  let since = 0
  let bytesUsed = 0
  let files = 0
  /** What this run found the files to be, and which it could not send. */
  const seen = new Map<string, string>()
  const failed = new Set<string>()
  const refuse = (model: ModelToSend, why: string) => { failed.add(model.path); result.refused.push({ name: model.name, why }) }

  /** What of a model is not settled online yet. A file that changed since has to go again, but what was removed online stays removed. */
  const open = (model: ModelToSend, sha: string): string[] => {
    const known = placed[model.path]
    return model.placementIds.filter(id => !known?.gone.includes(id) && !(known?.sha === sha && known.on.includes(id)))
  }
  const settle = (rows: readonly Row[], how: 'on' | 'gone') => {
    for (const { model, sha, placementId } of rows) {
      const known = placed[model.path]
      const rec = placed[model.path] = known?.sha === sha ? known : { sha, on: [], gone: known?.gone ?? [] }
      rec[how].push(placementId)
    }
    rememberSent(worldId, placed)
  }

  /** Waits and tries again when the server says slow down, as long as `need` signed requests are left. */
  const patient = async <T>(need: number, work: () => Promise<T>): Promise<T> => {
    for (let i = 0; ; i++) {
      if (deps.api.signedLeft() < need) throw new Pause()
      try { return await work() } catch (e) {
        if (!askedToWait(e)) throw e
        if (i >= WAIT_S.length) throw new Pause(noPlace(e) ? 'full' : '')
        await deps.sleep(WAIT_S[i] * 1000)
      }
    }
  }

  /** A placement that is gone online refuses the whole request, so a refused one is tried in halves. */
  const attach = async (rows: Row[]): Promise<void> => {
    try {
      await patient(1, () => deps.api.attachWorldModels(worldId, rows.map(({ placementId, assetId }) => ({ placementId, assetId }))))
      settle(rows, 'on')
    } catch (e) {
      if (!(e instanceof OnlineApiError) || e.status !== 404) throw e
      if (rows.length === 1) return settle(rows, 'gone')
      const half = rows.length >> 1
      await attach(rows.slice(0, half))
      await attach(rows.slice(half))
    }
  }
  const attachWaiting = async () => {
    const rows = waiting
    waiting = []
    for (const some of requestsOf(rows)) await attach(some)
  }
  /** Signed requests it takes to put these in place. A model with thousands of copies goes over several windows. */
  const toAttach = (rows: readonly Row[]) => Math.min(8, requestsOf(rows).length)

  const stopped = (e: unknown) => { result.paused = true; if (noAnswer(e)) result.broken = true; else if (e instanceof Pause && e.message === 'full') result.full = true }

  try {
    for (const [i, model] of models.entries()) {
      progress(i, models.length)
      if (new Set(waiting.map(r => r.model)).size >= ATTACH_EVERY || (waiting.length && deps.now() - since > ATTACH_AFTER_MS)) await attachWaiting()
      if (model.placementIds.every(id => placed[model.path]?.gone.includes(id))) continue
      let raw: Uint8Array | null = null
      try {
        const res = await deps.fetchLocal(`${deps.basePath}${model.path}`, { credentials: 'same-origin', redirect: 'error' })
        raw = res.ok ? await readCapped(res, COLLAB_WORLD_GLB_LIMITS.maxFileBytes) : null
        if (!raw) { refuse(model, res.ok ? 'the file is over 24 MB' : 'the file is not on this PC'); continue }
      } catch { refuse(model, 'the file could not be read'); continue }
      const made = await deps.rebuild(raw)
      raw = null
      if (!made.ok) { refuse(model, made.why); continue }
      if (files + 1 > WORLD_MODELS_MAX.files || bytesUsed + made.bytes.byteLength > WORLD_MODELS_MAX.bytes) {
        refuse(model, 'this world has no room for more models (48 files, 64 MB)')
        continue
      }
      const size = made.bytes.byteLength
      seen.set(model.path, made.sha256)
      const rows = (assetId: string): Row[] => open(model, made.sha256).map(placementId => ({ model, sha: made.sha256, placementId, assetId }))
      if (rows('').length) {
        const mine = rows('x'.repeat(22)) // the length of an asset id
        const enough = () => deps.api.signedLeft() >= 1 + toAttach([...waiting, ...mine]) + KEEP_SIGNED
        if (!enough()) await attachWaiting()
        if (!enough()) throw new Pause()
        try {
          let broke = false
          const once = () => patient(1 + toAttach([...waiting, ...mine]), async () => {
            // A slow line: what waits would be thrown away while this one is still going up, so it goes in first (Hacker 1672).
            if (waiting.length && deps.now() - since + uploadTakesAtMost(size) >= WAITS_AT_MOST_MS) {
              await attachWaiting()
              if (!enough()) throw new Pause()
            }
            const prep = await deps.api.prepareWorldModel(worldId, made.sha256, size)
            if ('assetId' in prep) return prep.assetId
            try { return await deps.api.uploadWorldModel(worldId, prep.grant, made.bytes) } catch (e) { broke = noAnswer(e); throw e }
          })
          // An upload cut without an answer: one more Prepare, which does say "wait" when that was the reason. Once per
          // model, because every Prepare counts against the hour.
          const assetId = await once().catch(async e => {
            if (!broke) throw e
            await deps.sleep(WAIT_S[0] * 1000)
            return once()
          })
          if (!waiting.length) since = deps.now()
          waiting.push(...rows(assetId))
        } catch (e) {
          if (e instanceof OnlineApiError && (e.status === 409 || e.status === 413 || e.status === 422)) {
            refuse(model, e.status === 422 ? 'the server did not accept the file' : 'there is no room for it online')
            continue
          }
          throw e
        }
      }
      files += 1
      bytesUsed += size
    }
    progress(models.length, models.length)
  } catch (e) { stopped(e) }
  // What was sent before a pause is put into the world too, or it would be thrown away after ten minutes.
  try { await attachWaiting() } catch (e) { stopped(e) }

  for (const model of models) {
    const known = placed[model.path]
    if (!known || failed.has(model.path)) continue
    if (model.placementIds.every(id => known.gone.includes(id))) refuse(model, 'it is no longer in the online world')
    else if ((seen.get(model.path) ?? known.sha) === known.sha && !open(model, known.sha).length) result.sent += 1
  }
  return result
}

/** One sentence for the panel, or a few. */
export function sendResultLine(r: SendResult): string {
  if (!r.total) return ''
  const parts = [r.sent === r.total ? (r.total === 1 ? 'The chosen model is online too.' : `All ${r.total} chosen models are online too.`) : `${r.sent} of the ${r.total} chosen models ${r.sent === 1 ? 'is' : 'are'} online.`]
  if (r.refused.length) {
    const first = r.refused.slice(0, 2).map(x => `${x.name}: ${x.why}`).join('; ')
    parts.push(`Not sent: ${first}${r.refused.length > 2 ? ` (and ${r.refused.length - 2} more)` : ''}.`)
  }
  if (r.broken) parts.push('The connection broke: the server may have refused the file, or the line was too slow for it. The settings of this world offer what is still missing.')
  else if (r.full) parts.push('The rest had to stop: the places for uploads are taken at the moment. In a minute, open the settings of this world and send what is missing.')
  else if (r.paused) parts.push(`The rest had to stop: the server takes about 25 models in ten minutes, and 30 models or 128 MB in an hour. In about ten minutes, open the settings of this world and send what is missing; if nothing more goes then, wait an hour.`)
  return parts.join(' ')
}

// ─── The list the owner sees before anything is sent ────────────────────────────────────────────────────────────────

/** missing: the file is gone from this PC. */
export interface ListedModel { path: string; name: string; copies: number; placementIds: string[]; bytes: number | null; missing: boolean; chosen: boolean }

/** A world's own models with the size of each file. Asks only this PC, and only for the size. */
export async function listModels(
  world: Record<string, unknown>, chosen: readonly string[] | null,
  fetchLocal: typeof fetch = (i, o) => globalThis.fetch(i, o), basePath = process.env.NEXT_PUBLIC_BASE_PATH || '',
): Promise<ListedModel[]> {
  return Promise.all(modelsToSend(world).map(async ({ path, name, placementIds }) => {
    let bytes: number | null = null
    let missing = false
    try {
      const res = await fetchLocal(`${basePath}${path}`, { method: 'HEAD', credentials: 'same-origin', redirect: 'error' })
      missing = res.status === 404
      bytes = res.ok ? Number(res.headers.get('content-length')) || null : null
    } catch { /* the size stays unknown */ }
    return { path, name, copies: placementIds.length, placementIds, bytes, missing, chosen: !missing && (chosen ? chosen.includes(path) : true) }
  }))
}

// ─── Kept on this PC only: where an online world came from, which models may go, and what of them stands there ──────

const SOURCES = 'oasis-online-world-sources'
const SENT = 'oasis-online-world-sent'

/**
 * `models`: the last ticks, where the list starts. Null (from an older page): none.
 * `unfinished`: Put online has not reached its end with this copy; the print of what was sent (`printOf`).
 */
export interface LocalSource { from: string; models: string[] | null; unfinished?: string }
/** Per file: its fingerprint, the placements it stands at online, and those that are no longer there. */
export type Sent = Record<string, { sha: string; on: string[]; gone: string[] }>

function kept<T>(key: string): Record<string, T> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(key) || '{}') as unknown
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, T> : {}
  } catch { return {} }
}
/** False when it could not be written; what stood there before then still stands. */
function keep<T>(key: string, worldId: string, value: T | null, most: number): boolean {
  const all = kept<T>(key)
  delete all[worldId]
  if (value) all[worldId] = value
  try {
    window.localStorage.setItem(key, JSON.stringify(Object.fromEntries(Object.entries(all).slice(-most))))
    return true
  } catch { return false }
}

export function localSourceOf(worldId: string): LocalSource | null {
  const all = kept<LocalSource>(SOURCES)
  const one = Object.hasOwn(all, worldId) ? all[worldId] : null
  return one && typeof one.from === 'string' && (one.models === null || Array.isArray(one.models)) ? one : null
}
/** Online world ids remembered on this PC as copies of `localId`, newest first. */
export function onlineWorldIdsForLocal(localId: string): string[] {
  if (!localId) return []
  const all = kept<LocalSource>(SOURCES)
  const ids: string[] = []
  for (const [worldId, source] of Object.entries(all)) {
    if (source && typeof source.from === 'string' && source.from === localId) {
      ids.push(worldId)
    }
  }
  return ids.reverse()
}
/** The newest copy of `localId` that Put online did not finish. The next press goes on with it. */
export function unfinishedCopyOf(localId: string): { id: string; print: string } | null {
  for (const id of onlineWorldIdsForLocal(localId)) {
    const print = localSourceOf(id)?.unfinished
    if (typeof print === 'string') return { id, print }
  }
  return null
}
const UNANSWERED = 'oasis-online-world-unanswered'
/** An import that went out and got no answer: whether the server made the copy is not known. `before`: the worlds that were there. */
export interface UnansweredImport { name: string; print: string; before: string[] }
/** The same for a browser that keeps nothing: then only until the page is closed. */
const unansweredHere = new Map<string, UnansweredImport>()
export function unansweredImportOf(localId: string): UnansweredImport | null {
  const all = kept<UnansweredImport>(UNANSWERED)
  const one = (Object.hasOwn(all, localId) ? all[localId] : null) ?? unansweredHere.get(localId)
  return one && typeof one.name === 'string' && typeof one.print === 'string' && Array.isArray(one.before) ? one : null
}
/** Written down before the import goes out, so a closed page does not forget it. Null: the outcome is known. */
export function rememberUnansweredImport(localId: string, asked: UnansweredImport | null): void {
  if (asked) unansweredHere.set(localId, asked)
  else unansweredHere.delete(localId)
  keep(UNANSWERED, localId, asked, 20)
}
/**
 * The worlds that may be the copy of that import: here now, not before, and no known copy. The server gives a copy
 * nothing to recognise it by, and another tab can have made a world meanwhile. So these are only for the owner to choose from.
 */
export function possibleCopies<W extends { id: string }>(localId: string, mine: readonly W[]): W[] {
  const asked = unansweredImportOf(localId)
  return asked ? mine.filter(w => !asked.before.includes(w.id) && !localSourceOf(w.id)) : []
}
/** This copy is done, by Put online or by its owner in the settings. Another press may make another copy. */
export function finishedCopy(worldId: string): void {
  const source = localSourceOf(worldId)
  if (source?.unfinished !== undefined) keep<LocalSource>(SOURCES, worldId, { from: source.from, models: source.models }, 100)
}
/** Tells whether a world is still what was sent. No secret, only a short print. */
export function printOf(snapshot: unknown): string {
  const text = JSON.stringify(snapshot) ?? ''
  let a = 0xdeadbeef, b = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  return `${text.length}-${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`
}
/**
 * Null forgets the world. A model that is off the list is forgotten too: back on it, it is checked and sent anew.
 * False when this PC could not write it down: what it had noted before stays, of this world and of every other.
 */
export function rememberLocalSource(worldId: string, source: LocalSource | null): boolean {
  const saved = keep(SOURCES, worldId, source, 100)
  const sent = sentOf(worldId)
  rememberSent(worldId, source && Object.fromEntries(Object.entries(sent).filter(([path]) => source.models?.includes(path))))
  return saved
}
export function sentOf(worldId: string): Sent {
  const all = kept<Sent>(SENT)
  const one = Object.hasOwn(all, worldId) ? all[worldId] : null
  return one && typeof one === 'object' ? one : {}
}
/**
 * The ids of what stands in an Online World without its model: the server sends no path of a file on somebody's PC, so
 * such a placement has neither a model of the world nor a path. What was removed online is not in the list at all.
 */
export function withoutModel(placements: readonly { id: string; glbPath?: string; onlineAssetId?: string; imageUrl?: string; videoUrl?: string; audioUrl?: string }[]): string[] {
  return placements.filter(p => !p.onlineAssetId && !p.glbPath && !p.imageUrl && !p.videoUrl && !p.audioUrl).map(p => p.id)
}
/** These stand there without a model, whatever was noted: they go again. */
export function forgetSent(worldId: string, placementIds: readonly string[]): void {
  const sent = sentOf(worldId)
  for (const one of Object.values(sent)) one.on = one.on.filter(id => !placementIds.includes(id))
  rememberSent(worldId, sent)
}
/** Null: an older version was restored, so which models stand there is not known any more. */
export function rememberSent(worldId: string, sent: Sent | null): void {
  keep(SENT, worldId, sent && Object.keys(sent).length ? sent : null, 20)
}
