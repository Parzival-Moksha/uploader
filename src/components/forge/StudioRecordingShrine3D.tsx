'use client'

import { useEffect, useRef, useState } from 'react'
import type { SpatialWebObject } from '@/lib/spatial-web'
import { useOasisStore } from '@/store/oasisStore'
import { pointStudioRecording, readStudioRules, STUDIO_RECORDING_OPEN, STUDIO_RULES_CHANGED, type StudioRulesChange } from '@/lib/studio/studio-rules-client'
import { createStudioReadSequence, studioRecordingOnLoad } from '@/lib/studio/studio-editor-session'
import { HtmlInScene } from './HtmlInScene'
import { AgentVoiceInputButton } from './AgentVoiceInputButton'
import { STUDIO_BUTTON_STYLE, STUDIO_EDITOR_STYLE, STUDIO_FIELD_STYLE, stopStudioEditorEvent, useStudioEditorInput } from './studio-editor-input'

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
  const editor = useStudioEditorInput<HTMLInputElement>(object.id, draft, setDraft, 'Studio recording path')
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
    if (busy.current || loading) return
    busy.current = true; setSaving(true); setError(''); setNotice('')
    const result = await pointStudioRecording(draft)
    if (alive.current) {
      if (result.ok) { accept(result.recording); setDraft(result.recording); setNotice('Recording selected. It stays at this path.') }
      else setError(result.error)
      setSaving(false)
    }
    busy.current = false
  }
  return <HtmlInScene>
    <form data-studio-panel={object.id} style={STUDIO_EDITOR_STYLE}
      onPointerDown={event => { stopStudioEditorEvent(event); editor.focus() }} onPointerUp={stopStudioEditorEvent} onClick={stopStudioEditorEvent} onWheel={stopStudioEditorEvent} onContextMenu={stopStudioEditorEvent}
      onKeyDown={editor.onKeyDown} onFocusCapture={editor.focus} onSubmit={event => { event.preventDefault(); void submit() }}>
      <h2 style={{ margin: '0 0 12px', color: '#e8c88a', fontSize: 28 }}>Recording</h2>
      <label>Path on this computer
        <input ref={editor.inputRef} value={draft} disabled={loading || saving} maxLength={1024} spellCheck={false} autoComplete="off" placeholder="C:/Videos/take.mp4" style={{ ...STUDIO_FIELD_STYLE, marginTop: 8 }} onChange={event => setDraft(event.target.value)} />
      </label>
      <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
        <button type="submit" disabled={loading || saving || editor.voice.listening || editor.voice.transcribing || !draft.trim()} style={STUDIO_BUTTON_STYLE}>{saving ? 'Selecting...' : 'Use recording'}</button>
        <AgentVoiceInputButton controller={editor.voice} type="button" titleReady="Voice type the recording path" idleLabel="Voice type" readyLabel="Voice type" disabled={loading || saving} style={STUDIO_BUTTON_STYLE} />
        {editor.open && <button type="button" onClick={editor.close} style={STUDIO_BUTTON_STYLE}>Close</button>}
      </div>
      {pointed && <div style={{ fontSize: 16, overflowWrap: 'anywhere', marginTop: 12 }}>Selected: {pointed}</div>}
      {loading && <div role="status">Reading the recording path...</div>}
      {notice && <div role="status" style={{ marginTop: 10 }}>{notice}</div>}
      {(error || editor.voice.error) && <div role="alert" style={{ color: '#fca5a5', marginTop: 10 }}>{error || editor.voice.error}</div>}
      <div style={{ fontSize: 16, marginTop: 12 }}>Type, paste or voice type. Esc closes the field.</div>
    </form>
  </HtmlInScene>
}
