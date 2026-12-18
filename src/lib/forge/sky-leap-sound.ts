// A short airy puff for the Sky Leap, made on the spot (no file to ship or license): filtered noise that sweeps up
// and fades in about a quarter of a second. Quiet on purpose ("subtle"); the owner's master volume and mute apply.
import { useAudioManager } from '../audio-manager'

let ctx: AudioContext | null = null
let noise: AudioBuffer | null = null

export function playSkyLeapSound(fizzle = false): void {
  if (typeof window === 'undefined') return
  try {
    const { muted, volume } = useAudioManager.getState()
    if (muted || volume <= 0) return
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return
    ctx ??= new Ctor()
    if (ctx.state === 'suspended') void ctx.resume()
    const length = Math.floor(ctx.sampleRate * 0.3)
    if (!noise || noise.length !== length) {
      noise = ctx.createBuffer(1, length, ctx.sampleRate)
      const data = noise.getChannelData(0)
      for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1
    }
    const now = ctx.currentTime
    const src = ctx.createBufferSource()
    src.buffer = noise
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.Q.value = 1.4
    // A leap sweeps up and opens; a fizzle is a short dull puff that sinks.
    filter.frequency.setValueAtTime(fizzle ? 900 : 500, now)
    filter.frequency.exponentialRampToValueAtTime(fizzle ? 300 : 2600, now + (fizzle ? 0.16 : 0.24))
    const gain = ctx.createGain()
    const peak = Math.min(1, volume) * (fizzle ? 0.1 : 0.16)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(peak, now + 0.03)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + (fizzle ? 0.16 : 0.26))
    src.connect(filter).connect(gain).connect(ctx.destination)
    src.start(now)
    src.stop(now + 0.3)
  } catch { /* a sound must never stop a jump */ }
}
