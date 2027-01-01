// ░▒▓ NEWCOMER MISSION SFX — 1.2s Charge + Escalating Buzz -> Explosion -> Meltout Tail ▓▒░
// Uses verified shipped CC0 audio via AudioManager + lightweight Web Audio synthesis respecting Settings mute/volume.
// Every scheduled timeout and Web Audio finish node is tracked so Skip, replay, or unmount cancels pending audio cleanly.

import { preloadSoundUrl, useAudioManager } from '@/lib/audio-manager'

export const FS_INTRO_SOUND_URL = '/audio/kenney_interface-sounds/Audio/open_002.ogg'
export const FS_TICK_SOUND_URL = '/audio/kenney_interface-sounds/Audio/pluck_001.ogg'
export const FS_IMPACT_SOUND_URL = '/audio/spells-cc0/hit-critical-01.ogg'
export const FS_COMPLETE_SOUND_URL = '/audio/kenney_interface-sounds/Audio/confirmation_002.ogg'
export const FS_FINALE_SOUND_URL = '/audio/spells-cc0/level-up-chime.wav'

let sharedCtx: AudioContext | null = null
const pendingAudioTimers = new Set<ReturnType<typeof setTimeout>>()
const activeFinishStops = new Set<() => void>()

function audioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  if (!sharedCtx) {
    try { sharedCtx = new Ctor() } catch { return null }
  }
  if (sharedCtx.state === 'suspended') {
    void sharedCtx.resume().catch(() => {})
  }
  return sharedCtx
}

function sfxGainLevel(): number {
  const s = useAudioManager.getState()
  if (s.muted) return 0
  return Math.max(0, Math.min(1, s.volume))
}

function scheduleAudio(fn: () => void, delayMs: number): void {
  const id = globalThis.setTimeout(() => {
    pendingAudioTimers.delete(id)
    fn()
  }, delayMs)
  pendingAudioTimers.add(id)
}

/** Cancel all pending finish timeouts and silence any in-flight finish synthesis (Skip, replay, unmount). */
export function cancelFirstStepsAudio(): void {
  for (const id of pendingAudioTimers) globalThis.clearTimeout(id)
  pendingAudioTimers.clear()
  for (const stop of activeFinishStops) {
    try { stop() } catch { /* silent */ }
  }
  activeFinishStops.clear()
}

/** Preload all shipped CC0 newcomer sounds once on mount. */
export function preloadFirstStepsAudio(): void {
  try {
    preloadSoundUrl(FS_INTRO_SOUND_URL)
    preloadSoundUrl(FS_TICK_SOUND_URL)
    preloadSoundUrl(FS_IMPACT_SOUND_URL)
    preloadSoundUrl(FS_COMPLETE_SOUND_URL)
    preloadSoundUrl(FS_FINALE_SOUND_URL)
  } catch { /* silent */ }
}

/** Gentle intro cue on arrival. */
export function playMissionIntroCue(): void {
  if (sfxGainLevel() <= 0) return
  try { useAudioManager.getState().playUrl(FS_INTRO_SOUND_URL, 0.24) } catch { /* silent */ }
}

/** MOVE partial progress tick (stepIndex = 1..3 on desktop WASD, or 2 at 50% on mobile): pluck + rising C5/E5/G5 sparkle. */
export function playMoveProgressTick(stepIndex: number): void {
  const level = sfxGainLevel()
  if (level <= 0) return
  try { useAudioManager.getState().playUrl(FS_TICK_SOUND_URL, 0.28) } catch { /* silent */ }
  const ctx = audioContext()
  if (!ctx) return
  const freqs = [523.25, 659.25, 783.99] // C5, E5, G5
  const freq = freqs[Math.max(0, Math.min(freqs.length - 1, stepIndex - 1))]
  try {
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(freq, now)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(0.09 * level, now + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.085)
  } catch { /* silent */ }
}

/**
 * Epic 1.2s finish sound arc synced to NewcomerMissionList:
 * - 0..570ms: rising energy charge + accelerating buzz tremolo (14Hz -> 48Hz)
 * - 575ms: detonation impact (CC0 hit-critical + confirmation + sub-bass boom + filtered shatter crackle + heroic chord)
 * - 740..1120ms: soft shimmering meltout tail
 */
