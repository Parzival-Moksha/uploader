// ░▒▓ VOICE MESSAGE ENGINE — who transcribes a recorded voice message: ElevenLabs (default) or Moonshine here ▓▒░
// Settings → Sound, beside the voice-typing switch (the owner, 27 Nov: "voice typing ... local and cloud, and also the
// voice messages, separately ... we don't need the same switch. We need two switches"). Saved per browser. Local is
// the same Moonshine Medium helper voice typing runs, fed the whole recording when it ends (the engine's scribe.js):
// free, nothing leaves this PC. Cloud is ElevenLabs Scribe, which costs credits.

// 9 Dec (the owner): a machine can make local its default (engine setting voiceMessagesEngine): with nothing picked on
// this browser the switch shows the machine's default, and a voice message carries no choice so the engine decides
// (getSavedVoiceMessageEngine). His machine says local; a fresh install keeps ElevenLabs.

// The server's choice wins once (Anorak, 9 Dec): when the machine's defaults were set through the engine after this
// browser's pick was saved (each pick keeps its time since 9 Dec; one without a time counts as older), the machine's
// engine and model become this browser's picks, stamped now, so his later flips win again.

import { parseVoiceTypingEngine, type VoiceTypingEngine } from './voice-typing-engine'
import { getLocalModelSavedAt, getSavedLocalModel, setLocalModel } from './local-voice-models'
import {
  getMachineVoiceDefaults, machineVoiceDefaultsReady, machineVoiceDefaultsSetAtMs, subscribeMachineVoiceDefaults,
  type MachineVoiceDefaults,
} from './machine-voice-defaults'

export type VoiceMessageEngine = VoiceTypingEngine

export const DEFAULT_VOICE_MESSAGE_ENGINE: VoiceMessageEngine = 'elevenlabs'
const STORAGE_KEY = 'oasis.voiceMessages.engine.v1'
const SAVED_AT_KEY = `${STORAGE_KEY}.savedAt`

const listeners = new Set<() => void>()

/** What this browser picked, or null when nothing (then the machine decides). */
export function getSavedVoiceMessageEngine(): VoiceMessageEngine | null {
  if (typeof window === 'undefined') return null
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)
    return saved === 'local' || saved === 'elevenlabs' ? parseVoiceTypingEngine(saved) : null
  } catch {
    return null
  }
}

/** What hears a voice message from this browser: its own pick, else the machine's default, else ElevenLabs. */
export function getVoiceMessageEngine(): VoiceMessageEngine {
  if (typeof window === 'undefined') return DEFAULT_VOICE_MESSAGE_ENGINE
  return getSavedVoiceMessageEngine() ?? getMachineVoiceDefaults().messageEngine ?? DEFAULT_VOICE_MESSAGE_ENGINE
}

/** When this browser's engine pick was made (ms); 0 when it has no time. */
export function getVoiceMessageEngineSavedAt(): number {
  if (typeof window === 'undefined') return 0
  try { return Number(window.localStorage.getItem(SAVED_AT_KEY)) || 0 } catch { return 0 }
}

/** His pick, made now (stamped no earlier than the machine's last change he has seen); `at`: the time to stamp instead. */
export function setVoiceMessageEngine(engine: VoiceMessageEngine, at?: number): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, engine)
    window.localStorage.setItem(SAVED_AT_KEY, String(at ?? Math.max(Date.now(), machineVoiceDefaultsSetAtMs())))
  } catch { /* private mode: this tab only */ }
  listeners.forEach(listener => listener())
}

/**
 * The server's choice wins once: each pick this browser saved before the machine's defaults were last set through the
 * engine becomes the machine's, stamped now (never earlier than setAt, so it is not taken again). Nothing picked here:
 * nothing to do, the machine decides anyway. Answers whether anything changed.
 */
export function adoptMachineVoiceDefaults(machine: MachineVoiceDefaults = getMachineVoiceDefaults(), now = Date.now()): boolean {
  const setAt = machine.setAt ? Date.parse(machine.setAt) : NaN
  if (!Number.isFinite(setAt) || typeof window === 'undefined') return false
  const stamp = Math.max(now, setAt)
  let changed = false
  if (machine.messageEngine && getSavedVoiceMessageEngine() !== null && getVoiceMessageEngineSavedAt() < setAt) {
    setVoiceMessageEngine(machine.messageEngine, stamp)
    changed = true
  }
  if (machine.messageModel && getSavedLocalModel('messages') !== null && getLocalModelSavedAt('messages') < setAt) {
    setLocalModel('messages', machine.messageModel, stamp)
    changed = true
  }
  return changed
}

let adopting = false
/** Takes the machine's choice whenever its defaults arrive (once per page; the defaults read starts with it). */
function adoptOnArrival(): void {
  if (adopting || typeof window === 'undefined') return
  adopting = true
  subscribeMachineVoiceDefaults(() => { adoptMachineVoiceDefaults() })
  adoptMachineVoiceDefaults()
}

/** Before a voice message goes: the machine's defaults read (briefly waited for) and taken if newer than his picks. */
export async function voiceMessagePicksReady(timeoutMs = 1500): Promise<void> {
  adoptOnArrival()
  adoptMachineVoiceDefaults(await machineVoiceDefaultsReady(timeoutMs))
}

export function subscribeVoiceMessageEngine(listener: () => void): () => void {
  adoptOnArrival()
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => { if (event.key === STORAGE_KEY) listener() }
  window.addEventListener('storage', onStorage)
  const offMachine = subscribeMachineVoiceDefaults(listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
    offMachine()
  }
}
