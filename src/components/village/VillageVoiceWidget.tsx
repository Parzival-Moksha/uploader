'use client'

// ░▒▓ VOICE WIDGET — voice typing that goes with the owner ▓▒░
// Dictation (and a Scribe voice message) belongs to the agent, not to its panel: Esc closes the panel and the mic
// stays on, so the owner can run around the Oasis and keep talking. This small card at the top centre (it was bottom left, over
// the work clock) shows each one that is running: who it is for, how long, the last few words, Send and Stop.
//   Send: the draft (and any pictures waiting in the box) goes to the agent now; the mic stops.
//   Stop: the mic stops, the words stay in the agent's box; a voice message is kept as an unsent draft.
// Not shown for the agent whose panel is open: the panel shows all of it. Plain and clean on purpose: the
// Hipster skins it (data-voice-widget, data-part="…").

import { useEffect, useState, useSyncExternalStore } from 'react'

import { useOasisStore } from '../../store/oasisStore'
import { getAgentEngineClient } from '../../lib/agent-engine-client'
import {
  dictationVersion,
  lastWords,
  runningDictations,
  stopDictation,
  subscribeDictation,
  takeDraftForSend,
} from '../../lib/voice/village-dictation'
import { clearComposerPictures, getComposerPictures } from './ComposerPictures'
import { continueRecording, discardUnsent, formatClip, listenRecording, listeningTo, resendRecording, stopRecording, subscribeVoiceMessages, voiceMessageList, voiceMessagesVersion } from './VoiceMessage'
import { showNotice } from '../forge/GlobalNotice'
import { KitButton, useKitStyle } from '@/components/ui-kit'
import { withStudioTurns } from '../../lib/studio/studio-notes'

const TITLE_FONT = '"Arial Black", Impact, "Segoe UI Black", "Trebuchet MS", system-ui, "Apple Color Emoji", "Oasis Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'

/** Send what the agent's box holds (and its waiting pictures), from anywhere. */
export async function sendDraftFromWidget(agentId: string, name: string): Promise<void> {
  const pictures = getComposerPictures(agentId)
  const take = takeDraftForSend(agentId)
  const text = take.text.trim()
  if (!text && !pictures.length) {
    showNotice(`Nothing to send to ${name} yet.`, 'info', { hint: true })
    return
  }
  // The Studio stations he turned since his last message ride along when this is the Studio's villager (Tyler).
  const turns = withStudioTurns(name, text)
  try {
    await getAgentEngineClient().send(agentId, turns.text, undefined, pictures.length ? pictures.map(p => ({ data: p.data, mediaType: p.mediaType, name: p.name })) : undefined)
    take.sent()
    turns.sent()
    if (pictures.length) clearComposerPictures(agentId)
    showNotice(`Sent to ${name}.`, 'info', { hint: true })
  } catch (error) {
    showNotice(`Send failed (the words stay in ${name}'s box): ${error instanceof Error ? error.message : String(error)}`, 'error')
  }
}

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const timer = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(timer)
  }, [active])
  return now
}

const button = 'rounded-md border px-2.5 py-1 text-[11px] font-bold transition disabled:opacity-40'

