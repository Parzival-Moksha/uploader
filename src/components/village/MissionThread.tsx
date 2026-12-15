'use client'

import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { dictationVersion, dictationView, setDraftText, subscribeDictation, takeDraftForSend, toggleDictation } from '../../lib/voice/village-dictation'
import { missionVoiceKey, rememberMissionTalk } from '../../lib/village/mission-voice'
import type { MissionLane } from '../../lib/village/mission-list'
import { VoiceMessageButton } from './VoiceMessage'
import { openMissionVoice } from '../../lib/village/open-mission-voice'
import { MindcraftWindowScope } from './mindcraft-window-scope'
import {
  isMissionSendInFlight, postMissionThreadMessage, sendStateVersion, subscribeSendState, type MissionThreadEntry,
} from './mission-thread-client'

export { clearMissionSendStateForTest, isMissionSendInFlight, postMissionThreadMessage } from './mission-thread-client'

export function withoutMissionThread(markdown: string): string {
  const lines = markdown.split('\n')
  const start = lines.findIndex(line => /^##\s+Thread\s*$/i.test(line))
  if (start < 0) return markdown
  let end = start + 1
  while (end < lines.length && !/^#{1,2}\s/.test(lines[end])) end++
  return [...lines.slice(0, start), ...lines.slice(end)].join('\n')
}

/** A Send appends a conversation turn; completion is a separate agent/owner decision. */
export function MissionThread({ lane, mission, valor = 1, onSent }: { lane: MissionLane; mission: { file: string; title: string; priority: number | null; markdown: string }; valor?: number; onSent?: (holder?: 'carbon' | 'silicon') => void }) {
  const target = lane === 'carbon' ? mission.file : `silicon:${mission.file}`
  const voiceKey = missionVoiceKey(target)
  useSyncExternalStore(subscribeDictation, dictationVersion, () => 0)
  useSyncExternalStore(subscribeSendState, sendStateVersion, () => 0)
  const voice = dictationView(voiceKey)
  // Open: Mindcraft's voice cards leave this mission's mic and voice message to the thread (closing it shows them there).
  // Only a thread shown inside the Mindcraft window hides that window's card for its recording (an agent panel's thread
  // underneath does not: the popup would show neither).
  const inMindcraftWindow = useContext(MindcraftWindowScope)
  useEffect(() => (inMindcraftWindow ? openMissionVoice(voiceKey) : undefined), [inMindcraftWindow, voiceKey])
  const [thread, setThread] = useState<MissionThreadEntry[]>([])
  const [holder, setHolder] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const request = useRef(0)
  const threadBox = useRef<HTMLDivElement>(null)
  const atBottom = useRef(true)
  const identity = `${lane}:${mission.file}`
  const active = useRef(identity)
  active.current = identity
  const busy = isMissionSendInFlight(identity)
  const prevBusy = useRef(busy)
  const handledByMount = useRef(false)
  const load = useCallback(async () => {
    const version = ++request.current
    try {
      const response = await fetch(`/api/village/mission-thread?lane=${lane}&file=${encodeURIComponent(mission.file)}`, { cache: 'no-store' })
      const data = await response.json()
      if (response.ok && active.current === identity && request.current === version) { setThread(data.thread || []); setHolder(data.holder || '') }
    } catch { /* the Send retains a visible error if the route is unavailable */ }
  }, [lane, mission.file, identity])
  useEffect(() => { request.current++; handledByMount.current = false; atBottom.current = true; setError(''); setNotice(''); setThread([]); setHolder('') }, [load])
  useEffect(() => { void load() }, [mission.markdown, load])
  useEffect(() => {
    if (prevBusy.current && !busy && !handledByMount.current) void load()
    if (!busy) handledByMount.current = false
    prevBusy.current = busy
  }, [busy, load])
  useLayoutEffect(() => { if (atBottom.current && threadBox.current) threadBox.current.scrollTop = threadBox.current.scrollHeight }, [thread])
  useEffect(() => { rememberMissionTalk(target, { title: mission.title, priority: mission.priority, valor }) }, [target, mission.title, mission.priority, valor])
  const send = async () => {
    if (isMissionSendInFlight(identity)) return
    handledByMount.current = true
    request.current++
    setError('')
    const result = await postMissionThreadMessage({ lane, file: mission.file, takeDraft: () => takeDraftForSend(voiceKey) })
    if (result.skipped) { handledByMount.current = false; return }
    if (active.current !== identity) return
    if (result.ok) {
      request.current++
      atBottom.current = true
      setThread(result.thread || [])
      setHolder(result.holder || '')
      setNotice(result.told || 'Sent')
      onSent?.(result.holder)
    } else if (result.error) {
      setError(result.error)
    }
  }
  return <section data-mindcraft="mission-thread" data-lane={lane} className="flex min-h-0 shrink-0 flex-col gap-1 border-t border-white/15 pt-2" style={{ maxHeight: 'max(148px, 55%)' }} onKeyDown={event => { if (event.key !== 'Escape') event.stopPropagation() }}>
    <div className="flex shrink-0 items-center justify-between text-[13px] text-white/60"><span>Conversation{holder === 'silicon' ? ' · with the agents' : holder === 'carbon' ? ' · with you' : ''}</span><button type="button" onClick={() => void load()}>Refresh</button></div>
    {!!thread.length && <div ref={threadBox} data-mindcraft="mission-thread-log" onScroll={event => { const box = event.currentTarget; atBottom.current = box.scrollHeight - box.scrollTop - box.clientHeight < 24 }} className="min-h-0 overflow-y-auto overscroll-contain space-y-2 py-1 text-[15px]" style={{ maxHeight: 'min(16vh,160px)' }}>{thread.map((entry, i) => <div key={`${entry.at}:${i}`} className={entry.owner ? 'border-l-2 border-amber-200/50 pl-2' : 'border-l-2 border-sky-200/40 pl-2'}><div className="text-[12px] text-white/50">{entry.who} · {entry.at}</div><div className="whitespace-pre-wrap break-words">{entry.text}</div></div>)}</div>}
    <div className="flex min-w-0 shrink-0 flex-wrap items-end gap-2">
      <textarea aria-label="Message this mission" placeholder="Type or voice-type a message" rows={2} value={voice.text} disabled={busy} onChange={event => setDraftText(voiceKey, event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send() } }} className="mc-field mc-input min-w-[140px] flex-1 resize-none px-2 py-1.5 text-[16px]" />
      {voice.supported && <button type="button" onClick={() => toggleDictation(voiceKey)} className="mc-field shrink-0 px-2 py-2 text-[13px]" aria-label={voice.listening ? 'Stop voice typing' : 'Voice type'}>{voice.listening ? 'Stop mic' : 'Voice type'}</button>}
      <VoiceMessageButton agentId={voiceKey} />
      <button type="button" disabled={busy || !voice.text.trim()} onClick={() => void send()} className="mc-btn shrink-0" style={{ width: 'auto', padding: '10px 16px' }} data-mindcraft="mission-send">{busy ? 'Sending…' : 'Send'}</button>
    </div>
    {notice && <span className="text-[12px] text-white/60" role="status">{notice}</span>}
    {error && <span className="text-[13px] text-rose-200" role="alert">{error}</span>}
  </section>
}
