'use client'

// ░▒▓ VOICE WIDGET — voice typing that goes with the owner ▓▒░
// Dictation (and a Scribe voice message) belongs to the agent, not to its panel: Esc closes the panel and the mic
// stays on, so the owner can run around the Oasis and keep talking. This small card at the top centre (it was bottom left, over
// the work clock) shows each one that is running: who it is for, how long, the last few words, Send and Stop.
//   Send: the draft (and any pictures waiting in the box) goes to the agent now; the mic stops.
//   Stop: the mic stops, the words stay in the agent's box; a voice message is kept as an unsent draft.
// Not shown for the agent whose panel is open: the panel shows all of it. Plain and clean on purpose: the
// Hipster skins it (data-voice-widget, data-part="…").

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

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
import { continueRecording, discardTake, discardUnsent, formatClip, keepTake, listenRecording, listeningTo, resendRecording, sendTake, stopRecording, subscribeVoiceMessages, voiceMessageList, voiceMessagesVersion } from './VoiceMessage'
import { showNotice } from '../forge/GlobalNotice'
import { KitButton, useKitStyle } from '@/components/ui-kit'
import { withStudioTurns } from '../../lib/studio/studio-notes'
import { voiceFocusStep, type VoiceFocus, missionFileOf, missionLaneOf, missionTargetOf, missionTalkOf, missionTalkXp } from '../../lib/village/mission-voice'
import { setWorkFocus, workFocusNow } from './work-vow-client'
import { isMissionVoiceOpen, openMissionVoiceVersion, subscribeOpenMissionVoice } from '../../lib/village/open-mission-voice'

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

/** The mission card only. The agent's cards keep their own colours. One plate per kit, through data-kit-style. */
const MISSION_CARD_SKIN = `
[data-voice-widget="mission"] [data-part="name"] { font-family: Cinzel, Palatino, Georgia, serif; font-size: 18px; font-weight: 700; line-height: 1.15; max-width: 230px; }
[data-voice-widget="mission"] [data-part="timer"] { font-variant-numeric: tabular-nums; }
[data-voice-widget="mission"] [data-part="xp"] { font-size: 16px; font-weight: 700; letter-spacing: 0.03em; }
[data-voice-widget="mission"] .mv-mic { width: 8px; height: 8px; border-radius: 999px; flex: none; }
[data-voice-widget="mission"][data-kit-style="glass"] [data-part="name"] { color: #f4fbff; }
[data-voice-widget="mission"][data-kit-style="glass"] [data-part="timer"] { color: #d7f4ff; }
[data-voice-widget="mission"][data-kit-style="glass"] [data-part="xp"] { color: #fff3c4; }
[data-voice-widget="mission"][data-kit-style="glass"] [data-part="words"] { color: rgba(244,251,255,0.84); }
[data-voice-widget="mission"][data-kit-style="glass"] .mv-quiet { color: rgba(244,251,255,0.5); }
[data-voice-widget="mission"][data-kit-style="glass"] .mv-mic { background: #9ae6ff; box-shadow: 0 0 8px #9ae6ff; }
[data-voice-widget="mission"][data-kit-style="forged"] [data-part="name"] { color: #f1dca8; }
[data-voice-widget="mission"][data-kit-style="forged"] [data-part="timer"] { color: #efe6d2; }
[data-voice-widget="mission"][data-kit-style="forged"] [data-part="xp"] { color: #ffe7a3; }
[data-voice-widget="mission"][data-kit-style="forged"] [data-part="words"] { color: rgba(239,230,210,0.82); }
[data-voice-widget="mission"][data-kit-style="forged"] .mv-quiet { color: rgba(239,230,210,0.5); }
[data-voice-widget="mission"][data-kit-style="forged"] .mv-mic { background: #e3c27a; box-shadow: 0 0 8px #e3c27a; }
[data-voice-widget="mission"][data-kit-style="parchment"] [data-part="name"] { color: #3f270c; }
[data-voice-widget="mission"][data-kit-style="parchment"] [data-part="timer"] { color: #5a3814; }
[data-voice-widget="mission"][data-kit-style="parchment"] [data-part="xp"] { color: #8a3d12; }
[data-voice-widget="mission"][data-kit-style="parchment"] [data-part="words"] { color: rgba(63,39,12,0.82); }
[data-voice-widget="mission"][data-kit-style="parchment"] .mv-quiet { color: rgba(63,39,12,0.5); }
[data-voice-widget="mission"][data-kit-style="parchment"] .mv-mic { background: #8a3d12; box-shadow: 0 0 6px rgba(138,61,18,0.45); }
[data-voice-widget="mission"][data-kit-style="terminal"] [data-part="name"] { color: #4ade80; font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace; }
[data-voice-widget="mission"][data-kit-style="terminal"] [data-part="timer"] { color: #dcfce7; }
[data-voice-widget="mission"][data-kit-style="terminal"] [data-part="xp"] { color: #fbbf24; }
[data-voice-widget="mission"][data-kit-style="terminal"] [data-part="words"] { color: #b8f8c8; }
[data-voice-widget="mission"][data-kit-style="terminal"] .mv-quiet { color: rgba(134,239,172,0.58); }
[data-voice-widget="mission"][data-kit-style="terminal"] .mv-mic { background: #4ade80; box-shadow: 0 0 8px #4ade80; }
[data-mindcraft="voice-message"] button { border-color: rgba(227,194,122,0.8) !important; background: rgba(28,22,14,0.9) !important; color: #f1dca8 !important; font-family: Cinzel, Palatino, Georgia, serif; letter-spacing: 0.04em; }
[data-mindcraft="voice-message"] button[aria-pressed="true"] { background: rgba(245,158,11,0.42) !important; color: #fff6d8 !important; }
`
let missionSkinIn = false
function useMissionCardSkin(): void {
  useEffect(() => {
    if (missionSkinIn || typeof document === 'undefined') return
    const style = document.createElement('style')
    style.dataset.voiceSkin = 'mission'
    style.textContent = MISSION_CARD_SKIN
    document.head.appendChild(style)
    missionSkinIn = true
  }, [])
}

