// The Studio on the page server: its folders on this machine and the villager it is bound to (lib/studio/studio.ts).
// Picked clips and finished videos live outside every repository and every install (settings studioDir, else
// ~/oasis-studio), so no commit or upgrade takes them, and Tyler reads them where they are. Server only.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { oasisSetting } from '@/lib/oasis-settings'
import { isStudioFileName, isStudioResultName } from './studio'
import { STUDIO_DEFAULT_AGENT } from './studio-ids'

export interface StudioDirs { root: string; clips: string; results: string }

export function studioDirs(): StudioDirs {
  const root = path.resolve(oasisSetting('studioDir') || path.join(os.homedir(), 'oasis-studio'))
  return { root, clips: path.join(root, 'clips'), results: path.join(root, 'results') }
}

/** The villager Make Video speaks to: this machine's setting, never the world's data. */
export function studioAgentName(): string {
  return oasisSetting('studioAgent') || STUDIO_DEFAULT_AGENT
}

/** Bytes free on the disk that holds this folder (the folder or its nearest existing parent). */
export async function freeBytes(dir: string): Promise<number> {
  let at = path.resolve(dir)
  while (!fs.existsSync(at) && path.dirname(at) !== at) at = path.dirname(at)
  const s = await fs.promises.statfs(at)
  return Number(s.bavail) * Number(s.bsize)
}

/**
 * A real file directly in this folder: not a link (a link named x.mp4 must not serve or name what it points to;
 * Merge Goat on bf554b8c), and its real path still inside the folder's real path. The path, else null.
 */
export function realFileInside(dir: string, target: string): string | null {
  try {
    if (!fs.lstatSync(target).isFile()) return null
    const realDir = fs.realpathSync(dir)
    const real = fs.realpathSync(target)
    return path.dirname(real) === realDir ? target : null
  } catch {
    return null
  }
}

/** A kept file in one of the two folders, by its plain name: the full path when it exists, else null. */
export function studioFile(kind: string, rawName: string): string | null {
  if (kind !== 'clips' && kind !== 'results') return null
  let name = rawName
  try { name = decodeURIComponent(rawName) } catch { return null }
  if (!(kind === 'results' ? isStudioResultName(name) : isStudioFileName(name))) return null
  const base = studioDirs()[kind]
  const target = path.resolve(base, name)
  if (path.dirname(target) !== base) return null
  return realFileInside(base, target)
}
