import { promises as fs } from 'node:fs'
import path from 'node:path'
import { carbonCoverCandidates, carbonCoverPicture, carbonCoverUrl } from './carbon-cover'
import type { CarbonMission } from './carbon-missions'
import { isMissionPicture } from './village-missions'

export const MISSION_PICTURE_MAX_BYTES = 8 * 1024 * 1024

export function carbonCoverDirectory(): string {
  const data = process.env.OASIS_MISSION_ART_DATA || path.join(process.cwd(), 'data', 'mission-art')
  return path.join(data, 'covers', 'carbon')
}

/** Read the existing Carbon art for the gallery or DONE page. No generation or reads of image bytes. */
export async function withCarbonCoverPreviews<T extends CarbonMission>(
  missions: T[],
  options: { includeAnswered?: boolean } = {},
): Promise<Array<T & { picturePreviewUrl?: string | null }>> {
  const directory = carbonCoverDirectory()
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => [])
  const names = new Set(entries.filter(entry => entry.isFile() && isMissionPicture(entry.name)).map(entry => entry.name))

  async function url(name: string): Promise<string | null> {
    if (!names.has(name)) return null
    const stat = await fs.lstat(path.join(directory, name)).catch(() => null)
    if (!stat?.isFile() || stat.size > MISSION_PICTURE_MAX_BYTES) return null
    return `${carbonCoverUrl(name)}&v=${Math.round(stat.mtimeMs)}`
  }

  return Promise.all(missions.map(async mission => {
    if (mission.state !== 'open' && !(options.includeAnswered && mission.state === 'answered')) return mission
    const named = carbonCoverPicture('', mission.markdown)
    for (const { full, preview } of carbonCoverCandidates(mission.file, named)) {
      // As in the detail view, use a named override only if its master exists.
      const masterUrl = full === named ? await url(full) : null
      if (full === named && !masterUrl) continue
      const picturePreviewUrl = await url(preview) ?? (masterUrl || await url(full))
      if (picturePreviewUrl) return { ...mission, picturePreviewUrl }
    }
    return { ...mission, picturePreviewUrl: null }
  }))
}
