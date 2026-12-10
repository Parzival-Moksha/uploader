import { useEffect, useLayoutEffect, useRef } from 'react'
import { useAgentVoiceInput } from '@/hooks/useAgentVoiceInput'
import { useInputManager } from '@/lib/input-manager'
import { insertStudioDictation } from '@/lib/studio/studio-rules-client'
import { captureStudioTranscript, focusStudioEditorVoice, studioEditorOwnsInputState, toggleStudioEditorVoice, watchStudioVoiceSession } from '@/lib/studio/studio-editor-session'
import { closeStationPanel, openStationPanel, stationPanelOpen, stationPanelSession, subscribeStationPanelSession, useStationPanelOpen } from './station-panel-control'

/** A newer modal owns focus even if the Studio layer remains underneath it. */
export function studioEditorOwnsInput(id: string, session: number): boolean {
  return studioEditorOwnsInputState(id, session, { id: stationPanelOpen(), session: stationPanelSession(), layers: useInputManager.getState()._uiLayerStack })
}

/** Reuse the station input layer and existing voice typing; no new window or input manager. */
export function useStudioEditorInput(id: string, value: string, setValue: (text: string) => void, keepAs: string) {
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null)
  const open = useStationPanelOpen(id)
  const alive = useRef(true), generation = useRef(0), recordingGeneration = useRef(0), focusGeneration = useRef(0)
  // Layout cleanup precedes the shared voice hook's passive cancel/onDone cleanup.
  useLayoutEffect(() => () => { alive.current = false; ++generation.current }, [])
  const current = useRef(value)
  current.current = value.replace(/\r\n?/g, '\n')
  const focus = () => {
    // An intentional scene click selects this editor above a retained docked panel.
    // Reopen only our layer, so the new input context also invalidates old recordings/IME.
    if (stationPanelOpen() === id && !studioEditorOwnsInput(id, stationPanelSession())) closeStationPanel()
    openStationPanel(id)
  }
  const close = () => { ++generation.current; inputRef.current?.blur(); if (stationPanelOpen() === id) closeStationPanel() }
  const voice = useAgentVoiceInput({
    enabled: open, keepAs,
    // Both delivery and delayed focus belong to this particular recording.
    onTranscript: () => {},
    captureCompletion: () => {
      const session = stationPanelSession(), opened = generation.current, recording = ++recordingGeneration.current
      const active = () => alive.current && studioEditorOwnsInput(id, session) && generation.current === opened && recordingGeneration.current === recording
      return {
        active,
        deliver: captureStudioTranscript(active, transcript => {
          const el = inputRef.current
          const start = Math.max(0, Math.min(current.current.length, el?.selectionStart ?? current.current.length))
          const next = insertStudioDictation(current.current, transcript, start, el?.selectionEnd ?? start)
          current.current = next
          setValue(next)
          if (el) {
            el.value = next
            const caret = start + transcript.length
            el.setSelectionRange(caret, caret)
            el.dispatchEvent(new Event('select'))
          }
        }),
        focus: () => focusStudioEditorVoice(active, () => inputRef.current?.focus({ preventScroll: true })),
      }
    },
  })
  useEffect(() => {
    if (open && studioEditorOwnsInput(id, stationPanelSession())) inputRef.current?.focus({ preventScroll: true })
    else { ++generation.current; if (document.activeElement === inputRef.current) inputRef.current?.blur() }
  }, [open])
  useEffect(() => {
    alive.current = true
    const unwatch = watchStudioVoiceSession(
      () => studioEditorOwnsInput(id, stationPanelSession()) ? stationPanelSession() : null,
      listener => {
        const unwatchSession = subscribeStationPanelSession(listener), unwatchInput = useInputManager.subscribe(listener)
        return () => { unwatchSession(); unwatchInput() }
      },
      () => { ++generation.current; ++focusGeneration.current; inputRef.current?.blur(); voice.stop() },
      () => {
        const session = stationPanelSession(), opened = generation.current, ticket = ++focusGeneration.current
        // The higher panel's close/focus cleanup commits before this restoration.
        requestAnimationFrame(() => {
          if (alive.current && focusGeneration.current === ticket && generation.current === opened && studioEditorOwnsInput(id, session)) inputRef.current?.focus({ preventScroll: true })
        })
      },
    )
    return () => { unwatch(); alive.current = false; ++generation.current; voice.stop(); if (stationPanelOpen() === id) closeStationPanel() }
  }, [id, voice.stop])
  const onKeyDown = (event: KeyboardEvent) => {
    event.stopPropagation()
    if (event.key === 'Escape') { event.preventDefault(); close() }
  }
  const guardedVoice = { ...voice, toggle: () => {
    const started = generation.current, session = stationPanelSession()
    return toggleStudioEditorVoice(voice, () => alive.current && studioEditorOwnsInput(id, session) && generation.current === started)
  } }
  return { inputRef, open, focus, close, voice: guardedVoice, onKeyDown }
}

export type StudioEditorInput = ReturnType<typeof useStudioEditorInput>
