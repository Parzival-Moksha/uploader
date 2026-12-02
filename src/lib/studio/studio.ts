// ░▒▓ THE STUDIO — pick a clip, flip three dials, Make Video (Anorak, 1 Dec; the owner's memo of that morning) ▓▒░
// Pure rules, used by the page and the page server (src/app/api/studio/*). The button speaks to an agent in the
// owner's name, so (Anorak's three edges):
// 1. the message is built on the server from the fixed template below; the clip is accepted only inside the studio
//    folder and only if it exists; each dial only from its fixed set; nothing else of the world's saved data reaches
//    the text (a world file made by someone else cannot put words into it);
// 2. the clip route is this machine only (guardAgentRoute and the page server's key), video only, the name made safe,
//    and it stops with a plain line under 5 GB free;
// 3. the agent is the villager the Studio is bound to in settings (studioAgent; Tyler unless set), never the world's.
// Local Oasis only: every route answers 404 on the hosted Oasis.

import path from 'node:path'

import { STUDIO_IDS, STUDIO_STATIONS, stationStatus, stationValue, type StationValue } from './studio-ids'

export { STUDIO_DEFAULT_AGENT, STUDIO_IDS, STUDIO_STATIONS, stationValue, studioAgentFor, type StationValue, type StudioStation } from './studio-ids'

export const STUDIO_VIDEO_EXTS = ['.mp4', '.mov', '.m4v', '.webm', '.mkv'] as const
/** The clip route stops when the disk would keep less than this free. */
export const STUDIO_MIN_FREE_BYTES = 5 * 1024 ** 3

/** Every station's value by its key, each only from its set (anything else, or none: auto). */
export function studioStations(raw: unknown): Record<string, StationValue> {
  const given = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  return Object.fromEntries(STUDIO_STATIONS.map(s => [s.key, stationValue(s, given[s.key])]))
}

/** A station's value in the message, as Tyler's job reads it: 'auto', 'off', 'on' or 'on:<detail>'. */
function stationLine(value: StationValue): string {
  return value
}

/**
 * The name a picked clip is kept under: the time, then the original name made safe (letters, digits, - and _ only,
 * at most 60), with its video extension. Null when it is not a video file.
 */
export function studioClipName(original: string, now: Date = new Date()): string | null {
  const base = path.basename(String(original || '').replace(/\\/g, '/'))
  const ext = path.extname(base).toLowerCase()
  if (!(STUDIO_VIDEO_EXTS as readonly string[]).includes(ext)) return null
  const stem = base.slice(0, base.length - ext.length).normalize('NFKD').replace(/[^\w-]+/g, '-').replace(/-+/g, '-').replace(/^[-_]+|[-_]+$/g, '').slice(0, 60) || 'clip'
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-')
  return `${stamp}-${stem}${ext}`
}

/** A kept file's name as the routes accept it (what studioClipName makes, or a result Tyler wrote): no path, no dots ahead. */
export function isStudioFileName(name: string): boolean {
  return /^[\w-]{1,120}\.(mp4|mov|m4v|webm|mkv)$/i.test(name)
}

/** A result's name: a video, or a picture Tyler made next to it (<job>-thumb.jpg, <job>-thumb-<style>.jpg; 2210dc50). */
export function isStudioResultName(name: string): boolean {
  return isStudioFileName(name) || /^[\w-]{1,120}\.(jpg|jpeg|png)$/i.test(name)
}

/**
 * The clip the message may name: inside the clips folder (after resolving . and ..), a kept file's name, and (the
 * caller checks) a file that exists. Null otherwise.
 */
export function clipInside(clipsDir: string, clipPath: unknown): string | null {
  if (typeof clipPath !== 'string' || !clipPath) return null
  const dir = path.resolve(clipsDir)
  const full = path.resolve(clipPath)
  if (path.dirname(full) !== dir) return null
  return isStudioFileName(path.basename(full)) ? full : null
}

/** A job's id, from the time of the press (Tyler names the finished video after it: <results>/<job>.mp4). */
export function studioJobId(now: Date = new Date()): string {
  return `studio-${now.toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-')}`
}

