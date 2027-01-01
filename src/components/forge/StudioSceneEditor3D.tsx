'use client'

import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { fieldCaretLine, fieldIndexAt, layoutFieldLines, visibleFieldStart } from '@/lib/studio/studio-scene-field'
import { sceneEditorPoint } from '@/lib/studio/studio-scene-pointer'
import { sceneActionKey } from '@/lib/studio/studio-scene-actions'
import { controlCode } from '@/lib/controls/keybindings'
import { useInputManager } from '@/lib/input-manager'
import { watchStudioVoiceSession } from '@/lib/studio/studio-editor-session'
import { stationPanelSession, subscribeStationPanelSession } from './station-panel-control'
import { STUDIO_TEXT_FONT, STUDIO_TEXT_LINE, useStudioHiddenField } from './studio-hidden-field'
import { studioEditorOwnsInput, type StudioEditorInput } from './studio-editor-input'
import { useBoardFace } from './StudioBoard'
import { boardPressRouted } from '@/lib/studio/board-press'
import { useStudioSceneEvents } from './studio-scene-events'
import { useStudioSceneFont } from './studio-scene-font'

const PPM = 400, PIXELS = 3, PAD = 24
const uiFont = (size: number) => `700 ${size}px Inter, system-ui, sans-serif`
const C = { face: '#10262a', well: '#0b1a1d', edge: '#c9a463', title: '#e8c88a', text: '#ffe8c2', muted: '#d9c7a6', error: '#fca5a5', notice: '#f5cf82' }
interface Rect { x: number; y: number; w: number; h: number }
export interface StudioSceneAction { key: string; label: string; disabled?: boolean; active?: boolean; press: () => void }
export interface StudioSceneMessage { text: string; tone?: 'muted' | 'notice' | 'error' }
interface Props {
  id: string
  title: string
  subtitle?: string
  label: string
  ariaLabel?: string
  value: string
  placeholder?: string
  onChange: (value: string) => void
  onSubmit: () => void
  editor: StudioEditorInput
  disabled: boolean
  multiline?: boolean
  maxLength?: number
  width?: number
  actions: StudioSceneAction[]
  messages: StudioSceneMessage[]
  footer: string
  onHeight?: (height: number) => void
}

function contains(rect: Rect, x: number, y: number) { return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h }

/** These button faces are meshes sampling the same painted plate, with native raycast click handlers. */
function ActionMesh({ id, rect, width, height, texture, action, press, ownsRay }: {
  id: string
  rect: Rect; width: number; height: number; texture: THREE.CanvasTexture; action: StudioSceneAction; press: () => void; ownsRay: (ray: THREE.Ray) => boolean
}) {
  const geometry = useMemo(() => {
    const shape = new THREE.PlaneGeometry(rect.w / PPM, rect.h / PPM)
    const uv = shape.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (rect.x + uv.getX(i) * rect.w) / width, 1 - (rect.y + (1 - uv.getY(i)) * rect.h) / height)
    return shape
  }, [rect.x, rect.y, rect.w, rect.h, width, height])
  useEffect(() => () => geometry.dispose(), [geometry])
  const face = useRef<THREE.Mesh>(null)
  useBoardFace(face, () => { if (!action.disabled) press() }, height, false)
  return <mesh ref={face} geometry={geometry} position={[(rect.x + rect.w / 2 - width / 2) / PPM, (height / 2 - rect.y - rect.h / 2) / PPM, 0.002]}
    onPointerDown={event => { if (!boardPressRouted(event.nativeEvent, id) && ownsRay(event.ray)) event.stopPropagation() }}
    onClick={event => { if (boardPressRouted(event.nativeEvent, id) || !ownsRay(event.ray)) return; event.stopPropagation(); if (!action.disabled) press() }}>
    <meshBasicMaterial map={texture} toneMapped={false} side={THREE.FrontSide} />
  </mesh>
}

