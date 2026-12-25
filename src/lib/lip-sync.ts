// Lip sync engine: sample-rate-aware FFT amplitude-to-viseme mapping via Web Audio AnalyserNode.
// Pure client-side analysis with adaptive speech-level tracking, soft-knee dynamic compression,
// asymmetric attack/release smoothing, and silence-gate hysteresis.

export interface LipSyncState {
  aa: number  // jaw drop / fundamental (85-320 Hz)
  ih: number  // sibilants / fricatives (2600-6500 Hz)
  ou: number  // "oo" second formant low centroid (1000-2600 Hz)
  ee: number  // "eh" second formant high centroid (1000-2600 Hz)
  oh: number  // first formant (320-1000 Hz)
}

/** True speech frequency bands in Hz, mapped dynamically via the active AudioContext sampleRate. */
export const SPEECH_BAND_HZ = {
  fundamental: [85, 320] as const,
  formant1: [320, 1000] as const,
  formant2: [1000, 2600] as const,
  sibilant: [2600, 6500] as const,
} as const

/** Richer ARKit mouth morphs layered on top of the 5 VRM vowels when present on an avatar. */
export const ARKIT_MOUTH_LAYER_NAMES = [
  'jawOpen',
  'mouthFunnel',
  'mouthPucker',
  'mouthClose',
  'mouthSmileLeft',
  'mouthSmileRight',
  'mouthStretchLeft',
  'mouthStretchRight',
  'cheekSquintLeft',
  'cheekSquintRight',
  'mouthUpperUpLeft',
  'mouthUpperUpRight',
  'mouthLowerDownLeft',
  'mouthLowerDownRight',
] as const

export type ArkitMouthLayerName = (typeof ARKIT_MOUTH_LAYER_NAMES)[number]
export type ArkitMouthShapes = Record<ArkitMouthLayerName, number>

export interface ExtraMouthWeights {
  aa?: number
  ih?: number
  ou?: number
  ee?: number
  oh?: number
  pp?: number
  ff?: number
  th?: number
  dd?: number
  kk?: number
  ch?: number
  ss?: number
  nn?: number
  rr?: number
}

export function emptyArkitMouthShapes(): ArkitMouthShapes {
  return {
    jawOpen: 0,
    mouthFunnel: 0,
    mouthPucker: 0,
    mouthClose: 0,
    mouthSmileLeft: 0,
    mouthSmileRight: 0,
    mouthStretchLeft: 0,
    mouthStretchRight: 0,
    cheekSquintLeft: 0,
    cheekSquintRight: 0,
    mouthUpperUpLeft: 0,
    mouthUpperUpRight: 0,
    mouthLowerDownLeft: 0,
    mouthLowerDownRight: 0,
  }
}

/**
 * Derive expressive ARKit mouth morph weights from the 5 VRM vowels (`aa/ih/ou/ee/oh`)
 * and optional consonant/sibilant weights (`pp/ff/ss/ch` from wLipSync or alignment).
 * Always returns all zeros when silent so closed mouths never stay stuck open.
 */
