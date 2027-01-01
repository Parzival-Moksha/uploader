import fs from 'node:fs'
import path from 'node:path'
import type { GroundPreset } from './ground-textures'
import { parseGroundCellValue } from './painted-ground'
import type { WorldState } from './world-persistence'

const CUSTOM_IMG_ID_RE = /^custom_img_([A-Za-z0-9]{4,40})$/
const CUSTOM_MEDIA_ID_RE = /^custom_media_([A-Za-z0-9_]{1,30})$/
const GENERATED_SUFFIXES = ['_tile.jpg', '_tile.webp', '_tile.png', '.jpg', '.png', '.webp', '.jpeg'] as const
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])

function mediaPresetIdForUrl(url: string): string {
  return `custom_media_${url.replace(/[^a-zA-Z0-9]/g, '_').slice(-30)}`
}

function collectMissingCustomPresetIds(state: WorldState): string[] {
  const present = new Set<string>()
  if (Array.isArray(state.customGroundPresets)) {
    for (const preset of state.customGroundPresets) {
      if (preset?.id && (preset.customTextureUrl || preset.assetName)) {
        present.add(preset.id)
      }
    }
  }

  const missing: string[] = []
  const seen = new Set<string>()
  const consider = (raw: unknown) => {
    if (typeof raw !== 'string' || !raw) return
    const { presetId } = parseGroundCellValue(raw)
    if (present.has(presetId) || seen.has(presetId)) return
    if (!CUSTOM_IMG_ID_RE.test(presetId) && !CUSTOM_MEDIA_ID_RE.test(presetId)) return
    seen.add(presetId)
    missing.push(presetId)
  }

  consider(state.groundPresetId)
  if (state.groundTiles && typeof state.groundTiles === 'object') {
    for (const raw of Object.values(state.groundTiles)) {
      consider(raw)
    }
  }
  return missing
}

function buildRecoveredPreset(id: string, customTextureUrl: string, label: string): GroundPreset {
  return {
    id,
    name: label.slice(0, 20) || id.slice(0, 20),
    icon: '🎨',
    color: '#888888',
    assetName: '',
    tileRepeat: 8,
    customTextureUrl,
  }
}

/**
 * Heal missing custom ground tile definitions on world load from the owner's local texture library:
 * - `custom_img_<alnum>`: resolves `public/generated-images/img_<alnum>_tile.jpg` (or image file) if it exists.
 * - `custom_media_<30-char-suffix>`: resolves `public/images/<file>` ONLY when exactly one image matches.
 * Strictly read-only load hydration: never writes to the database; the next normal save persists healed entries.
 */
export function recoverMissingCustomGroundPresets(
  state: WorldState,
  publicDir = path.join(process.cwd(), 'public'),
): WorldState {
  const missingIds = collectMissingCustomPresetIds(state)
  if (missingIds.length === 0) return state

  const generatedDir = path.join(publicDir, 'generated-images')
  const mediaDir = path.join(publicDir, 'images')
  let mediaByPresetId: Map<string, Array<{ url: string; file: string }>> | null = null

  const getMediaMatches = (): Map<string, Array<{ url: string; file: string }>> => {
    if (mediaByPresetId) return mediaByPresetId
    mediaByPresetId = new Map()
    const sources: ReadonlyArray<{ dir: string; urlPrefix: string }> = [
      { dir: mediaDir, urlPrefix: '/images/' },
      { dir: generatedDir, urlPrefix: '/generated-images/' },
    ]
    for (const { dir, urlPrefix } of sources) {
      try {
        const files = fs.readdirSync(dir)
        for (const file of files) {
          const ext = path.extname(file).toLowerCase()
          if (!IMAGE_EXTENSIONS.has(ext)) continue
          const url = `${urlPrefix}${file}`
          const key = mediaPresetIdForUrl(url)
          const list = mediaByPresetId.get(key)
          if (list) list.push({ url, file })
          else mediaByPresetId.set(key, [{ url, file }])
        }
      } catch {
        // Missing media directory: skip.
      }
    }
    return mediaByPresetId
  }

  const recovered: GroundPreset[] = []
  for (const id of missingIds) {
    const imgMatch = CUSTOM_IMG_ID_RE.exec(id)
    if (imgMatch) {
      const imageId = `img_${imgMatch[1]}`
      for (const suffix of GENERATED_SUFFIXES) {
        const filename = `${imageId}${suffix}`
        if (fs.existsSync(path.join(generatedDir, filename))) {
          recovered.push(buildRecoveredPreset(id, `/generated-images/${filename}`, imageId))
          break
        }
      }
      continue
    }

    if (CUSTOM_MEDIA_ID_RE.test(id)) {
      const matches = getMediaMatches().get(id)
      // Heal custom_media_* only when exactly one file matches the 30-char suffix.
      if (matches && matches.length === 1) {
        const hit = matches[0]
        const label = path.basename(hit.file, path.extname(hit.file))
        recovered.push(buildRecoveredPreset(id, hit.url, label))
      }
    }
  }

  if (recovered.length === 0) return state

  const existing = Array.isArray(state.customGroundPresets) ? state.customGroundPresets : []
  const existingIds = new Set(existing.map(p => p?.id).filter(Boolean))
  const merged = existing.map(p => {
    if (!p?.id || p.customTextureUrl || p.assetName) return p
    return recovered.find(r => r.id === p.id) || p
  })
  for (const preset of recovered) {
    if (!existingIds.has(preset.id)) merged.push(preset)
  }

  return {
    ...state,
    customGroundPresets: merged,
  }
}
