'use client'

// Applies the voice plate's decisions to the desktop's own dictation and voice messages.
// One store, outside the mesh, so A can start the typing before the plate has drawn.
// The grip path records nothing.

import { beginTake, keepTake, sendTake, voiceMessageList, type TakeHandle } from '@/components/village/VoiceMessage'
import { useOasisStore } from '@/store/oasisStore'
import { dictationView, stopDictation, toggleDictation } from '@/lib/voice/village-dictation'
import { sendDraftFromWidget } from '@/components/village/VillageVoiceWidget'
import {
  vrVoicePanelStep,
  VR_VOICE_PANEL_CLOSED,
  type VrVoicePanelEffect,
  type VrVoicePanelInput,
  type VrVoicePanelState,
} from '@/lib/vr/vr-panel-voice'

type Listener = () => void

const listeners = new Set<Listener>()
let state: VrVoicePanelState = { ...VR_VOICE_PANEL_CLOSED }
let version = 0
/** True from the press until the take is listed or the microphone refuses. Stops a second take starting. */
let arming = false

function emit(): void {
  version += 1
  for (const listener of listeners) listener()
}

export function vrVoicePanelSnapshot(): VrVoicePanelState {
  return state
}

export function vrVoicePanelVersion(): number {
  return version
}

export function subscribeVrVoicePanel(listener: Listener): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function liveTake(agentId: string | null): TakeHandle | null {
  if (!agentId) return null
  const row = voiceMessageList().find(r => r.agentId === agentId && r.owner !== 'desktop' && r.phase === 'recording')
  return row ? { id: row.id, agentId: row.agentId, owner: row.owner } : null
}

function withLiveRecording(base: VrVoicePanelState): VrVoicePanelState {
  return { ...base, recording: arming || liveTake(base.agentId) !== null }
}

export function vrVoicePanelWaiting(): boolean {
  return arming
}

function run(effect: VrVoicePanelEffect, agentId: string | null): void {
  if (effect === 'start-typing' && agentId) {
    const view = dictationView(agentId)
    if (!view.listening && !view.settling) toggleDictation(agentId)
    return
  }
  if (effect === 'stop-typing' && agentId) {
    stopDictation(agentId)
    return
  }
  if (effect === 'begin-take' && agentId) {
    if (arming || liveTake(agentId)) return
    arming = true
    try {
      const pending = beginTake(agentId, 'xr-panel')
      void pending.started.finally(() => {
        arming = false
        emit()
      })
    } catch {
      arming = false
    }
    return
  }
  const take = liveTake(agentId)
  if (effect === 'send-take' && take) sendTake(take)
  else if (effect === 'keep-take' && take) keepTake(take)
  else if (effect === 'send-words' && agentId) {
    const name = useOasisStore.getState().agentEngine.agents[agentId]?.name || 'the agent'
    void sendDraftFromWidget(agentId, name)
  }
}

export function vrVoicePanelAct(input: VrVoicePanelInput): VrVoicePanelState {
  const next = vrVoicePanelStep(withLiveRecording(state), input)
  state = next.state
  for (const effect of next.effects) run(effect, state.agentId)
  state = { ...state, recording: liveTake(state.agentId) !== null }
  emit()
  return state
}

/** Right-hand A: open the plate and start live voice typing when this agent's dictation is idle. */
export function vrVoicePanelPressA(agentId: string | null): { open: boolean; startTyping: boolean } {
  const phase = agentId ? dictationView(agentId).phase : 'idle'
  const busy = phase === 'starting' || phase === 'listening' || phase === 'stopping'
  const next = vrVoicePanelAct({ kind: 'a', agentId, phase })
  return { open: next.open, startTyping: next.typing && !busy && next.agentId === agentId }
}

/** The grip does not record and does not open the plate. */
export function vrVoicePanelPressGrip(): { record: false } {
  vrVoicePanelAct({ kind: 'grip' })
  return { record: false }
}

export function vrVoicePanelPress(id: 'record' | 'send-take' | 'keep-take' | 'stop-typing' | 'send-words' | 'close'): void {
  const kind: VrVoicePanelInput['kind'] = id === 'close' ? 'close'
    : id === 'record' ? 'record'
    : id === 'send-take' ? 'send-take'
    : id === 'keep-take' ? 'keep-take'
    : id === 'send-words' ? 'send-words'
    : 'stop-typing'
  vrVoicePanelAct({ kind })
}