export function computeArkitMouthShapes(
  lip: LipSyncState | null | undefined,
  extra?: ExtraMouthWeights | null,
): ArkitMouthShapes {
  const out = emptyArkitMouthShapes()
  const aa = clamp01(lip?.aa ?? extra?.aa ?? 0)
  const ih = clamp01(lip?.ih ?? extra?.ih ?? 0)
  const ou = clamp01(lip?.ou ?? extra?.ou ?? 0)
  const ee = clamp01(lip?.ee ?? extra?.ee ?? 0)
  const oh = clamp01(lip?.oh ?? extra?.oh ?? 0)
  const pp = clamp01(extra?.pp ?? 0)
  const ff = clamp01(extra?.ff ?? 0)
  const ss = clamp01(extra?.ss ?? 0)
  const ch = clamp01(extra?.ch ?? 0)

  const energy = Math.max(aa, ih, ou, ee, oh, pp, ff, ss, ch)
  if (energy <= 0.01) return out

  const jaw = clamp01(Math.min(0.88, aa * 0.72 + oh * 0.52 + ee * 0.34 + ih * 0.24 + ou * 0.22))
  const funnel = clamp01(oh * 0.62 + ou * 0.36 + ch * 0.3)
  const pucker = clamp01(ou * 0.72 + oh * 0.18)
  const close = clamp01(pp * 0.75 + ff * 0.25)
  const smile = clamp01(ee * 0.38 + ih * 0.26)
  const stretch = clamp01(ih * 0.48 + ee * 0.34 + ss * 0.32)
  const cheek = clamp01(ee * 0.24 + ih * 0.18 + aa * 0.14)
  const upperUp = clamp01(ff * 0.4 + ss * 0.24 + ih * 0.2)
  const lowerDown = clamp01(aa * 0.35 + oh * 0.22)

  out.jawOpen = jaw
  out.mouthFunnel = funnel
  out.mouthPucker = pucker
  out.mouthClose = close
  out.mouthSmileLeft = smile
  out.mouthSmileRight = smile
  out.mouthStretchLeft = stretch
  out.mouthStretchRight = stretch
  out.cheekSquintLeft = cheek
  out.cheekSquintRight = cheek
  out.mouthUpperUpLeft = upperUp
  out.mouthUpperUpRight = upperUp
  out.mouthLowerDownLeft = lowerDown
  out.mouthLowerDownRight = lowerDown
  return out
}

export interface LipSyncTuning {
  fftSize: number
  analyserSmoothing: number
  silenceGate: number
  smoothFactor: number
  mouthOpenCap: number
  aaGain: number
  ohGain: number
  eeGain: number
  ouGain: number
  ihGain: number
  eeOuSplit: number
  eeLowBias: number
  ouHighBias: number
}

export interface LipSyncController {
  update(): LipSyncState
  /** Optional rich OVR/consonant weights from detectors like wLipSync (used to layer ARKit mouth morphs). */
  getMouthWeights?(): ExtraMouthWeights | null
  attachAudio(el: HTMLMediaElement): void
  attachStream(stream: MediaStream): void
  configure(tuning: Partial<LipSyncTuning>): void
  getTuning(): LipSyncTuning
  detach(): void
  isActive: boolean
}

let _lipSyncCtx: AudioContext | null = null

function getLipSyncCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null
  if (_lipSyncCtx && _lipSyncCtx.state !== 'closed') return _lipSyncCtx
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AC) return null
    _lipSyncCtx = new AC()
    return _lipSyncCtx
  } catch {
    return null
  }
}

/** The shared lip-sync context exists and runs (a phone keeps it suspended until a tap; routed through a suspended
 *  context, a sound element is silent, so a loudspeaker waits for this before it lets lip sync take its output). */
export function lipSyncContextRunning(): boolean {
  return !!_lipSyncCtx && _lipSyncCtx.state === 'running'
}

export async function resumeLipSyncContext(): Promise<AudioContext | null> {
  const ctx = getLipSyncCtx()
  if (!ctx) return null
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume()
    } catch {
      return ctx
    }
  }
  return ctx
}

const _connectedElements = new WeakSet<HTMLMediaElement>()

const ZERO_STATE: LipSyncState = { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 }
const FFT_SIZES = [128, 256, 512, 1024, 2048] as const
const DEFAULT_SAMPLE_RATE = 48000
const NOMINAL_SPEECH_LEVEL = 0.55
const AGC_FLOOR = 0.22
const AGC_CEILING = 0.95
const AGC_MIN_GAIN = 0.9
const AGC_MAX_GAIN = 1.45
const AGC_RISE_ALPHA = 0.14
const AGC_DECAY_ALPHA = 0.012
const AGC_IDLE_RELAX = 0.004
const SILENCE_CLOSE_RATIO = 0.6
const SILENCE_SNAP_EPS = 0.004

