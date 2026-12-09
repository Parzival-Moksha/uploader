// ░▒▓ JOIN TAKES — an interrupted voice message and what he recorded on, as one message ▓▒░
// The owner (5 Dec): "there's nothing worse than losing a long voice message... if it were still there, paused or
// resumed, that would be amazing UX". A take cut off by a reload comes back (voice-message-keep.ts); Continue records
// on, and Send joins the takes in order into one recording, so the agent gets one message with one transcript. The
// browser's recordings are separate files (each with its own header), so they are decoded, laid end to end and written
// as one WAV (mono, 16-bit), which the agent engine takes (scribe.js: audio/wav). WAV is larger than the recorder's Opus:
// 48 kHz (the recorder's own rate since the owner's 'more lavish' of 6 Dec) is 96 KB a second, so a long message drops
// the rate (down to 8 kHz) to stay under the engine's limit: about 10 minutes keep 48 kHz, 30 minutes about 17 kHz.

/** The engine takes 70 MB (scribe.js VOICE_MAX_BYTES); a joined message stays under this. */
export const JOIN_MAX_BYTES = 60 * 1024 * 1024
export const JOIN_RATE = 48_000
export const JOIN_MIN_RATE = 8_000

/** The sample rate a join of this many seconds is written at, or null when even 8 kHz would be too large. */
export function joinRate(totalSeconds: number): number | null {
  if (!(totalSeconds > 0)) return JOIN_RATE
  const fit = Math.floor(JOIN_MAX_BYTES / (2 * totalSeconds))
  if (fit >= JOIN_RATE) return JOIN_RATE
  return fit >= JOIN_MIN_RATE ? fit : null
}

/** The lowest rate a join is made at: below it the takes go as separate messages instead, each at the recorder's own
 *  quality (the owner wants his real voice kept: 'a little more lavish with the bits per second', 6 Dec). */
export const JOIN_KEEP_RATE = 16_000

/** How the takes of a continued message go: joined into one recording while that keeps 16 kHz or better (about 32 minutes
 *  in all), else each as its own message, in order, at full quality (Merge Goat on 6574b889: past about 65 minutes in
 *  all a join was refused at send, and well before that it would have sounded like a phone). */
export function joinOrSplit(totalSeconds: number): 'join' | 'split' {
  const rate = joinRate(totalSeconds)
  return rate !== null && rate >= JOIN_KEEP_RATE ? 'join' : 'split'
}

/** Mono samples (-1..1) as a WAV file: 16-bit PCM at `rate`. */
export function wavBytes(samples: Float32Array, rate: number): Uint8Array {
  const out = new Uint8Array(44 + samples.length * 2)
  const v = new DataView(out.buffer)
  const ascii = (at: number, s: string) => { for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i) }
  ascii(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); ascii(8, 'WAVE')
  ascii(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  ascii(36, 'data'); v.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) {
    const x = Math.max(-1, Math.min(1, samples[i]))
    v.setInt16(44 + i * 2, x < 0 ? Math.round(x * 0x8000) : Math.round(x * 0x7fff), true)
  }
  return out
}

/** The takes, decoded and laid end to end, as one WAV recording (browser only). */
export async function joinTakes(blobs: readonly Blob[]): Promise<{ blob: Blob; durationMs: number; rate: number }> {
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }
  const Ctx = w.AudioContext || w.webkitAudioContext
  if (!Ctx || typeof OfflineAudioContext === 'undefined') throw new Error('this browser cannot join recordings')
  const ctx = new Ctx()
  const buffers: AudioBuffer[] = []
  try {
    for (const blob of blobs) buffers.push(await ctx.decodeAudioData(await blob.arrayBuffer()))
  } finally {
    void ctx.close().catch(() => undefined)
  }
  const seconds = buffers.reduce((sum, b) => sum + b.duration, 0)
  const rate = joinRate(seconds)
  if (!rate) throw new Error('too long to join into one message')
  const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(seconds * rate)), rate)
  let at = 0
  for (const buffer of buffers) {
    const source = offline.createBufferSource()
    source.buffer = buffer
    source.connect(offline.destination)
    source.start(at)
    at += buffer.duration
  }
  const rendered = await offline.startRendering()
  const bytes = wavBytes(rendered.getChannelData(0), rate)
  return { blob: new Blob([bytes.buffer as ArrayBuffer], { type: 'audio/wav' }), durationMs: Math.round(seconds * 1000), rate }
}
