import type { PanelState } from './station-panel'
import { msOf } from './station-panel'
import { stationById } from './studio-ids'

const timing = stationById('studio-pacing')!.ms!

// Keep the job's named values. The one-second choice uses its existing on:<ms> form.
export const PAUSE_CHOICES = ['off', 'tight', 'natural', 'relaxed', '1000'] as const
export function pauseLimit(state: PanelState): number | null {
  return state.mode === 'off' ? null : msOf(state, timing)
}

export function pauseRows(state: PanelState) {
  const limit = pauseLimit(state)
  const rows = PAUSE_CHOICES.map(key => ({
    key: String(key), ms: key === 'off' ? null : timing.steps[key] ?? Number(key),
  }))
  // The old free stepper also wrote e.g. on:250. Show that exact value until the user changes it.
  if (limit !== null && !rows.some(row => row.ms === limit)) {
    rows.push({ key: String(limit), ms: limit })
    rows.sort((a, b) => (a.ms ?? 0) - (b.ms ?? 0))
  }
  return rows
}

// Each envelope is 20 peak buckets from the indicated slice of the shipped Kenney count.
// Before trimming there is a short hesitation and a long pause. Drawing and playback share the timing.
const WORDS = [
  { start: 61, length: 847, gap: 450, peaks: [17,22,24,25,27,28,28,28,30,28,22,23,23,22,21,14,9,9,7,2] },
  { start: 76, length: 705, gap: 1350, peaks: [2,26,30,29,24,22,21,20,22,24,23,22,21,21,17,20,20,18,12,6] },
  { start: 81, length: 914, gap: 0, peaks: [4,8,26,30,30,27,19,21,24,24,26,27,22,21,17,16,19,13,7,4] },
]
export const DEMO_MS = WORDS.reduce((n, w) => n + w.length + w.gap, 0)
export function pauseDemo(limit: number | null) {
  let at = 0
  return WORDS.map((word, i) => {
    const keep = Math.min(word.gap, limit ?? word.gap)
    const slice = { ...word, at, keep, url: `/audio/kenney_voiceover-pack-fighter/${i + 1}.ogg` }
    at += word.length + keep
    return slice
  })
}
