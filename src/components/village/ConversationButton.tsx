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
import { KitButton, KitChip, KitSelectField, KitTextField, kitConfirm, useKitStyle } from '../ui-kit'
import type { MenuStyleId } from '../../lib/ui-kit/menu-look'
import { voiceMessageList } from './VoiceMessage'
import { consumePreview, discardPreview, localConversation, needsFile, preview, reassign, reconnectPreview, restorePreview, reviewedName, setAttachment,
  speakerName, startPreview, subscribePreview, timeLabel, transcript, type SpeakerNames, type Turn } from '../../lib/voice/conversation'

/** Solid opaque theme-matched surfaces for the Conversation modal dialog across all 4 Oasis themes. */
export const CONVERSATION_DIALOG_SURFACES: Record<MenuStyleId, { background: string; color: string; borderColor: string }> = {
  glass: { background: '#121621', color: '#eef1f5', borderColor: 'rgba(255, 255, 255, 0.22)' },
  forged: { background: '#181410', color: '#f4e3be', borderColor: '#b98a3a' },
  parchment: { background: '#f5e6c4', color: '#2d1b07', borderColor: '#6e4a22' },
  terminal: { background: '#050b07', color: '#b8f8c8', borderColor: '#22c55e' },
}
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
        body: <KitSelectField aria-label="Agent" onChange={e => { id = e.target.value }} options={agents.map(a => ({ value: a.id, label: a.name }))} />,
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
    <KitChip
      title={state?.status || (inStudio ? 'Transcribe a conversation and label speakers' : state?.cleanupId ? 'Retry recording cleanup' : 'Resume this transcript')}
      onClick={() => setOpen(true)}
    >
      {inStudio ? 'Conversation' : state?.cleanupId ? 'Finish cleanup' : 'Resume transcript'}
      {state?.status ? ' · working' : state?.cleanupId && inStudio ? ' · cleanup' : state?.turns ? ' · review' : ''}
    </KitChip>
    {open && createPortal(<Conversation agentId={agentId} inStudio={inStudio} close={() => setOpen(false)} />, document.body)}
  </>
}