export const DEFAULT_LIP_SYNC_TUNING: LipSyncTuning = {
  fftSize: 1024,
  analyserSmoothing: 0.32,
  silenceGate: 0.07,
  smoothFactor: 0.36,
  mouthOpenCap: 0.84,
  aaGain: 0.92,
  ohGain: 0.88,
  eeGain: 1.0,
  ouGain: 1.0,
  ihGain: 1.15,
  eeOuSplit: 0.5,
  eeLowBias: 0.25,
  ouHighBias: 0.25,
}

function nearestFftSize(value: number): LipSyncTuning['fftSize'] {
  if (!Number.isFinite(value)) return DEFAULT_LIP_SYNC_TUNING.fftSize
  let winner: LipSyncTuning['fftSize'] = FFT_SIZES[0]
  let distance = Math.abs(value - winner)
  for (const candidate of FFT_SIZES) {
    const nextDistance = Math.abs(value - candidate)
    if (nextDistance < distance) {
      winner = candidate
      distance = nextDistance
    }
  }
  return winner
}

function clampRange(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return value < min ? min : value > max ? max : value
}

/** Map a speech frequency band `[minHz, maxHz]` into `[fromBin, toBin)` for the active sample rate and FFT size. */
export function hzToBinRange(
  minHz: number,
  maxHz: number,
  sampleRate: number,
  fftSize: number,
  binCount: number,
): [number, number] {
  if (binCount <= 1) return [0, Math.max(0, binCount)]
  const sr = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : DEFAULT_SAMPLE_RATE
  const size = Number.isFinite(fftSize) && fftSize > 0 ? fftSize : binCount * 2
  const binWidth = sr / size
  if (binWidth <= 0) return [1, binCount]
  const from = Math.max(1, Math.min(binCount - 1, Math.round(minHz / binWidth)))
  const to = Math.max(from + 1, Math.min(binCount, Math.round(maxHz / binWidth)))
  return [from, to]
}

/**
 * Soft-knee dynamic compressor (`tanh`) bounded strictly by `cap`.
 * Keeps quiet speech responsive, places conversational speech naturally in the mid-range,
 * and smoothly compresses loud shouts into the cap without flat-topping normal speech.
 */
export function softKneeCompress(value: number, cap: number): number {
  if (!Number.isFinite(value) || value <= 0 || !Number.isFinite(cap) || cap <= 0) return 0
  const knee = Math.max(0.15, cap * 0.7)
  return Math.min(cap, cap * Math.tanh(value / knee))
}

function normalizeLipSyncTuning(next?: Partial<LipSyncTuning>): LipSyncTuning {
  return {
    fftSize: nearestFftSize(next?.fftSize ?? DEFAULT_LIP_SYNC_TUNING.fftSize),
    analyserSmoothing: clampRange(next?.analyserSmoothing ?? DEFAULT_LIP_SYNC_TUNING.analyserSmoothing, 0, 0.99),
    silenceGate: clampRange(next?.silenceGate ?? DEFAULT_LIP_SYNC_TUNING.silenceGate, 0, 1),
    smoothFactor: clampRange(next?.smoothFactor ?? DEFAULT_LIP_SYNC_TUNING.smoothFactor, 0, 1),
    mouthOpenCap: clampRange(next?.mouthOpenCap ?? DEFAULT_LIP_SYNC_TUNING.mouthOpenCap, 0, 1),
    aaGain: clampRange(next?.aaGain ?? DEFAULT_LIP_SYNC_TUNING.aaGain, 0, 3),
    ohGain: clampRange(next?.ohGain ?? DEFAULT_LIP_SYNC_TUNING.ohGain, 0, 3),
    eeGain: clampRange(next?.eeGain ?? DEFAULT_LIP_SYNC_TUNING.eeGain, 0, 3),
    ouGain: clampRange(next?.ouGain ?? DEFAULT_LIP_SYNC_TUNING.ouGain, 0, 3),
    ihGain: clampRange(next?.ihGain ?? DEFAULT_LIP_SYNC_TUNING.ihGain, 0, 3),
    eeOuSplit: clampRange(next?.eeOuSplit ?? DEFAULT_LIP_SYNC_TUNING.eeOuSplit, 0.1, 0.9),
    eeLowBias: clampRange(next?.eeLowBias ?? DEFAULT_LIP_SYNC_TUNING.eeLowBias, 0, 1),
    ouHighBias: clampRange(next?.ouHighBias ?? DEFAULT_LIP_SYNC_TUNING.ouHighBias, 0, 1),
  }
}

