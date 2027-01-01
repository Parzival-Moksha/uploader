'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { SpatialWebObject } from '@/lib/spatial-web'
import { controlCode, keyShort, matchesControl } from '@/lib/controls/keybindings'
import { SHOWS, isShowName, showLabel, showOf } from '@/lib/studio/shows'
import { addShow, applyShow, loadShows, showsLoaded, subscribeShows } from '@/lib/studio/shows-client'
import { PANEL_PX_PER_M } from '@/lib/studio/station-panel'
import { useOasisStore } from '@/store/oasisStore'
import { isNewShowKey, playerPress, stationPanelSession } from './station-panel-control'
import { studioEditorOwnsInput, useStudioEditorInput } from './studio-editor-input'
import { StudioSceneEditor3D } from './StudioSceneEditor3D'
import { BoardsShowScenePlate3D } from './BoardsShowScenePlate3D'

/** The open show switch's keys (Merge Kid, 9 Dec: New Show had no key, only the mesh click): Esc cancels a name being typed;
 *  otherwise E or Esc closes, F and right / down step to the next show, left / up to the previous, + starts a new show
 *  (plain or with Shift only: Ctrl / Meta / Alt + is the browser's zoom and stays the browser's, Merge Kid 9 Dec).
 *  + is decided first, so a Use or Focus rebound to Equal never takes Shift+= (Merge Kid, 9 Dec). */
export function showSwitchKey(event: { key: string; code: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }, adding: boolean): 'cancel' | 'close' | 'next' | 'previous' | 'new' | null {
  if (adding) return event.key === 'Escape' ? 'cancel' : null
  if (isNewShowKey(event)) return 'new'   // not N: that is next-agent's key
  if (event.ctrlKey || event.metaKey || event.altKey) return event.key === 'Escape' ? 'close' : null   // the browser's (zoom, find)
  if (event.key === 'Escape' || matchesControl(event.code, 'use')) return 'close'
  if (matchesControl(event.code, 'focus') || event.key === 'ArrowRight' || event.key === 'ArrowDown') return 'next'
  if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') return 'previous'
  return null
}

