// ░▒▓ THIS MACHINE'S VOICE MESSAGE DEFAULTS — what Settings → Sound shows when this browser picked nothing ▓▒░
// The engine's voiceDefaults command supplies the machine's service and local model. A change through /voice-settings
// stamps setAt and replaces older browser picks once (voice-message-engine.ts). Keep the keyless fallback separate
// from those choices so installing the helper or adding a key never overwrites a preference.
// Merge Kid's hold on 78669dfd: read again every time the engine (re)connects (it may have restarted with other
// settings), and after a failed read try again in 10 s, a few times, so the label matches what the engine will do.

import { getAgentEngineClient } from '@/lib/agent-engine-client'
import { useOasisStore } from '@/store/oasisStore'

export interface MachineVoiceDefaults {
  messageEngine?: 'local' | 'elevenlabs'
  messageModel?: string
  setAt?: string
  autoLocal?: true
}

/** How the defaults are read and when the engine connects; replaced only by tests. */
export interface MachineVoiceDefaultsDeps {
  read: () => Promise<unknown>
  /** Calls back with the connection time each time the engine (re)connects; returns its unsubscribe. */
  onConnect: (connected: () => void) => () => void
  setTimer: (fn: () => void, ms: number) => unknown
  clearTimer: (handle: unknown) => void
}

export const RETRY_MS = 10_000
export const RETRIES = 6 // a minute of tries; after that the next connection asks again

const browserDeps = (): MachineVoiceDefaultsDeps => ({
  read: async () => {
    const client = getAgentEngineClient()
    const machine = await client.voiceDefaults()
    // On a fresh install the engine reports ElevenLabs even without a key. Only override that unstamped
    // default on a positive answer to both questions. Older engines may omit cloudReady or reject earsSetup.
    if (machine.messageEngine !== 'elevenlabs' || machine.setAt) return machine
    const setup = await client.earsSetup().catch(() => null)
    return setup?.state === 'ready' && setup.cloudReady === false ? { ...machine, autoLocal: true } : machine
  },
  onConnect: (connected) => {
    let last = useOasisStore.getState().agentEngine.connection.connectedAt
    return useOasisStore.subscribe((state) => {
      const at = state.agentEngine.connection.connectedAt
      if (at && at !== last) { last = at; connected() }
    })
  },
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
})

let deps: MachineVoiceDefaultsDeps | null = null
let defaults: MachineVoiceDefaults = {}
let started = false
let inFlight: Promise<boolean> | null = null
let retryTimer: unknown = null
let failures = 0
let offConnect: (() => void) | null = null
const listeners = new Set<() => void>()

/** Takes the engine's answer (only the known shapes); listeners hear of a change. */
export function setMachineVoiceDefaults(next: unknown): void {
  const n = (next && typeof next === 'object' ? next : {}) as Record<string, unknown>
  const setAt = typeof n.setAt === 'string' && Number.isFinite(Date.parse(n.setAt)) ? n.setAt : undefined
  const fresh: MachineVoiceDefaults = {
    ...(n.messageEngine === 'local' || n.messageEngine === 'elevenlabs' ? { messageEngine: n.messageEngine } : {}),
    ...(typeof n.messageModel === 'string' && n.messageModel ? { messageModel: n.messageModel } : {}),
    ...(setAt ? { setAt } : {}),
    ...(n.autoLocal === true ? { autoLocal: true } : {}),
  }
  const same = fresh.messageEngine === defaults.messageEngine && fresh.messageModel === defaults.messageModel
    && fresh.setAt === defaults.setAt && fresh.autoLocal === defaults.autoLocal
  if (same) return // a stable object between changes (useSyncExternalStore)
  defaults = fresh // assigned before any send waiting on this read resolves, so it gets this answer (Merge Kid, b6c7adc1)
  listeners.forEach(listener => listener())
}

/** Asks the engine now (one read at a time). After a failed read, again in 10 s, up to RETRIES times. */
export function refreshMachineVoiceDefaults(): Promise<boolean> {
  const d = deps ?? (deps = browserDeps())
  if (inFlight) return inFlight
  if (retryTimer !== null) { d.clearTimer(retryTimer); retryTimer = null }
  inFlight = (async () => {
    try {
      setMachineVoiceDefaults(await d.read())
      failures = 0
      return true
    } catch {
      failures += 1
      if (failures <= RETRIES) retryTimer = d.setTimer(() => { retryTimer = null; void refreshMachineVoiceDefaults() }, RETRY_MS)
      return false
    } finally {
      inFlight = null
    }
  })()
  return inFlight
}

function start(): void {
  if (started || typeof window === 'undefined') return
  started = true
  const d = deps ?? (deps = browserDeps())
  offConnect = d.onConnect(() => { failures = 0; void refreshMachineVoiceDefaults() })
  void refreshMachineVoiceDefaults()
}

/** The machine's defaults as known so far (a stable object between changes); the first read starts asking the engine. */
export function getMachineVoiceDefaults(): MachineVoiceDefaults {
  start()
  return defaults
}

/** When the machine's defaults were last set through the engine (ms), without asking it; 0 when not known. */
export function machineVoiceDefaultsSetAtMs(): number {
  const t = defaults.setAt ? Date.parse(defaults.setAt) : 0
  return Number.isFinite(t) ? t : 0
}

/** Before a send: asks the engine again, even when an answer is cached (the machine setting may have changed through the
 *  engine while this page stayed connected; Merge Kid's hold on b6c7adc1), and resolves with its answer, or after timeoutMs
 *  with what is known. */
export function machineVoiceDefaultsReady(timeoutMs = 1500): Promise<MachineVoiceDefaults> {
  start()
  if (typeof window === 'undefined') return Promise.resolve(defaults)
  const d = deps ?? (deps = browserDeps())
  return new Promise((resolve) => {
    let settled = false
    let handle: unknown = null
    const done = () => {
      if (settled) return
      settled = true
      if (handle !== null) d.clearTimer(handle)
      resolve(defaults)
    }
    handle = d.setTimer(done, timeoutMs)
    void refreshMachineVoiceDefaults().then(done, done)
  })
}

export function subscribeMachineVoiceDefaults(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Tests only: start over with these dependencies (null: the browser's own). */
export function resetMachineVoiceDefaultsForTests(next: MachineVoiceDefaultsDeps | null): void {
  if (retryTimer !== null && deps) deps.clearTimer(retryTimer)
  offConnect?.()
  deps = next
  defaults = {}
  started = false
  inFlight = null
  retryTimer = null
  failures = 0
  offConnect = null
  listeners.clear()
}
