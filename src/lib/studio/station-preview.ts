import MUSIC_LIBRARY from '../../../public/studio-pack/music/library/library.json'
import type { PanelState } from './station-panel'
import { pauseLimit } from './pause-demo'
import { SFX_TILES } from './sfx-tiles'

/** These stations preview their setting. Sound effects preview individual tiles independently of amount. */
export function hasPreview(stationKey: string): boolean {
  return stationKey === 'music' || stationKey === 'pacing'
}

export type PreviewPlan =
  | { kind: 'music' | 'sfx' | 'voice'; label: string; url: string; gain: number }
  | { kind: 'pacing'; label: string; limit: number | null }

export const VOICE_SAMPLES = [
  { id: 'supertonic', label: 'Warm sample', file: 'supertonic-3.mp3' },
  { id: 'kitten', label: 'Bright sample', file: 'kitten-mini.mp3' },
] as const

export function voiceSample(id: string): PreviewPlan | null {
  const sample = VOICE_SAMPLES.find(voice => voice.id === id)
  return sample ? { kind: 'voice', label: sample.label, url: `/studio-pack/voice-samples/${sample.file}`, gain: 0.8 } : null
}

export function effectPreview(id: string): PreviewPlan | null {
  const tile = SFX_TILES.find(t => t.id === id)
  return tile ? { kind: 'sfx', label: tile.id, url: tile.url, gain: 0.65 } : null
}

export function autoBed(styleValue: unknown): string {
  if (styleValue === 'on:machine-gun' || styleValue === 'on:schizo') return 'drive-2'
  if (styleValue === 'on:vanilla' || styleValue === 'on:fast' || styleValue === 'on') return 'drive'
  // With Style also automatic, the job decides from the actual clip. Preview the screen bed.
  return 'explore'
}

export function previewPlan(stationKey: string, s: PanelState, styleValue?: unknown): PreviewPlan | null {
  if (stationKey === 'pacing') {
    const limit = pauseLimit(s)
    return { kind: 'pacing', limit, label: limit === null ? 'original' : String(limit) }
  }
  if (stationKey !== 'music' || s.mode === 'off') return null
  const choice = s.mode === 'on' && s.choice ? s.choice : autoBed(styleValue)
  // Same historical names as the Studio job's BEDS table.
  const name = choice === 'calm' ? 'explore' : choice === 'funk' ? 'drive' : choice
  const track = MUSIC_LIBRARY.tracks.find(t => t.name === name)
  if (!track) return null
  return { kind: 'music', label: name, url: `/studio-pack/music/${track.file}`, gain: 0.7 }
}
