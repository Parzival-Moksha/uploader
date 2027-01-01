// ░▒▓ THE 3D PILL DECK — server side: reads an issue and its harvest from the Daily Pill folders on this machine ▓▒░
// innermost/drop/<date>.json (the issue), innermost/episodes/dose_<date>/ (sources.json, pages/, avatars/, media/),
// innermost/drop/media/<date>/ (the leads' pictures). OASIS_PILL_ROOT moves the innermost folder. Server only.

import { existsSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { oasisSetting } from '../oasis-settings'
import { buildPillDeck, cleanAssetPath, isPillDate, type PillDeck } from './deck'

export function pillRoot(env: { [key: string]: string | undefined } = process.env): string {
  const fromEnv = env.OASIS_PILL_ROOT?.trim()
  if (fromEnv) return path.resolve(fromEnv)
  if (env === process.env) {
    const fromSetting = oasisSetting('pillRoot')
    if (fromSetting) return path.resolve(fromSetting)
    const shows = oasisSetting('showsDir')
    if (shows) {
      const sibling = path.resolve(shows, '..', 'innermost')
      if (existsSync(sibling)) return sibling
    }
  }
  return path.resolve(process.cwd(), 'data', 'pill-deck')
}

async function readJson(file: string): Promise<unknown | null> {
  try { return JSON.parse(await readFile(file, 'utf8')) } catch { return null }
}

/** The deck for a date, or null when the issue is not on this machine. A missing harvest still gives cards (the issue's own words). */
export async function readPillDeck(date: string, opts: { root?: string; max?: number } = {}): Promise<PillDeck | null> {
  if (!isPillDate(date)) return null
  const root = opts.root || pillRoot()
  const issue = await readJson(path.join(root, 'drop', `${date}.json`))
  if (!issue) return null
  const sources = await readJson(path.join(root, 'episodes', `dose_${date}`, 'sources.json'))
  return buildPillDeck(date, issue, sources || {}, { max: opts.max })
}

/** The file behind an asset path of a deck ('pages/12.png', 'lead/lockcase.png'), or null: only plain image names in the
 *  harvest's own folders, and the resolved file must stay inside that folder. */
export async function resolvePillAsset(date: string, asset: string, root: string = pillRoot()): Promise<string | null> {
  if (!isPillDate(date)) return null
  let dir: string, name: string
  const lead = /^lead\/([A-Za-z0-9][A-Za-z0-9._-]*\.(?:png|jpe?g|webp))$/i.exec(asset)
  if (lead) { dir = path.join(root, 'drop', 'media', date); name = lead[1] }
  else {
    const clean = cleanAssetPath(asset)
    if (!clean) return null
    const [folder, file] = clean.split('/')
    dir = path.join(root, 'episodes', `dose_${date}`, folder); name = file
  }
  const file = path.resolve(dir, name)
  if (path.dirname(file) !== path.resolve(dir)) return null
  try { return (await stat(file)).isFile() ? file : null } catch { return null }
}

export function pillAssetType(file: string): string {
  const ext = path.extname(file).toLowerCase()
  return ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : ext === '.gif' ? 'image/gif' : 'image/jpeg'
}
