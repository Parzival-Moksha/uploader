'use client'
// ░▒▓ A Studio station drawn in the world with NO HTML (Anorak 8 Dec, the owner's fifth ask: "it's HTML, so it's not gonna
// work ... can we not solve it any other way?") ▓▒░
// The panel is one mesh: the same canvas painting as the far plate (StationFarPlate3D's paintFarPlate), sharper (PX_LIVE),
// unmuted and with its plaque when he is near. While painting, every button records where it is (PlateHit); a click, a
// tap or the VR ray lands on the plane, its uv gives the panel pixel, and the hit there acts. Hovering outlines it. The
// keys are the live panel's (E frees the mouse and gives it back, F the quick change, the arrows step, P hears). It is
// depth-tested like every mesh, so walls hide it; from afar and near it is the same object, so there is one format.
// Stations listed in SCENE_STATIONS use this instead of the HtmlInScene panel (Pacing first; Boards does the rest after
// his look).

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import type { SpatialWebObject } from '@/lib/spatial-web'
import { controlCode, keyShort, matchesControl } from '@/lib/controls/keybindings'
import { STATION_ACCENTS, STUDIO_IDS, stationById, stationExplain, stationStatus, stationStatusLine } from '@/lib/studio/studio-ids'
import { useFeedStudioKeys, useStudioStationKeyName, useStudioStationLocked, useStudioStationWhy } from '@/lib/studio/use-studio'
import { useStationFocused } from '@/lib/studio/use-station-focus'
import {
  PANEL_LOCAL, PANEL_PX_PER_M, PANEL_TILT_RAD, PANEL_WIDTH_PX, keyStep, levelSteps, msLine, msOf, msStep, readPanel, stepCount, stepRange,
  withMode, writePanel, type PanelKind, type PanelMode, type PanelState,
} from '@/lib/studio/station-panel'
import { C, PX_LIVE, paintFarPlate, plateHeight, type FarPlateModel, type PlateHit } from './StationFarPlate3D'
import { hasPreview, previewPlan } from '@/lib/studio/station-preview'
import { playStationPreview, stationPreviewLabel, stationPreviewPlaying, stopStationPreview, subscribeStationPreview, toggleStationPreview } from '@/lib/studio/station-preview-player'
import { STATION_PANEL_LAYER, closeStationPanel, playerPress, quickChangePanel, setPanelValue, stationPanelOpen, useStationPanelOpen } from './station-panel-control'
import { useOasisStore } from '@/store/oasisStore'
import { useStudioSceneEvents } from './studio-scene-events'
import { useStudioSceneFont } from './studio-scene-font'
import { sceneEditorOwnsRay } from '@/lib/studio/studio-scene-pointer'
import { useInputManager } from '@/lib/input-manager'
import { SHOW_SWITCH_ID, showColor, showLabel, showOf } from '@/lib/studio/shows'

/** The stations drawn with no HTML (the rest keep the HtmlInScene panel until each is redrawn). */
export const SCENE_STATIONS: ReadonlySet<string> = new Set(['pacing'])

/** The lit edge's width outside the plate, in metres (as the far plate's). */
const EDGE_M = 0.035

/** What a hit id does to the setting: the next state, and whether the pick should sound (a chip, a bar). Null: not a
 *  setting (the HEAR button), or an id this panel does not know. Pure, so the test can walk every button. */
export function hitAction(id: string, kind: PanelKind, s: PanelState, details: readonly string[], ms?: Parameters<typeof msStep>[2]): { next: PanelState; start: boolean } | null {
  const [what, arg] = [id.slice(0, id.indexOf(':')), id.slice(id.indexOf(':') + 1)]
  if (what === 'mode') return { next: arg === 'auto' && kind === 'level' ? { ...s, mode: 'auto' } : withMode(kind, s, arg as PanelMode, details), start: false }
  if (what === 'level') return { next: arg === 'off' ? { ...s, mode: 'off' } : { ...s, mode: 'on', choice: arg }, start: arg !== 'off' }
  if (what === 'chip') return { next: { ...s, mode: 'on', choice: arg }, start: true }
  if (what === 'count') return { next: stepCount(s, Number(arg) as 1 | -1), start: false }
  if (what === 'from' || what === 'to') return { next: stepRange(s, what, Number(arg) as 1 | -1), start: false }
  if (what === 'ms' && ms) return { next: msStep(s, Number(arg) as 1 | -1, ms), start: false }
  return null
}