export function VillageVoiceWidget() {
  useMissionCardSkin()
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
  // Talking into a mission books his seconds on it, Mindcraft open or not (the ledger design: talking into a mission
  // counts like looking at it). Only when nothing else holds his focus, and only the focus this widget took is let go.
  const talkKey = dictations.find(d => missionFileOf(d.agentId))?.agentId || ''
  const talking = missionFileOf(talkKey)
  const talkLane = talking ? missionLaneOf(talkKey) : null
  const tookFocus = useRef<VoiceFocus | null>(null)
  useEffect(() => {
    const step = voiceFocusStep(workFocusNow(), tookFocus.current, talking && talkLane ? { file: talking, lane: talkLane } : null)
    tookFocus.current = step.took
    if (step.set !== undefined) setWorkFocus({ agent: null, mission: step.set?.file || null, ...(step.set ? { lane: step.set.lane } : {}) })
  }, [talking, talkLane, now])
  if (!dictations.length && !messages.length) return null

  return (
    // Top centre, in the menus' own frame (the owner, 2 Dec: it drew over Mindcraft's small view bottom left; themed,
    // smaller, a better font, a bigger timer). On the HUD layer: Mindcraft and the agent panel are above it.
    <div data-voice-widget className="oasis-voice-widget pointer-events-none fixed left-1/2 top-3 z-[calc(var(--z-hud)_+_11)] flex w-[250px] -translate-x-1/2 flex-col gap-1.5 max-[700px]:left-auto max-[700px]:right-2 max-[700px]:top-[calc(var(--oasis-mobile-top-right-clear,60px)+28px)] max-[700px]:translate-x-0">
      <VoiceCards dictations={dictations} messages={messages} now={now} kit={kit} agents={agents} />
    </div>
  )
}

