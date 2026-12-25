// ░▒▓ POWERJUMP SOUND ▓▒░
// Original Web Audio synthesis for Powerjump take-off, fizzle, and landing (no
// audio files to ship or license). Local jumps play straight to the listener;
// remote players' jumps spatialize through the scene's AudioListener panner.
import { getAudioListener } from '@/components/CameraController'
import { useAudioManager } from '../audio-manager'

let fallbackCtx: AudioContext | null = null
const noiseBuffers = new WeakMap<AudioContext, AudioBuffer>()

function resolveAudioTarget(position?: [number, number, number] | null): { ctx: AudioContext; out: AudioNode; panner: PannerNode | null } | null {
  if (typeof window === 'undefined') return null
  const { muted, volume } = useAudioManager.getState()
  if (muted || volume <= 0) return null

  const listener = position ? getAudioListener() : null
  if (listener && listener.context.state !== 'closed') {
    const ctx = listener.context
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
    const panner = ctx.createPanner()
    panner.panningModel = 'equalpower'
    panner.distanceModel = 'inverse'
    panner.refDistance = 4
    panner.maxDistance = 80
    panner.rolloffFactor = 1.2
    panner.positionX.value = position![0]
    panner.positionY.value = position![1]
    panner.positionZ.value = position![2]
    panner.connect(listener.getInput())
    return { ctx, out: panner, panner }
  }

  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  fallbackCtx ??= new Ctor()
  if (fallbackCtx.state === 'closed') fallbackCtx = new Ctor()
  if (fallbackCtx.state === 'suspended') void fallbackCtx.resume().catch(() => {})
  return { ctx: fallbackCtx, out: fallbackCtx.destination, panner: null }
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const cached = noiseBuffers.get(ctx)
  const length = Math.floor(ctx.sampleRate * 0.45)
  if (cached && cached.length === length) return cached
  const buf = ctx.createBuffer(1, length, ctx.sampleRate)
  const data = buf.getChannelData(0)
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1
  noiseBuffers.set(ctx, buf)
  return buf
}

function cleanupLater(nodes: Array<AudioNode | null>, delayMs: number): void {
  window.setTimeout(() => {
    for (const node of nodes) {
      try { node?.disconnect() } catch { /* already disconnected */ }
    }
  }, delayMs)
}

/** Take-off power blast (or muted fizzle when out of mana). Pass `position` for remote players. */
export function playSkyLeapSound(fizzle = false, position?: [number, number, number] | null): void {
  try {
    const target = resolveAudioTarget(position)
    if (!target) return
    const { ctx, out, panner } = target
    const masterVol = Math.min(1, useAudioManager.getState().volume) * (position ? 0.85 : 1)
    const now = ctx.currentTime
    const bus = ctx.createGain()
    bus.gain.setValueAtTime(masterVol, now)
    bus.connect(out)

    const noise = ctx.createBufferSource()
    noise.buffer = getNoiseBuffer(ctx)
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.Q.value = fizzle ? 1.5 : 1.9
    const noiseGain = ctx.createGain()

    if (fizzle) {
      // Short dull sputter when out of mana.
      filter.frequency.setValueAtTime(760, now)
      filter.frequency.exponentialRampToValueAtTime(220, now + 0.16)
      noiseGain.gain.setValueAtTime(0.0001, now)
      noiseGain.gain.exponentialRampToValueAtTime(0.11, now + 0.025)
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.17)
      noise.connect(filter).connect(noiseGain).connect(bus)
      noise.start(now)
      noise.stop(now + 0.19)

      const buzz = ctx.createOscillator()
      buzz.type = 'triangle'
      buzz.frequency.setValueAtTime(160, now)
      buzz.frequency.exponentialRampToValueAtTime(88, now + 0.14)
      const buzzGain = ctx.createGain()
      buzzGain.gain.setValueAtTime(0.0001, now)
      buzzGain.gain.exponentialRampToValueAtTime(0.07, now + 0.015)
      buzzGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15)
      buzz.connect(buzzGain).connect(bus)
      buzz.start(now)
      buzz.stop(now + 0.17)
      cleanupLater([noise, filter, noiseGain, buzz, buzzGain, bus, panner], 300)
      return
    }

    // 1. Sub-bass launch punch (gives immediate weight under the feet).
    const kick = ctx.createOscillator()
    kick.type = 'sine'
    kick.frequency.setValueAtTime(145, now)
    kick.frequency.exponentialRampToValueAtTime(42, now + 0.14)
    const kickGain = ctx.createGain()
    kickGain.gain.setValueAtTime(0.0001, now)
    kickGain.gain.exponentialRampToValueAtTime(0.32, now + 0.012)
    kickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.19)
    kick.connect(kickGain).connect(bus)
    kick.start(now)
    kick.stop(now + 0.21)

    // 2. Rising pressure whoosh (bandpass noise sweeping sharply upward).
    filter.frequency.setValueAtTime(340, now)
    filter.frequency.exponentialRampToValueAtTime(3400, now + 0.30)
    noiseGain.gain.setValueAtTime(0.0001, now)
    noiseGain.gain.exponentialRampToValueAtTime(0.24, now + 0.03)
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35)
    noise.connect(filter).connect(noiseGain).connect(bus)
    noise.start(now)
    noise.stop(now + 0.38)

    // 3. Harmonic power lift (two shimmering partials rising a fifth).
    const shimmerA = ctx.createOscillator()
    shimmerA.type = 'triangle'
    shimmerA.frequency.setValueAtTime(420, now)
    shimmerA.frequency.exponentialRampToValueAtTime(660, now + 0.28)

    const shimmerB = ctx.createOscillator()
    shimmerB.type = 'sine'
    shimmerB.frequency.setValueAtTime(630, now)
    shimmerB.frequency.exponentialRampToValueAtTime(990, now + 0.32)

    const shimmerGain = ctx.createGain()
    shimmerGain.gain.setValueAtTime(0.0001, now)
    shimmerGain.gain.exponentialRampToValueAtTime(0.11, now + 0.035)
    shimmerGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.36)
    shimmerA.connect(shimmerGain)
    shimmerB.connect(shimmerGain)
    shimmerGain.connect(bus)
    shimmerA.start(now)
    shimmerB.start(now)
    shimmerA.stop(now + 0.38)
    shimmerB.stop(now + 0.38)

    cleanupLater([kick, kickGain, noise, filter, noiseGain, shimmerA, shimmerB, shimmerGain, bus, panner], 520)
  } catch { /* a sound must never stop a jump */ }
}

