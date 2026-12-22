// ░▒▓ SOUND MOMENTS — the shipped sounds for things that are not a spell cast ▓▒░
// Each moment is a key in public/audio/spells-cc0/manifest.json's picks (see spell-sounds.ts for the list).
// A moment without a pick stays silent (or keeps the sound it had before), so a pick can be added later
// without touching code.

import { useAudioManager } from '@/lib/audio-manager'
import { spellSoundFor } from '@/lib/spell-sounds'

/** Plays the pick for `keys` (first that has one) at `volume` x its level. False when nothing is picked. */
export function playSoundMoment(keys: string | string[], volume = 1, chosenId?: string | null): boolean {
  try {
    const sound = spellSoundFor(keys, chosenId)
    if (!sound) return false
    useAudioManager.getState().playUrl(sound.url, volume * sound.volume)
    return true
  } catch {
    // Never in the way of what the player did (a tap opens its panel whatever a sound does).
    return true
  }
}

// ── the brush: a start, a loop that sounds while the brush moves, an end ──
let brushLoop: HTMLAudioElement | null = null
let brushFull = 0
let brushMovedAt = 0
let brushFade: ReturnType<typeof setInterval> | null = null
/** No movement for this long and the loop fades away (then pauses: iPhone Safari ignores a volume). */
const BRUSH_STILL_MS = 250

export function brushStrokeStarted(): void {
  playSoundMoment('brush-start')
  stopBrushLoop()
  const sound = spellSoundFor('brush-loop')
  const audio = useAudioManager.getState()
  if (!sound || audio.muted || audio.volume <= 0 || typeof Audio === 'undefined') return
  const loop = new Audio(sound.url)
  loop.loop = true
  brushFull = Math.max(0, Math.min(1, audio.volume * sound.volume))
  // Silence is MUTED and PAUSED, never only volume: iPhone Safari ignores a volume. Started inside the press (a phone
  // lets a sound play only then), muted, so nothing is heard until the brush moves.
  loop.muted = true
  loop.volume = 0
  brushLoop = loop
  brushMovedAt = 0
  // A refused start (no press yet counted as a gesture) is not the end of it: the next movement tries again.
  void loop.play().catch(() => {})
  brushFade = setInterval(() => {
    if (brushLoop !== loop) return
    const idle = Date.now() - brushMovedAt
    const moving = idle < BRUSH_STILL_MS
    const next = loop.volume + ((moving ? brushFull : 0) - loop.volume) * 0.35
    loop.volume = next < 0.01 ? 0 : Math.min(1, next)
    // Where volume cannot be set, the pause does it: after the fade time, muted and paused.
    if (idle > BRUSH_STILL_MS + 250) { loop.muted = true; if (!loop.paused) loop.pause() }
  }, 40)
}

/** The stroke gained a point: the brush is moving. */
export function brushStrokeMoved(): void {
  if (!brushLoop) return
  brushMovedAt = Date.now()
  brushLoop.muted = false
  if (brushLoop.paused) void brushLoop.play().catch(() => {})
}

export function brushStrokeEnded(): void {
  stopBrushLoop()
  playSoundMoment('brush-end')
}

function stopBrushLoop(): void {
  if (brushFade) { clearInterval(brushFade); brushFade = null }
  if (!brushLoop) return
  brushLoop.pause()
  brushLoop.removeAttribute('src')
  brushLoop = null
}

// ── the dash: a deep wind that holds while dashing, eases in at the start and out at the end ──
let dashLoop: HTMLAudioElement | null = null
let dashFade: ReturnType<typeof setInterval> | null = null
let dashOffAt = 0
/** Who is dashing now (the avatar and the noclip camera both report): a stop from one never cancels the other's start. */
const dashers = new Set<string>()
/** After the release the loop fades this long, then is muted and paused whatever a volume does (iPhone Safari ignores it). */
const DASH_FADE_MS = 450
/** The dash wind's level under the master volume: it was 0.8, too loud while holding Shift; Tyler (19 Dec) asked 8 dB
 *  less, so 0.8 x 10^(-8/20), about 0.32. Every pick (Settings or the shipped wind) plays at this level. */
export const DASH_LEVEL = 0.8 * 10 ** (-8 / 20)

function dashTick(): void {
  const loop = dashLoop
  if (!loop) { if (dashFade) clearInterval(dashFade); dashFade = null; return }
  const dashing = dashers.size > 0
  let sound = null as ReturnType<typeof spellSoundFor>
  try { sound = spellSoundFor('dash-loop') } catch { /* silent */ }
  const audio = useAudioManager.getState()
  const full = sound && !audio.muted ? Math.max(0, Math.min(1, audio.volume * sound.volume * DASH_LEVEL)) : 0
  const stopped = !dashing && Date.now() - dashOffAt > DASH_FADE_MS
  // Live settings: a global mute or zero volume silences a running dash at once.
  if (stopped || full <= 0) {
    loop.volume = 0; loop.muted = true; if (!loop.paused) loop.pause()
    if (stopped) { if (dashFade) clearInterval(dashFade); dashFade = null }
    return
  }
  if (dashing && loop.paused) { loop.muted = false; void loop.play()?.catch(() => { /* a phone that refuses stays silent */ }) }
  const goal = dashing ? full : 0
  const next = loop.volume + (goal - loop.volume) * 0.18
  loop.volume = Math.abs(next - goal) < 0.01 ? goal : Math.max(0, Math.min(1, next))
}

/** on = a dash started, off = it ended; `who` names the driver. */
export function dashLoopSet(on: boolean, who = 'avatar'): void {
  try {
    if (typeof Audio === 'undefined') return
    if (on) {
      dashers.add(who)
      const sound = spellSoundFor('dash-loop')
      const audio = useAudioManager.getState()
      if (!sound) return
      // Started even when sound is off now: a mute lifted during this dash is picked up by the tick.
      const silent = audio.muted || audio.volume <= 0
      if (!dashLoop) {
        dashLoop = new Audio(sound.url)
        dashLoop.loop = true
        dashLoop.volume = 0
      }
      dashLoop.muted = true
      if (!silent) { dashLoop.muted = false; void dashLoop.play()?.catch(() => { /* a phone that refuses stays silent */ }) }
    } else {
      dashers.delete(who)
      if (dashers.size === 0) dashOffAt = Date.now()
    }
    if (!dashFade && dashLoop) dashFade = setInterval(dashTick, 30)
  } catch { /* never in the way of the run */ }
}

/** The level-up cue: the player's own Settings > Sound > Level Up choice (the warm chime by default; the voices stay options). */
export function playLevelUpSound(): void {
  try { useAudioManager.getState().play('levelUp') } catch { /* never in the way of the banner */ }
}