/** The clip's length as the page measured it: whole seconds, or null when unknown or not a sane length. */
export function clipSeconds(raw: unknown): number | null {
  const n = typeof raw === 'number' ? raw : NaN
  return Number.isFinite(n) && n > 0 && n <= 24 * 3600 ? Math.round(n) : null
}

/**
 * The one message Make Video sends, built on the server from this fixed template ("STUDIO JOB", then key: value
 * lines, as Tyler asked). Only the checked clip path, the value of each station his job does (Tyler's list), from its
 * set, in his order, a length that is a number, the studio folder (this machine's setting), the job id made here and a
 * world id of the fixed shape go in.
 */
export function makeVideoMessage(input: { job: string; clipPath: string; seconds: number | null; stations: Record<string, StationValue>; resultsDir: string; worldId: string | null }): string {
  const where = input.worldId && /^world-[a-z0-9-]{4,60}$/i.test(input.worldId) ? ` in world ${input.worldId}` : ''
  return [
    'STUDIO JOB',
    `job: ${input.job}`,
    `clip: ${input.clipPath}`,
    ...(input.seconds ? [`length: ${input.seconds} s`] : []),
    // Only the stations the job really does (Tyler's list): a soon one, or transcription (always on), changes nothing.
    ...STUDIO_STATIONS.filter(st => stationStatus(st.key) === 'works').map(st => `${st.key}: ${stationLine(stationValue(st, input.stations[st.key]))}`),
    `output: ${path.join(input.resultsDir, `${input.job}.mp4`)}`,
    // Where the screen really shows a video (Tyler measured, 1 Dec: at its exact place the video sits inside the screen's
    // panel, hidden, and a quarter the size), and PAUSED on its first frame (the owner: agent videos never autoplay).
    // All four of a job where the owner sees them in his own Studio (Anorak, 2 Dec 01:31, from Hustler's stranger gate):
    // the video on the screen, the short to its left, the thumbnail in its frame, the title and chapters on the panel
    // beside the screen; each paused where it is a video, each with its fixed id so a new job replaces the last one's.
    // The offsets are Tyler's measures (1 Dec: short +7.6 | screen 0 | upload text -8.2 | thumbnail -14.5 on z).
    `when done: read the position and rotation of the object "${STUDIO_IDS.screen}"${where} (get_world_state), and first remove_object any earlier placement whose url starts with /api/studio/file/results/ and any panel labelled "Upload text" that is not one of the four ids below (from before ids were fixed). Then place each with the screen's rotation and its fixed id, so it replaces the last job's: ` +
      `(1) the video: place_media with url /api/studio/file/results/${input.job}.mp4, kind video, audioState paused, id ${STUDIO_IDS.resultVideo}, name a short title of the video, at the screen's position plus (0.34, -2.33, 0); ` +
      `(2) the short, when the job made one (when it made none: remove_object ${STUDIO_IDS.resultShort}): place_media with url /api/studio/file/results/${input.job}-short.mp4, kind video, audioState paused, id ${STUDIO_IDS.resultShort}, name "Short: " and the title, at the screen's position plus (0.34, -2.33, 7.6); ` +
      `(3) the thumbnail, when the job made one (when it made none: remove_object ${STUDIO_IDS.thumbPick}): place_media with url /api/studio/file/results/${input.job}-thumb.jpg, kind image, id ${STUDIO_IDS.thumbPick}, name "Thumbnail: " and the title, at the screen's position plus (0.34, -2.33, -14.5); ` +
      `then modify_object scale 2.35 on each of those three (place_media does not size them); ` +
      `(4) the title and chapters, when the job wrote the upload text: create_spatial_web_object type output, id ${STUDIO_IDS.resultText}, label "Upload text", formId studio, scale 2.4, the screen's rotation, at the screen's position plus (0.24, -1.0, -8.2), its value the title, an empty line and the chapters`,
    'reply: tell the owner in one line when it starts, and when it is on the screen, paused: F at the screen plays it (or why it failed).',
  ].join('\n')
}