/**
 * Mindcraft's own cards (the owner, 13 Dec: does closing a mission lose the voice note running into it?). Closing a
 * mission's thread never stops its mic or its voice message, but the HUD card sits under the Mindcraft window, so
 * from there it looked gone. Inside the window, top centre: each mission mic or voice message still running or not
 * sent, with Send and Stop, except the one whose thread is open (the thread shows its own).
 */
export function MindcraftVoiceCards() {
  useMissionCardSkin()
  useSyncExternalStore(subscribeDictation, dictationVersion, () => 0)
  useSyncExternalStore(subscribeVoiceMessages, voiceMessagesVersion, () => 0)
  useSyncExternalStore(subscribeOpenMissionVoice, openMissionVoiceVersion, () => 0)
  const kit = useKitStyle()
  const agents = useOasisStore(s => s.agentEngine.agents)
  const away = (key: string) => Boolean(missionFileOf(key)) && !isMissionVoiceOpen(key)
  const dictations = runningDictations().filter(d => away(d.agentId))
  const messages = voiceMessageList().filter(m => away(m.agentId))
  const now = useNow(dictations.length + messages.length > 0)
  if (!dictations.length && !messages.length) return null
  return (
    <div data-mindcraft="voice-cards" className="pointer-events-none absolute left-1/2 top-9 z-20 flex w-[250px] -translate-x-1/2 flex-col gap-1.5">
      <VoiceCards dictations={dictations} messages={messages} now={now} kit={kit} agents={agents} />
    </div>
  )
}

type Dictations = ReturnType<typeof runningDictations>
type Messages = ReturnType<typeof voiceMessageList>
type Agents = ReturnType<typeof useOasisStore.getState>['agentEngine']['agents']

