// What the VR agent settings view changes (Hipster, 14 Dec): the same three choices as the desktop Agent Settings, with big step buttons for
// a headset instead of a dropdown, a slider and a gallery. Pure, tested.

import { SPEECH_SPEED, clampSpeechSpeed } from '@/lib/village/village-voices'

/** The next (dir 1) or previous (dir -1) key in a list, wrapping; the first (or last) when the current one is not in it. */
export function stepKey<T>(items: readonly T[], keyOf: (item: T) => string, current: string | null | undefined, dir: 1 | -1): T | null {
  if (!items.length) return null
  const at = items.findIndex(item => keyOf(item) === current)
  if (at < 0) return dir > 0 ? items[0] : items[items.length - 1]
  return items[(at + dir + items.length) % items.length]
}

/** Speech speed one step (0.1x) faster or slower, kept to one decimal and inside the desktop's 0.5x to 3x. */
export function stepSpeed(speed: number, dir: 1 | -1): number {
  const next = Math.round((clampSpeechSpeed(speed) + dir * SPEECH_SPEED.step) * 10) / 10
  return clampSpeechSpeed(next)
}

export function speedLabel(speed: number): string {
  return `${(Math.round(clampSpeechSpeed(speed) * 10) / 10).toFixed(1)}×`
}