export interface LipSyncSpectrumProcessor {
  process(freqData: Uint8Array, sampleRate?: number, fftSize?: number): LipSyncState
  configure(nextTuning: Partial<LipSyncTuning>): void
  getTuning(): LipSyncTuning
  reset(): void
}

/**
 * Stateful pure-DSP spectrum-to-viseme processor used by `createLipSyncController`.
 * Sample-rate-aware band mapping, gentle adaptive speech-level tracking, soft-knee compression,
 * asymmetric attack/release smoothing, and silence-gate hysteresis.
 */
export function createLipSyncSpectrumProcessor(initialTuning?: Partial<LipSyncTuning>): LipSyncSpectrumProcessor {
  let tuning = normalizeLipSyncTuning(initialTuning)
  let prev: LipSyncState = { ...ZERO_STATE }
  let runningPeak = NOMINAL_SPEECH_LEVEL
  let gateOpen = false

  return {
    configure(nextTuning) {
      tuning = normalizeLipSyncTuning({
        ...tuning,
        ...nextTuning,
      })
    },

    getTuning() {
      return { ...tuning }
    },

    reset() {
      prev = { ...ZERO_STATE }
      runningPeak = NOMINAL_SPEECH_LEVEL
      gateOpen = false
    },

    process(freqData: Uint8Array, sampleRate = DEFAULT_SAMPLE_RATE, fftSize?: number): LipSyncState {
      const binCount = freqData.length
      if (binCount <= 1) {
        prev = { ...ZERO_STATE }
        return { ...ZERO_STATE }
      }
      const effectiveFft = fftSize && fftSize > 0 ? fftSize : binCount * 2

      const [f0From, f0To] = hzToBinRange(SPEECH_BAND_HZ.fundamental[0], SPEECH_BAND_HZ.fundamental[1], sampleRate, effectiveFft, binCount)
      const [f1From, f1To] = hzToBinRange(SPEECH_BAND_HZ.formant1[0], SPEECH_BAND_HZ.formant1[1], sampleRate, effectiveFft, binCount)
      const [f2From, f2To] = hzToBinRange(SPEECH_BAND_HZ.formant2[0], SPEECH_BAND_HZ.formant2[1], sampleRate, effectiveFft, binCount)
      const [sibFrom, sibTo] = hzToBinRange(SPEECH_BAND_HZ.sibilant[0], SPEECH_BAND_HZ.sibilant[1], sampleRate, effectiveFft, binCount)

      const band0 = bandEnergy(freqData, f0From, f0To)
      const band1 = bandEnergy(freqData, f1From, f1To)
      const band2 = bandEnergy(freqData, f2From, f2To)
      const band3 = bandEnergy(freqData, sibFrom, sibTo)

      const totalEnergy = band0 + band1 + band2 + band3
      const openGate = tuning.silenceGate
      const closeGate = openGate * SILENCE_CLOSE_RATIO
      if (!gateOpen) {
        gateOpen = openGate <= 0 ? totalEnergy > 0 : totalEnergy >= openGate
      } else {
        gateOpen = openGate <= 0 ? totalEnergy > 0 : totalEnergy >= closeGate
      }

      let raw: LipSyncState
      if (!gateOpen) {
        runningPeak += (NOMINAL_SPEECH_LEVEL - runningPeak) * AGC_IDLE_RELAX
        raw = { ...ZERO_STATE }
      } else {
        const frameLevel = 0.65 * Math.max(band0, band1, band2, band3) + 0.35 * (totalEnergy * 0.25)
        if (frameLevel > runningPeak) {
          runningPeak += (frameLevel - runningPeak) * AGC_RISE_ALPHA
        } else {
          runningPeak += (frameLevel - runningPeak) * AGC_DECAY_ALPHA
        }
        runningPeak = clampRange(runningPeak, AGC_FLOOR, AGC_CEILING)
        const agcGain = clampRange(Math.pow(NOMINAL_SPEECH_LEVEL / runningPeak, 0.45), AGC_MIN_GAIN, AGC_MAX_GAIN)

        const centroid = spectralCentroid(freqData, f2From, f2To)
        const eeWeight = centroid > tuning.eeOuSplit ? band2 * centroid : band2 * tuning.eeLowBias
        const ouWeight = centroid <= tuning.eeOuSplit ? band2 * (1 - centroid) : band2 * tuning.ouHighBias

        raw = {
          aa: softKneeCompress(band0 * tuning.aaGain * agcGain, tuning.mouthOpenCap),
          oh: softKneeCompress(band1 * tuning.ohGain * agcGain, tuning.mouthOpenCap),
          ee: softKneeCompress(eeWeight * tuning.eeGain * agcGain, tuning.mouthOpenCap),
          ou: softKneeCompress(ouWeight * tuning.ouGain * agcGain, tuning.mouthOpenCap),
          ih: softKneeCompress(band3 * tuning.ihGain * agcGain, tuning.mouthOpenCap),
        }
      }

      const attackAlpha = tuning.smoothFactor <= 0 || tuning.smoothFactor >= 1
        ? tuning.smoothFactor
        : clampRange(tuning.smoothFactor * 1.45, 0.05, 0.95)
      const releaseAlpha = tuning.smoothFactor <= 0 || tuning.smoothFactor >= 1
        ? tuning.smoothFactor
        : clampRange(tuning.smoothFactor * 0.68, 0.05, 0.95)

      prev = {
        aa: smoothChannel(prev.aa, raw.aa, attackAlpha, releaseAlpha),
        ih: smoothChannel(prev.ih, raw.ih, attackAlpha, releaseAlpha),
        ou: smoothChannel(prev.ou, raw.ou, attackAlpha, releaseAlpha),
        ee: smoothChannel(prev.ee, raw.ee, attackAlpha, releaseAlpha),
        oh: smoothChannel(prev.oh, raw.oh, attackAlpha, releaseAlpha),
      }

      return { ...prev }
    },
  }
}

