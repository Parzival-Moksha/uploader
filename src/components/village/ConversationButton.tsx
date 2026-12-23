'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { getAgentEngineClient } from '../../lib/agent-engine-client'
import { getLocalModel } from '../../lib/voice/local-voice-models'
import { addConversationDraft, conversationAdded, stopAllDictations } from '../../lib/voice/village-dictation'
import { openMicrophone, AgentMicFencedError, AGENT_MIC_FENCED_LINE } from '../../lib/voice/mic-device'
import { addVillageKeyYield, applyVillageView } from './village-actions'
import { setAgentPanelTab } from './AgentPanelTabs'
import { useOasisStore } from '../../store/oasisStore'
import { STUDIO_IDS } from '../../lib/studio/studio-ids'
import { kitConfirm } from '../ui-kit'
import { voiceMessageList } from './VoiceMessage'
import { consumePreview, discardPreview, localConversation, needsFile, preview, reassign, reconnectPreview, restorePreview, reviewedName, setAttachment,
  speakerName, startPreview, subscribePreview, timeLabel, transcript, type SpeakerNames, type Turn } from '../../lib/voice/conversation'

const button = 'rounded-md border border-white/25 bg-white/5 px-3 py-1.5 hover:bg-white/15 disabled:opacity-40'
const field = 'min-w-0 rounded-md border border-white/25 bg-slate-900 px-2 py-1.5 text-sm text-white'
const primary = 'rounded-md bg-emerald-300 px-4 py-2 font-bold text-slate-950 disabled:opacity-40'
type Count = 2 | 3 | 4 | -1

// The seeded Studio and the owner's older Studio have different world IDs.
export const inStudioWorld = (s: { spatialWebObjects: readonly { id: string }[] }) =>
  s.spatialWebObjects.some(o => o.id === STUDIO_IDS.shrine)

export function useConversation(id: string) {
  const state = useSyncExternalStore(subscribePreview, () => preview(id), () => undefined)
  useEffect(() => { void restorePreview(id, conversationAdded) }, [id])
  return state
}

