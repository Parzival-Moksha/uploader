// ░▒▓ RECORD YOUR MIC — the owner, 1 Dec (the demo's first minute): "in MP3, right, we have Upload Sounds, and we need
// to add Record Sounds... you can put down a literal voice message." Anorak 21:56 / 21:59: press, speak, stop, and the
// take is placed like an uploaded sound: the same /api/media/upload, the same radio with its audioUrl. The microphone
// only on that press, with the browser's own permission prompt, released at stop; a visible recording state (Hipster's
// window draws it from useMicTake). On the deployed Oasis uploads are closed (its doorman refuses /api/media/upload) and
// opening them is the owner's to decide: there the button says one plain line instead. ▓▒░

/** On his own Oasis: long enough for anything said, far inside the 10 MB sound cap (Opus at ~32 kbit/s: ~40 min). */
export const MIC_TAKE_MAX_SECONDS = 600
export const MIC_TAKE_HOSTED_LINE = 'Record your mic works on your own Oasis.'
export const MIC_TAKE_NO_MIC_LINE = 'This browser cannot record a microphone here.'
export const MIC_TAKE_DENIED_LINE = 'The microphone was not allowed. Allow it in the browser and press again.'
export const MIC_TAKE_EMPTY_LINE = 'Nothing was recorded. Press, speak, then stop.'
export const MIC_TAKE_UPLOAD_LINE = 'The take could not be kept. Try again in a moment.'

export type MicTakeState = 'idle' | 'asking' | 'recording' | 'keeping' | 'error'

/** The first format this browser records (Opus in WebM or Ogg; Safari: MP4); '' lets the browser choose. */
export function micTakeMimeType(isTypeSupported: (type: string) => boolean): string {
  for (const type of ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm', 'audio/mp4']) {
    try { if (isTypeSupported(type)) return type } catch { /* an old browser */ }
  }
  return ''
}

/** The take's file name: mic-take-YYYYMMDD-HHMMSS with the extension its format plays by. */
export function micTakeFileName(mimeType: string, now: Date = new Date()): string {
  const base = mimeType.split(';')[0].trim().toLowerCase()
  const ext = base === 'audio/ogg' ? '.ogg' : base === 'audio/mp4' ? '.m4a' : '.webm'
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-')
  return `mic-take-${stamp}${ext}`
}

/** Whether the button records here, or the one line it says instead. */
export function micTakeAvailable(env: { hosted: boolean; hasGetUserMedia: boolean; hasRecorder: boolean }): { ok: true } | { ok: false; line: string } {
  if (env.hosted) return { ok: false, line: MIC_TAKE_HOSTED_LINE }
  if (!env.hasGetUserMedia || !env.hasRecorder) return { ok: false, line: MIC_TAKE_NO_MIC_LINE }
  return { ok: true }
}

/** Seconds shown while recording: 0:07, 1:12. */
export function micTakeClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
