import { TITLE_PAIR_COUNTS, UPLOAD_PART_VALUES } from './output-options'
// The Studio's names that the page needs too (no Node modules here: lib/studio/studio.ts imports node:path, which a
// page bundle cannot load). See lib/studio/studio.ts for the rules.
//
// Studio v2 (the owner, 1 Dec 11:35: "it's gotta be more than three... the 10 most important"): eleven stations, a
// side pair and a crowning one. Each is auto / off / on, auto by default; 'on' may carry a detail. In the world each
// station is a spatial-web select (Wizard draws its building) whose value is 'auto', 'off', 'on' or 'on:<detail>';
// F or a click cycles it. The sets are what Tyler's job takes (Tyler, 1 Dec); which stations it really does is his
// list, packages/tyler-studio/stations.json (stationStatus below).

import TYLER_STATIONS from '../../../packages/tyler-studio/stations.json'
import MUSIC_LIBRARY from '../../../public/studio-pack/music/library/library.json'

export interface StudioStation {
  /** The key in Tyler's message (his words). */
  key: string
  /** The object's id in the world (Wizard's). */
  id: string
  label: string
  /** The choices 'on' can carry, in order; none: plain 'on'. */
  details: readonly string[]
  /** The Academy skill it stands for (Academy, 1 Dec): not had on this machine, the station is see-through and F opens
   * that skill's sheet ('learn') instead of turning it. Null: always usable. */
  skill: string | null
  /** No auto: off is its default, and where it falls back (Upload, Anorak 22:02: nothing is uploaded unless he says). */
  noAuto?: boolean
  /** Old details the job still takes (aliases): kept as values, not offered. */
  legacy?: readonly string[]
  /** Values beyond its details (Shorts: a count or a range, show worlds step 2): taken when they match. */
  pattern?: RegExp
  /** A level in milliseconds (Pacing): each named step's ms, and the stepper's range (on:<ms>). */
  ms?: { steps: Readonly<Record<string, number>>; min: number; max: number; step: number }
}

/** The music beds in Tyler's library, in its order (plain names only). */
function musicBeds(): string[] {
  const tracks = (MUSIC_LIBRARY as { tracks?: Array<{ name?: unknown }> }).tracks || []
  return tracks.map(t => t.name).filter((n): n is string => typeof n === 'string' && /^[a-z0-9-]{1,32}$/.test(n))
}

export const STUDIO_STATIONS: readonly StudioStation[] = [
  // One set of names with the five previews behind it (the owner, 1 Dec: "it doesn't rhyme").
  { key: 'captions', id: 'studio-captions', label: 'Captions', details: ['plain', 'calm-box', 'karaoke', 'punch', 'full-schizo'], skill: 'captions' },
  { key: 'style', id: 'studio-style', label: 'Style', details: ['vanilla', 'fast', 'machine-gun', 'schizo'], skill: 'cleancut' },
  // Tyler's two (4 Dec, the owner's walk via Anorak 10:13; his studio_job.py reads them, his stations.json lists them as
  // working): the ums and uhs cut, enforced since 268ea3e9 (off | auto = thorough: a bigger hearing and a second hearing
  // of the cut | on = fast: the small model | on:fast | on:thorough), and how long a pause may last between two cuts: off
  // (the old style-based pauses) | auto (= natural) | on:tight 100 ms | on:natural 200 | on:relaxed 500 | on:<ms> 50 to 2000.
  { key: 'fillers', id: 'studio-fillers', label: 'Filler words', details: ['fast', 'thorough'], skill: null },
  { key: 'pacing', id: 'studio-pacing', label: 'Cutting Pauses', details: ['tight', 'natural', 'relaxed'], skill: null,
    pattern: /^on:([5-9]\d|[1-9]\d{2}|1\d{3}|2000)$/, ms: { steps: { tight: 100, natural: 200, relaxed: 500 }, min: 50, max: 2000, step: 50 } },
  { key: 'hook', id: 'studio-hook', label: 'Hook', details: [], skill: 'hook' },
  // A level (show worlds, step 2; Tyler's show files: off | auto | on:low | on:medium | on:max); plain 'on' still reads.
  { key: 'sfx', id: 'studio-sfx', label: 'Sound effects', details: ['low', 'medium', 'max'], skill: 'soundfx' },
  { key: 'vfx', id: 'studio-vfx', label: 'Video effects', details: [], skill: 'vfx' },
  // The owner's picks, straight from Tyler's library (public/studio-pack/music/library/library.json, in its order), so a
  // bed he adds there is a detail here (5b73ca94, 21c5884c): auto = explore for a screen recording or a gentle cut,
  // drive for medium, drive-2 for machine-gun. The old calm / funk still mean something to the job: kept as values
  // (a world still set to them), no longer offered.
  { key: 'music', id: 'studio-music', label: 'Music', details: musicBeds(), legacy: ['calm', 'funk'], skill: 'musicbed' },
  // The five samples on the wall (Tyler, 2210dc50): 'on' alone is his default look.
  { key: 'thumbnail', id: 'studio-thumbnail', label: 'Title and thumbnails', details: [...TITLE_PAIR_COUNTS, 'default', 'one-word', 'cinematic', 'editorial', 'screenshot'], skill: 'thumbnails' },
  { key: 'illustration', id: 'studio-illustration', label: 'Illustration', details: [], skill: 'imagegen' },
  { key: 'voice', id: 'studio-voice', label: 'AI voice', details: [], skill: 'aivoice' },
  { key: 'upload-text', id: 'studio-uploadtext', label: 'Upload text', details: UPLOAD_PART_VALUES, skill: 'uploadtext' },
  // A count with no ceiling or a range (the owner, 2 Dec 14:06: "what if I want more than 10 shorts?").
  { key: 'shorts', id: 'studio-shorts', label: 'Shorts', details: [], skill: 'shorts', pattern: /^on:(count:[1-9]\d{0,2}|range:[1-9]\d{0,2}-[1-9]\d{0,2})$/ },
  { key: 'transcription', id: 'studio-transcription', label: 'Transcription', details: [], skill: 'transcription' },
  { key: 'prompt', id: 'studio-prompt', label: 'Prompt inside the video', details: [], skill: 'prompt' },
  // The owner's film idea (Tyler, 1 Dec): a small label top right naming each effect while it is in use.
  { key: 'fx-corner', id: 'studio-fxcorner', label: 'Effect labels', details: [], skill: null },
  // YouTube, only when switched on for one job (Tyler: auto means OFF; 'on' is unlisted); back to auto after each
  // Make Video send, so it never carries over. Its skill needs Claude in Chrome (Academy's youtube, db8b9841).
  { key: 'upload', id: 'studio-upload', label: 'Upload', details: ['unlisted', 'public'], skill: 'youtube', noAuto: true },
]