export function VillageVoiceWidget() {
  useSyncExternalStore(subscribeDictation, dictationVersion, () => 0)
  useSyncExternalStore(subscribeVoiceMessages, voiceMessagesVersion, () => 0)
  const focusedId = useOasisStore(s => s.agentEngine.focusedAgentId)
  const kit = useKitStyle()
  const agents = useOasisStore(s => s.agentEngine.agents)
  // The md reader's mic (key md:<file>) shows in the reader itself and stops when it closes.
  const dictations = runningDictations().filter(d => d.agentId !== focusedId && !d.agentId.startsWith('md:'))
  // One cut off by a reload shows here even while its agent's panel is open (the reload brings the panel back too):
  // a card that says so, with Send, Listen and Discard, not only the small button in the panel.
  const messages = voiceMessageList().filter(m => m.agentId !== focusedId || (m.interrupted && m.phase === 'unsent'))
  const now = useNow(dictations.length + messages.length > 0)
  if (!dictations.length && !messages.length) return null
  const nameOf = (id: string) => agents[id]?.name || 'an agent'

  return (
    // Top centre, in the menus' own frame (the owner, 2 Dec: it drew over Mindcraft's small view bottom left; themed,
    // smaller, a better font, a bigger timer). On the HUD layer: Mindcraft and the agent panel are above it.
    <div data-voice-widget className="oasis-voice-widget pointer-events-none fixed left-1/2 top-3 z-[calc(var(--z-hud)_+_11)] flex w-[250px] -translate-x-1/2 flex-col gap-1.5 max-[700px]:left-auto max-[700px]:right-2 max-[700px]:top-[124px] max-[700px]:translate-x-0">
      {dictations.map(d => {
        const name = nameOf(d.agentId)
        const settling = d.phase === 'stopping'
        const words = lastWords(d.agentId, 10)
        return (
          <div key={`d-${d.agentId}`} data-voice-item="dictation" className="kit-panel pointer-events-auto px-2.5 py-2" data-kit-style={kit} data-compact>
            <div className="flex items-center gap-1.5">
              <span className={`h-2 w-2 shrink-0 rounded-full bg-rose-400 ${settling ? '' : 'animate-pulse'}`} style={{ boxShadow: `0 0 ${4 + Math.round(d.level * 18)}px #fb7185` }} />
              <span data-part="title" className="kit-label !mb-0 min-w-0 flex-1">{settling ? 'settling' : 'voice typing'}</span>
              <span data-part="timer" className="text-[22px] font-bold leading-none tabular-nums" style={{ color: '#fb7185' }}>{formatClip(now - d.startedAt)}</span>
            </div>
            <div data-part="name" className="mt-1 break-words text-center text-[15px] font-bold leading-tight">{name}</div>
            <div data-part="words" className="mt-1 min-h-[16px] line-clamp-2 break-words text-[11.5px] leading-snug text-white/85" title={words}>
              {words || <span className="text-white/45">{d.status || 'listening…'}</span>}
            </div>
            <div className="mt-2 flex justify-center gap-3">
              <KitButton variant="primary" data-part="send" onClick={() => void sendDraftFromWidget(d.agentId, name)} className="min-w-[84px]" title={`Send what you said to ${name} now`}>Send</KitButton>
              <KitButton data-part="stop" disabled={settling} onClick={() => stopDictation(d.agentId)} className="min-w-[84px]" title={`Stop the mic; the words stay in ${name}'s box`}>Stop</KitButton>
            </div>
          </div>
        )
      })}
      {messages.map(m => {
        const name = nameOf(m.agentId)
        const recording = m.phase === 'recording'
        const unsent = m.phase === 'unsent'
        return (
          <div key={`m-${m.agentId}`} data-voice-item="voice-message" className="kit-panel pointer-events-auto px-2.5 py-2" data-kit-style={kit} data-compact>
            <div className="flex items-center gap-1.5">
              <span className={`h-2 w-2 shrink-0 rounded-full ${recording ? 'animate-pulse bg-rose-400' : unsent ? 'bg-amber-300' : 'bg-sky-300'}`} />
              <span data-part="title" className="kit-label !mb-0 min-w-0 flex-1">
                {recording ? (m.takes > 1 ? 'recording on' : 'recording') : unsent ? (m.interrupted ? `interrupted ${new Date(m.firstStartedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'not sent') : 'sending'}
              </span>
              <span data-part="timer" className="text-[22px] font-bold leading-none tabular-nums" style={{ color: '#fb7185' }}>{formatClip(recording ? m.beforeMs + now - m.startedAt : m.durationMs)}</span>
            </div>
            <div data-part="name" className="mt-1 break-words text-center text-[15px] font-bold leading-tight">{name}</div>
            <div className="mt-2 flex flex-wrap justify-center gap-3">
              {recording && (
                <>
                  <KitButton variant="primary" data-part="send" onClick={() => stopRecording(m.agentId)} className="min-w-[84px]" title={`Send this voice message to ${name}`}>Send</KitButton>
                  <KitButton data-part="stop" onClick={() => stopRecording(m.agentId, { keep: true })} className="min-w-[84px]" title="Stop recording and keep it to send later">Stop</KitButton>
                </>
              )}
              {unsent && (
                <>
                  <KitButton variant="primary" data-part="send" onClick={() => resendRecording(m.agentId)}>Send</KitButton>
                  <KitButton data-part="listen" onClick={() => listenRecording(m.agentId)} title="Listen to it before sending">{listeningTo() === m.agentId ? 'Stop' : 'Listen'}</KitButton>
                  <KitButton data-part="continue" onClick={() => continueRecording(m.agentId)} title="Record on: both parts go together, in order, as one message">Continue</KitButton>
                  <KitButton data-part="discard" onClick={() => discardUnsent(m.agentId)} title="Throw this voice message away">Discard</KitButton>
                </>
              )}
              {!recording && !unsent && <span className="text-[11px] text-white/55">transcribing…</span>}
            </div>
          </div>
        )
      })}
    </div>
  )
}