function Conversation({ agentId, inStudio, close }: { agentId: string; inStudio: boolean; close: () => void }) {
  const kitStyle = useKitStyle()
  const surface = CONVERSATION_DIALOG_SURFACES[kitStyle]
  const warnText = kitStyle === 'parchment' ? 'text-amber-900' : 'text-amber-200'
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

  return <dialog ref={dialog} aria-label="Conversation" data-kit-style={kitStyle} data-conversation-dialog="1"
    onCancel={e => { e.preventDefault(); if (!adding) close() }}
    onKeyDown={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}
    style={{ background: surface.background, color: surface.color, borderColor: surface.borderColor }}
    className="kit-panel pointer-events-auto m-auto max-h-[90dvh] w-[min(94vw,620px)] overflow-y-auto rounded-2xl border p-5 text-sm shadow-2xl backdrop:bg-black/70">
    <div className="mb-2 flex items-center justify-between gap-3">
      <h2 className="kit-panel-title !text-lg">Conversation</h2>
      <KitChip disabled={adding} onClick={close}>{recording ? 'Cancel recording' : 'Close'}</KitChip>
    </div>
    {local ? <>
      <p className="mb-1 opacity-95">Audio and transcription stay on this computer until you send the transcript.</p>
      <p className="mb-4 opacity-70">Up to 3 hours or 1 GB. First use downloads the voice helper and 32 MB of speaker models. The browser keeps audio for review until you discard or add it to the draft.</p>
    </> : <p>Connect to the engine on this computer to transcribe a conversation.</p>}
    {state?.cleanupId && <div className="mb-3 space-y-2">
      <p>Already added to the draft. Only the recording cleanup remains.</p>
      <KitButton disabled={!!status} onClick={discard}>Retry cleanup</KitButton>
    </div>}
    <fieldset hidden={!!state?.cleanupId} disabled={!!status || !local || adding || !!state?.cleanupId} className="min-w-0 space-y-3">
      {(inStudio || recording) && <div className="flex flex-wrap items-center gap-2">
        <label data-kit-style={kitStyle} className="kit-btn relative inline-flex cursor-pointer items-center focus-within:ring">
          Choose audio
          <input aria-label="Choose recording" className="absolute inset-0 w-full cursor-pointer opacity-0" type="file" accept="audio/*" disabled={recording}
            onChange={event => { const f = event.target.files?.[0]; if (f) choose(f); event.target.value = '' }} />
        </label>
        <KitButton onClick={() => {
          if (!recording) void record()
          else if (recorder.current?.state === 'recording') recorder.current.stop()
        }}>{recording ? 'Stop recording' : 'Record'}</KitButton>
      </div>}
      {recording && <p>Stop recording and start transcription before closing or reloading. Closing now discards the recording.</p>}
      {audio && !state?.recording && !recording && <p>Start transcription before closing to keep this recording.</p>}
      {audio instanceof File && !recording && <p className="truncate text-xs opacity-85">{audio.name}</p>}
      {url && !recording && <audio ref={player} className="w-full min-w-0" src={url} controls />}
      <fieldset className="flex min-w-0 flex-wrap gap-2"><legend className="mb-2 font-medium">How many people speak?</legend>
        {([2, 3, 4, -1] as const).map(n => <KitChip key={n} pressed={count === n} onClick={() => setCount(n)}>
          {n === -1 ? 'I don’t know' : n}
        </KitChip>)}
      </fieldset>
      {count === -1 && <p className={`text-xs ${warnText}`}>This is a guess. Voices can get mixed together. Choose a number and try again if the labels look wrong.</p>}
      {count >= 4 && <p className={`text-xs ${warnText}`}>When several people share one microphone, double-check who said what.</p>}
      <div className="max-w-xs">
        <KitSelectField
          label="Language"
          value={other ? 'multi' : 'en'}
          onChange={e => setOther(e.target.value === 'multi')}
          options={[
            { value: 'en', label: 'English · Moonshine' },
            { value: 'multi', label: 'Parakeet v3 · 25 languages' },
          ]}
        />
      </div>
      {other && <p className="text-xs opacity-75">Parakeet supports 25 European languages. First use downloads about 490 MB.</p>}
      <KitButton variant="primary" disabled={!audio || recording} onClick={() => {
        setError('')
        if (audio) void startPreview(agentId, audio, count, other).catch(e => setError(e.message))
      }}>
        {!turns.length ? 'Transcribe locally' : count === -1 ? 'Guess again' : 'Try again with ' + count + ' speakers'}
      </KitButton>
    </fieldset>
    {status && <p role="status" className="mt-3 font-medium opacity-90">{status} · You can close this box and check progress later.</p>}
    {state?.recording && !recording && <KitButton disabled={adding || status === 'Stopping…'} className="mt-3" onClick={discard}>
      {status ? 'Stop and discard' : 'Discard'}
    </KitButton>}
    {(error || state?.error) && <p role="alert" className={`mt-3 ${warnText}`}>{error || state?.error}</p>}
    {turns.length > 0 && !state?.cleanupId && !status && !recording && <fieldset disabled={adding} className="mt-4 min-w-0 space-y-3 border-t border-[color-mix(in_srgb,currentColor_20%,transparent)] pt-4">
      <h3 className="font-bold">Review · {labels.length} {labels.length === 1 ? 'speaker' : 'speakers'} found</h3>
      <p className="opacity-75">{state?.recording?.count === -1 && 'This count is a guess. '}Check the labels, especially where voices overlap. Pick a time to listen or change a turn’s speaker.</p>
      {labels.map(id => <div key={id} className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <KitTextField aria-label={'Name speaker ' + id} placeholder={'Speaker ' + id} maxLength={50}
            value={names[id] || ''} onChange={e => review(turns, { ...names, [id]: e.target.value })} />
        </div>
        {labels.length > 1 && <div className="max-w-[48%] min-w-0">
          <KitSelectField aria-label={'Merge speaker ' + id} value="" onChange={e => move(id, Number(e.target.value))}>
            <option value="" disabled>Merge into…</option>
            {labels.filter(n => n !== id).map(n => <option key={n} value={n}>{speakerName(names, n)}</option>)}
          </KitSelectField>
        </div>}
      </div>)}
      {previous && <KitButton onClick={() => { review(previous, names); setPrevious(undefined) }}>Undo last change</KitButton>}
      <ol className="max-h-[32dvh] divide-y divide-[color-mix(in_srgb,currentColor_12%,transparent)] overflow-auto">
        {turns.map((t, i) => <li key={i} className="space-y-1 py-2">
          <div className="flex items-center gap-3">
            <button type="button" className="underline underline-offset-2 opacity-90 hover:opacity-100" onClick={() => {
              if (player.current) { player.current.currentTime = t.start; void player.current.play().catch(() => {}) }
            }}>{timeLabel(t.start)}</button>
            <div className="max-w-[55%] min-w-0">
              <KitSelectField aria-label={'Speaker for turn ' + (i + 1)} value={String(t.speaker)} onChange={e => move(t.speaker, Number(e.target.value), i)}>
                {!t.speaker && <option value="0">Unknown</option>}
                {labels.map(n => <option key={n} value={String(n)}>{speakerName(names, n)}</option>)}
                <option value={String(next)}>New speaker</option>
              </KitSelectField>
            </div>
          </div>
          {t.unsure && <button type="button" className={`text-xs ${warnText}`} disabled={!t.speaker}
            onClick={() => move(t.speaker, t.speaker, i)}>Speaker unsure{t.speaker ? ' · Confirm label' : ''}</button>}
          <p className="break-words">{t.text}</p>
        </li>)}
      </ol>
      {long && <p>The transcript is over 2,000 words. Save a local Markdown file with names and times and attach it to the draft. Removing the attachment keeps the saved file.</p>}
      <KitButton variant="primary" disabled={adding} onClick={() => void add()}>{long ? 'Attach .md to draft' : 'Add to draft'}</KitButton>
    </fieldset>}
  </dialog>
}
