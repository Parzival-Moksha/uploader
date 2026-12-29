'use client'

import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { dictationVersion, dictationView, setDraftText, stopDictation, subscribeDictation, takeDraftForSend, toggleDictation } from '../../lib/voice/village-dictation'
import { matchesControl } from '../../lib/controls/keybindings'
import { missionFinished } from '../../lib/village/mission-completion'
import { headOf } from '../../lib/village/mission-status'
import { missionVoiceKey, rememberMissionTalk } from '../../lib/village/mission-voice'
import type { MissionLane } from '../../lib/village/mission-list'
import { VoiceMessageButton, voiceMessageList } from './VoiceMessage'
import { MissionClose } from './MissionClose'
import { showNotice } from '../forge/GlobalNotice'
import { refreshWorkVow } from './work-vow-client'
import { openMissionVoice } from '../../lib/village/open-mission-voice'
import { MindcraftWindowScope } from './mindcraft-window-scope'
import {
  finishMission, isFinishingMission, isMissionSendInFlight, postMissionThreadMessage, sendStateVersion, subscribeSendState, type MissionThreadEntry,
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

export function MissionReopened({ markdown }: { markdown: string }) {
  const reason = headOf(markdown).reopened
  return reason ? <div data-mindcraft="mission-reopened" className="shrink-0 break-words rounded border border-amber-300/35 bg-amber-300/10 px-3 py-2 text-[15px] text-amber-100"><strong>Reopened</strong> · {reason}</div> : null
}

/** What Done will do, on its button. `takesWords` comes from the server, which decides it by the check Done itself makes. */
export function doneHint({ finished, draft, takesWords }: { finished: boolean; draft: string; takesWords: boolean }): string {
  if (finished) return 'Already finished'
  if (draft.trim()) return 'Send these words and finish the mission'
  return takesWords ? 'Finish, and take your last message as the answer' : 'Finish without sending an answer'
}

/** Enter and Send talk. Done finishes with the words in the box. X only leaves. */
export function MissionThread({ lane, mission, valor = 1, onSent, onClose, beforeDone }: {
  lane: MissionLane
  mission: { file: string; title: string; priority: number | null; markdown: string }
  valor?: number
  onSent?: (holder?: 'carbon' | 'silicon') => void
  onClose?: () => void
  beforeDone?: () => Promise<string>
}) {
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
  const [takesWords, setTakesWords] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const request = useRef(0)
  const threadBox = useRef<HTMLDivElement>(null)
  const atBottom = useRef(true)
  const identity = `${lane}:${mission.file}`
  const active = useRef(identity)
  useLayoutEffect(() => {
    active.current = identity
    return () => { active.current = '' }
  }, [identity])
  const busy = isMissionSendInFlight(identity)
  const finishing = isFinishingMission(identity)
  const finished = useMemo(() => missionFinished(lane, mission.markdown), [lane, mission.markdown])
  const unconfirmed = finished && headOf(mission.markdown)['done-delivery'] === 'pending'
  const untold = !unconfirmed && !busy && !!headOf(mission.markdown)['send-waiting']
  const prevBusy = useRef(busy)
  const handledByMount = useRef(false)
  const load = useCallback(async () => {
    const version = ++request.current
    try {
      const response = await fetch(`/api/village/mission-thread?lane=${lane}&file=${encodeURIComponent(mission.file)}`, { cache: 'no-store' })
      const data = await response.json()
      if (response.ok && active.current === identity && request.current === version) { setThread(data.thread || []); setHolder(data.holder || ''); setTakesWords(data.takesWords === true) }
    } catch { /* the Send retains a visible error if the route is unavailable */ }
  }, [lane, mission.file, identity])
  useEffect(() => { request.current++; handledByMount.current = false; atBottom.current = true; setError(''); setNotice(''); setThread([]); setHolder(''); setTakesWords(false) }, [load])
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
    if (result.ok) onSent?.(result.holder)
    if (active.current !== identity) return
    if (result.ok) {
      request.current++
      atBottom.current = true
      setThread(result.thread || [])
      setHolder(result.holder || '')
      setTakesWords(result.takesWords === true)
      setNotice(result.told || 'Sent')
    } else if (result.error) {
      setError(result.error)
    }
  }
  const done = async () => {
    if (finished || isMissionSendInFlight(identity)) return
    // A recorded voice message has its own transcription and Send. Don't finish under its feet.
    if (voiceMessageList().some(r => r.agentId === voiceKey && r.phase !== 'unsent')) {
      setError('Finish the voice message first.')
      return
    }
    setError('')
    setNotice('')
    const result = await finishMission({ lane, file: mission.file, expected: beforeDone ?? mission.markdown, takeDraft: () => takeDraftForSend(voiceKey) })
    if (result.warning) showNotice(result.warning, 'error')
    if (result.stale) void refreshWorkVow()
    // Re-read even if X was pressed during the request. Never close a newer view.
    if (result.ok || result.stale) onSent?.()
    if (active.current !== identity) {
      if (result.error) showNotice(result.error, 'error')
      return
    }
    if (result.ok) onClose?.()
    else if (result.error) setError(result.error)
  }
  return <section data-mindcraft="mission-thread" data-lane={lane} className="flex min-h-0 shrink-0 flex-col gap-1 overflow-y-auto border-t border-white/15 pt-2" style={{ maxHeight: 'max(148px, 55%)' }} onKeyDown={event => { if (event.key !== 'Escape') event.stopPropagation() }}>
    <div className="flex shrink-0 items-center justify-between text-[13px] text-white/60"><span>Conversation{holder === 'silicon' ? ' · with the agents' : holder === 'carbon' ? ' · with you' : ''}</span><button type="button" onClick={() => void load()}>Refresh</button></div>
    {unconfirmed && <span className="text-[13px] text-amber-200" role="status">Done saved. Agent delivery unconfirmed.</span>}
    {untold && <span className="text-[13px] text-amber-200" role="status">Your words are saved here, but the agent may not have been told.</span>}
    {!!thread.length && <div ref={threadBox} data-mindcraft="mission-thread-log" onScroll={event => { const box = event.currentTarget; atBottom.current = box.scrollHeight - box.scrollTop - box.clientHeight < 24 }} className="min-h-0 overflow-y-auto overscroll-contain space-y-2 py-1 text-[15px]" style={{ maxHeight: 'min(16vh,160px)' }}>{thread.map((entry, i) => <div key={`${entry.at}:${i}`} className={entry.owner ? 'border-l-2 border-amber-200/50 pl-2' : 'border-l-2 border-sky-200/40 pl-2'}><div className="text-[12px] text-white/50">{entry.who} · {entry.at}</div><div className="whitespace-pre-wrap break-words">{entry.text}</div></div>)}</div>}
    <div className="flex min-w-0 shrink-0 flex-wrap items-center gap-1">
      <textarea aria-label="Message this mission" placeholder="Type or voice-type a message" rows={2} value={voice.text} disabled={busy} onChange={event => setDraftText(voiceKey, event.target.value)} onKeyDown={event => {
        if (voice.listening && matchesControl(event.code, 'talk') && !event.ctrlKey && !event.altKey && !event.metaKey) {
          event.preventDefault()
          stopDictation(voiceKey)
        } else if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
          event.preventDefault()
          void send()
        }
      }} className="mc-field mc-input min-w-[140px] flex-1 resize-none px-2 py-1.5 text-[16px]" />
      {voice.supported && <button type="button" disabled={busy} onClick={() => toggleDictation(voiceKey)} className="mc-field shrink-0 px-2 py-2 text-[13px]" aria-label={voice.listening ? 'Stop voice typing' : 'Voice type'} title="Voice type (V)" aria-pressed={voice.listening}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          {voice.listening ? <rect x="5" y="5" width="14" height="14" fill="#fb7185" /> : <><rect x="9" y="2" width="6" height="13" rx="3" /><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8" /></>}
        </svg>
      </button>}
      <VoiceMessageButton agentId={voiceKey} />
      <div className="ml-auto flex flex-wrap items-center gap-1">
        <button type="button" disabled={busy || !voice.text.trim()} onClick={() => void send()} className="mc-btn shrink-0 disabled:opacity-60" style={{ width: 'auto', padding: '10px 14px' }} data-mindcraft="mission-send">{busy && !finishing ? 'Sending…' : 'Send'}</button>
        <button type="button" data-mindcraft="mission-done" data-tone="go" disabled={busy || finished} onClick={() => void done()} className="mc-btn shrink-0 disabled:opacity-60" style={{ width: 'auto', padding: '10px 14px' }} title={doneHint({ finished, draft: voice.text, takesWords })}>{finished ? '✓ Done' : finishing ? 'Saving…' : 'Done'}</button>
        {onClose && <MissionClose onClose={onClose} />}
      </div>
    </div>
    {notice && <span className="text-[12px] text-white/60" role="status">{notice}</span>}
    {(error || voice.error) && <span className="break-words text-[13px] text-rose-200" role="alert">{error || voice.error}</span>}
  </section>
}