/** The station Make Video puts back to OFF after each send (Tyler, Anorak 22:02: an upload never carries over to a next job). */
export const STUDIO_ONE_JOB_STATIONS: readonly string[] = ['studio-upload']
export const STUDIO_ONE_JOB_REST = 'off'

/** The Upload wall (Anorak 6 Dec, the 0.7.8 gate: Upload was found on 'on:unlisted' with nobody's hand on it): only the
 *  person's own hand on the page turns Upload on. An agent's world tool that would leave Upload on anything but off gets
 *  this one line back; turning it off stays open to anyone. null = not the wall's business. It stops a mistake, not a
 *  determined agent: one with a shell can still save the world through the page's own route with Upload on (Merge
 *  Goat on d1148dad); the gate asserts Upload off at the start and the end of Make Video. */
export const UPLOAD_WALL_LINE = 'Upload is yours to switch on: press it at the Upload station'
export function agentUploadRefusal(objectId: unknown, value: unknown): string | null {
  if (String(objectId ?? '').trim().toLowerCase() !== 'studio-upload') return null
  return String(value ?? '').trim().toLowerCase() === 'off' ? null : UPLOAD_WALL_LINE
}

/** After a sent job: the one-job stations not at OFF (their ids), to put back to OFF. */
export function oneJobStationsToReset(objects: ReadonlyArray<{ id: string; value?: unknown }>): string[] {
  return objects.filter(o => STUDIO_ONE_JOB_STATIONS.includes(o.id) && o.value !== undefined && o.value !== STUDIO_ONE_JOB_REST).map(o => o.id)
}

export type StationValue = 'auto' | 'off' | 'on' | `on:${string}`

// ── what Tyler's job really does with each station (Anorak, 1 Dec 15:03: a station must never look as if it works when
// it does not). One list, Tyler's pack's packages/tyler-studio/stations.json, read by his job and by this page: 'works'
// changes the edit; 'always' runs on every clip and has nothing to set; anything else is 'soon' (its plate says SOON,
// F says what it will do, and it stays out of the Make Video message). Tyler moves a station to works when it is real. ──

export type StationStatus = 'works' | 'soon' | 'always'
const TYLER = TYLER_STATIONS as { works: string[]; always: Record<string, string>; soon: Record<string, string>; explain?: Record<string, string> }

export function stationStatus(key: string): StationStatus {
  if (Object.prototype.hasOwnProperty.call(TYLER.always, key)) return 'always'
  if (TYLER.works.includes(key)) return 'works'
  return 'soon'
}

/** The station's one-line explainer, engraved on its plate's brass plaque (Tyler's list, 54ef0f5b); '' when none. */
export function stationExplain(key: string): string {
  if (key === 'music' || key === 'sfx' || key === 'pacing') return ''
  return TYLER.explain?.[key] || ''
}