function VoiceCards({ dictations, messages, now, kit, agents }: { dictations: Dictations; messages: Messages; now: number; kit: ReturnType<typeof useKitStyle>; agents: Agents }) {
  // A mission's voice message (mission:<file>) shows the mission's title where an agent's name goes.
  const nameOf = (id: string) => { const file = missionFileOf(id); return file ? (missionTalkOf(missionTargetOf(id) || file)?.title || file.replace(/\.md$/i, '')) : agents[id]?.name || 'an agent' }
  return (
    <>
      {dictations.map(d => {
        const missionFile = missionFileOf(d.agentId)
        if (missionFile) {
          // A mission's box (mission:<file>): its title where an agent's name goes, wrapped at the card's width, and
          // the XP this talk earns beside the timer (Hipster skins data-voice-widget="mission").
          const talk = missionTalkOf(missionTargetOf(d.agentId) || missionFile)
          const settling = d.phase === 'stopping'
          const words = lastWords(d.agentId, 10)
          const ms = now - d.startedAt
          return (
            <div key={`d-${d.agentId}`} data-voice-item="dictation" data-voice-widget="mission" className="kit-panel pointer-events-auto px-2.5 py-2" data-kit-style={kit} data-compact>
              <div className="flex items-center gap-1.5">
                <span className={`mv-mic ${settling ? '' : 'animate-pulse'}`} />
                <span data-part="title" className="kit-label !mb-0 min-w-0 flex-1">{settling ? 'settling' : 'mission'}</span>
                <span data-part="timer" className="text-[22px] font-bold leading-none tabular-nums">{formatClip(ms)}</span>
                <span data-part="xp" className="font-bold leading-none tabular-nums" title="XP this talk earns: minutes × the mission's multiplier × your valor">+{missionTalkXp(ms, talk).toFixed(1)}</span>
              </div>
              <div data-part="name" className="mx-auto mt-1 max-w-[230px] break-words text-center leading-tight">{talk?.title || missionFile.replace(/\.md$/i, '')}</div>
              <div data-part="words" className="mt-1 min-h-[16px] line-clamp-2 break-words text-[11.5px] leading-snug" title={words}>
                {words || <span className="mv-quiet">{d.status || 'listening…'}</span>}
              </div>
              <div className="mt-2 flex justify-center gap-3">
                <KitButton data-part="stop" disabled={settling} onClick={() => stopDictation(d.agentId)} className="min-w-[84px]" title="Stop the mic; the words stay in the mission's box in Mindcraft">Stop</KitButton>
              </div>
            </div>
          )
        }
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
        const mission = Boolean(missionFileOf(m.agentId))
        const name = nameOf(m.agentId)
        const recording = m.phase === 'recording'
        const unsent = m.phase === 'unsent'
        return (
          <div key={`m-${m.id}`} data-voice-item="voice-message" {...(mission ? { 'data-voice-widget': 'mission' } : {})} className="kit-panel pointer-events-auto px-2.5 py-2" data-kit-style={kit} data-compact>
            <div className="flex items-center gap-1.5">
              <span className={mission ? `mv-mic ${recording ? 'animate-pulse' : ''}` : `h-2 w-2 shrink-0 rounded-full ${recording ? 'animate-pulse bg-rose-400' : unsent ? 'bg-amber-300' : 'bg-sky-300'}`} />
              <span data-part="title" className="kit-label !mb-0 min-w-0 flex-1">
                {recording ? (m.takes > 1 ? 'recording on' : 'recording') : unsent ? (m.interrupted ? `interrupted ${new Date(m.firstStartedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'not sent') : 'sending'}
              </span>
              <span data-part="timer" className="text-[22px] font-bold leading-none tabular-nums" style={mission ? undefined : { color: '#fb7185' }}>{formatClip(recording ? m.beforeMs + now - m.startedAt : m.durationMs)}</span>
            </div>
            <div data-part="name" className={mission ? 'mx-auto mt-1 max-w-[230px] break-words text-center leading-tight' : 'mt-1 break-words text-center text-[15px] font-bold leading-tight'}>{name}</div>
            {m.mic && <div data-part="mic" className={mission ? 'mv-quiet mt-0.5 truncate text-center text-[10.5px]' : 'mt-0.5 truncate text-center text-[10.5px] text-white/60'} title={`Recorded on ${m.mic}`}>{m.mic}</div>}
            <div className="mt-2 flex flex-wrap justify-center gap-3">
              {recording && m.owner !== 'desktop' && (
                <>
                  <KitButton variant="primary" data-part="send" onClick={() => sendTake({ id: m.id, agentId: m.agentId, owner: m.owner })} className="min-w-[84px]" title={`Send this voice message to ${name}`}>Send</KitButton>
                  <KitButton data-part="stop" onClick={() => keepTake({ id: m.id, agentId: m.agentId, owner: m.owner })} className="min-w-[84px]" title="Stop recording and keep it to send later">Stop</KitButton>
                </>
              )}
              {unsent && m.owner !== 'desktop' && (
                <>
                  <KitButton variant="primary" data-part="send" onClick={() => sendTake({ id: m.id, agentId: m.agentId, owner: m.owner })}>Send</KitButton>
                  <KitButton data-part="discard" onClick={() => discardTake({ id: m.id, agentId: m.agentId, owner: m.owner })} title="Throw this voice message away">Discard</KitButton>
                </>
              )}
              {recording && m.owner === 'desktop' && (
                <>
                  <KitButton variant="primary" data-part="send" onClick={() => stopRecording(m.agentId)} className="min-w-[84px]" title={`Send this voice message to ${name}`}>Send</KitButton>
                  <KitButton data-part="stop" onClick={() => stopRecording(m.agentId, { keep: true })} className="min-w-[84px]" title="Stop recording and keep it to send later">Stop</KitButton>
                </>
              )}
              {unsent && m.owner === 'desktop' && (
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
    </>
  )
}