export function createLipSyncController(initialTuning?: Partial<LipSyncTuning>): LipSyncController {
  let analyser: AnalyserNode | null = null
  let source: AudioNode | null = null
  let freqData: Uint8Array<ArrayBuffer> | null = null
  let activeSampleRate = DEFAULT_SAMPLE_RATE
  let active = false
  let currentElement: HTMLMediaElement | null = null
  let currentStream: MediaStream | null = null
  const processor = createLipSyncSpectrumProcessor(initialTuning)

  const applyAnalyserTuning = () => {
    if (!analyser) return
    const tuning = processor.getTuning()
    analyser.fftSize = tuning.fftSize
    analyser.smoothingTimeConstant = tuning.analyserSmoothing
    const binCount = analyser.frequencyBinCount > 0 ? analyser.frequencyBinCount : (tuning.fftSize >> 1)
    freqData = new Uint8Array(binCount)
  }

  const resetGraph = () => {
    if (source && analyser) {
      try { source.disconnect(analyser) } catch { /* already disconnected */ }
    }
    if (analyser) {
      try { analyser.disconnect() } catch { /* already disconnected */ }
    }
    analyser = null
    source = null
    freqData = null
    activeSampleRate = DEFAULT_SAMPLE_RATE
    active = false
    processor.reset()
  }

  const prepareAnalyser = () => {
    const ctx = getLipSyncCtx()
    if (!ctx || typeof ctx.createAnalyser !== 'function') return null
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') ctx.resume().catch(() => {})

    try {
      analyser = ctx.createAnalyser()
      activeSampleRate = typeof ctx.sampleRate === 'number' && ctx.sampleRate > 0 ? ctx.sampleRate : DEFAULT_SAMPLE_RATE
      applyAnalyserTuning()
      return ctx
    } catch {
      resetGraph()
      return null
    }
  }

  const controller: LipSyncController = {
    get isActive() { return active },

    attachAudio(el: HTMLMediaElement) {
      if (active && currentElement === el) return

      resetGraph()
      currentElement = el
      currentStream = null

      const ctx = prepareAnalyser()
      if (!ctx || !analyser) return

      // Native HTML audio path used by Merlin and the audio media bubbles.
      if (!_connectedElements.has(el)) {
        try {
          source = ctx.createMediaElementSource(el)
          _connectedElements.add(el)
          source.connect(analyser)
          analyser.connect(ctx.destination)
        } catch {
          resetGraph()
          return
        }
      } else {
        // createMediaElementSource() may only be called once per element.
        // If another controller already claimed the element, fail soft.
        resetGraph()
        return
      }

      active = true
    },

    attachStream(stream: MediaStream) {
      if (active && currentStream === stream) return

      resetGraph()
      currentStream = stream
      currentElement = null

      const ctx = prepareAnalyser()
      if (!ctx || !analyser) return

      try {
        // Read-only tap: source -> analyser ONLY (never ctx.destination, so suspended AudioContext never mutes playback).
        source = ctx.createMediaStreamSource(stream)
        source.connect(analyser)
        active = true
      } catch {
        resetGraph()
      }
    },

    configure(nextTuning) {
      processor.configure(nextTuning)
      applyAnalyserTuning()
    },

    getTuning() {
      return processor.getTuning()
    },

    update(): LipSyncState {
      if (!active || !analyser || !freqData) return { ...ZERO_STATE }

      analyser.getByteFrequencyData(freqData)
      const analyserRate = (analyser as { context?: { sampleRate?: number } }).context?.sampleRate
      const sampleRate = typeof analyserRate === 'number' && analyserRate > 0 ? analyserRate : activeSampleRate
      const fftSize = analyser.fftSize > 0 ? analyser.fftSize : freqData.length * 2
      return processor.process(freqData, sampleRate, fftSize)
    },

    detach() {
      resetGraph()
      currentElement = null
      currentStream = null
    },
  }

  return controller
}

