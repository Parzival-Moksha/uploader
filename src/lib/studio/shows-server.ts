// ░▒▓ A SHOW'S FILE, READ AND WRITTEN (server only) — show worlds, step 2; Tyler's spec C:/cb_video/claude/shows/README.md.
// <showsDir>/<show>.json for the five fixed shows. The folder is this machine's setting (showsDir; on the owner's
// machine Tyler's C:/cb_video/claude/shows), else data/shows inside the Oasis (a newcomer's Studio). Writes ONE
// station key at a time and keep every other key as it was (rules, why, details, keys added later or by hand), set
// `updated` and `by`, go through a temp file and a rename, and append one line to history.jsonl. A station value is
// taken only from that station's own set (studio-ids.ts stationValue). ▓▒░

import fs from 'node:fs'
import path from 'node:path'
import { oasisSetting } from '../oasis-settings'
import { STUDIO_STATIONS, stationValue } from './studio-ids'
import { DEFAULT_SHOW, SHOWS, isBuiltInShow, isShowName, showLabel, type ShowKey, type ShowSettings } from './shows'

export function showsDir(): string {
  return path.resolve(oasisSetting('showsDir') || path.join(process.cwd(), 'data', 'shows'))
}

type ShowFile = Record<string, unknown> & { stations?: Record<string, unknown> }

function fileOf(show: ShowKey): string {
  // The name comes from the fixed list only; the result stays inside the folder.
  return path.join(showsDir(), `${show}.json`)
}

export function readShowFile(show: ShowKey): ShowFile | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(fileOf(show), 'utf8')) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as ShowFile) : null
  } catch {
    return null
  }
}

function stationsOf(file: ShowFile | null): Record<string, string> {
  const out: Record<string, string> = {}
  const raw = file?.stations
  if (!raw || typeof raw !== 'object') return out
  for (const [k, v] of Object.entries(raw)) if (typeof v === 'string') out[k] = v
  return out
}

/** Every show: the five built in, then each one he added (a <name>.json of a valid name in the folder). */
export function listShowKeys(): ShowKey[] {
  const keys: ShowKey[] = SHOWS.map(s => s.key)
  let names: string[] = []
  try { names = fs.readdirSync(showsDir()) } catch { /* no folder yet */ }
  for (const name of names.sort()) {
    if (!name.endsWith('.json')) continue
    const key = name.slice(0, -5)
    if (isShowName(key) && !keys.includes(key)) keys.push(key)
  }
  return keys
}

/** Whether a show is one the Studio has: built in, or added (its file is there). */
export function showExists(raw: unknown): boolean {
  return isShowName(raw) && (isBuiltInShow(raw) || fs.existsSync(fileOf(raw)))
}

/** Every show as the page holds it: each station's value (its own, else default's) and which it sets itself. */
export function readAllShows(): Record<ShowKey, ShowSettings> {
  const defaultFile = readShowFile(DEFAULT_SHOW)
  const base = stationsOf(defaultFile)
  const out = {} as Record<ShowKey, ShowSettings>
  for (const key of listShowKeys()) {
    const file = key === DEFAULT_SHOW ? defaultFile : readShowFile(key)
    const own = stationsOf(file)
    const label = typeof file?.label === 'string' ? file.label : SHOWS.find(s => s.key === key)?.label ?? showLabel(key)
    out[key] = { label, stations: { ...base, ...own }, own: Object.keys(own) }
  }
  return out
}

export type CreateResult = { ok: true; show: ShowKey } | { ok: false; status: number; error: string }

/**
 * A new show (the owner, 2 Dec 18:10: Reactions first): <name>.json in the shows folder, a copy of default's stations
 * and rules to start from, inheriting default. The name is the file's name: lowercase letters and dashes only.
 */
export function createShow(nameRaw: unknown, by: string, now: Date = new Date()): CreateResult {
  const name = typeof nameRaw === 'string' ? nameRaw.trim().toLowerCase().replace(/\s+/g, '-') : ''
  if (!isShowName(name)) return { ok: false, status: 400, error: 'A show name is lowercase letters and dashes (like reactions or late-night), up to 32.' }
  if (showExists(name)) return { ok: false, status: 409, error: `There is already a show called ${name}.` }
  const dir = showsDir()
  fs.mkdirSync(dir, { recursive: true })
  const base = readShowFile(DEFAULT_SHOW)
  const updated = now.toISOString().replace(/\.\d{3}Z$/, '')
  const label = name.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
  const file = { show: name, label, inherits: DEFAULT_SHOW, stations: { ...stationsOf(base) }, ...(Array.isArray(base?.rules) ? { rules: [...(base!.rules as unknown[])] } : {}), updated, by }
  try {
    // 'wx': never over a file that appeared meanwhile.
    fs.writeFileSync(fileOf(name), `${JSON.stringify(file, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' })
  } catch {
    return { ok: false, status: 409, error: `There is already a show called ${name}.` }
  }
  fs.appendFileSync(path.join(dir, 'history.jsonl'), `${JSON.stringify({ t: updated, show: name, station: null, from: null, to: 'new show (a copy of default)', by })}\n`, 'utf8')
  return { ok: true, show: name }
}

export type WriteResult = { ok: true; from: string | null; to: string } | { ok: false; status: number; error: string }

/** One station of one show, set to one value (checked against the station's own set). */
export function writeShowStation(showRaw: unknown, stationKey: unknown, valueRaw: unknown, by: string, now: Date = new Date()): WriteResult {
  if (!isShowName(showRaw) || !showExists(showRaw)) return { ok: false, status: 400, error: 'No such show.' }
  const station = STUDIO_STATIONS.find(s => s.key === stationKey)
  if (!station) return { ok: false, status: 400, error: 'No such station.' }
  if (typeof valueRaw !== 'string' || stationValue(station, valueRaw) !== valueRaw) return { ok: false, status: 400, error: `Not a value of ${station.label}.` }
  const dir = showsDir()
  fs.mkdirSync(dir, { recursive: true })
  const file = readShowFile(showRaw) ?? { show: showRaw, label: SHOWS.find(s => s.key === showRaw)?.label ?? showLabel(showRaw), ...(showRaw === DEFAULT_SHOW ? {} : { inherits: DEFAULT_SHOW }), stations: {} }
  const stations = file.stations && typeof file.stations === 'object' && !Array.isArray(file.stations) ? { ...file.stations } : {}
  const from = typeof stations[station.key] === 'string' ? (stations[station.key] as string) : null
  stations[station.key] = valueRaw
  const next = { ...file, stations, updated: now.toISOString().replace(/\.\d{3}Z$/, ''), by }
  const target = fileOf(showRaw)
  const temp = `${target}.${process.pid}.${now.getTime()}.tmp`
  fs.writeFileSync(temp, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
  fs.renameSync(temp, target)
  if (from !== valueRaw) {
    const line = { t: next.updated, show: showRaw, station: station.key, from, to: valueRaw, by }
    fs.appendFileSync(path.join(dir, 'history.jsonl'), `${JSON.stringify(line)}\n`, 'utf8')
  }
  return { ok: true, from, to: valueRaw }
}
