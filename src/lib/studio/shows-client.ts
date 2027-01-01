'use client'
// ░▒▓ THE SHOWS ON THE PAGE — show worlds, step 2 (Tyler 14:25, from the owner: "load all five show files when the
// Studio opens so a switch is only a state change"; a ~300 ms sweep across the stations). The five come in one GET
// (/api/studio/shows) when the Studio's switch is in the world; switching applies that show's values to the stations,
// nearest the switch first, quietly (no turn sound per station; the switch makes its own); a station he changes goes
// into the current show's file. Only on his own Oasis (studioHere), and only once the switch stands in the world. No
// store import here (the store calls this). ▓▒░

import { SHOW_SWITCH_ID, showOf, type ShowKey, type ShowSettings } from './shows'
import { stationById, stationValue } from './studio-ids'
import { panelTakesAnyValue } from './station-panel'
import { studioHere } from './studio-client'

export type ShowsMap = Record<ShowKey, ShowSettings>
export const SHOW_SWEEP_MS = 300

interface ObjectLike { id: string; type?: string; value?: unknown; options?: Array<{ value: string }>; position?: readonly number[] }

let shows: ShowsMap | null = null
let loading: Promise<ShowsMap | null> | null = null
const listeners = new Set<() => void>()
const emit = () => { for (const fn of listeners) fn() }

export function showsLoaded(): ShowsMap | null { return shows }
export function subscribeShows(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn) } }

/** All five shows, once (again with `fresh`). Null off his own Oasis or when the route says no. */
export function loadShows(fresh = false, fetcher: typeof fetch = fetch): Promise<ShowsMap | null> {
  if (!studioHere()) return Promise.resolve(null)
  if (shows && !fresh) return Promise.resolve(shows)
  if (loading && !fresh) return loading
  loading = fetcher('/api/studio/shows', { cache: 'no-store' })
    .then(r => r.json())
    .then((d: { ok?: boolean; shows?: ShowsMap }) => {
      if (d?.ok && d.shows) { shows = d.shows; emit() }
      return shows
    })
    .catch(() => shows)
    .finally(() => { loading = null })
  return loading
}

/** The value a show gives this station, when it differs and the station can show it (a panel: its own set; a drum: its options). */
export function showValueFor(object: ObjectLike, settings: ShowSettings): string | null {
  const station = stationById(object.id)
  if (!station) return null
  // A legacy automatic speaker setting is now opt-in. Clear the previous show's On as well.
  const raw = settings.stations[station.key]
  const v = station.key === 'diarization' ? stationValue(station, raw) : raw
  if (typeof v !== 'string' || stationValue(station, v) !== v || v === object.value) return null
  // Numeric pauses and old track aliases can be valid even when omitted from the saved select.
  const legacyTrack = station.key === 'music' && v.startsWith('on:') && station.legacy?.includes(v.slice(3))
  if (!station.ms && !legacyTrack && !panelTakesAnyValue(station.key) && !(object.options || []).some(o => o.value === v)) return null
  return v
}

/** What a show changes, nearest the switch first (the sweep's order), each with its delay within SHOW_SWEEP_MS. */
export function showChanges(objects: readonly ObjectLike[], settings: ShowSettings, from: readonly number[] | null): Array<{ id: string; value: string; delayMs: number }> {
  const changes: Array<{ id: string; value: string; d: number }> = []
  for (const o of objects) {
    const value = showValueFor(o, settings)
    if (value === null) continue
    const p = o.position || [0, 0, 0]
    changes.push({ id: o.id, value, d: from ? Math.hypot(p[0] - from[0], p[2] - from[2]) : 0 })
  }
  changes.sort((a, b) => a.d - b.d)
  const far = changes.length ? changes[changes.length - 1].d || 1 : 1
  return changes.map(c => ({ id: c.id, value: c.value, delayMs: Math.round((c.d / far) * SHOW_SWEEP_MS) }))
}

/** Apply a show to the stations (the switch turned, or the Studio opened): quiet updates, swept out from the switch. */
let currentSweep = 0
export function applyShow(showRaw: unknown, objects: readonly ObjectLike[], update: (id: string, value: string) => void): number {
  const sweep = ++currentSweep
  const settings = shows?.[showOf(showRaw)]
  if (!settings) return 0
  const from = objects.find(o => o.id === SHOW_SWITCH_ID)?.position ?? null
  const changes = showChanges(objects, settings, from)
  for (const c of changes) {
    if (c.delayMs <= 0) update(c.id, c.value)
    else setTimeout(() => { if (sweep === currentSweep) update(c.id, c.value) }, c.delayMs)
  }
  return changes.length
}

/** A station he changed: into the current show's file (the switch's value). Nothing without a switch or off his Oasis. */
export function noteShowStation(stationKey: string, value: string, objects: readonly ObjectLike[], fetcher: typeof fetch = fetch): void {
  if (!studioHere()) return
  const sw = objects.find(o => o.id === SHOW_SWITCH_ID)
  if (!sw) return
  const show = showOf(sw.value)
  if (shows) {
    // This show now sets it itself; a change to default reaches every show that does not set it.
    const next = { ...shows }
    for (const k of Object.keys(next) as ShowKey[]) {
      if (k === show) next[k] = { ...next[k], stations: { ...next[k].stations, [stationKey]: value }, own: Array.from(new Set([...next[k].own, stationKey])) }
      else if (show === 'default' && !next[k].own.includes(stationKey)) next[k] = { ...next[k], stations: { ...next[k].stations, [stationKey]: value } }
    }
    shows = next
    emit()
  }
  void fetcher('/api/studio/shows', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ show, station: stationKey, value }) }).catch(() => {})
}

/** A new show from the switch (the owner, 2 Dec 18:10): its name goes to the route, which makes <name>.json as a copy
 *  of default; the shows come back with it. */
export async function addShow(name: string, fetcher: typeof fetch = fetch): Promise<{ ok: true; show: string } | { ok: false; error: string }> {
  if (!studioHere()) return { ok: false, error: 'Shows are added on your own Oasis.' }
  try {
    const res = await fetcher('/api/studio/shows', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) })
    const d = await res.json() as { ok?: boolean; show?: string; error?: string; shows?: ShowsMap }
    if (!d.ok || !d.show) return { ok: false, error: d.error || `The show could not be made (HTTP ${res.status}).` }
    if (d.shows) { shows = d.shows; emit() }
    return { ok: true, show: d.show }
  } catch {
    return { ok: false, error: 'The Oasis server did not answer.' }
  }
}
