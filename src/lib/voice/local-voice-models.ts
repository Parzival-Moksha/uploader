// ░▒▓ WHICH LOCAL MODEL HEARS YOU — the owner, 1 Dec (docs/questions/2026-11-27_which-local-voice-model.md): "parakeet
// v3 as option for voice typing. I'll be able to choose between moonshine and parakeet. And for voice messages, we
// will allow whisper turbo on gpu." Settings → Sound, under each switch when it is set to local. Saved per browser and
// sent with each request; the engine (src/ears.js) takes only these names. Measured on this PC, 27 Nov, against
// ElevenLabs on his three longest messages: Moonshine 13% of words differ, Parakeet v3 11% and twice as quick,
// Whisper Turbo 8% (on the graphics card: a one-time add-on, and video memory while it reads). ▓▒░

export interface LocalVoiceModel { id: string; label: string; note: string }

export const TYPING_LOCAL_MODELS: readonly LocalVoiceModel[] = [
  { id: 'moonshine-medium', label: 'Moonshine', note: 'On the processor; about a second behind your voice.' },
  { id: 'parakeet-v3', label: 'Parakeet v3', note: 'On the processor; fewer wrong words, about half a second behind.' },
]

export const MESSAGE_LOCAL_MODELS: readonly LocalVoiceModel[] = [
  { id: 'moonshine-medium', label: 'Moonshine', note: 'On the processor; a 10-minute message in about 4 minutes.' },
  { id: 'parakeet-v3', label: 'Parakeet v3', note: 'On the processor; fewer wrong words, a 10-minute message in under a minute.' },
  { id: 'whisper-turbo', label: 'Whisper Turbo', note: 'On the graphics card; the closest to ElevenLabs. Needs a one-time add-on (about 1.3 GB) and holds about 1.2 GB of video memory while it reads.' },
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

export function setLocalModel(use: LocalVoiceUse, model: string): void {
  try { window.localStorage.setItem(KEY[use], parseLocalModel(use, model)) } catch { /* private mode: this tab only */ }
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
