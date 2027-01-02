// ░▒▓ WHERE A MAKE VIDEO JOB'S RESULTS GO — Architect, 4 Dec (the owner: results half-transparent on the big screen, its
// frame behind them, "a distraction"). Each part at its own station, the big screen where "your video plays":
//   the video on the screen's face, 4.0 m tall, centred on its centre, 0.15 m in front of it, in a gilt frame;
//   one clip in four styles (style on:all): the four films two by two on that same face, 1.4 m tall each, in the order
//     of the Style board (vanilla, fast / machine gun, schizo), each with its name above and its buttons under it;
//   the shorts on the Shorts station's wall: 1.15 m tall (9:16), bottom edge at 1.97, z -0.64, x -0.9, -0.15, 0.6
//     (three at most), the wall's own picture hidden while one is there;
//   the thumbnail in the Thumbnail station's big frame: (0.15, bottom 1.175, -0.645), 1.35 m tall, gilt, the first
//     style sample hidden while it is there;
//   the upload text: the existing panel studio-result-text where it hangs, only its words new (never a second one).
// Station-local: a station's own frame, Architect's bundle (the crafted scene 'Studio · <station>'), front +z toward
// the arrival. Pictures and videos stand on their bottom edge and their height is their scale (WorldObjects). Pure: the
// make route reads the world and gives Tyler the poses as numbers (lib/studio/studio.ts makeVideoMessage). ▓▒░

export type Vec3 = [number, number, number]

export interface ResultPose {
  position: Vec3
  rotationY: number
  scale: number
}

export interface ResultPlaces {
  video: ResultPose | null
  /** Four films of one clip, two by two on the screen (style on:all); none without a screen. */
  films: ResultPose[]
  shorts: ResultPose[]
  thumbnail: ResultPose | null
  /** The existing upload text panel's own pose (only its value changes), or null when the world has none. */
  uploadText: ResultPose | null
}

/** Shorts on the wall at once (Architect: three at most). */
export const RESULT_SHORTS_MAX = 3
export const RESULT_VIDEO_HEIGHT_M = 4.0
/** A film's title and buttons take half its height again. The Prompt station's wall (3.46 m high, 3.4 m before the screen) hides what hangs
 *  under 4.2 m from someone in the middle of the room: the lower row's buttons start there, and the upper title ends where one video's does. */
export const RESULT_FILM_HEIGHT_M = 1.4
const FILM_SPOTS: ReadonlyArray<readonly [number, number]> = [[-1.75, 1.85], [1.75, 1.85], [-1.75, -0.3], [1.75, -0.3]]   // centres, from the screen's centre
export const RESULT_SHORT_HEIGHT_M = 1.15
export const RESULT_THUMB_HEIGHT_M = 1.35
const SHORT_XS = [-0.9, -0.15, 0.6]

/** The pictures a result covers: hidden while a result of that kind is in the world. */
export const STUDIO_HIDDEN_BY_RESULTS: ReadonlyArray<{ hide: string; while: RegExp }> = [
  { hide: 'studio-preview-thumbnail-1', while: /^studio-result-thumb$/ },
]

/** The ids to hide now, from the placements' ids. */
export function studioPicturesHidden(placementIds: readonly string[]): Set<string> {
  const out = new Set<string>()
  for (const rule of STUDIO_HIDDEN_BY_RESULTS) if (placementIds.some(id => rule.while.test(id))) out.add(rule.hide)
  return out
}

type Entry = { id?: string; name?: string; position?: unknown; rotation?: unknown; scale?: unknown }
export interface WorldLike {
  spatialWebObjects?: Entry[]
  craftedScenes?: Entry[]
  catalogPlacements?: Array<{ id?: string; videoUrl?: string }>
  transforms?: Record<string, { position?: unknown; rotation?: unknown; scale?: unknown } | undefined>
}

const vec3 = (v: unknown): Vec3 | null => Array.isArray(v) && v.length === 3 && v.every(n => typeof n === 'number' && Number.isFinite(n)) ? [v[0], v[1], v[2]] : null
const scalar = (v: unknown): number => typeof v === 'number' && Number.isFinite(v) ? v : Array.isArray(v) && typeof v[0] === 'number' ? v[0] : 1
const round = (n: number) => Math.round(n * 1000) / 1000

/** An entry's pose with the world's transform over it (a moved object keeps its move). */
function poseOf(entry: Entry | undefined, transforms: WorldLike['transforms']): { position: Vec3; rotationY: number; scale: number } | null {
  if (!entry?.id) return null
  const t = transforms?.[entry.id]
  const position = vec3(t?.position) || vec3(entry.position)
  if (!position) return null
  const rotation = vec3(t?.rotation) || vec3(entry.rotation) || [0, 0, 0]
  return { position, rotationY: rotation[1], scale: scalar(t?.scale ?? entry.scale) }
}

/** A point in a frame's own space (front +z), in the world: three.js turns about y. */
export function frameToWorld(frame: { position: Vec3; rotationY: number }, local: Vec3): Vec3 {
  const c = Math.cos(frame.rotationY), s = Math.sin(frame.rotationY)
  return [
    round(frame.position[0] + local[0] * c + local[2] * s),
    round(frame.position[1] + local[1]),
    round(frame.position[2] - local[0] * s + local[2] * c),
  ]
}

/** Architect's bundle for a station: the crafted scene named 'Studio · <label>'. */
function bundle(world: WorldLike, label: string): Entry | undefined {
  return (world.craftedScenes || []).find(scene => typeof scene.name === 'string' && scene.name.replace(/\s+/g, ' ').trim() === `Studio · ${label}`)
}

export function resultPlaces(world: WorldLike): ResultPlaces {
  const transforms = world.transforms
  const objects = world.spatialWebObjects || []
  const screen = poseOf(objects.find(o => o.id === 'studio-screen'), transforms)
  const shortsFrame = poseOf(bundle(world, 'Shorts'), transforms)
  const thumbFrame = poseOf(bundle(world, 'Thumbnail'), transforms)
  const text = poseOf(objects.find(o => o.id === 'studio-result-text'), transforms)
  const uploadStation = poseOf(objects.find(o => o.id === 'studio-uploadtext'), transforms)
  return {
    // Centred on the screen's centre: its bottom edge half its height below, 0.15 m toward the room.
    video: screen ? { position: frameToWorld(screen, [0, -RESULT_VIDEO_HEIGHT_M / 2, 0.15]), rotationY: round(screen.rotationY), scale: RESULT_VIDEO_HEIGHT_M } : null,
    films: screen ? FILM_SPOTS.map(([x, y]) => ({ position: frameToWorld(screen, [x, y - RESULT_FILM_HEIGHT_M / 2, 0.15]), rotationY: round(screen.rotationY), scale: RESULT_FILM_HEIGHT_M })) : [],
    shorts: shortsFrame ? SHORT_XS.slice(0, RESULT_SHORTS_MAX).map(x => ({ position: frameToWorld(shortsFrame, [x, 1.97, -0.64]), rotationY: round(shortsFrame.rotationY), scale: RESULT_SHORT_HEIGHT_M })) : [],
    thumbnail: thumbFrame ? { position: frameToWorld(thumbFrame, [0.15, 1.175, -0.645]), rotationY: round(thumbFrame.rotationY), scale: RESULT_THUMB_HEIGHT_M } : null,
    uploadText: text ? { position: text.position.map(round) as Vec3, rotationY: round(text.rotationY), scale: round(text.scale) } : uploadStation ? {
      position: frameToWorld(uploadStation, [2.4, 0.3, 0]), rotationY: round(uploadStation.rotationY), scale: 1,
    } : null,
  }
}
