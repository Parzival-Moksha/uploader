// ░▒▓ VOICE MESSAGES AT STUDIO QUALITY FOR A VOICE ▓▒░
// The owner, 6 Dec (to Anorak, 12:07): "if this is gonna be my literal mind upload... maybe we could be a little more
// lavish with the bits per second... I'm talking through the Steinberg and I'm hoping that this is actually what gets
// recorded... the Ship Show has voice messages from me and it can sound like shit." They were Opus at 32 kbit/s with the
// browser's echo cancelling and noise suppression on: a phone call. Now Opus 128 kbit/s, mono, 48 kHz (about 58 MB an
// hour of talk); a microphone he picked in Settings > Sound > Microphone records as it is (no echo cancelling, noise
// suppression or automatic gain: his Steinberg, a studio mic), while the system default keeps the browser's cleaning
// (a laptop's own mic, with its speakers on). What the recorder really opened is read from its track (its name and
// settings), shown while it records and kept with the message. Voice typing (live words) is not touched.

/** Opus for a voice at studio quality: 128 kbit/s is 16 KB a second, about 58 MB an hour. */
export const MESSAGE_AUDIO_BITS = 128_000

/** The agent engine takes 70 MB a voice message (scribe.js VOICE_MAX_BYTES): at 128 kbit/s about 72 minutes (Merge Goat
 *  on 250ab907: it was 4.8 hours at 32). Past WARN the page says so; at STOP the take stops and is KEPT, so it can still be
 *  sent: never refused at send after an hour of talk. */
export const MESSAGE_WARN_BYTES = 58 * 1024 * 1024
export const MESSAGE_STOP_BYTES = 66 * 1024 * 1024

/** What a take of this many bytes calls for: a warning once, a stop-and-keep, or nothing. */
export function sizeStep(bytes: number, warned: boolean): 'warn' | 'stop' | null {
  if (bytes >= MESSAGE_STOP_BYTES) return 'stop'
  if (bytes >= MESSAGE_WARN_BYTES && !warned) return 'warn'
  return null
}

/** The recorder's microphone constraints: `picked` (a microphone chosen in Settings) records as it is; the system
 *  default keeps the browser's echo cancelling, noise suppression and automatic gain. Mono, 48 kHz, either way. */
export function messageMicConstraints(picked: boolean): MediaTrackConstraints {
  const clean = !picked
  return { channelCount: 1, sampleRate: 48_000, echoCancellation: clean, noiseSuppression: clean, autoGainControl: clean }
}

/** What the recorder really opened. */
export interface MicUsed {
  label: string
  sampleRate: number | null
  channelCount: number | null
  /** The browser cleans it (echo cancelling, noise suppression or automatic gain on). */
  processed: boolean
}

/** Read from the recording's own audio track: its name (the device) and the settings the browser gave it. */
export function micUsed(track: { label?: string; getSettings?: () => MediaTrackSettings } | null | undefined): MicUsed {
  const s: MediaTrackSettings = track?.getSettings?.() || {}
  return {
    label: track?.label || 'unknown microphone',
    sampleRate: typeof s.sampleRate === 'number' ? s.sampleRate : null,
    channelCount: typeof s.channelCount === 'number' ? s.channelCount : null,
    processed: s.echoCancellation === true || s.noiseSuppression === true || s.autoGainControl === true,
  }
}

/** Its line: 'Line 4 (Steinberg UR22C) · 48 kHz · as it is', 'Microphone Array (Realtek) · cleaned'. */
export function micLine(m: MicUsed): string {
  return [m.label, m.sampleRate ? `${Math.round(m.sampleRate / 1000)} kHz` : '', m.processed ? 'cleaned' : 'as it is'].filter(Boolean).join(' · ')
}