/** Kinetic Powerjump touchdown thump + crystalline settle. Pass `position` for remote players. */
export function playSkyLeapLandSound(impactSpeed = 6, position?: [number, number, number] | null): void {
  try {
    const target = resolveAudioTarget(position)
    if (!target) return
    const { ctx, out, panner } = target
    const scale = Math.max(0.55, Math.min(1.25, impactSpeed / 10))
    const masterVol = Math.min(1, useAudioManager.getState().volume) * (position ? 0.8 : 1) * scale
    const now = ctx.currentTime
    const bus = ctx.createGain()
    bus.gain.setValueAtTime(masterVol, now)
    bus.connect(out)

    // 1. Ground impact thump.
    const thump = ctx.createOscillator()
    thump.type = 'sine'
    thump.frequency.setValueAtTime(98, now)
    thump.frequency.exponentialRampToValueAtTime(34, now + 0.14)
    const thumpGain = ctx.createGain()
    thumpGain.gain.setValueAtTime(0.0001, now)
    thumpGain.gain.exponentialRampToValueAtTime(0.28, now + 0.01)
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18)
    thump.connect(thumpGain).connect(bus)
    thump.start(now)
    thump.stop(now + 0.20)

    // 2. Crisp ground burst crackle.
    const noise = ctx.createBufferSource()
    noise.buffer = getNoiseBuffer(ctx)
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(1600, now)
    lp.frequency.exponentialRampToValueAtTime(240, now + 0.15)
    const noiseGain = ctx.createGain()
    noiseGain.gain.setValueAtTime(0.0001, now)
    noiseGain.gain.exponentialRampToValueAtTime(0.18, now + 0.014)
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18)
    noise.connect(lp).connect(noiseGain).connect(bus)
    noise.start(now)
    noise.stop(now + 0.20)

    // 3. Gentle settling energy shimmer.
    const ping = ctx.createOscillator()
    ping.type = 'sine'
    ping.frequency.setValueAtTime(720, now)
    ping.frequency.exponentialRampToValueAtTime(480, now + 0.19)
    const pingGain = ctx.createGain()
    pingGain.gain.setValueAtTime(0.0001, now)
    pingGain.gain.exponentialRampToValueAtTime(0.06, now + 0.018)
    pingGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.21)
    ping.connect(pingGain).connect(bus)
    ping.start(now)
    ping.stop(now + 0.23)

    cleanupLater([thump, thumpGain, noise, lp, noiseGain, ping, pingGain, bus, panner], 360)
  } catch { /* a sound must never stop a landing */ }
}
