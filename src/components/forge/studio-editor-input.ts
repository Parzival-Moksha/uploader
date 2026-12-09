import { useEffect, useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent, type SyntheticEvent } from 'react'
import { useAgentVoiceInput } from '@/hooks/useAgentVoiceInput'
import { insertStudioDictation } from '@/lib/studio/studio-rules-client'
import { captureStudioTranscript, focusStudioEditorVoice, toggleStudioEditorVoice, watchStudioVoiceSession } from '@/lib/studio/studio-editor-session'
import { closeStationPanel, openStationPanel, stationPanelOpen, stationPanelSession, subscribeStationPanelSession, useStationPanelOpen } from './station-panel-control'

export const STUDIO_EDITOR_STYLE: CSSProperties = { width: 560, boxSizing: 'border-box', padding: 22, border: '4px solid #c9a463', borderRadius: 18, background: '#10262a', color: '#ffe8c2', fontFamily: 'Inter, system-ui, sans-serif', fontSize: 20 }
export const STUDIO_FIELD_STYLE: CSSProperties = { width: '100%', boxSizing: 'border-box', padding: 12, border: '2px solid #c9a463', borderRadius: 8, color: '#ffe8c2', background: '#0b1a1d', font: 'inherit' }
export const STUDIO_BUTTON_STYLE: CSSProperties = { padding: '10px 16px', minHeight: 52, border: '2px solid #c9a463', borderRadius: 8, color: '#ffe8c2', background: '#24403f', font: 'inherit', cursor: 'pointer' }
export const stopStudioEditorEvent = (event: SyntheticEvent) => event.stopPropagation()

/** Reuse the station input layer and existing voice typing; no new window or input manager. */
export function useStudioEditorInput<T extends HTMLInputElement | HTMLTextAreaElement>(id: string, value: string, setValue: (text: string) => void, keepAs: string) {
  const inputRef = useRef<T>(null)
  const open = useStationPanelOpen(id)
  const alive = useRef(true), generation = useRef(0), recordingGeneration = useRef(0)
  // Layout cleanup precedes the shared voice hook's passive cancel/onDone cleanup.
  useLayoutEffect(() => () => { alive.current = false; ++generation.current }, [])
  const current = useRef(value)
  current.current = value
  const focus = () => openStationPanel(id)
  const close = () => { ++generation.current; inputRef.current?.blur(); if (stationPanelOpen() === id) closeStationPanel() }
  const voice = useAgentVoiceInput({
    enabled: open, keepAs,
    // Both delivery and delayed focus belong to this particular recording.
    onTranscript: () => {},
    captureCompletion: () => {
      const session = stationPanelSession(), opened = generation.current, recording = ++recordingGeneration.current
      const active = () => alive.current && stationPanelOpen() === id && stationPanelSession() === session && generation.current === opened && recordingGeneration.current === recording
      return {
        active,
        deliver: captureStudioTranscript(active, transcript => {
          const el = inputRef.current
          setValue(insertStudioDictation(current.current, transcript, el?.selectionStart ?? current.current.length, el?.selectionEnd ?? current.current.length))
        }),
        focus: () => focusStudioEditorVoice(active, () => inputRef.current?.focus()),
      }
    },
  })
  useEffect(() => {
    if (open) inputRef.current?.focus()
    else { ++generation.current; if (document.activeElement === inputRef.current) inputRef.current?.blur() }
  }, [open])
  useEffect(() => {
    alive.current = true
    const unwatch = watchStudioVoiceSession(
      () => stationPanelOpen() === id ? stationPanelSession() : null,
      subscribeStationPanelSession,
      () => { ++generation.current; voice.stop() },
    )
    return () => { unwatch(); alive.current = false; ++generation.current; voice.stop(); if (stationPanelOpen() === id) closeStationPanel() }
  }, [id, voice.stop])
  const onKeyDown = (event: KeyboardEvent) => {
    event.stopPropagation()
    if (event.key === 'Escape') { event.preventDefault(); close() }
  }
  const guardedVoice = { ...voice, toggle: () => {
    const started = generation.current, session = stationPanelSession()
    return toggleStudioEditorVoice(voice, () => alive.current && stationPanelOpen() === id && stationPanelSession() === session && generation.current === started)
  } }
  return { inputRef, open, focus, close, voice: guardedVoice, onKeyDown }
}