export function playMissionCompleteSfx(allDone = false): void {
  const level = sfxGainLevel()
  if (level <= 0) return
  const ctx = audioContext()

  // Schedule the shipped CC0 explosion hit + confirm chime right at the 575ms detonation beat
  scheduleAudio(() => {
    if (sfxGainLevel() <= 0) return
    try { useAudioManager.getState().playUrl(FS_IMPACT_SOUND_URL, 0.42) } catch { /* silent */ }
    try { useAudioManager.getState().playUrl(FS_COMPLETE_SOUND_URL, 0.52) } catch { /* silent */ }
  }, 575)

  if (ctx) {
    try {
      const now = ctx.currentTime
      const bus = ctx.createGain()
      bus.gain.setValueAtTime(1, now)
      bus.connect(ctx.destination)

      const sources: AudioScheduledSourceNode[] = []
      const stopRun = () => {
        try {
          bus.gain.cancelScheduledValues(ctx.currentTime)
          bus.gain.setValueAtTime(0.0001, ctx.currentTime)
          bus.disconnect()
        } catch { /* silent */ }
        for (const s of sources) {
          try { s.stop() } catch { /* already stopped */ }
        }
      }
      activeFinishStops.add(stopRun)
      scheduleAudio(() => { activeFinishStops.delete(stopRun) }, 1250)

      // 1. Charge + Escalating Buzz (0 -> 0.57s)
      const buzzOsc = ctx.createOscillator()
      const buzzFilter = ctx.createBiquadFilter()
      const buzzGain = ctx.createGain()
      const tremLfo = ctx.createOscillator()
      const tremDepth = ctx.createGain()

      buzzOsc.type = 'sawtooth'
      buzzOsc.frequency.setValueAtTime(115, now)
      buzzOsc.frequency.exponentialRampToValueAtTime(430, now + 0.56)

      buzzFilter.type = 'lowpass'
      buzzFilter.frequency.setValueAtTime(480, now)
      buzzFilter.frequency.exponentialRampToValueAtTime(2400, now + 0.56)

      buzzGain.gain.setValueAtTime(0.0001, now)
      buzzGain.gain.exponentialRampToValueAtTime(0.11 * level, now + 0.14)
      buzzGain.gain.exponentialRampToValueAtTime(0.18 * level, now + 0.55)
      buzzGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.58)

      tremLfo.type = 'sine'
      tremLfo.frequency.setValueAtTime(14, now)
      tremLfo.frequency.exponentialRampToValueAtTime(48, now + 0.56)
      tremDepth.gain.setValueAtTime(0.07 * level, now)
      tremLfo.connect(tremDepth)
      tremDepth.connect(buzzGain.gain)

      buzzOsc.connect(buzzFilter)
      buzzFilter.connect(buzzGain)
      buzzGain.connect(bus)
      buzzOsc.start(now)
      tremLfo.start(now)
      buzzOsc.stop(now + 0.59)
      tremLfo.stop(now + 0.59)
      sources.push(buzzOsc, tremLfo)

      // 2. Detonation Sub-Bass Boom + Shatter Crackle (0.575s)
      const boomAt = now + 0.575
      const boom = ctx.createOscillator()
      const boomGain = ctx.createGain()
      boom.type = 'sine'
      boom.frequency.setValueAtTime(135, boomAt)
      boom.frequency.exponentialRampToValueAtTime(36, boomAt + 0.22)
      boomGain.gain.setValueAtTime(0.0001, boomAt)
      boomGain.gain.exponentialRampToValueAtTime(0.32 * level, boomAt + 0.01)
      boomGain.gain.exponentialRampToValueAtTime(0.0001, boomAt + 0.25)
      boom.connect(boomGain)
      boomGain.connect(bus)
      boom.start(boomAt)
      boom.stop(boomAt + 0.26)
      sources.push(boom)

      // Filtered shatter/meltout noise burst (0.575s -> 1.05s)
      const noiseLen = 0.46
      const frames = Math.max(1, Math.floor(ctx.sampleRate * noiseLen))
      const buf = ctx.createBuffer(1, frames, ctx.sampleRate)
      const data = buf.getChannelData(0)
      for (let i = 0; i < frames; i++) {
        const decay = Math.pow(1 - i / frames, 1.8)
        data[i] = (Math.random() * 2 - 1) * decay
      }
      const noiseSrc = ctx.createBufferSource()
      noiseSrc.buffer = buf
      const band = ctx.createBiquadFilter()
      band.type = 'bandpass'
      band.frequency.setValueAtTime(2800, boomAt)
      band.frequency.exponentialRampToValueAtTime(620, boomAt + noiseLen)
      band.Q.value = 1.2
      const noiseGain = ctx.createGain()
      noiseGain.gain.setValueAtTime(0.18 * level, boomAt)
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, boomAt + noiseLen)
      noiseSrc.connect(band)
      band.connect(noiseGain)
      noiseGain.connect(bus)
      noiseSrc.start(boomAt)
      sources.push(noiseSrc)

      // 3. Victorious Theme Chord + Meltout Shimmer Tail (0.58s -> 1.12s)
      const notes: Array<{ freq: number; type: OscillatorType; delay: number; dur: number; amp: number }> = [
        { freq: 587.33, type: 'triangle', delay: 0.58, dur: 0.22, amp: 0.13 },
        { freq: 880.0, type: 'sine', delay: 0.63, dur: 0.26, amp: 0.12 },
        { freq: 1174.66, type: 'sine', delay: 0.69, dur: 0.34, amp: 0.11 },
        { freq: 1479.98, type: 'sine', delay: 0.77, dur: 0.35, amp: 0.07 },
      ]
      for (const n of notes) {
        const osc = ctx.createOscillator()
        const g = ctx.createGain()
        const start = now + n.delay
        osc.type = n.type
        osc.frequency.setValueAtTime(n.freq, start)
        g.gain.setValueAtTime(0.0001, start)
        g.gain.exponentialRampToValueAtTime(n.amp * level, start + 0.014)
        g.gain.exponentialRampToValueAtTime(0.0001, start + n.dur)
        osc.connect(g)
        g.connect(bus)
        osc.start(start)
        osc.stop(start + n.dur + 0.02)
        sources.push(osc)
      }
    } catch { /* silent */ }
  }

  if (allDone) {
    scheduleAudio(() => {
      if (sfxGainLevel() <= 0) return
      try { useAudioManager.getState().playUrl(FS_FINALE_SOUND_URL, 0.62) } catch { /* silent */ }
    }, 920)
  }
}
