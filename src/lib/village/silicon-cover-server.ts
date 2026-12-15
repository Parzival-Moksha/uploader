import { promises as fs } from 'node:fs'
import path from 'node:path'
import { isMissionPicture } from './village-missions'

export function siliconCoverDirectory() {
  return path.join(process.env.OASIS_MISSION_ART_DATA || path.join(process.cwd(), 'data', 'mission-art'), 'covers', 'silicon')
}

/** Same file fence for discovery and serving; junction roots are allowed, linked leaves are not. */
export async function missionPictureFile(directory: string, name: string) {
  if (!isMissionPicture(name) || name !== path.basename(name)) return null
  try {
    const target = path.resolve(directory, name)
    const [actual, root, stat] = await Promise.all([fs.realpath(target), fs.realpath(directory), fs.lstat(target)])
    const prefix = root.endsWith(path.sep) ? root : root + path.sep
    const inside = process.platform === 'win32' ? actual.toLowerCase().startsWith(prefix.toLowerCase()) : actual.startsWith(prefix)
    return inside && stat.isFile() && stat.size <= 8 * 1024 * 1024 ? { target, mtime: Math.round(stat.mtimeMs) } : null
  } catch { return null }
}

export async function siliconPictureUrl(legacyDirectory: string, file: string, named: string) {
  const generated = siliconCoverDirectory()
  const url = async (directory: string, name: string) => {
    const found = await missionPictureFile(directory, name)
    return found ? `/api/village/missions/picture?kind=silicon&name=${encodeURIComponent(name)}&v=${found.mtime}` : null
  }
  // An explicit legacy cover wins over a generated basename.
  if (named) {
    const explicit = await url(generated, named) ?? await url(legacyDirectory, named)
    if (explicit) return explicit
  }
  const stem = file.replace(/\.md$/i, '')
  const preview = await url(generated, `${stem}.jpg`)
  if (preview) return preview
  for (const extension of ['jpg', 'png', 'webp', 'jpeg']) {
    const legacy = await url(legacyDirectory, `${stem}.${extension}`)
    if (legacy) return legacy
  }
  return null
}