// The Diarization plate has no implicit recipient. Choose an owned draft before recording.
export function StudioConversation() {
  const [agentId, setAgentId] = useState('')
  const inStudio = useOasisStore(s => !!agentId && inStudioWorld(s))
  useEffect(() => {
    if (agentId) return
    const open = async () => {
      const current = useOasisStore.getState()
      if (!inStudioWorld(current)) return
      const agents = Object.values(current.agentEngine.agents).filter(a => a.owned).sort((a, b) => a.name.localeCompare(b.name))
      if (!agents.length) return
      let id = agents[0].id
      if (agents.length > 1 && !await kitConfirm({
        title: 'Which draft should the transcript go to?', confirm: 'Open conversation',
        body: <select aria-label="Agent" className={field} onChange={e => { id = e.target.value }}>
          {agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>,
      })) return
      const latest = useOasisStore.getState()
      if (!latest.agentEngine.agents[id]?.owned || !inStudioWorld(latest)) return
      setAgentPanelTab('thread')
      applyVillageView({ kind: 'panel', agentId: id })
      if (useOasisStore.getState().agentEngine.focusedAgentId === id) setAgentId(id)
    }
    window.addEventListener('oasis:studio-conversation', open)
    return () => window.removeEventListener('oasis:studio-conversation', open)
  }, [agentId])
  return agentId ? <Conversation key={agentId} agentId={agentId} inStudio={inStudio} close={() => setAgentId('')} /> : null
}

export function ConversationButton({ agentId, inStudio, state }: { agentId: string; inStudio: boolean; state: ReturnType<typeof preview> }) {
  const [open, setOpen] = useState(false)
  // Restore runs in every world. A storage check or an attached file alone is not unfinished work.
  const pending = state?.recording || state?.turns?.length || state?.cleanupId
  if (!inStudio && !pending && !open) return null
  return <>
    <button type="button" className="rounded-md border border-cyan-300/30 px-2 py-1 text-[11px] font-bold text-cyan-100 hover:bg-cyan-400/15"
      title={state?.status || (inStudio ? 'Transcribe a conversation and label speakers' : state?.cleanupId ? 'Retry recording cleanup' : 'Resume this transcript')} onClick={() => setOpen(true)}>
      {inStudio ? 'Conversation' : state?.cleanupId ? 'Finish cleanup' : 'Resume transcript'}
      {state?.status ? ' · working' : state?.cleanupId && inStudio ? ' · cleanup' : state?.turns ? ' · review' : ''}
    </button>
    {open && createPortal(<Conversation agentId={agentId} inStudio={inStudio} close={() => setOpen(false)} />, document.body)}
  </>
}

function Conversation({ agentId, inStudio, close }: { agentId: string; inStudio: boolean; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const state = useConversation(agentId)
  const status = state?.status
  const local = localConversation()
  const [adding, setAdding] = useState(false)
  const alive = useRef(false)
  const [audio, setAudio] = useState<Blob | undefined>(state?.recording?.audio)
  const [url, setUrl] = useState('')
  const player = useRef<HTMLAudioElement>(null)
  const [recording, setRecording] = useState(false)
  const [count, setCount] = useState<Count>(state?.recording?.count ?? 2)
  const [other, setOther] = useState(() => state?.recording?.other ?? (getLocalModel('messages') === 'parakeet-v3' || getLocalModel('typing') === 'parakeet-v3'))
  const [error, setError] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  const [names, setNames] = useState<SpeakerNames>({})
  const [previous, setPrevious] = useState<Turn[]>()
  const labels = Array.from(new Set(turns.map(t => t.speaker))).filter(Boolean)
  const long = needsFile(turns)
  const next = Math.max(0, ...labels, ...Object.keys(names).map(Number)) + 1

  useEffect(() => {
    alive.current = true
    reconnectPreview(agentId)
    const el = dialog.current!
    el.showModal()
    const releaseKeys = addVillageKeyYield(() => true)
    return () => {
      releaseKeys()
      alive.current = false
      el.close()
      recorder.current?.stream.getTracks().forEach(t => t.stop())
    }
  }, [agentId])

  useEffect(() => {
    if (state?.recording) {
      setAudio(state.recording.audio)
      setCount(state.recording.count)
      setOther(state.recording.other)
    }
    setTurns(state?.turns || [])
    setNames({})
    if (state?.turns && state.recording) {
      try {
        const saved = JSON.parse(sessionStorage.getItem('oasis:review:' + state.recording.jobId) || 'null')
        if (saved?.labels?.length === state.turns.length) {
          setTurns(state.turns.map((t, i) => ({ ...t, speaker: saved.labels[i][0], unsure: saved.labels[i][1] })))
          setNames(saved.names)
        }
      } catch { /* The unedited transcript is still available. */ }
    }
    setPrevious(undefined)
  }, [state?.turns, state?.recording])

  useEffect(() => {
    if (!audio) return
    const src = URL.createObjectURL(audio)
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [audio])

  async function choose(blob: Blob) {
    if (state?.recording) {
      try { await discardPreview(agentId, state.recording.jobId) }
      catch { setError('Could not discard the previous recording.'); return }
    }
    setAudio(blob)
    setTurns([])
    setPrevious(undefined)
    setNames({})
    setError('')
  }

  async function record() {
    if (voiceMessageList().some(t => t.phase === 'recording')) {
      setError('Finish your voice message before recording a conversation.')
      return
    }
    stopAllDictations()
    player.current?.pause()
    setError('')
    setRecording(true)
    let stream: MediaStream | undefined
    try {
      stream = await openMicrophone({ channelCount: 1 })
      if (!alive.current) { stream.getTracks().forEach(t => t.stop()); return }
      const mic = new MediaRecorder(stream)
      recorder.current = mic
      const chunks: Blob[] = []
      mic.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
      mic.onstop = () => {
        clearTimeout(limit)
        mic.stream.getTracks().forEach(t => t.stop())
        recorder.current = null
        if (!alive.current) return
        setRecording(false)
        if (chunks.length) void choose(new Blob(chunks, { type: mic.mimeType }))
        else setError('No sound recorded. Check your microphone and try again.')
      }
      mic.start(1000)
      const limit = window.setTimeout(() => { if (mic.state === 'recording') mic.stop() }, 10799_000)
    } catch (e) {
      stream?.getTracks().forEach(t => t.stop())
      setRecording(false)
      setError(e instanceof AgentMicFencedError ? AGENT_MIC_FENCED_LINE : 'Microphone unavailable. Allow microphone access or choose a recording.')
    }
  }

  async function add() {
    if (adding || !state?.recording || preview(agentId)?.recording !== state.recording) return
    setAdding(true)
    try {
      if (long) {
        if (state.file) throw new Error('Send or remove the attached transcript first.')
        const { file } = await getAgentEngineClient().cmd('conversation', {
          action: 'attach', jobId: state.recording.jobId, labels: turns.map(t => reviewedName(names, t)),
        })
        if (!file) throw new Error('The review expired. Try again.')
        if (preview(agentId)?.recording !== state.recording) return
        setAttachment(agentId, file, state.recording.jobId)
      } else {
        await addConversationDraft(agentId, state.recording.jobId, transcript(turns, names))
      }
      consumePreview(agentId, state.recording.jobId)
      close()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add to draft.')
    } finally { setAdding(false) }
  }

  function discard() {
    setError('')
    void discardPreview(agentId).then(() => inStudio ? setAudio(undefined) : close()).catch(() => { /* The preview shows the retry error. */ })
  }

  function review(nextTurns: Turn[], nextNames: SpeakerNames) {
    setTurns(nextTurns)
    setNames(nextNames)
    try {
      sessionStorage.setItem('oasis:review:' + state?.recording?.jobId, JSON.stringify({
        labels: nextTurns.map(t => [t.speaker, !!t.unsure]), names: nextNames,
      }))
    } catch { setError('Keep this box open. There is no space to save corrections for reload.') }
  }

  function move(from: number, to: number, index?: number) {
    setPrevious(turns)
    review(reassign(turns, from, to, index), names)
  }

  return <dialog ref={dialog} aria-label="Conversation" onCancel={e => { e.preventDefault(); if (!adding) close() }}
    onKeyDown={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}
    className="pointer-events-auto m-auto max-h-[90dvh] w-[min(94vw,620px)] overflow-y-auto rounded-2xl border border-cyan-200/25 bg-slate-950 p-5 text-sm text-slate-100 shadow-2xl backdrop:bg-black/70">
    <div className="mb-2 flex items-center justify-between gap-3">
      <h2 className="text-xl font-semibold">Conversation</h2>
      <button type="button" disabled={adding} className={button} onClick={close}>{recording ? 'Cancel recording' : 'Close'}</button>
    </div>
    {local ? <>
      <p className="mb-1 text-cyan-100">Audio and transcription stay on this computer until you send the transcript.</p>
      <p className="mb-4 text-slate-300">Up to 3 hours or 1 GB. First use downloads the voice helper and 32 MB of speaker models. The browser keeps audio for review until you discard or add it to the draft.</p>
    </> : <p>Connect to the engine on this computer to transcribe a conversation.</p>}
    {state?.cleanupId && <div className="mb-3 space-y-2">
      <p>Already added to the draft. Only the recording cleanup remains.</p>
      <button type="button" className={button} disabled={!!status} onClick={discard}>Retry cleanup</button>
    </div>}
    <fieldset hidden={!!state?.cleanupId} disabled={!!status || !local || adding || !!state?.cleanupId} className="min-w-0 space-y-3">
      {(inStudio || recording) && <div className="flex flex-wrap items-center gap-2">
        <label className={button + ' relative cursor-pointer focus-within:ring'}>
          Choose audio
          <input aria-label="Choose recording" className="absolute inset-0 w-full cursor-pointer opacity-0" type="file" accept="audio/*" disabled={recording}
            onChange={event => { const f = event.target.files?.[0]; if (f) choose(f); event.target.value = '' }} />
        </label>
        <button type="button" className={button} onClick={() => {
          if (!recording) void record()
          else if (recorder.current?.state === 'recording') recorder.current.stop()
        }}>{recording ? 'Stop recording' : 'Record'}</button>
      </div>}
      {recording && <p>Stop recording and start transcription before closing or reloading. Closing now discards the recording.</p>}
      {audio && !state?.recording && !recording && <p>Start transcription before closing to keep this recording.</p>}
      {audio instanceof File && !recording && <p className="truncate text-xs text-cyan-100">{audio.name}</p>}
      {url && !recording && <audio ref={player} className="w-full min-w-0" src={url} controls />}
      <fieldset className="flex min-w-0 flex-wrap gap-2"><legend className="mb-2 font-medium">How many people speak?</legend>
        {([2, 3, 4, -1] as const).map(n => <button key={n} type="button" aria-pressed={count === n} onClick={() => setCount(n)}
          className={button + ' aria-pressed:border-cyan-200 aria-pressed:bg-cyan-300/20'}>{n === -1 ? 'I don’t know' : n}</button>)}
      </fieldset>
      {count === -1 && <p className="text-xs text-amber-200">This is a guess. Voices can get mixed together. Choose a number and try again if the labels look wrong.</p>}
      {count >= 4 && <p className="text-xs text-amber-200">When several people share one microphone, double-check who said what.</p>}
      <label className="flex flex-wrap items-center gap-2">Language
        <select className={field + ' max-w-full'} value={other ? 'multi' : 'en'} onChange={e => setOther(e.target.value === 'multi')}>
          <option value="en">English · Moonshine</option>
          <option value="multi">Parakeet v3 · 25 languages</option>
        </select>
      </label>
      {other && <p className="text-xs text-slate-300">Parakeet supports 25 European languages. First use downloads about 490 MB.</p>}
      <button type="button" disabled={!audio || recording} className={primary} onClick={() => {
        setError('')
        if (audio) void startPreview(agentId, audio, count, other).catch(e => setError(e.message))
      }}>
        {!turns.length ? 'Transcribe locally' : count === -1 ? 'Guess again' : 'Try again with ' + count + ' speakers'}
      </button>
    </fieldset>
    {status && <p role="status" className="mt-3 text-cyan-200">{status} · You can close this box and check progress later.</p>}
    {state?.recording && !recording && <button type="button" disabled={adding || status === 'Stopping…'} className={button + ' mt-3'} onClick={discard}>
      {status ? 'Stop and discard' : 'Discard'}
    </button>}
    {(error || state?.error) && <p role="alert" className="mt-3 text-amber-200">{error || state?.error}</p>}
    {turns.length > 0 && !state?.cleanupId && !status && !recording && <fieldset disabled={adding} className="mt-4 min-w-0 space-y-3 border-t border-white/20 pt-4">
      <h3 className="font-bold">Review · {labels.length} {labels.length === 1 ? 'speaker' : 'speakers'} found</h3>
      <p className="text-slate-300">{state?.recording?.count === -1 && 'This count is a guess. '}Check the labels, especially where voices overlap. Pick a time to listen or change a turn’s speaker.</p>
      {labels.map(id => <div key={id} className="flex flex-wrap items-center gap-2">
        <input className={field + ' flex-1'} aria-label={'Name speaker ' + id} placeholder={'Speaker ' + id} maxLength={50}
          value={names[id] || ''} onChange={e => review(turns, { ...names, [id]: e.target.value })} />
        {labels.length > 1 && <select className={field + ' max-w-[48%]'} aria-label={'Merge speaker ' + id} value="" onChange={e => move(id, Number(e.target.value))}>
          <option value="" disabled>Merge into…</option>
          {labels.filter(n => n !== id).map(n => <option key={n} value={n}>{speakerName(names, n)}</option>)}
        </select>}
      </div>)}
      {previous && <button type="button" className={button} onClick={() => { review(previous, names); setPrevious(undefined) }}>Undo last change</button>}
      <ol className="max-h-[32dvh] divide-y divide-white/10 overflow-auto">
        {turns.map((t, i) => <li key={i} className="space-y-1 py-2">
          <div className="flex items-center gap-3">
            <button type="button" className="text-cyan-200 underline" onClick={() => {
              if (player.current) { player.current.currentTime = t.start; void player.current.play().catch(() => {}) }
            }}>{timeLabel(t.start)}</button>
            <select className={field + ' max-w-[55%]'} aria-label={'Speaker for turn ' + (i + 1)} value={t.speaker} onChange={e => move(t.speaker, Number(e.target.value), i)}>
              {!t.speaker && <option value={0}>Unknown</option>}
              {labels.map(n => <option key={n} value={n}>{speakerName(names, n)}</option>)}
              <option value={next}>New speaker</option>
            </select>
          </div>
          {t.unsure && <button type="button" className="text-xs text-amber-200" disabled={!t.speaker}
            onClick={() => move(t.speaker, t.speaker, i)}>Speaker unsure{t.speaker ? ' · Confirm label' : ''}</button>}
          <p className="break-words">{t.text}</p>
        </li>)}
      </ol>
      {long && <p>The transcript is over 2,000 words. Save a local Markdown file with names and times and attach it to the draft. Removing the attachment keeps the saved file.</p>}
      <button type="button" className={primary} disabled={adding} onClick={() => void add()}>{long ? 'Attach .md to draft' : 'Add to draft'}</button>
    </fieldset>}
  </dialog>
}
