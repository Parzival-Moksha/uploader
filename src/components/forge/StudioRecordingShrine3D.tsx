'use client'

import { useEffect, useRef, useState } from 'react'
import type { SpatialWebObject } from '@/lib/spatial-web'
import { useOasisStore } from '@/store/oasisStore'
import { pointStudioRecording, readStudioRules, STUDIO_RECORDING_OPEN, STUDIO_RULES_CHANGED, type StudioRulesChange } from '@/lib/studio/studio-rules-client'
import { createStudioReadSequence, studioRecordingOnLoad } from '@/lib/studio/studio-editor-session'
import { studioPathLabel } from '@/lib/studio/studio-scene-display'
import { StudioSceneEditor3D, type StudioSceneMessage } from './StudioSceneEditor3D'
import { useStudioEditorInput } from './studio-editor-input'

/** A path at the existing shrine, on its own scene plane; the recording stays where it is. */
export function StudioRecordingShrine3D({ object }: { object: SpatialWebObject }) {
  const [draft, setDraft] = useState(String(object.value || ''))
  const [pointed, setPointed] = useState(String(object.value || ''))
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const alive = useRef(true), busy = useRef(false)
  const reads = useRef(createStudioReadSequence())
  const draftRef = useRef(draft), pointedRef = useRef(pointed)
  draftRef.current = draft; pointedRef.current = pointed
  const editor = useStudioEditorInput(object.id, draft, setDraft, 'Studio recording path')
  const accept = (path: string) => {
    setPointed(path)
    const store = useOasisStore.getState()
    if (store.spatialWebObjects.some(o => o.id === object.id)) store.updateSpatialWebObject(object.id, { value: path, description: path ? 'Recording: ' + path : 'Type or paste the recording path.', errorMessage: undefined })
  }
  useEffect(() => {
    alive.current = true
    const controller = new AbortController()
    const ticket = reads.current.begin()
    void readStudioRules(controller.signal).then(result => {
      if (!alive.current || !reads.current.isCurrent(ticket)) return
      if (result.ok) { const path = studioRecordingOnLoad(result.rules.recording, pointedRef.current); setDraft(path); accept(path) }
      else setError(result.error)
      setLoading(false)
    })
    return () => { alive.current = false; reads.current.invalidate(); controller.abort() }
    // The shrine id is fixed; a response must not overwrite edits on ordinary world-object updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [object.id])
  useEffect(() => {
    const open = (event: Event) => {
      if ((event as CustomEvent<{ objectId: string }>).detail?.objectId === object.id) editor.focus()
    }
    const rulesChanged = (event: Event) => {
      const change = (event as CustomEvent<StudioRulesChange>).detail
      if (change?.kind !== 'rules') return
      reads.current.invalidate(); setLoading(false); setError('')
      const path = studioRecordingOnLoad(change.recording, pointedRef.current)
      if (draftRef.current === pointedRef.current) setDraft(path)
      else setNotice('The Rules file changed the selected recording. Your path draft is still here.')
      accept(path)
    }
    window.addEventListener(STUDIO_RECORDING_OPEN, open)
    window.addEventListener(STUDIO_RULES_CHANGED, rulesChanged)
    return () => { window.removeEventListener(STUDIO_RECORDING_OPEN, open); window.removeEventListener(STUDIO_RULES_CHANGED, rulesChanged) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [object.id])
  const submit = async () => {
    if (busy.current || loading || editor.voice.listening || editor.voice.transcribing || !draft.trim()) return
    busy.current = true; setSaving(true); setError(''); setNotice('')
    const result = await pointStudioRecording(draft)
    if (alive.current) {
      if (result.ok) { accept(result.recording); setDraft(result.recording); setNotice('Recording selected. It stays at this path.') }
      else setError(result.error)
      setSaving(false)
    }
    busy.current = false
  }
  const fieldDisabled = loading || saving
  const messages: StudioSceneMessage[] = []
  if (pointed) messages.push({ text: 'Selected: ' + studioPathLabel(pointed) })
  if (loading) messages.push({ text: 'Reading the recording path...' })
  if (notice) messages.push({ text: notice })
  if (error || editor.voice.error) messages.push({ text: error || editor.voice.error, tone: 'error' })
  return <StudioSceneEditor3D id={object.id} title="Recording" label="Path on this computer" value={draft}
    placeholder="C:/Videos/take.mp4" onChange={setDraft} onSubmit={() => { void submit() }} editor={editor} disabled={fieldDisabled}
    maxLength={1024} messages={messages} actions={[
      { key: 'use', label: saving ? 'Selecting...' : 'Use recording', disabled: fieldDisabled || editor.voice.listening || editor.voice.transcribing || !draft.trim(), press: () => { void submit() } },
      { key: 'voice', label: editor.voice.transcribing ? 'Transcribing...' : editor.voice.listening ? 'Stop recording' : 'Voice type', disabled: fieldDisabled || !editor.voice.supported || editor.voice.transcribing || editor.voice.warming, active: editor.voice.listening, press: () => { void editor.voice.toggle() } },
      { key: 'close', label: 'Close', disabled: !editor.open, press: editor.close },
    ]} footer="Type, paste or voice type. Enter selects the recording; Esc closes the field." />
}
