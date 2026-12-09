'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { readStudioRules, saveStudioRules, STUDIO_RULES_CHANGED, STUDIO_RULES_TEXT_MAX_BYTES, type StudioRulesChange } from '@/lib/studio/studio-rules-client'
import { emptyStudioRulesDraft, loadStudioRulesDraft, savedStudioRulesDraft, studioRulesDirty } from '@/lib/studio/studio-rules-editor-state'
import { HtmlInScene } from './HtmlInScene'
import { AgentVoiceInputButton } from './AgentVoiceInputButton'
import { STUDIO_BUTTON_STYLE, STUDIO_EDITOR_STYLE, STUDIO_FIELD_STYLE, stopStudioEditorEvent, useStudioEditorInput } from './studio-editor-input'

const EDITOR_ID = 'studio-rules-editor'

/** The one Rules editor beside the shrine. Its file and semantics come from Tyler's route, not a copied parser. */
export function StudioRulesPanel3D() {
  const [draft, setDraft] = useState(emptyStudioRulesDraft)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const alive = useRef(true), busy = useRef(false), readNumber = useRef(0)
  const controller = useRef<AbortController | null>(null)
  const current = useRef(draft); current.current = draft
  const editor = useStudioEditorInput<HTMLTextAreaElement>(EDITOR_ID, draft.text, text => setDraft(value => ({ ...value, text })), 'Studio Rules editor')
  const load = useCallback(async (discard = false) => {
    const number = ++readNumber.current
    controller.current?.abort(); controller.current = new AbortController()
    setLoading(true); setError(''); setNotice('')
    const result = await readStudioRules(controller.current.signal)
    if (!alive.current || number !== readNumber.current) return
    if (result.ok) setDraft(value => loadStudioRulesDraft(value, result, discard))
    else setError(result.error)
    setLoading(false)
  }, [])
  useEffect(() => {
    alive.current = true
    void load()
    return () => { alive.current = false; ++readNumber.current; controller.current?.abort() }
  }, [load])
  useEffect(() => {
    const recordingChanged = (event: Event) => {
      if ((event as CustomEvent<StudioRulesChange>).detail?.kind !== 'recording') return
      if (studioRulesDirty(current.current)) setDraft(value => ({ ...value, recordingChanged: true }))
      else void load()
    }
    window.addEventListener(STUDIO_RULES_CHANGED, recordingChanged)
    return () => window.removeEventListener(STUDIO_RULES_CHANGED, recordingChanged)
  }, [load])
  const save = async () => {
    const value = current.current
    if (busy.current || loading || !value.file || !studioRulesDirty(value) || value.recordingChanged || editor.voice.listening || editor.voice.transcribing) return
    busy.current = true; setSaving(true); setError(''); setNotice('')
    const result = await saveStudioRules(value.text)
    if (alive.current) {
      if (result.ok) { setDraft(now => savedStudioRulesDraft(now, value.text, result)); setNotice('Rules saved.') }
      else setError(result.error)
      setSaving(false)
    }
    busy.current = false
  }
  const dirty = studioRulesDirty(draft)
  const tooLong = new TextEncoder().encode(draft.text).byteLength > STUDIO_RULES_TEXT_MAX_BYTES
  return <HtmlInScene>
    <form data-studio-panel={EDITOR_ID} style={{ ...STUDIO_EDITOR_STYLE, width: 720 }}
      onPointerDown={event => { stopStudioEditorEvent(event); editor.focus() }} onPointerUp={stopStudioEditorEvent} onClick={stopStudioEditorEvent} onWheel={stopStudioEditorEvent} onContextMenu={stopStudioEditorEvent}
      onFocusCapture={editor.focus} onSubmit={event => { event.preventDefault(); void save() }}
      onKeyDown={event => { editor.onKeyDown(event); if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); void save() } }}>
      <h2 style={{ margin: '0 0 8px', color: '#e8c88a', fontSize: 28 }}>Rules</h2>
      <div style={{ fontSize: 16, overflowWrap: 'anywhere', marginBottom: 12 }}>{draft.file || 'Reading the Studio rules file...'}</div>
      <label>One setting per line, followed by your notes
        <textarea ref={editor.inputRef} value={draft.text} disabled={loading || saving || !draft.file} spellCheck={false} aria-label="Studio rules" style={{ ...STUDIO_FIELD_STYLE, height: 260, resize: 'none', marginTop: 8, lineHeight: 1.4 }} onChange={event => setDraft(value => ({ ...value, text: event.target.value }))} />
      </label>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 14 }}>
        <button type="submit" disabled={loading || saving || !draft.file || !dirty || tooLong || draft.recordingChanged || editor.voice.listening || editor.voice.transcribing} style={STUDIO_BUTTON_STYLE}>{saving ? 'Saving...' : 'Save rules'}</button>
        <AgentVoiceInputButton controller={editor.voice} type="button" titleReady="Voice type Studio rules and notes" idleLabel="Voice type" readyLabel="Voice type" disabled={loading || saving || !draft.file} style={STUDIO_BUTTON_STYLE} />
        <button type="button" disabled={loading || saving || editor.voice.listening || editor.voice.transcribing} onClick={() => { void load(true) }} style={STUDIO_BUTTON_STYLE}>{dirty ? 'Reload file (discard edits)' : 'Reload file'}</button>
        {editor.open && <button type="button" onClick={editor.close} style={STUDIO_BUTTON_STYLE}>Close</button>}
      </div>
      {loading && <div role="status">Reading rules...</div>}
      {notice && <div role="status" style={{ marginTop: 10 }}>{notice}</div>}
      {dirty && !saving && <div style={{ fontSize: 16, marginTop: 10 }}>Unsaved changes</div>}
      {draft.recordingChanged && <div role="alert" style={{ color: '#f5cf82', marginTop: 10 }}>The shrine changed the recording. Your edits are still here; reload the file to include that change before saving.</div>}
      {tooLong && <div role="alert" style={{ color: '#fca5a5', marginTop: 10 }}>The Rules file holds at most 64 KB of text. Shorten it before saving.</div>}
      {(error || editor.voice.error) && <div role="alert" style={{ color: '#fca5a5', marginTop: 10 }}>{error || editor.voice.error}</div>}
      {draft.unread.length > 0 && <div role="status" style={{ color: '#f5cf82', marginTop: 12 }}>
        <div>Settings the Studio could not read:</div>
        <ul style={{ margin: '8px 0', paddingLeft: 26 }}>{draft.unread.slice(0, 6).map((line, i) => <li key={i}>{line}</li>)}</ul>
        {draft.unread.length > 6 && <div>And {draft.unread.length - 6} more unread settings.</div>}
      </div>}
      <div style={{ fontSize: 16, marginTop: 12 }}>Type, paste or voice type. Ctrl+S saves; Esc closes the editor.</div>
    </form>
  </HtmlInScene>
}
