// ░▒▓ WHICH LOCAL MODEL HEARS YOU — the owner, 1 Dec (docs/questions/2026-11-27_which-local-voice-model.md): "parakeet
// v3 as option for voice typing. I'll be able to choose between moonshine and parakeet. And for voice messages, we
// will allow whisper turbo on gpu." Settings → Sound, under each switch when it is set to local. Saved per browser and
// sent with each request; the engine (src/ears.js) takes only these names. Measured on this PC, 27 Nov, against
// ElevenLabs on his three longest messages: Moonshine 13% of words differ, Parakeet v3 11% and twice as quick,
// Whisper Turbo 8% (on the graphics card: a one-time add-on, and video memory while it reads).
// 9 Dec, the owner: Cohere Transcribe 2 Nano "make it an option, and make it the default option in the menu, Settings,
// Sound, Voice Message ... Whisper Turbo can just basically go". On his 14.7-minute message: 5.1% differ (Whisper Turbo
// 7.0%), 15 s on the graphics card, 52 s on the processor (docs/research/2026-12-09_cohere-transcribe-2-test.md in the
// village repo); on the graphics card by default (his word, 9 Dec evening). Whisper Turbo
// left this list; the engine keeps it one release as Cohere's silent fallback. Which model a browser with nothing picked
// uses is the machine's call (engine ears.js messageModelDefault): the page sends no model then. Each pick keeps when it
// was made (<key>.savedAt, since 9 Dec): a pick older than the machine's last change through the engine takes the
// machine's choice once (voice-message-engine.ts adoptMachineVoiceDefaults); a pick without a time counts as older. ▓▒░

import { machineVoiceDefaultsSetAtMs } from './machine-voice-defaults'

export interface LocalVoiceModel { id: string; label: string; note: string }

export const TYPING_LOCAL_MODELS: readonly LocalVoiceModel[] = [
  { id: 'moonshine-medium', label: 'Moonshine', note: 'On the processor; about a second behind your voice.' },
  { id: 'parakeet-v3', label: 'Parakeet v3', note: 'On the processor; fewer wrong words, about half a second behind.' },
]

export const MESSAGE_LOCAL_MODELS: readonly LocalVoiceModel[] = [
  { id: 'moonshine-medium', label: 'Moonshine', note: 'On the processor; a 10-minute message in about 4 minutes.' },
  { id: 'parakeet-v3', label: 'Parakeet v3', note: 'On the processor; fewer wrong words, a 10-minute message in under a minute.' },
  { id: 'cohere-nano', label: 'Cohere Nano', note: 'On the graphics card (the processor when there is none, or while you are in VR); the closest to ElevenLabs, a 30-minute message in about half a minute. Needs a one-time download (about 3.5 GB with an NVIDIA card, 1.1 GB without).' },
]

export type LocalVoiceUse = 'typing' | 'messages'
const KEY: Record<LocalVoiceUse, string> = { typing: 'oasis.voiceTyping.localModel.v1', messages: 'oasis.voiceMessages.localModel.v1' }
const LISTS: Record<LocalVoiceUse, readonly LocalVoiceModel[]> = { typing: TYPING_LOCAL_MODELS, messages: MESSAGE_LOCAL_MODELS }
export const DEFAULT_LOCAL_MODEL = 'moonshine-medium'
const listeners = new Set<() => void>()

/** A model name this use offers, else Moonshine. */
export function parseLocalModel(use: LocalVoiceUse, value: unknown): string {
  return typeof value === 'string' && LISTS[use].some(m => m.id === value) ? value : DEFAULT_LOCAL_MODEL
}

export function getLocalModel(use: LocalVoiceUse): string {
  if (typeof window === 'undefined') return DEFAULT_LOCAL_MODEL
  try { return parseLocalModel(use, window.localStorage.getItem(KEY[use])) } catch { return DEFAULT_LOCAL_MODEL }
}

/** What this browser picked for that use, or null: nothing picked, or a model no longer offered (Whisper Turbo, 9 Dec).
 *  A voice message sends no model then, and the engine uses this machine's default. */
export function getSavedLocalModel(use: LocalVoiceUse): string | null {
  if (typeof window === 'undefined') return null
  try {
    const saved = window.localStorage.getItem(KEY[use])
    return saved && LISTS[use].some(m => m.id === saved) ? saved : null
  } catch { return null }
}

/** When this browser's pick for that use was made (ms); 0 when it has no time (picked before 9 Dec, or nothing picked). */
export function getLocalModelSavedAt(use: LocalVoiceUse): number {
  if (typeof window === 'undefined') return 0
  try { return Number(window.localStorage.getItem(`${KEY[use]}.savedAt`)) || 0 } catch { return 0 }
}

/** His pick, made now: stamped no earlier than the machine's last change he has seen, so a clock behind the engine's
 *  does not hand it straight back to the machine. `at`: the time to stamp instead (the machine's choice taken once). */
export function setLocalModel(use: LocalVoiceUse, model: string, at?: number): void {
  try {
    window.localStorage.setItem(KEY[use], parseLocalModel(use, model))
    window.localStorage.setItem(`${KEY[use]}.savedAt`, String(at ?? Math.max(Date.now(), machineVoiceDefaultsSetAtMs())))
  } catch { /* private mode: this tab only */ }
  listeners.forEach(listener => listener())
}

export function subscribeLocalModels(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => { if (event.key === KEY.typing || event.key === KEY.messages) listener() }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}
