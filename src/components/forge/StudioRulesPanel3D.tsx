'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { readStudioRules, saveStudioRules, STUDIO_RULES_CHANGED, STUDIO_RULES_TEXT_MAX_BYTES, type StudioRulesChange } from '@/lib/studio/studio-rules-client'
import { emptyStudioRulesDraft, loadStudioRulesDraft, savedStudioRulesDraft, studioRulesDirty } from '@/lib/studio/studio-rules-editor-state'
import { studioPathLabel } from '@/lib/studio/studio-scene-display'
import { STUDIO_RULES_EDITOR_ID } from '@/lib/studio/studio-editor-target'
import { controlCode, keyShort } from '@/lib/controls/keybindings'
import { StudioSceneEditor3D, type StudioSceneMessage } from './StudioSceneEditor3D'
import { useStudioEditorInput } from './studio-editor-input'

const EDITOR_ID = STUDIO_RULES_EDITOR_ID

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
  const editor = useStudioEditorInput(EDITOR_ID, draft.text, text => setDraft(value => ({ ...value, text })), 'Studio Rules editor')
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
  const fieldDisabled = loading || saving || !draft.file
  const voiceBusy = editor.voice.listening || editor.voice.transcribing
  const messages: StudioSceneMessage[] = []
  if (loading) messages.push({ text: 'Reading rules...' })
  if (notice) messages.push({ text: notice })
  if (dirty && !saving) messages.push({ text: 'Unsaved changes' })
  if (draft.recordingChanged) messages.push({ text: 'The shrine changed the recording. Your edits are still here; reload the file to include that change before saving.', tone: 'notice' })
  if (tooLong) messages.push({ text: 'The Rules file holds at most 64 KB of text. Shorten it before saving.', tone: 'error' })
  if (error || editor.voice.error) messages.push({ text: error || editor.voice.error, tone: 'error' })
  if (draft.unread.length) {
    messages.push({ text: 'Settings the Studio could not read:', tone: 'notice' })
    for (const line of draft.unread.slice(0, 6)) messages.push({ text: '• ' + line, tone: 'notice' })
    if (draft.unread.length > 6) messages.push({ text: `And ${draft.unread.length - 6} more unread settings.`, tone: 'notice' })
  }
  return <StudioSceneEditor3D id={EDITOR_ID} title="Rules" subtitle={draft.file ? studioPathLabel(draft.file) : 'Reading the Studio rules file...'}
    label="One setting per line, followed by your notes" value={draft.text} onChange={text => setDraft(value => ({ ...value, text }))}
    onSubmit={() => { void save() }} editor={editor} disabled={fieldDisabled} multiline width={720} messages={messages}
    actions={[
      { key: 'save', label: saving ? 'Saving...' : 'Save rules', disabled: fieldDisabled || !dirty || tooLong || draft.recordingChanged || voiceBusy, press: () => { void save() } },
      { key: 'voice', label: editor.voice.transcribing ? 'Transcribing...' : editor.voice.listening ? 'Stop recording' : 'Voice type', disabled: fieldDisabled || !editor.voice.supported || editor.voice.transcribing || editor.voice.warming, active: editor.voice.listening, press: () => { void editor.voice.toggle() } },
      { key: 'reload', label: dirty ? 'Reload file (discard edits)' : 'Reload file', disabled: loading || saving || voiceBusy, press: () => { void load(true) } },
      { key: 'close', label: 'Close', disabled: !editor.open, press: editor.close },
    ]} footer={`Look at Rules: ${keyShort(controlCode('use'))} opens (${keyShort(controlCode('focus'))} while flying). Type, paste or voice type. Ctrl+S saves; Esc closes.`} />
}
