import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { flushSync } from '@react-three/fiber'
import { stationPanelSession, subscribeStationPanelSession } from './station-panel-control'
import { studioEditorOwnsInput, type StudioEditorInput } from './studio-editor-input'

export const STUDIO_TEXT_FONT = '20px monospace'
export const STUDIO_TEXT_LINE = 28

interface Selection { start: number; end: number; direction: 'forward' | 'backward' | 'none' }
interface HiddenFieldOptions {
  id: string
  ariaLabel?: string
  editor: StudioEditorInput
  value: string
  onChange: (value: string) => void
  disabled: boolean
  multiline: boolean
  width: number
  height: number
  maxLength?: number
  onSubmit: () => void
  onActionKeyDown?: (event: KeyboardEvent) => boolean
  actionFocus?: string | null
}

/** Native editing only: this input is never attached to a scene texture or given a visible screen location. */
export function useStudioHiddenField(options: HiddenFieldOptions) {
  const { id, editor, value, disabled, multiline, width, height, maxLength } = options
  const session = useSyncExternalStore(subscribeStationPanelSession, stationPanelSession, () => 0)
  const latest = useRef(options); latest.current = options
  const [selection, setSelection] = useState<Selection>({ start: 0, end: 0, direction: 'none' })
  const selected = useRef(selection)
  const [focused, setFocused] = useState(false)
  const saveSelection = (next: Selection) => {
    selected.current = next
    setSelection(previous => previous.start === next.start && previous.end === next.end && previous.direction === next.direction ? previous : next)
  }
  const readSelection = (node: HTMLInputElement | HTMLTextAreaElement) => saveSelection({ start: node.selectionStart ?? 0, end: node.selectionEnd ?? 0, direction: node.selectionDirection ?? 'none' })

  useLayoutEffect(() => {
    if (!editor.open) return
    const node = document.createElement(multiline ? 'textarea' : 'input')
    let disposed = false
    const owns = () => !disposed && studioEditorOwnsInput(id, session)
    const active = () => owns() && !latest.current.disabled
    node.dataset.studioKeystrokeCapture = id
    // Its microphone is a scene mesh; the global DOM-field mic must not attach an overlay here.
    node.dataset.voiceMic = 'off'
    node.setAttribute('aria-label', latest.current.ariaLabel ?? (multiline ? 'Studio rules' : 'Studio recording path'))
    node.tabIndex = -1; node.spellcheck = false; node.autocomplete = 'off'
    if (node instanceof HTMLInputElement) node.type = 'text'
    else node.wrap = 'soft'
    Object.assign(node.style, {
      position: 'fixed', left: '-100000px', top: '0', width: `${width}px`, height: `${height}px`,
      opacity: '0', pointerEvents: 'none', clipPath: 'inset(100%)', border: '0', padding: '0',
      font: STUDIO_TEXT_FONT, lineHeight: `${STUDIO_TEXT_LINE}px`, overflow: 'hidden', tabSize: '1',
      whiteSpace: multiline ? 'break-spaces' : 'pre', wordBreak: 'break-all', overflowWrap: 'anywhere',
    })
    node.value = latest.current.value.replace(/\r\n?/g, '\n')
    node.readOnly = latest.current.disabled
    if (maxLength !== undefined) node.maxLength = maxLength
    editor.inputRef.current = node
    const change = () => {
      if (!active()) return
      // The next native Ctrl+S/Enter must see the text already held by the keystroke capture.
      // This state belongs to Fiber's reconciler, whose default input priority can otherwise lag.
      flushSync(() => latest.current.onChange(node.value))
      readSelection(node)
    }
    const select = () => { if (active()) readSelection(node) }
    const focus = () => { if (owns()) { setFocused(true); readSelection(node) } }
    const blur = () => { if (!disposed) setFocused(false) }
    const key = (event: Event) => {
      if (!(event instanceof KeyboardEvent)) return
      event.stopPropagation()
      if (!owns()) { event.preventDefault(); return }
      if (event.isComposing) return
      if (latest.current.onActionKeyDown?.(event)) { event.preventDefault(); return }
      latest.current.editor.onKeyDown(event)
      if (event.defaultPrevented) return
      if (latest.current.disabled) {
        if (event.key === 'Enter' || event.key === 'Tab' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's')) event.preventDefault()
        return
      }
      if (((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') || (!multiline && event.key === 'Enter')) {
        event.preventDefault(); latest.current.onSubmit()
      } else if (event.key === 'Tab' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault()
      }
    }
    node.addEventListener('input', change)
    node.addEventListener('select', select)
    node.addEventListener('keyup', select)
    node.addEventListener('focus', focus)
    node.addEventListener('blur', blur)
    node.addEventListener('keydown', key)
    document.addEventListener('selectionchange', select)
    document.body.appendChild(node)
    const previous = selected.current
    node.setSelectionRange(Math.min(previous.start, node.value.length), Math.min(previous.end, node.value.length), previous.direction)
    if (owns()) node.focus({ preventScroll: true })
    return () => {
      disposed = true
      node.removeEventListener('input', change); node.removeEventListener('select', select)
      node.removeEventListener('keyup', select); node.removeEventListener('focus', focus)
      node.removeEventListener('blur', blur); node.removeEventListener('keydown', key)
      document.removeEventListener('selectionchange', select)
      if (editor.inputRef.current === node) editor.inputRef.current = null
      node.remove()
    }
    // Every raw session gets a new native target: a cancelled IME cannot write into a reopened editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, session, editor.open, multiline, width, height, maxLength, editor.inputRef])

  useLayoutEffect(() => {
    const node = editor.inputRef.current
    if (!node) { setFocused(false); return }
    // Keep the keyboard target while a request runs, so Close and other enabled actions remain reachable.
    node.readOnly = disabled
    node.dataset.studioActionFocus = options.actionFocus ?? 'field'
    node.setAttribute('aria-description', 'Tab or Shift+Tab moves through the scene buttons. Enter or Space presses the selected button.')
    const text = value.replace(/\r\n?/g, '\n')
    if (node.value !== text) {
      const previous = selected.current
      node.value = text
      node.setSelectionRange(Math.min(previous.start, text.length), Math.min(previous.end, text.length), previous.direction)
      readSelection(node)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, session, editor.open, disabled, editor.inputRef, options.actionFocus])

  const select = (start: number, end = start) => {
    const direction = end < start ? 'backward' : 'forward'
    const next = { start: Math.min(start, end), end: Math.max(start, end), direction } as Selection
    editor.focus()
    if (!studioEditorOwnsInput(id, stationPanelSession())) return
    saveSelection(next)
    const node = editor.inputRef.current
    if (node) { node.focus({ preventScroll: true }); node.setSelectionRange(next.start, next.end, direction) }
  }
  return { selection, focused, select }
}
