// The headset voice plate's decisions (VR Panel). A scene mesh draws the result.
// This file does not start a microphone and does not know about controllers.
// A opens the plate and starts live voice typing when that agent's dictation is idle.
// A mic that is starting, listening, or settling is left alone. The grip never records.
// B is not an opener. OasisVR is the only place those buttons are read, and this file is not it.

import { vrClock } from '@/lib/vr/vr-voice-view'

export interface VrVoicePanelState {
  open: boolean
  agentId: string | null
  /** Live voice typing is on for agentId. Closing the plate does not turn it off. */
  typing: boolean
  /** A voice-message take is recording. The grip cannot set this. */
  recording: boolean
}

export const VR_VOICE_PANEL_CLOSED: VrVoicePanelState = {
  open: false,
  agentId: null,
  typing: false,
  recording: false,
}

export type VrVoicePanelEffect =
  | 'start-typing'
  | 'stop-typing'
  | 'begin-take'
  | 'send-take'
  | 'keep-take'
  | 'send-words'

/** The shared dictation's phase. A trusts this, not the plate's remembered typing flag. */
export type VrVoiceDictationPhase = 'idle' | 'starting' | 'listening' | 'stopping'

export type VrVoicePanelInput =
  | { kind: 'a'; agentId: string | null; phase: VrVoiceDictationPhase }
  | { kind: 'grip' }
  | { kind: 'b' }
  | { kind: 'close' }
  | { kind: 'record' }
  | { kind: 'send-take' }
  | { kind: 'keep-take' }
  | { kind: 'send-words' }
  | { kind: 'stop-typing' }

export interface VrVoicePanelStep {
  state: VrVoicePanelState
  effects: VrVoicePanelEffect[]
}

/** Right-hand A, the grip, B, and the plate's own buttons. Same state in, same step out. */
export function vrVoicePanelStep(state: VrVoicePanelState, input: VrVoicePanelInput): VrVoicePanelStep {
  if (input.kind === 'a') {
    if (!input.agentId) return { state, effects: [] }
    // The target's phase is the mic. A closed plate or another agent does not start a busy one.
    return {
      state: { ...state, open: true, agentId: input.agentId, typing: true },
      effects: input.phase === 'idle' ? ['start-typing'] : [],
    }
  }
  // The grip is not a record button. It does not open the plate and it does not start a take.
  if (input.kind === 'grip' || input.kind === 'b') return { state, effects: [] }
  if (input.kind === 'close') return { state: { ...state, open: false }, effects: [] }
  if (input.kind === 'record') {
    if (!state.agentId || state.recording) return { state, effects: [] }
    return { state: { ...state, recording: true }, effects: ['begin-take'] }
  }
  if (input.kind === 'send-take') {
    if (!state.recording) return { state, effects: [] }
    return { state: { ...state, recording: false }, effects: ['send-take'] }
  }
  if (input.kind === 'keep-take') {
    if (!state.recording) return { state, effects: [] }
    return { state: { ...state, recording: false }, effects: ['keep-take'] }
  }
  if (input.kind === 'send-words') {
    if (!state.agentId) return { state, effects: [] }
    return { state, effects: ['send-words'] }
  }
  if (!state.typing) return { state, effects: [] }
  return { state: { ...state, typing: false }, effects: ['stop-typing'] }
}

/** Whole seconds of a take, including pieces already kept on this same take. */
export function vrRecordingSeconds(beforeMs: number, startedAt: number, now: number): number {
  const elapsed = (Number.isFinite(beforeMs) ? beforeMs : 0) + Math.max(0, now - startedAt)
  if (!Number.isFinite(elapsed)) return 0
  return Math.max(0, Math.floor(elapsed / 1000))
}

/** The big count is whole seconds. The clock beside it is the desktop's m:ss. */
export function vrVoicePanelClockLabel(seconds: number): { count: string; clock: string } {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  return { count: `${s} s`, clock: vrClock(s * 1000) }
}

/**
 * Where the plate sits: `distance` metres along the head's level forward.
 * Pitch is dropped, same as the headset's other panel, so looking down does not lower it.
 * `forward` is the head's look direction (camera local -z in world), not a yaw angle.
 */
export function vrVoicePanelPosition(
  head: { x: number; y: number; z: number },
  forward: { x: number; y: number; z: number },
  distance = 2.2,
): { x: number; y: number; z: number } {
  const span = Number.isFinite(distance) && distance > 0 ? distance : 2.2
  const x = Number.isFinite(forward.x) ? forward.x : 0
  const z = Number.isFinite(forward.z) ? forward.z : 0
  const len = Math.hypot(x, z)
  if (len < 1e-6) return { x: head.x, y: head.y, z: head.z - span }
  return { x: head.x + (x / len) * span, y: head.y, z: head.z + (z / len) * span }
}