function bandEnergy(data: Uint8Array, from: number, to: number): number {
  const end = Math.min(to, data.length)
  if (end <= from) return 0
  let sumSq = 0
  let peak = 0
  let count = 0
  for (let i = from; i < end; i += 1) {
    const norm = data[i] / 255
    sumSq += norm * norm
    if (norm > peak) peak = norm
    count += 1
  }
  if (count === 0) return 0
  const rms = Math.sqrt(sumSq / count)
  return 0.65 * rms + 0.35 * peak
}

function spectralCentroid(data: Uint8Array, from: number, to: number): number {
  const end = Math.min(to, data.length)
  const span = end - from
  if (span <= 1) return 0.5
  let weightedSum = 0
  let totalWeight = 0
  for (let i = from; i < end; i += 1) {
    weightedSum += (i - from) * data[i]
    totalWeight += data[i]
  }
  if (totalWeight === 0) return 0.5
  return weightedSum / (totalWeight * (span - 1))
}

function smoothChannel(current: number, target: number, attackAlpha: number, releaseAlpha: number): number {
  if (target > current) return lerp(current, target, attackAlpha)
  const next = lerp(current, target, releaseAlpha)
  return target === 0 && next < SILENCE_SNAP_EPS ? 0 : next
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

const _lipSyncRegistry = new Map<string, LipSyncController>()

export function registerLipSync(objectId: string, ctrl: LipSyncController): void {
  _lipSyncRegistry.set(objectId, ctrl)
}

export function getLipSync(objectId: string): LipSyncController | null {
  return _lipSyncRegistry.get(objectId) ?? null
}

export function unregisterLipSync(
  objectId: string,
  expectedCtrl?: LipSyncController,
  options?: { detach?: boolean },
): void {
  const current = _lipSyncRegistry.get(objectId)
  if (!current) return
  if (expectedCtrl && current !== expectedCtrl) return
  if (options?.detach !== false) {
    current.detach()
  }
  _lipSyncRegistry.delete(objectId)
}