/** The small line under an option's word on the drum: a music bed's mood (Tyler's library), else ''. */
export function optionMood(stationKey: string, value: string): string {
  if (stationKey !== 'music' || !value.startsWith('on:')) return ''
  const tracks = (MUSIC_LIBRARY as { tracks?: Array<{ name?: string; mood?: string }> }).tracks || []
  return tracks.find(t => t.name === value.slice(3))?.mood || ''
}

/** The one line F says at a soon or always station (what it will do, or why there is nothing to set). */
export function stationStatusLine(key: string): string {
  return TYLER.always[key] || TYLER.soon[key] || 'Soon: not in the video editor yet.'
}

/** A station's options as the world's select carries them: Auto first (the default), Off, then On or one per detail.
 *  Upload starts at Off. */
export function stationOptions(station: StudioStation): Array<{ value: string; label: string }> {
  const title = (d: string) => d.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
  return [
    ...(station.noAuto ? [] : [{ value: 'auto', label: 'Auto' }]),
    { value: 'off', label: 'Off' },
    ...(station.details.length ? station.details.map(d => ({ value: `on:${d}`, label: `On · ${title(d)}` })) : [{ value: 'on', label: 'On' }]),
  ]
}

/** A station's value, only from its set ('on' alone is allowed where details exist: Tyler picks); else its default:
 *  auto, or off for a station without auto (Upload: never on by a value it does not know). */
export function stationValue(station: StudioStation, raw: unknown): StationValue {
  const fallback: StationValue = station.noAuto ? 'off' : 'auto'
  if (raw === 'auto') return fallback
  if (raw === 'off' || raw === 'on') return raw
  if (typeof raw === 'string' && raw.startsWith('on:') && (station.details.includes(raw.slice(3)) || station.legacy?.includes(raw.slice(3)))) return raw as StationValue
  if (typeof raw === 'string' && station.pattern?.test(raw)) return raw as StationValue
  return fallback
}

export function stationById(id: string): StudioStation | null {
  return STUDIO_STATIONS.find(s => s.id === id) ?? null
}

/** The ids of the Studio's other objects (Wizard places them; the button reads them). */
export const STUDIO_IDS = {
  shrine: 'studio-shrine',
  make: 'studio-make',
  screen: 'studio-screen',
  /** Where Tyler hangs the thumbnail he picked (each job's replaces the last; Tyler, 1 Dec: right of the Upload text). */
  thumbPick: 'studio-result-thumb',
  /** A job's other three, each replacing the last job's (Anorak, 2 Dec 01:31): the video, the short, the upload text panel. */
  resultVideo: 'studio-result-video',
  resultShort: 'studio-result-short',
  resultText: 'studio-result-text',
} as const

/** At most this many shorts stand in the world from one job (Tyler, 2 Dec: "if he picks 5 shorts he should see 5", and
 *  the Oasis must stay fast); any more stay files, named in Tyler's reply. */
export const STUDIO_SHORTS_IN_WORLD = 6
/** The shorts after the first stand in a row beyond it, this far apart on the screen's z (a short at scale 2.35 is ~1.3 m wide). */
export const STUDIO_SHORT_ROW_STEP_M = 2

/** Short n's fixed id: the first is studio-result-short, then studio-result-short-2 ... -6. */
export function resultShortId(n: number): string {
  return n <= 1 ? STUDIO_IDS.resultShort : `${STUDIO_IDS.resultShort}-${n}`
}

/** One clip in all four styles (style on:all): film n's fixed id, the first in the one video's place, then studio-result-video-2 ... -4. */
export const STUDIO_STYLE_FILMS = 4
export function resultVideoId(n: number): string {
  return n <= 1 ? STUDIO_IDS.resultVideo : `${STUDIO_IDS.resultVideo}-${n}`
}

export const STUDIO_DEFAULT_AGENT = 'Tyler'

/** The shrine sends a clip in pieces of this many bytes, one request each, appended to one .part (Hustler 8 Dec: a body
 *  through the page server's middleware arrives as one buffer, which cannot pass 2 GB; his 30-minute take is 4.8 GB). */
export const STUDIO_PIECE_BYTES = 128 * 1024 ** 2
/** The most one piece may be (the route refuses more): well under the 2 GB a buffer can hold. */
export const STUDIO_PIECE_MAX = 1024 ** 3

/** Make Video with no clip picked yet (the shrine's value empty). */
export const STUDIO_NO_CLIP_LINE = 'Point at a recording first: type or paste its path at the shrine.'
/** Make Video pressed while the picked clip is still on its way to the shrine: a long take (1.3 GB, 9 minutes) copies
 *  for a minute or more, and the press used to say 'Pick a clip first' (Hustler's 0.7.8 gate, 6 Dec). */