/** A station's painter: paintFarPlate's signature and result (the content's end y in panel px). Fills o.hits with its PlateHits. */
export type StationPainter = typeof paintFarPlate

const noDrag = () => {}

/** The plate's canvas size in pixels for a plate height. Each size gets its own canvas and its own CanvasTexture (Debugger,
 *  9 Dec): three's WebGL2 path gives a texture fixed-size storage on its first upload, and a texture resized in place kept the
 *  old, taller storage whenever an upload slipped past its dispose (Shorts and Upload text showed the old title above the
 *  measured plate). A texture that is never resized cannot keep another size's pixels. */
export function plateCanvasSize(heightPx: number): [number, number] {
  return [PANEL_WIDTH_PX * PX_LIVE, heightPx * PX_LIVE]
}

/** A click on the plate is taken before the world's dismiss only while this station's own panel holds the input on top. */
export function plateTakesClick(id: string, canClick: boolean, openId: string | null, layers: readonly string[]): boolean {
  return canClick && openId === id && layers[layers.length - 1] === STATION_PANEL_LAYER
}

export function StationScenePanel3D({ object, kind, canClickInteract, paint = paintFarPlate }: { object: SpatialWebObject; kind: PanelKind; canClickInteract: boolean; paint?: StationPainter }) {
  useFeedStudioKeys()
  const station = stationById(object.id)
  const key = station?.key ?? ''
  const details = useMemo(() => station?.details ?? [], [station])
  const noAuto = Boolean(station?.noAuto)
  const status = stationStatus(key)
  const accent = STATION_ACCENTS[key] || '#f43f5e'
  const near = useStationFocused(object.id)
  const open = useStationPanelOpen(object.id)
  const locked = useStudioStationLocked(object.id)
  const why = useStudioStationWhy(object.id)
  const keyName = useStudioStationKeyName(object.id)
  const s = readPanel(kind, object.value, details)
  const scale = typeof object.scale === 'number' ? object.scale : Array.isArray(object.scale) ? object.scale[0] : 1
  const unscale = scale > 0 ? 1 / scale : 1
  const useKey = keyShort(controlCode('use'))
  const turnKey = keyShort(controlCode('focus'))
  const show = useOasisStore(st => st.spatialWebObjects.find(o => o.id === SHOW_SWITCH_ID)?.value)
  const styleValue = useOasisStore(st => st.spatialWebObjects.find(o => o.id === 'studio-style')?.value)
  const previews = hasPreview(key) && status === 'works'
  const conversation = useOasisStore(st => key === 'diarization' && st.spatialWebObjects.some(o => o.id === STUDIO_IDS.shrine)
    && st.agentEngine.order.some(id => st.agentEngine.agents[id]?.owned))
  const playing = useSyncExternalStore(subscribeStationPreview, () => stationPreviewPlaying() === object.id, () => false)

  // Setting it: the live panel's rules (StationPanel3D): a value only when it changes; a pick that sounds plays it.
  const latest = useRef(object.value)
  latest.current = object.value
  const set = (next: PanelState) => {
    const value = writePanel(kind, next)
    if (value !== latest.current) { latest.current = value; setPanelValue(object.id, value) }
    playerPress()
  }
  const setAndHear = (next: PanelState, start: boolean) => {
    const plan = previews ? previewPlan(key, next, styleValue) : null
    const isPlaying = stationPreviewPlaying() === object.id
    if (start && isPlaying && plan && stationPreviewLabel() === plan.label) { stopStationPreview(); return }
    set(next)
    if (plan && (start || isPlaying)) playStationPreview(object.id, plan)
    else if (isPlaying) stopStationPreview()
  }
  const setAndHearRef = useRef(setAndHear)
  setAndHearRef.current = setAndHear

  // While it has the mouse: E or Esc gives it back; the arrows step it; F the quick change; P hears it.
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat && event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
      const cur = () => readPanel(kind, latest.current, details)
      let handled = true
      if (event.key === 'Escape' || matchesControl(event.code, 'use')) closeStationPanel()
      else if (matchesControl(event.code, 'focus')) quickChangePanel(object.id)
      else if (event.key === 'ArrowUp') setAndHearRef.current(keyStep(kind, cur(), 'up', details, noAuto), false)
      else if (event.key === 'ArrowDown') setAndHearRef.current(keyStep(kind, cur(), 'down', details, noAuto), false)
      else if (event.key === 'ArrowRight') setAndHearRef.current(keyStep(kind, cur(), 'right', details, noAuto), false)
      else if (event.key === 'ArrowLeft') setAndHearRef.current(keyStep(kind, cur(), 'left', details, noAuto), false)
      else if (event.code === 'KeyP' && previews) toggleStationPreview(object.id, previewPlan(key, cur(), styleValue))
      else handled = false
      if (handled) { event.preventDefault(); event.stopImmediatePropagation() }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, kind, object.id])
  useEffect(() => () => { if (stationPanelOpen() === object.id) closeStationPanel() }, [object.id])
  useEffect(() => () => { if (stationPreviewPlaying() === object.id) stopStationPreview() }, [object.id])

  // The painting: the far plate's model, near or not, with its hits; its height follows what it paints.
  const model = useMemo<FarPlateModel>(() => ({
    stationKey: key,
    title: object.label || station?.label || '',
    accent,
    kind,
    state: s,
    details,
    noAuto,
    status,
    statusLine: status === 'works' ? '' : stationStatusLine(key),
    locked: Boolean(locked),
    why: why || '',
    needsKey: keyName || undefined,
    explain: stationExplain(key),
    tag: show !== undefined ? { label: showLabel(showOf(show)), color: showColor(showOf(show)) } : null,
    ms: station?.ms ? { value: `${msOf(s, station.ms)} ms`, line: msLine(s, station.ms) } : null,
    playing,
    conversation,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [key, object.label, object.value, station, accent, kind, details, locked, why, keyName, show, playing, status, conversation])
  const [hover, setHover] = useState<string | null>(null)
  const [heightPx, setHeightPx] = useState(560)
  const hits = useRef<PlateHit[]>([])
  // Its clicks reach the plate before CameraController's canvas listener pops the panel's layer (Merge Kid, 9 Dec: the
  // plate closed on its first click). Boards' hook, shared with the Rules editor; nothing to drag here, so no cancel.
  // The hook reads its group at the click, and this one hands it the plate only while THIS station's panel holds the
  // input on top (Merge Kid's second hold): with no panel open the world and Fiber see the click as before (the lock,
  // the press), and with another panel or layer on top a click on the plate still dismisses it.
  const plate = useRef<THREE.Group>(null)
  // Clicks on the plate: always while its own panel is open (E freed the mouse for it, as the HTML panel's buttons did), and
  // otherwise only where the world lets meshes take clicks (RP1, read-only). Before 9 Dec the open panel ignored every click in
  // normal play (canClickInteract alone), so only the keys worked: the walking click run 3/4 found no hover and no press.
  const clickable = canClickInteract || open
  const canClick = useRef(clickable)
  canClick.current = clickable
  const claim = useMemo(() => ({
    get current() {
      return plateTakesClick(object.id, canClick.current, stationPanelOpen(), useInputManager.getState()._uiLayerStack) ? plate.current : null
    },
  }), [object.id])
  useStudioSceneEvents(claim, noDrag)
  const scene = useThree(st => st.scene), getThree = useThree(st => st.get)
  /** A scene object in front of the plate keeps its click (the hook's own test, on the plate whether claimed or not). */
  const ownsRay = (ray: THREE.Ray) => {
    const group = plate.current
    if (!group) return false
    const raycaster = new THREE.Raycaster()
    raycaster.layers.mask = getThree().raycaster.layers.mask
    raycaster.ray.copy(ray)
    return sceneEditorOwnsRay(scene, group, raycaster)
  }
  // One canvas + texture per plate size (plateCanvasSize says why); the previous size's texture is freed when it is replaced.
  const surface = useMemo(() => {
    if (typeof document === 'undefined') return null
    const c = document.createElement('canvas')
    ;[c.width, c.height] = plateCanvasSize(heightPx)
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 8
    return { canvas: c, texture: t }
  }, [heightPx])
  useEffect(() => () => { surface?.texture.dispose() }, [surface])
  const canvas = surface?.canvas ?? null, texture = surface?.texture ?? null
  // Inter 700 is bundled but not registered until loaded (Boards, 9 Dec): paint and measure again once it is, so the plate's
  // words and its height are Inter's, not a fallback's.
  const fontReady = useStudioSceneFont()
  const lit = near || open
  // A layout effect: painted before the frame that uploads it.
  useLayoutEffect(() => {
    if (!canvas || !texture) return
    const [pw, ph] = plateCanvasSize(heightPx)
    canvas.width = pw; canvas.height = ph   // the same size as made: only clears the canvas and its 2D state for this paint
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const found: PlateHit[] = []
    const end = paint(ctx, model, heightPx, { near: lit, hover, hits: found, open, px: PX_LIVE, keys: { use: useKey, focus: turnKey } })
    hits.current = found
    const want = plateHeight(end)
    if (Math.abs(want - heightPx) > 1) { setHeightPx(want); return }   // painted again at its own height
    texture.needsUpdate = true
  }, [model, heightPx, lit, hover, open, canvas, texture, useKey, turnKey, paint, fontReady])

  // The edge in its colour while E and F act on it, pulsing while its preview plays.
  const edgeMaterial = useRef<THREE.MeshBasicMaterial>(null)
  useFrame(({ clock }) => {
    const m = edgeMaterial.current
    if (!m) return
    const opacity = playing ? 0.55 + 0.45 * (0.5 + 0.5 * Math.sin((clock.elapsedTime * Math.PI) / 1.2)) : 1
    if (m.opacity !== opacity) m.opacity = opacity
  })
  const w = PANEL_WIDTH_PX / PANEL_PX_PER_M, h = heightPx / PANEL_PX_PER_M
  const band = useMemo(() => {
    const shape = new THREE.Shape()
    const W2 = w / 2 + EDGE_M, H2 = h / 2 + EDGE_M
    shape.moveTo(-W2, -H2); shape.lineTo(W2, -H2); shape.lineTo(W2, H2); shape.lineTo(-W2, H2); shape.lineTo(-W2, -H2)
    const hole = new THREE.Path()
    hole.moveTo(-w / 2, -h / 2); hole.lineTo(-w / 2, h / 2); hole.lineTo(w / 2, h / 2); hole.lineTo(w / 2, -h / 2); hole.lineTo(-w / 2, -h / 2)
    shape.holes.push(hole)
    return new THREE.ShapeGeometry(shape)
  }, [w, h])
  useEffect(() => () => { band.dispose() }, [band])

  /** The hit under a pointer on the plane (its uv -> panel pixels). */
  const hitAt = (event: ThreeEvent<PointerEvent | MouseEvent>): PlateHit | null => {
    const uv = event.uv
    if (!uv) return null
    const x = uv.x * PANEL_WIDTH_PX, y = (1 - uv.y) * heightPx
    return hits.current.find(t => x >= t.x && x <= t.x + t.w && y >= t.y && y <= t.y + t.h) ?? null
  }
  /** At the moment of the press, not as last rendered (Merge Kid, 9 Dec: with a layer above Pacing, an unclaimed click pops both
   *  layers in CameraController and can reach Fiber before React commits the close): in normal play the press counts only while
   *  Pacing's own panel holds the input on top right now. */
  const pressable = () => canClickInteract || plateTakesClick(object.id, true, stationPanelOpen(), useInputManager.getState()._uiLayerStack)
  const press = (event: ThreeEvent<MouseEvent>) => {
    if (!pressable() || !ownsRay(event.ray)) return
    event.stopPropagation()
    const t = hitAt(event)
    if (!t) return
    if (t.id === 'conversation' && conversation) {
      closeStationPanel()
      window.dispatchEvent(new Event('oasis:studio-conversation'))
      return
    }
    if (t.id === 'hear') { if (playing) stopStationPreview(); else toggleStationPreview(object.id, previewPlan(key, s, styleValue)); return }
    if (keyName && status === 'works') { quickChangePanel(object.id); return }   // NEEDS A KEY: F's keychain
    const act = hitAction(t.id, kind, s, details, station?.ms)
    if (act) setAndHear(act.next, act.start && previews)
  }
  const move = (event: ThreeEvent<PointerEvent>) => {
    if (!clickable) return
    const id = hitAt(event)?.id ?? null
    if (id !== hover) setHover(id)
    if (typeof document !== 'undefined') document.body.style.cursor = id ? 'pointer' : ''
  }
  const leave = () => { if (hover) setHover(null); if (typeof document !== 'undefined') document.body.style.cursor = '' }
  useEffect(() => () => { if (typeof document !== 'undefined') document.body.style.cursor = '' }, [])
  // Closed (E, Esc, a click on the world) with the pointer still over a button: the highlight and the hand go with it, not
  // only at the next pointer-out (Merge Kid, 9 Dec).
  useEffect(() => {
    if (clickable) return
    setHover(null)
    if (typeof document !== 'undefined' && document.body.style.cursor === 'pointer') document.body.style.cursor = ''
  }, [clickable])

  if (!texture) return null
  return (
    <group scale={[unscale, unscale, unscale]}>
      <group position={[PANEL_LOCAL.x, PANEL_LOCAL.y - object.position[1], PANEL_LOCAL.z]} rotation={[-PANEL_TILT_RAD, 0, 0]}>
        {/* The clickable face alone is the plate the click claim and the press test look for (Merge Kid, 9 Dec): a ray from
            behind meets the back first, which is not in it, so a click from behind stays the world's. */}
        <group ref={plate}>
          <mesh onClick={press} onPointerMove={move} onPointerOut={leave} userData={{ studioPanel: object.id }}>
            <planeGeometry args={[w, h]} />
            <meshBasicMaterial map={texture} transparent toneMapped={false} side={THREE.FrontSide} />
          </mesh>
          <mesh visible={lit || playing} geometry={band} position={[0, 0, 0.002]}>
            <meshBasicMaterial ref={edgeMaterial} color={accent} transparent toneMapped={false} side={THREE.FrontSide} />
          </mesh>
        </group>
        {/* The back (the look sheet, Architect 9 Dec): a 3 cm walnut slab behind the face, four brass rivets, no words. */}
        <mesh position={[0, 0, -0.016]}>
          <boxGeometry args={[Math.max(0.01, w - 0.02), Math.max(0.01, h - 0.02), 0.03]} />
          <meshStandardMaterial color={C.walnutDark} roughness={0.85} />
        </mesh>
        {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sy]) => (
          <mesh key={`${sx}${sy}`} position={[sx * (w / 2 - 0.045), sy * (h / 2 - 0.045), -0.032]}>
            <sphereGeometry args={[0.012, 10, 8]} />
            <meshStandardMaterial color={C.brass} metalness={0.7} roughness={0.35} />
          </mesh>
        ))}
      </group>
    </group>
  )
}

/** The level steps a Pacing-like panel offers, for the test: off, then its steps. */
export function levelIds(details: readonly string[]): string[] {
  return ['level:off', ...levelSteps(details).map(x => `level:${x}`)]
}
