// ░▒▓ HEAR A STATION BEFORE YOU PICK: Music and Sound effects ▓▒░
// The owner, in his Studio take of 5 Dec (11:13, at Music): "I'm clicking on these but I cannot hear them ... it should
// have a freaking play button". Anorak: every preview at Sound effects and Music plays on one key or click and stops on
// the same. What plays is what the job lays down (packages/tyler-studio/studio_job.py): a music bed is its own file;
// a Sound effects level is the opening whoosh at that level's gain and, above low, the cut ticks. Pure here; the player is
// station-preview-player.ts.

import MUSIC_LIBRARY from '../../../public/studio-pack/music/library/library.json'
import type { PanelState } from './station-panel'

/** The stations a preview plays at. */
export const PREVIEW_STATIONS: readonly string[] = ['music', 'sfx']
export function hasPreview(stationKey: string): boolean {
  return PREVIEW_STATIONS.includes(stationKey)
}

/** A music bed plays this long at most (the beds run about a minute). */
export const MUSIC_PREVIEW_MS = 20_000
/** The job's Sound effects gains (studio_job.py SFX_GAIN, the owner's show settings of 2 Dec). */
export const SFX_GAIN: Readonly<Record<string, number>> = { low: 0.55, medium: 1, max: 1.6 }
/** The job lays the opening whoosh at 0.35 x the gain and each cut tick at 0.22 x, under his voice; alone in a preview
 *  they are scaled so the loudest (max's whoosh) plays at full volume, keeping the levels and the two sounds in step. */
const SFX_SCALE = 1 / (0.35 * 1.6)
export const SFX_OPEN_URL = '/studio-pack/sfx/open.mp3'
export const SFX_CUT_URL = '/studio-pack/sfx/cut.mp3'

export type PreviewPlan =
  | { kind: 'music'; label: string; url: string; gain: number; maxMs: number }
  | { kind: 'sfx'; label: string; steps: ReadonlyArray<{ url: string; atMs: number; gain: number }>; maxMs: number }

type Track = { name?: unknown; file?: unknown }
const TRACKS: Track[] = (MUSIC_LIBRARY as { tracks?: Track[] }).tracks || []

/** Music's auto, as the job picks it (Tyler, studio-ids): drive-2 under a machine-gun cut, else explore. */
export function autoBed(styleValue: unknown): string {
  return styleValue === 'on:machine-gun' ? 'drive-2' : 'explore'
}

/** What a station's preview plays for this setting, or null (off, or no preview at this station). */
export function previewPlan(stationKey: string, s: PanelState, styleValue?: unknown): PreviewPlan | null {
  if (s.mode === 'off') return null
  if (stationKey === 'music') {
    const name = s.mode === 'on' && s.choice ? s.choice : autoBed(styleValue)
    const track = TRACKS.find(t => t.name === name)
    if (!track || typeof track.file !== 'string') return null
    return { kind: 'music', label: name, url: `/studio-pack/music/${track.file}`, gain: 0.7, maxMs: MUSIC_PREVIEW_MS }
  }
  if (stationKey === 'sfx') {
    const level = s.mode === 'on' && s.choice && s.choice in SFX_GAIN ? s.choice : 'medium'
    const g = SFX_GAIN[level]
    const steps = [{ url: SFX_OPEN_URL, atMs: 0, gain: 0.35 * g * SFX_SCALE }]
    // The job ticks the cuts only above low (studio_job.py: float(sfx) > SFX_GAIN["low"]).
    if (g > SFX_GAIN.low) steps.push({ url: SFX_CUT_URL, atMs: 1300, gain: 0.22 * g * SFX_SCALE }, { url: SFX_CUT_URL, atMs: 2300, gain: 0.22 * g * SFX_SCALE })
    return { kind: 'sfx', label: level, steps, maxMs: 4000 }
  }
  return null
}