export function studioCopyingLine(name: string, percent: number | null): string {
  return `${name} is still copying to the shrine${typeof percent === 'number' ? ` (${percent}%)` : ''}: press Make Video again when it shows there.`
}

/** The villager the Studio is bound to, by name, among the village's agents: one match, or why not. */
export function studioAgentFor(bound: string, agents: Array<{ id: string; name: string }>): { id: string; name: string } | { error: string } {
  const want = bound.trim().toLowerCase()
  const matches = agents.filter(a => a.name.trim().toLowerCase() === want)
  if (matches.length === 1) return matches[0]
  if (matches.length === 0) return { error: `No villager named ${bound} is here. Summon ${bound} (or bind the Studio to another villager in settings: studioAgent), then press Make Video again.` }
  return { error: `${matches.length} villagers are named ${bound}: rename one, or bind the Studio to one by its exact name (studioAgent).` }
}

// ── preview screens (the owner, 1 Dec: the Captions station shows the same three seconds in five styles, "playing
// only when you are near or captions are on") ──

/** A video placed with this id prefix is a station's preview: studio-preview-<station id without studio->[-<n>]. */
export const STUDIO_PREVIEW_PREFIX = 'studio-preview-'
/** How near he must be (on the ground) for a preview to play when its station is not on. */
export const STUDIO_PREVIEW_NEAR_M = 3

/** The station a preview screen belongs to (null: not a preview, or one of no station, which plays when near). */
export function previewStation(id: string): StudioStation | null {
  if (!id.startsWith(STUDIO_PREVIEW_PREFIX)) return null
  const rest = id.slice(STUDIO_PREVIEW_PREFIX.length)
  return STUDIO_STATIONS.find(station => {
    const suffix = station.id.slice('studio-'.length)
    return rest === suffix || rest.startsWith(`${suffix}-`)
  }) ?? null
}

/**
 * Whether a preview plays (the owner, 1 Dec 15:13: "only within 3 m"): only while he is within 3 m of it, and never
 * while its station is off. Muted; it stops when he walks away.
 */
export function previewPlays(near: boolean, stationValue: unknown): boolean {
  return near && stationValue !== 'off'
}

// ── the cue when a station turns (the owner, 1 Dec: "could we get the entire object to wobble or pulse... maybe an
// entire spell effect kind of thing... not just this flat thing") ──

export type StationMode = 'auto' | 'off' | 'on'

/** The mode a station's value is in. */
export function stationMode(value: unknown): StationMode {
  if (value === 'off') return 'off'
  if (value === 'on' || (typeof value === 'string' && value.startsWith('on:'))) return 'on'
  return 'auto'
}

/** Under half a second, never blocking: a sound from the shipped Kenney interface set and a short spell at the station. */
export const STATION_CUE_SECONDS = 0.45
/** ONE sound for every turn (the owner, 1 Dec 15:13: "way deeper, way cooler, more impactful... three different effects
 *  is also weird"): Tyler's deep mechanical clunk, studio-pack/sfx/turn.mp3 (58fbcaae). The spells stay per state. */
export const STATION_TURN_SOUND = '/studio-pack/sfx/turn.mp3'
/** The sound of pressing Make Video (the owner, 1 Jan 2027, 14:48, about the old beep: "it needs to be like something epic,
 *  something that what a game would use"). Gina's pick from the shipped sounds: two deep taiko drums under a brass stab,
 *  loudest 20 ms after the press. Her second choice: war_drum_hit.mp3 at 0.85. Another pick of his changes this line. */
export const MAKE_VIDEO_SOUND = { url: '/studio-pack/sfx/library/ident_deep_taiko.mp3', volume: 0.6 }
// The spells are kept placement effects (Phoenix Ascension, Rune Flash and Sigil Pulse were deleted on 4 Dec).
export const STATION_CUES: Record<StationMode, { sound: string; vfx: 'hexstorm' | 'singularitydrop' | 'groundslam' }> = {
  on: { sound: STATION_TURN_SOUND, vfx: 'hexstorm' },
  off: { sound: STATION_TURN_SOUND, vfx: 'singularitydrop' },
  auto: { sound: STATION_TURN_SOUND, vfx: 'groundslam' },
}

/** Each station's accent (Architect's sign system, 1 Dec: one per station, so the room is not monochrome). */
export const STATION_ACCENTS: Record<string, string> = {
  pacing: '#74d5ed',
  captions: '#fde68a', style: '#fb7185', hook: '#f97316', sfx: '#f59e0b', vfx: '#60a5fa', music: '#34d399',
  thumbnail: '#f472b6', illustration: '#a78bfa', voice: '#2dd4bf', 'upload-text': '#58d5b6', shorts: '#f43f5e',
  transcription: '#93c5fd', prompt: '#fcd34d', 'fx-corner': '#5eead4',
}
