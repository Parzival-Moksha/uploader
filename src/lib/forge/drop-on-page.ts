// ░▒▓ FILES DROPPED ON THE WORLD: EACH ONE LANDS IN SIGHT, OR SAYS WHY NOT ▓▒░
// A phone photo (3 to 6 MB) dropped here used to vanish: refused for its size, told to the console only. One that did
// land stood at the middle of the world, wherever the player was. A sound, or any other file, was dropped without a word.

import { fileMatchesUploadKind, uploadMediaFile, type UploadKind } from '../media/visitor-upload'
import type { CameraSnapshot } from '../camera-bridge'
import type { probeMediaAspect } from './media-area'
import { placeDroppedMedia, type DropSpot, type UploadedMedia } from './place-media-here'

type Point = readonly [number, number, number]

/** How far ahead of the player the row stands, and how far apart (a 16:9 picture is about 3.1 m wide, plus its frame). */
export const DROP_AHEAD_M = 5
export const DROP_APART_M = 3.7
const EYE_M = 1.6

/**
 * Where the files of one drop stand: a row across the player's view, centred, each facing the player. `feet` is the
 * avatar's place when it is the one looking; a free camera measures from the lens. A place where something in `taken`
 * stands already (an earlier drop, say) is passed over: the nearest free one beside it, then in a row behind. `taken` is
 * read each time a file is put down: two drops whose uploads overlap both began with an empty row (Merge Kid, line 5913).
 * Null without a camera.
 */
export function dropRow(camera: CameraSnapshot | null, feet: Point | null, count: number, taken: () => readonly Point[] = () => []): ((index: number) => DropSpot) | null {
  if (!camera) return null
  const [fx, , fz] = camera.forward
  const flat = Math.hypot(fx, fz)
  const dx = flat > 1e-6 ? fx / flat : 0
  const dz = flat > 1e-6 ? fz / flat : -1
  const from: Point = feet ?? [camera.position[0], camera.position[1] - EYE_M, camera.position[2]]
  const at = (side: number, ahead: number): [number, number, number] => [from[0] + dx * ahead - dz * side, from[1], from[2] + dz * ahead + dx * side]
  const rotation: [number, number, number] = [0, Math.atan2(-dx, -dz), 0]
  return index => {
    const full = taken()
    const isFree = (spot: Point) => full.every(p => Math.abs(p[1] - spot[1]) > DROP_APART_M || Math.hypot(p[0] - spot[0], p[2] - spot[2]) > DROP_APART_M - 0.1)
    const own = index - (count - 1) / 2
    for (let row = 0; row < 6; row += 1) {
      for (const step of [0, 1, -1, 2, -2, 3, -3]) {
        const next = at((own + step) * DROP_APART_M, DROP_AHEAD_M + row * DROP_APART_M)
        if (isFree(next)) return { position: next, rotation }
      }
    }
    return { position: at(own * DROP_APART_M, DROP_AHEAD_M), rotation }
  }
}

const MEDIA_TYPE: Record<UploadKind, string> = { picture: 'image', video: 'video', sound: 'audio' }
const kindOf = (file: { name: string; type: string }): UploadKind | null =>
  (['picture', 'video', 'sound'] as const).find(kind => fileMatchesUploadKind(file, kind)) ?? null

/** The whole drop: what fits the world is uploaded and placed; every file that does not land is named with its reason. */
export async function dropFilesOnPage(
  files: readonly File[],
  options: {
    worldId: string | null
    row: (count: number) => ((index: number) => DropSpot) | null
    tell: (line: string) => void
    /** Called once, just before the first file goes up: a drop with nothing for the world, or into one not open yet, changes nothing. */
    before?: () => void
    upload?: typeof uploadMediaFile
    probe?: typeof probeMediaAspect
  },
): Promise<number> {
  const upload = options.upload ?? uploadMediaFile
  const kinds = new Map<{ name: string }, UploadKind>()
  const lost: string[] = []
  for (const file of files) {
    const kind = kindOf(file)
    if (kind) kinds.set(file, kind)
    else lost.push(`${file.name}: only pictures, videos and sounds can be dropped into the world.`)
  }
  const media = files.filter(file => kinds.has(file))
  let begun = false
  const placed = media.length === 0 ? 0 : await placeDroppedMedia(media, async (file): Promise<UploadedMedia | null> => {
    if (!begun) { begun = true; options.before?.() }
    const kind = kinds.get(file)!
    const up = await upload(file as File, { kind, worldId: options.worldId })
    if (up.ok) return { url: up.url, name: up.name, mediaType: MEDIA_TYPE[kind] }
    lost.push(`${file.name}: ${up.line}`)
    return null
  }, {
    probe: options.probe,
    spot: options.row(media.length) ?? undefined,
    skipped: (left, why) => lost.push(...left.map(file => `${file.name}: ${why === 'left' ? 'you left the world before it landed, so it was not placed.' : 'the world was still opening. Drop it again in a moment.'}`)),
  })
  if (lost.length) options.tell(lost.join('\n'))
  return placed
}
