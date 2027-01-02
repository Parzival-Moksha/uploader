import type { PictureView } from './present-frame'
import { useAudioManager } from './audio-manager'

// Daily Pill's glide_sound.py, rendered at a sustained peak of 18 m/s,
// 24 kHz mono, 4.5 s, octave -1, deep band 0.8, no recorded drop.
// Supply the changing envelope here, including when a second press retargets.
export const SLIDE_RUSH = '/audio/powerpoint/daily-pill-glide.wav'

function heading(v: PictureView) {
  return Math.atan2(v.look[0] - v.eye[0], v.look[2] - v.eye[2])
}

export function lensSpeed(a: PictureView, b: PictureView, seconds: number) {
  if (!(seconds > 0)) return 0
  const turn = heading(a) - heading(b)
  const metres = Math.hypot(a.eye[0] - b.eye[0], a.eye[1] - b.eye[1], a.eye[2] - b.eye[2])
  const pan = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)))
  return (metres + 2.4 * pan + Math.abs(a.fov - b.fov) * 0.035) / seconds
}

export function rushMix(speed: number, progress: number, duration: number) {
  const edge = Math.max(0, Math.min(1, progress * 10, (1 - progress) * 10))
  const pace = Math.min(1, Math.max(0, speed) / 16)
  const drift = Math.min(8, 3 * Math.max(0, duration - 1.5))
  return {
    gain: edge * Math.pow(pace, 0.65) * Math.pow(10, -drift / 20),
    rate: 0.64 + 0.6 * pace,
    cutoff: 85 + 980 * Math.pow(pace, 1.4),
  }
}

export function createSlideSound() {
  let context: AudioContext | undefined
  let buffer: Promise<AudioBuffer> | undefined
  let current: { node: AudioBufferSourceNode; gain: GainNode; tone: BiquadFilterNode } | undefined
  let generation = 0
  let previous: PictureView | undefined
  let last = 0
  let duration = 0
  let speed = 0
  let active = true
  const preload = new AbortController()
  const file = fetch(SLIDE_RUSH, { signal: preload.signal })
    .then(res => res.ok ? res.arrayBuffer() : undefined).catch(() => undefined)

  function stop() {
    generation++
    previous = undefined
    if (!current || !context) return
    const { node, gain } = current
    current = undefined
    gain.gain.setTargetAtTime(0, context.currentTime, 0.006)
    node.stop(context.currentTime + 0.03)
  }

  async function start(seconds: number) {
    stop()
    const token = generation
    const { volume, muted } = useAudioManager.getState()
    if (!active || muted || volume <= 0 || typeof AudioContext === 'undefined') return
    const began = performance.now()
    duration = seconds
    last = 0
    speed = 0
    try {
      // Resume within the key or pointer gesture, before awaiting the sample.
      const ctx = context ??= new AudioContext()
      if (ctx.state === 'suspended') await ctx.resume()
      const bytes = await file
      if (!bytes || token !== generation) return
      const sample = await (buffer ??= ctx.decodeAudioData(bytes))
      const remaining = (seconds || 0.16) - (performance.now() - began) / 1000
      if (token !== generation || remaining <= 0) return
      const node = ctx.createBufferSource()
      const gain = ctx.createGain()
      const tone = ctx.createBiquadFilter()
      node.buffer = sample
      node.connect(tone).connect(gain).connect(ctx.destination)
      const now = ctx.currentTime
      gain.gain.value = 0
      if (!seconds) {
        node.playbackRate.value = 1.24
        tone.frequency.value = 1100
        gain.gain.linearRampToValueAtTime(volume * 0.8, now + 0.018)
        gain.gain.linearRampToValueAtTime(0, now + remaining)
      }
      current = { node, gain, tone }
      node.onended = () => {
        if (node === current?.node) current = undefined
        node.disconnect()
        tone.disconnect()
        gain.disconnect()
      }
      node.start()
      node.stop(now + remaining)
    } catch { /* Audio availability never blocks a press. */ }
  }

  function measure(view: PictureView, t: number) {
    const dt = (t - last) * duration
    if (previous && dt > 0) {
      const reading = Math.min(32, lensSpeed(previous, view, dt))
      speed += (reading - speed) * (1 - Math.exp(-dt * 32))
    }
    previous = view
    last = t
  }

  function update(t: number) {
    if (!current || !context || !duration) return
    const { muted, volume } = useAudioManager.getState()
    const { node, gain, tone } = current
    const now = context.currentTime
    // A very short blend keeps a stationary optical edit audible.
    const floor = Math.sin(Math.PI * Math.min(1, t)) ** 2 * Math.min(12, 4 / duration)
    const mix = rushMix(Math.max(speed, floor), t, duration)
    gain.gain.setTargetAtTime(muted ? 0 : volume * mix.gain, now, 0.012)
    node.playbackRate.setTargetAtTime(mix.rate, now, 0.02)
    tone.frequency.setTargetAtTime(mix.cutoff, now, 0.018)
  }

  return { start, update, stop, measure, dispose() {
    active = false
    stop()
    preload.abort()
    void context?.close().catch(() => {})
  } }
}