/** Mount inside the existing unscaled gate group; this replaces only the selector's panel body. */
export function BoardsShowSceneBody({ object }: { object: SpatialWebObject }) {
  const [adding, setAdding] = useState(false), [name, setName] = useState(''), [error, setError] = useState(''), [creating, setCreating] = useState(false)
  const [plateHeight, setPlateHeight] = useState(520), [formHeight, setFormHeight] = useState(324)
  const alive = useRef(true), request = useRef(0), busy = useRef(false)
  const retryFocus = useRef<{ generation: number; session: number } | null>(null)
  const editor = useStudioEditorInput(object.id, name, setName, 'Studio show name')
  const current = showOf(object.value)
  const loaded = useSyncExternalStore(subscribeShows, showsLoaded, () => null)
  const keys = useMemo(() => {
    const out: string[] = SHOWS.map(show => show.key)
    for (const key of Object.keys(loaded || {})) if (!out.includes(key)) out.push(key)
    if (isShowName(current) && !out.includes(current)) out.push(current)
    return out
  }, [loaded, current])
  const keysRef = useRef(keys); keysRef.current = keys
  useEffect(() => {
    let active = true
    void loadShows(true).then(shows => {
      if (!active || !shows) return
      const state = useOasisStore.getState(), value = state.spatialWebObjects.find(item => item.id === object.id)?.value
      applyShow(value, state.spatialWebObjects, (id, value) => useOasisStore.getState().updateSpatialWebObject(id, { value }))
    })
    return () => { active = false }
  }, [object.id])
  // Invalidate before any promise delivery between layout teardown and passive cleanup.
  useLayoutEffect(() => { alive.current = true; return () => { alive.current = false; ++request.current } }, [])
  useEffect(() => {
    if (creating) return
    const retry = retryFocus.current; retryFocus.current = null
    // The child has re-enabled its native target before this passive effect runs.
    if (retry && alive.current && request.current === retry.generation && studioEditorOwnsInput(object.id, retry.session)) editor.inputRef.current?.focus({ preventScroll: true })
  }, [creating, object.id, editor.inputRef])

  const pick = (show: string) => {
    ++request.current // A newer manual choice takes precedence over an outstanding create result.
    const state = useOasisStore.getState(), selector = state.spatialWebObjects.find(item => item.id === object.id)
    if (selector && !(selector.options || []).some(option => option.value === show)) state.updateSpatialWebObject(object.id, { options: [...(selector.options || []), { value: show, label: showLabel(show) }] })
    if (show !== selector?.value) void useOasisStore.getState().interactSpatialWebObject(object.id, 'change', show)
    playerPress()
  }
  const step = (direction: 1 | -1) => {
    const list = keysRef.current, value = useOasisStore.getState().spatialWebObjects.find(item => item.id === object.id)?.value
    const index = Math.max(0, list.indexOf(showOf(value)))
    pick(list[(index + direction + list.length) % list.length])
  }
  const cancel = () => { editor.close(); ++request.current; retryFocus.current = null; setAdding(false); setName(''); setError('') }
  const create = async () => {
    if (busy.current) return
    const wanted = name.trim().toLowerCase().replace(/\s+/g, '-')
    if (!isShowName(wanted)) { setError('Lowercase letters and dashes, like reactions or late-night.'); return }
    const generation = ++request.current, session = stationPanelSession()
    busy.current = true; setCreating(true); setError('')
    const made = await addShow(wanted)
    if (alive.current) {
      if (request.current === generation && studioEditorOwnsInput(object.id, session)) {
        if (made.ok === false) { retryFocus.current = { generation, session }; setError(made.error) }
        else { editor.close(); setAdding(false); setName(''); setError(''); pick(made.show) }
      }
      setCreating(false)
    }
    busy.current = false
  }
  useEffect(() => { if (!editor.open && adding) cancel() }, [editor.open, adding])
  const startAdding = () => { ++request.current; setAdding(true); setError(''); editor.focus() }
  const controls = useRef({ adding, step, cancel, close: editor.close, startAdding }); controls.current = { adding, step, cancel, close: editor.close, startAdding }
  useEffect(() => {
    if (!editor.open) return
    const key = (event: KeyboardEvent) => {
      if (event.repeat || !studioEditorOwnsInput(object.id, stationPanelSession())) return
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      const latest = controls.current
      const action = showSwitchKey(event, latest.adding)
      if (action === 'cancel') latest.cancel()
      else if (action === 'close') latest.close()
      else if (action === 'next') latest.step(1)
      else if (action === 'previous') latest.step(-1)
      else if (action === 'new') latest.startAdding()
      if (action) { event.preventDefault(); event.stopImmediatePropagation() }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [editor.open, object.id])
  const nameEditor = { ...editor, onKeyDown: (event: KeyboardEvent) => {
    event.stopPropagation()
    if (event.key === 'Escape') { event.preventDefault(); cancel() }
    else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') event.preventDefault()
  } }
  const useKey = keyShort(controlCode('use')), turnKey = keyShort(controlCode('focus'))
  const model = useMemo(() => ({ keys, current, open: editor.open, adding, useKey, turnKey }),
    [keys, current, editor.open, adding, useKey, turnKey])
  return <group>
    <BoardsShowScenePlate3D model={model}
      pick={pick} add={startAdding} onHeight={setPlateHeight} />
    {adding && <group position={[0, -(plateHeight + formHeight) / (2 * PANEL_PX_PER_M) - .04, 0]}>
      <StudioSceneEditor3D id={object.id} title="NEW SHOW" label="Name" ariaLabel="New show name" value={name} placeholder="reactions" maxLength={32}
        onChange={value => { setName(value); setError('') }} onSubmit={() => { void create() }} editor={nameEditor} disabled={creating} onHeight={setFormHeight}
        actions={[{ key: 'create', label: creating ? 'CREATING...' : 'CREATE', disabled: creating, press: () => { void create() } }, { key: 'cancel', label: 'CANCEL', press: cancel }]}
        messages={error ? [{ text: error, tone: 'error' }] : [{ text: 'starts as a copy of DEFAULT; set its stations after' }]}
        footer="Enter creates; Esc cancels the name." />
    </group>}
  </group>
}