/** Visible pixels are painted directly, never captured from DOM. Native input is keystrokes only. */
export function StudioSceneEditor3D({ id, title, subtitle = '', label, ariaLabel, value, placeholder = '', onChange, onSubmit, editor, disabled, multiline = false, maxLength, width = 560, actions, messages, footer, onHeight }: Props) {
  const bodyHeight = multiline ? 252 : 52
  const fontReady = useStudioSceneFont()
  const [actionFocus, setActionFocusState] = useState<{ key: string | null; session: number }>({ key: null, session: 0 })
  const actionFocusRef = useRef(actionFocus)
  const focusAction = (key: string | null) => {
    const next = { key, session: stationPanelSession() }; actionFocusRef.current = next
    setActionFocusState(previous => previous.key === next.key && previous.session === next.session ? previous : next)
  }
  const keyboardFocus = actionFocus.session === stationPanelSession() ? actionFocus.key : null
  const hidden = useStudioHiddenField({ id, editor, ariaLabel, value, onChange: text => { focusAction(null); onChange(text) }, onSubmit, disabled, multiline, maxLength,
    onActionKeyDown: event => keyboardAction(event), actionFocus: keyboardFocus, width: width - 2 * PAD - 24, height: bodyHeight - 24 })
  const text = value.replace(/\r\n?/g, '\n')
  const [firstRow, setFirstRow] = useState(0)
  const drag = useRef<{ anchor: number; session: number; pointer: number } | null>(null)
  useEffect(() => {
    const end = (event: PointerEvent) => {
      if (drag.current?.pointer === event.pointerId) drag.current = null
    }
    window.addEventListener('pointerup', end, true)
    window.addEventListener('pointercancel', end, true)
    return () => {
      window.removeEventListener('pointerup', end, true)
      window.removeEventListener('pointercancel', end, true)
    }
  }, [])
  const group = useRef<THREE.Group>(null), plate = useRef<THREE.Mesh>(null)
  const ownsRay = useStudioSceneEvents(id, group, () => { drag.current = null })
  const alive = useRef(true), voiceIntent = useRef(0)
  const latestActions = useRef(actions); latestActions.current = actions
  useLayoutEffect(() => {
    alive.current = true
    const unwatch = watchStudioVoiceSession(
      () => studioEditorOwnsInput(id, stationPanelSession()) ? stationPanelSession() : null,
      listener => { const session = subscribeStationPanelSession(listener), input = useInputManager.subscribe(listener); return () => { session(); input() } },
      () => { ++voiceIntent.current },
    )
    return () => { alive.current = false; ++voiceIntent.current; unwatch() }
  }, [id])
  const surface = useMemo(() => {
    if (typeof document === 'undefined') return null
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')
    if (!ctx) return null
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4
    return { canvas, ctx, texture }
  }, [])
  useEffect(() => () => surface?.texture.dispose(), [surface])
  const measure = (s: string) => {
    if (!surface) return s.length * 12
    surface.ctx.font = STUDIO_TEXT_FONT
    return surface.ctx.measureText(s).width
  }
  const lines = useMemo(() => layoutFieldLines(text, multiline ? width - 2 * PAD - 24 : Infinity, measure), [text, width, multiline, surface]) // eslint-disable-line react-hooks/exhaustive-deps
  const rows = multiline ? Math.floor((bodyHeight - 24) / STUDIO_TEXT_LINE) : 1
  const caret = hidden.selection.direction === 'backward' ? hidden.selection.start : hidden.selection.end
  const caretRow = fieldCaretLine(lines, caret)
  useLayoutEffect(() => {
    setFirstRow(previous => visibleFieldStart(previous, caretRow, rows, lines.length))
  }, [caret, caretRow, rows, lines.length, text])

  const layout = useMemo(() => {
    const inner = width - 2 * PAD
    const paragraphs: Array<{ text: string; x: number; y: number; size: number; color: string }> = []
    let y = PAD + 46
    const paragraph = (raw: string, size: number, color: string, limit = 4) => {
      const read = raw.slice(0, 2048)
      if (surface) surface.ctx.font = uiFont(size)
      const wrapped = layoutFieldLines(read, inner, s => surface?.ctx.measureText(s).width ?? s.length * size * 0.6)
      for (let i = 0; i < Math.min(limit, wrapped.length); i++) {
        const more = i === limit - 1 && (wrapped.length > limit || raw.length > read.length)
        let line = wrapped[i].text
        if (more && surface) while (line && surface.ctx.measureText(line + '…').width > inner) line = line.slice(0, -1)
        paragraphs.push({ text: line + (more ? '…' : ''), x: PAD, y, size, color })
        y += size + 7
      }
      y += 8
    }
    if (subtitle) paragraph(subtitle, 16, C.muted, 3)
    paragraph(label, 18, C.text, 2)
    const field = { x: PAD, y, w: inner, h: bodyHeight }; y += bodyHeight + 16
    const buttons: Array<{ action: StudioSceneAction; rect: Rect }> = []
    let x = PAD
    for (const action of actions) {
      if (surface) surface.ctx.font = uiFont(21)
      const w = Math.min(inner, Math.max(100, (surface?.ctx.measureText(action.label.toUpperCase()).width ?? action.label.length * 12) + 28))
      if (x + w > width - PAD && x > PAD) { x = PAD; y += 66 }
      buttons.push({ action, rect: { x, y, w, h: 56 } }); x += w + 10
    }
    if (buttons.length) y += 72
    for (const message of messages) if (message.text) paragraph(message.text, 16, C[message.tone ?? 'muted'], message.tone === 'error' ? 5 : 3)
    paragraph(footer, 15, C.muted, 3)
    paragraph('Tab / Shift+Tab: buttons. Enter / Space: press.', 15, C.muted, 2)
    return { field, buttons, paragraphs, height: y + PAD }
  }, [width, title, subtitle, label, bodyHeight, actions, messages, footer, surface, fontReady])
  const height = layout.height
  useLayoutEffect(() => { onHeight?.(height) }, [height, onHeight])
  const line = lines[caretRow]
  const caretX = measure(line.text.slice(0, Math.max(0, caret - line.start)))
  const scrollX = multiline ? 0 : Math.max(0, caretX - layout.field.w + 28)
  const caretMesh = useRef<THREE.Mesh>(null)
  const caretInView = hidden.focused && keyboardFocus === null && !disabled && hidden.selection.start === hidden.selection.end && caretRow >= firstRow && caretRow < firstRow + rows
  useFrame(({ clock }) => { if (caretMesh.current) caretMesh.current.visible = caretInView && clock.elapsedTime % 1 < 0.55 })

  useLayoutEffect(() => {
    if (!surface) return
    const { canvas, ctx, texture } = surface, height = layout.height, field = layout.field
    const pixelWidth = Math.round(width * PIXELS), pixelHeight = Math.round(height * PIXELS)
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      // WebGL2 canvas uploads reuse immutable storage until the texture is disposed.
      // Keep the shared Texture object, but allocate fresh storage for the new size.
      texture.dispose()
      canvas.width = pixelWidth; canvas.height = pixelHeight
    }
    ctx.setTransform(PIXELS, 0, 0, PIXELS, 0, 0)
    ctx.fillStyle = C.face; ctx.fillRect(0, 0, width, height)
    ctx.lineWidth = 4; ctx.strokeStyle = C.edge; ctx.strokeRect(2, 2, width - 4, height - 4)
    ctx.font = uiFont(36); ctx.textBaseline = 'top'; ctx.fillStyle = C.title; ctx.fillText(title.toUpperCase(), PAD, PAD)
    for (const paragraph of layout.paragraphs) { ctx.font = uiFont(paragraph.size); ctx.fillStyle = paragraph.color; ctx.fillText(paragraph.text, paragraph.x, paragraph.y) }
    ctx.fillStyle = C.well; ctx.fillRect(field.x, field.y, field.w, field.h)
    ctx.strokeStyle = disabled ? '#40605c' : hidden.focused && keyboardFocus === null ? C.title : C.edge
    ctx.lineWidth = hidden.focused && keyboardFocus === null ? 3 : 2; ctx.strokeRect(field.x, field.y, field.w, field.h)
    ctx.save(); ctx.beginPath(); ctx.rect(field.x + 10, field.y + 8, field.w - 20, field.h - 16); ctx.clip()
    ctx.font = STUDIO_TEXT_FONT
    const from = hidden.selection.start, to = hidden.selection.end
    for (let i = firstRow; i < Math.min(lines.length, firstRow + rows); i++) {
      const row = lines[i], x = field.x + 12 - scrollX, y = field.y + 12 + (i - firstRow) * STUDIO_TEXT_LINE
      if (hidden.focused && to > from && from <= row.end && to > row.start) {
        const a = Math.max(row.start, from), b = Math.min(row.end, to)
        const left = measure(row.text.slice(0, a - row.start)), right = measure(row.text.slice(0, b - row.start))
        ctx.fillStyle = '#406f79'; ctx.fillRect(x + left, y, Math.max(to > row.end ? 8 : 0, right - left), STUDIO_TEXT_LINE)
      }
      ctx.fillStyle = disabled ? '#81948e' : C.text; ctx.fillText(row.text, x, y + 2)
    }
    if (!text && placeholder) { ctx.fillStyle = '#81948e'; ctx.fillText(placeholder, field.x + 12, field.y + 14) }
    ctx.restore()
    for (const { action, rect } of layout.buttons) {
      ctx.fillStyle = action.active ? '#8b452a' : action.disabled ? '#1b302f' : '#24403f'; ctx.fillRect(rect.x, rect.y, rect.w, rect.h)
      const keyFocus = hidden.focused && keyboardFocus === action.key && !action.disabled
      ctx.lineWidth = keyFocus ? 4 : 2; ctx.strokeStyle = keyFocus ? C.text : action.disabled ? '#49615b' : C.edge; ctx.strokeRect(rect.x, rect.y, rect.w, rect.h)
      ctx.font = uiFont(21); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = action.disabled ? '#81948e' : C.text
      ctx.fillText(action.label.toUpperCase(), rect.x + rect.w / 2, rect.y + rect.h / 2)
    }
    ctx.textAlign = 'left'; ctx.textBaseline = 'top'
    texture.needsUpdate = true
  }, [surface, layout, width, title, text, lines, firstRow, rows, scrollX, hidden.focused, hidden.selection, disabled, placeholder, keyboardFocus])

  const focus = (resetAction = true) => {
    if (resetAction) focusAction(null)
    editor.focus()
    if (studioEditorOwnsInput(id, stationPanelSession())) editor.inputRef.current?.focus({ preventScroll: true })
  }
  const point = (event: ThreeEvent<PointerEvent>) => plate.current ? sceneEditorPoint(event.ray, plate.current.matrixWorld, width, layout.height) : null
  const indexAt = (x: number, y: number) => {
    const row = Math.max(0, Math.min(lines.length - 1, firstRow + Math.floor((y - layout.field.y - 12) / STUDIO_TEXT_LINE)))
    return fieldIndexAt(lines[row], x - layout.field.x - 12 + scrollX, measure)
  }
  const pointerDown = (event: ThreeEvent<PointerEvent>) => {
    if (event.button !== 0 || boardPressRouted(event.nativeEvent, id) || !ownsRay(event.ray)) return
    event.stopPropagation()
    const at = point(event)
    if (!at) return
    if (disabled || !contains(layout.field, at.x, at.y)) return
    focus()
    const index = indexAt(at.x, at.y)
    const anchor = event.shiftKey ? (hidden.selection.direction === 'backward' ? hidden.selection.end : hidden.selection.start) : index
    drag.current = { anchor, session: stationPanelSession(), pointer: event.pointerId }
    hidden.select(anchor, index)
    try { (event.target as Element).setPointerCapture(event.pointerId) } catch { /* a synthetic touch press may have ended already */ }
  }
  const pointerMove = (event: ThreeEvent<PointerEvent>) => {
    if (!drag.current || drag.current.pointer !== event.pointerId) return
    if (!(event.buttons & 1) || !studioEditorOwnsInput(id, drag.current.session) || disabled) { drag.current = null; return }
    event.stopPropagation()
    const at = point(event)
    if (at) hidden.select(drag.current.anchor, indexAt(at.x, at.y))
  }
  const pointerUp = (event: ThreeEvent<PointerEvent>) => {
    if (drag.current === null) return
    event.stopPropagation(); drag.current = null
    try { (event.target as Element).releasePointerCapture(event.pointerId) } catch { /* capture can already be released by the browser */ }
  }
  const pressAction = (key: string, fromKeyboard = false) => {
    if (fromKeyboard && !studioEditorOwnsInput(id, stationPanelSession())) return
    if (key !== 'voice') {
      const action = latestActions.current.find(action => action.key === key)
      if (action && !action.disabled) action.press()
      return
    }
    focus(!fromKeyboard)
    const voiceAction = latestActions.current.find(action => action.key === key)
    if (!voiceAction || voiceAction.disabled) return
    const intent = ++voiceIntent.current
    if (fromKeyboard) {
      voiceAction.press()
      return
    }
    const session = stationPanelSession()
    // Opening via a touch click can be one event batch; wait for the voice hook's enabled state to render.
    requestAnimationFrame(() => {
      if (!alive.current || voiceIntent.current !== intent || !studioEditorOwnsInput(id, session)) return
      const action = latestActions.current.find(action => action.key === key)
      if (action && !action.disabled) action.press()
    })
  }
  const keyboardAction = (event: KeyboardEvent) => {
    const ticket = actionFocusRef.current
    const focused = ticket.session === stationPanelSession() ? ticket.key : null
    const next = sceneActionKey(event, focused, latestActions.current, controlCode('use'))
    if (!next) return false
    focusAction(next.focus)
    if (next.close) { editor.close(); return true }
    if (next.press) pressAction(next.press, true)
    return next.consume
  }
  useBoardFace(plate, (hit, event) => {
    if (!hit.uv || disabled) return
    const x = hit.uv.x * width, y = (1 - hit.uv.y) * layout.height
    if (!contains(layout.field, x, y)) return
    focus()
    const index = indexAt(x, y)
    const anchor = event.shiftKey ? (hidden.selection.direction === 'backward' ? hidden.selection.end : hidden.selection.start) : index
    if (event.type === 'pointerdown') drag.current = { anchor, session: stationPanelSession(), pointer: (event as PointerEvent).pointerId }
    hidden.select(anchor, index)
  }, surface ? layout.height : undefined)
  if (!surface) return null
  return <group ref={group}>
    <mesh ref={plate} onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp}
      onClick={event => {
        if (boardPressRouted(event.nativeEvent, id) || !ownsRay(event.ray)) return
        event.stopPropagation()
        if (!disabled && event.uv && contains(layout.field, event.uv.x * width, (1 - event.uv.y) * layout.height)) focus()
      }} onContextMenu={event => { if (!ownsRay(event.ray)) return; event.stopPropagation(); event.nativeEvent.preventDefault() }}
      onWheel={event => { if (!ownsRay(event.ray)) return; event.stopPropagation(); if (multiline) setFirstRow(previous => Math.max(0, Math.min(Math.max(0, lines.length - rows), previous + Math.sign(event.deltaY) * 3))) }}>
      <planeGeometry args={[width / PPM, layout.height / PPM]} />
      <meshBasicMaterial map={surface.texture} toneMapped={false} side={THREE.FrontSide} />
    </mesh>
    {layout.buttons.map(({ action, rect }) => <ActionMesh key={action.key} id={id} rect={rect} width={width} height={layout.height} texture={surface.texture} action={action} press={() => pressAction(action.key)} ownsRay={ownsRay} />)}
    <mesh ref={caretMesh} visible={false} position={[(layout.field.x + 12 + caretX - scrollX - width / 2) / PPM, (layout.height / 2 - layout.field.y - 12 - (caretRow - firstRow + 0.5) * STUDIO_TEXT_LINE) / PPM, 0.004]}>
      <planeGeometry args={[1.5 / PPM, STUDIO_TEXT_LINE / PPM]} />
      <meshBasicMaterial color={C.text} toneMapped={false} side={THREE.FrontSide} />
    </mesh>
  </group>
}
