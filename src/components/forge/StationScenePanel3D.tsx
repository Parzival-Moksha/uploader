'use client'
// ░▒▓ A Studio station drawn in the world with NO HTML (Anorak 8 Dec, the owner's fifth ask: "it's HTML, so it's not gonna
// work ... can we not solve it any other way?") ▓▒░
// The panel is one mesh: the same canvas painting as the far plate (StationFarPlate3D's paintFarPlate), sharper (PX_LIVE),
// with a material tint at a distance. Each control records a PlateHit for its UV.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import type { SpatialWebObject } from '@/lib/spatial-web'
import { controlCode, keyShort } from '@/lib/controls/keybindings'
import { useShallow } from 'zustand/react/shallow'
import { VIDEO_BUTTON_EVENT } from '@/lib/video-keys'
import { chooseSpeakerLabels, subscribeSpeakerLabelChoice, wantsCloudSpeakerLabels } from '@/lib/studio/speaker-label-choice'
import { toggleUploadPart } from '@/lib/studio/output-options'
import { STATION_ACCENTS, STUDIO_IDS, stationById, stationValue, stationExplain, stationStatus, stationStatusLine } from '@/lib/studio/studio-ids'
import { useFeedStudioKeys, useStudioStationKeyName, useStudioStationLocked, useStudioStationNotice, useStudioStationWhy, useStudioVoiceReady } from '@/lib/studio/use-studio'
import { useStationFocused } from '@/lib/studio/use-station-focus'
import { registerPanelAim } from '@/lib/studio/station-focus'
import {
  PANEL_LOCAL, PANEL_PX_PER_M, PANEL_TILT_RAD, PANEL_WIDTH_PX, msLine, msOf, msStep, readPanel, stepCount, stepRange,
  withMode, writePanel, type PanelKind, type PanelMode, type PanelState,
} from '@/lib/studio/station-panel'
import { C, PX_LIVE, edgeBand, paintFarPlate, plateHeight, type FarPlateModel, type PlateHit } from './StationFarPlate3D'
import { effectPreview, hasPreview, previewPlan, voiceSample } from '@/lib/studio/station-preview'
import { musicProgress, playPersonalVoice, seekMusic, playStationPreview, stationPreviewLabel, stationPreviewPlaying, stopStationPreview, subscribeStationPreview, toggleStationPreview } from '@/lib/studio/station-preview-player'
import { STATION_PANEL_LAYER, playerPress, quickChangePanel, setPanelValue, stationPanelOpen, useStationPanelOpen } from './station-panel-control'
import { useOasisStore } from '@/store/oasisStore'
import { BoardHover, useBoardFace } from './StudioBoard'
import { useStudioSceneFont } from './studio-scene-font'
import { sceneEditorOwnsRay } from '@/lib/studio/studio-scene-pointer'
import { boardPressRouted } from '@/lib/studio/board-press'
import { useInputManager } from '@/lib/input-manager'
import { SHOW_SWITCH_ID, showColor, showLabel, showOf } from '@/lib/studio/shows'

/** The stations drawn with no HTML (the rest keep the HtmlInScene panel until each is redrawn). */
export const SCENE_STATIONS: ReadonlySet<string> = new Set(['pacing'])

/** The lit edge's width outside the plate, in metres (as the far plate's). */
const EDGE_M = 0.014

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

export const STATION_SCALE = 1.5
const noPick = () => {}
const EDIT_STATIONS = new Set(['captions', 'hook', 'style', 'fillers', 'pacing', 'sfx', 'vfx', 'music', 'fx-corner'])

export function seekFraction(hit: PlateHit, u: number): number {
  return Math.max(0, Math.min(1, (u * PANEL_WIDTH_PX - hit.x) / hit.w))
}

/** The moving parts sit over the static track. Neither takes a ray or repaints the board. */
function Playhead({ id, height, hits }: { id: string; height: number; hits: { current: PlateHit[] } }) {
  const fill = useRef<THREE.Mesh>(null), thumb = useRef<THREE.Mesh>(null)
  useFrame(() => {
    const bar = hits.current.find(hit => hit.id === 'seek')
    if (!fill.current || !thumb.current || !bar) return
    const pos = musicProgress(id) * bar.w
    const x = bar.x - PANEL_WIDTH_PX / 2, y = height / 2 - bar.y - bar.h / 2
    fill.current.position.set(x + pos / 2, y, 1)
    fill.current.scale.x = pos
    thumb.current.position.set(x + pos, y, 1.3)
  })
  return <group scale={1 / PANEL_PX_PER_M}>
    <mesh ref={fill} raycast={noPick}>
      <planeGeometry args={[1, 10]} />
      <meshBasicMaterial color="#54e9ad" toneMapped={false} />
    </mesh>
    <mesh ref={thumb} raycast={noPick}>
      <circleGeometry args={[9, 24]} />
      <meshBasicMaterial color="#fff4cc" toneMapped={false} />
    </mesh>
  </group>
}

/** The plate's canvas size in pixels for a plate height. Each size gets its own canvas and its own CanvasTexture (Debugger,
 *  9 Dec): three's WebGL2 path gives a texture fixed-size storage on its first upload, and a texture resized in place kept the
 *  old, taller storage whenever an upload slipped past its dispose (Shorts and Upload text showed the old title above the
 *  measured plate). A texture that is never resized cannot keep another size's pixels. */
export function plateCanvasSize(heightPx: number): [number, number] {
  return [PANEL_WIDTH_PX * PX_LIVE, heightPx * PX_LIVE]
}

/** Walking controls take clicks directly. An open modal still owns its input. */
export function plateTakesClick(id: string, canClick: boolean, openId: string | null, layers: readonly string[]): boolean {
  return canClick && (layers.length === 0 && openId === null || openId === id && layers[layers.length - 1] === STATION_PANEL_LAYER)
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
  const notice = useStudioStationNotice(object.id)
  const worldId = useOasisStore(st => st.viewingWorldId || st.activeWorldId)
  const cloudSpeakers = useSyncExternalStore(subscribeSpeakerLabelChoice, () => wantsCloudSpeakerLabels(worldId), () => false)
  const voiceReady = useStudioVoiceReady()
  const keyName = useStudioStationKeyName(object.id)
  const s = useMemo(() => readPanel(kind, station?.noAuto ? stationValue(station, object.value) : object.value, details),
    [kind, station, object.value, details])
  const scale = typeof object.scale === 'number' ? object.scale : Array.isArray(object.scale) ? object.scale[0] : 1
  const unscale = scale > 0 ? 1 / scale : 1
  const useKey = keyShort(controlCode('use'))
  const turnKey = keyShort(controlCode('focus'))
  const show = useOasisStore(st => st.spatialWebObjects.find(o => o.id === SHOW_SWITCH_ID)?.value)
  const styleValue = useOasisStore(st => key === 'music' ? st.spatialWebObjects.find(o => o.id === 'studio-style')?.value : undefined)
  const results = useOasisStore(useShallow(st => st.placedCatalogAssets.filter(asset =>
    key === 'shorts' ? /^studio-result-short(?:-\d+)?$/.test(asset.id) && Boolean(asset.videoUrl) :
      key === 'thumbnail' && asset.id === STUDIO_IDS.thumbPick && Boolean(asset.imageUrl))))
  const textResult = useOasisStore(st => key === 'upload-text'
    ? st.spatialWebObjects.find(o => o.id === STUDIO_IDS.resultText)?.value : null)
  const transcriptResult = useOasisStore(st => key === 'transcription'
    ? st.spatialWebObjects.find(o => o.id === 'studio-result-transcript')?.value : undefined)
  const mainResult = useOasisStore(st => EDIT_STATIONS.has(key)
    ? st.placedCatalogAssets.find(a => a.id === STUDIO_IDS.resultVideo && a.videoUrl) : undefined)
  const stationResults = useMemo(() => [
    ...results.map((asset, index) => ({ id: `result:${asset.id}`, label: asset.videoUrl ? `Play / pause short ${index + 1}` : 'View thumbnail' })),
    ...(mainResult ? [{ id: `result:${mainResult.id}`, label: 'Play / pause video' }] : []),
    ...(typeof textResult === 'string' && /(?:^|\n)(?:Title|Description|Chapters)\n/.test(textResult) ? [{ id: 'copy-result', label: 'Copy upload text' }] : []),
    ...(typeof transcriptResult === 'string' && transcriptResult ? [{ id: 'copy-transcript', label: 'Copy transcript excerpt' }] : []),
  ], [mainResult, results, textResult, transcriptResult])
  const previews = hasPreview(key) && status === 'works'
  const previewLabel = useSyncExternalStore(subscribeStationPreview,
    () => stationPreviewPlaying() === object.id ? stationPreviewLabel() : null, () => null)
  const playing = previewLabel !== null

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
    if (start && isPlaying && plan && stationPreviewLabel() === plan.label) {
      // Pinning the currently automatic track changes its setting, not its playback position.
      if (writePanel(kind, next) !== latest.current) set(next)
      else stopStationPreview()
      return
    }
    set(next)
    if (plan && (start || isPlaying)) playStationPreview(object.id, plan)
    else if (isPlaying) stopStationPreview()
  }
  useEffect(() => () => { if (stationPreviewPlaying() === object.id) stopStationPreview() }, [object.id])
  // Only react to a changed setting. With RMB held, the press is a pointermove. React can
  // commit the audio store's notification before it commits that press's setting.
  const selectedClip = previews ? previewPlan(key, s, styleValue)?.label : undefined
  useEffect(() => {
    if (previews && stationPreviewPlaying() === object.id && stationPreviewLabel() !== selectedClip) stopStationPreview()
  }, [previews, selectedClip, object.id])

  // The painting: the far plate's model, near or not, with its hits; its height follows what it paints.
  const model = useMemo<FarPlateModel>(() => ({
    stationKey: key,
    title: station?.label || object.label || '',
    accent: (key === 'voice' ? !voiceReady : s.mode === 'off' || status === 'soon') ? '#9ca3af' : accent,
    kind,
    state: s,
    details,
    noAuto,
    status,
    statusLine: status === 'works' ? '' : stationStatusLine(key),
    locked: Boolean(locked),
    why: why || '',
    notice,
    needsKey: keyName || undefined,
    explain: stationExplain(key),
    tag: show !== undefined && show !== 'studio-intro' ? { label: showLabel(showOf(show)), color: showColor(showOf(show)) } : null,
    ms: station?.ms ? { value: `${msOf(s, station.ms)} ms`, line: msLine(s, station.ms) } : null,
    playing,
    previewLabel,
    styleValue,
    voiceReady,
    cloudSpeakers,
    uploadResult: typeof textResult === 'string' ? textResult : undefined,
    stationResults,
  }), [key, object.label, s, station, accent, kind, details, noAuto, locked, why, notice, keyName, show, playing, previewLabel, styleValue, status, stationResults, textResult, voiceReady, cloudSpeakers])
  const [hover, setHover] = useState<PlateHit | undefined>()
  const [heightPx, setHeightPx] = useState(560)
  const hits = useRef<PlateHit[]>([])
  const plate = useRef<THREE.Group>(null)
  const face = useRef<THREE.Mesh>(null)
  const clickable = canClickInteract || open || !stationPanelOpen()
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
  // The plaque is painted once into the base. Distance and hover change only the meshes.
  // A layout effect: painted before the frame that uploads it.
  useLayoutEffect(() => {
    if (!canvas || !texture) return
    const [pw, ph] = plateCanvasSize(heightPx)
    canvas.width = pw; canvas.height = ph   // the same size as made: only clears the canvas and its 2D state for this paint
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const found: PlateHit[] = []
    const end = paint(ctx, model, heightPx, { near: true, hits: found, px: PX_LIVE, keys: { use: useKey, focus: turnKey } })
    hits.current = found
    const want = plateHeight(end)
    if (Math.abs(want - heightPx) > 1) { setHeightPx(want); return }   // painted again at its own height
    texture.needsUpdate = true
  }, [model, heightPx, canvas, texture, useKey, turnKey, paint, fontReady])

  // The edge in its colour while in reach, pulsing while its preview plays.
  const edgeMaterial = useRef<THREE.MeshBasicMaterial>(null)
  useFrame(({ clock }) => {
    const m = edgeMaterial.current
    if (!m) return
    const opacity = playing ? 0.55 + 0.45 * (0.5 + 0.5 * Math.sin((clock.elapsedTime * Math.PI) / 1.2)) : 1
    if (m.opacity !== opacity) m.opacity = opacity
  })
  const w = PANEL_WIDTH_PX / PANEL_PX_PER_M, h = heightPx / PANEL_PX_PER_M
  const band = useMemo(() => edgeBand(w, h, EDGE_M), [w, h])
  useEffect(() => () => { band.dispose() }, [band])

  /** The hit under a pointer on the plane (its uv -> panel pixels). */
  const hitAt = (uv: THREE.Vector2 | undefined) => {
    if (!uv) return
    const x = uv.x * PANEL_WIDTH_PX, y = (1 - uv.y) * heightPx
    return hits.current.find(t => x >= t.x && x <= t.x + t.w && y >= t.y && y <= t.y + t.h)
  }
  const actAt = (uv: THREE.Vector2 | undefined) => {
    const t = hitAt(uv)
    if (!t) return
    if (t.id === 'speakers:local' || t.id === 'speakers:cloud') {
      chooseSpeakerLabels(worldId, t.id === 'speakers:cloud')
      return
    }
    if (t.id.startsWith('pair:')) {
      const choice = t.id.slice(5)
      setPanelValue(object.id, choice === 'Off' ? 'off' : 'on:' + choice)
      return
    }
    if (t.id.startsWith('upload-part:')) {
      const value = toggleUploadPart(latest.current, Number(t.id.slice(12)))
      latest.current = value
      setPanelValue(object.id, value)
      return
    }
    const copyText = t.id === 'copy-result' ? textResult : t.id === 'copy-transcript' ? transcriptResult : null
    if (typeof copyText === 'string') {
      void navigator.clipboard?.writeText(copyText).catch(() => {})
      return
    }
    if (t.id.startsWith('result:')) {
      const id = t.id.slice(7)
      const asset = results.find(item => item.id === id) || (mainResult?.id === id ? mainResult : undefined)
      if (asset?.videoUrl) window.dispatchEvent(new CustomEvent(VIDEO_BUTTON_EVENT, { detail: { id, action: 'toggle' } }))
      else if (asset?.imageUrl && /^\/api\/studio\/file\/results\/[\w.-]+\.jpg$/.test(asset.imageUrl)) {
        window.open(asset.imageUrl, '_blank', 'noopener,noreferrer')
      }
      return
    }
    if (t.id === 'voice:personal' && voiceReady) {
      if (stationPreviewPlaying() === object.id && stationPreviewLabel() === 'My voice') stopStationPreview()
      else void playPersonalVoice(object.id)
      return
    }
    if (t.id.startsWith('voice:')) { toggleStationPreview(object.id, voiceSample(t.id.slice(6))); return }
    if (t.id === 'keychain') { quickChangePanel(object.id); return }
    if (t.id === 'seek' && uv) { seekMusic(object.id, previewPlan(key, s, styleValue), seekFraction(t, uv.x)); return }
    if (t.id.startsWith('effect:')) { toggleStationPreview(object.id, effectPreview(t.id.slice(7))); return }
    if (t.id === 'hear') {
      // Stop belongs to the audio already playing, even while the rendered selection is catching up.
      if (stationPreviewPlaying() === object.id) stopStationPreview()
      else playStationPreview(object.id, previewPlan(key, s, styleValue))
      return
    }
    const act = hitAction(t.id, kind, s, details, station?.ms)
    if (act) setAndHear(act.next, act.start && previews)
  }
  useBoardFace(face, hit => actAt(hit.uv), texture ? heightPx : undefined)
  useLayoutEffect(() => {
    const mesh = face.current
    if (!mesh) return
    // The F/glow poll checks just the two face triangles. Presses keep the separate full visibility check.
    const ray = new THREE.Raycaster()
    return registerPanelAim(object.id, (origin, dx, dy, dz) => {
      for (let node: THREE.Object3D | null = mesh; node; node = node.parent) if (!node.visible) return
      ray.ray.origin.fromArray(origin)
      ray.ray.direction.set(dx, dy, dz)
      return ray.intersectObject(mesh, false)[0]?.distance
    })
  }, [object.id, texture])
  // Touch and VR reach the mesh through Fiber. A desktop press has already consumed its click.
  const press = (event: ThreeEvent<MouseEvent>) => {
    if (boardPressRouted(event.nativeEvent)) return
    if (!plateTakesClick(object.id, true, stationPanelOpen(), useInputManager.getState()._uiLayerStack) || !ownsRay(event.ray)) return
    event.stopPropagation()
    actAt(event.uv)
  }
  const move = (event: ThreeEvent<PointerEvent>) => {
    if (!clickable) return
    const hit = hitAt(event.uv)
    setHover(hit)
    document.body.style.cursor = hit ? 'pointer' : ''
  }
  const leave = () => { setHover(undefined); document.body.style.cursor = '' }
  useEffect(() => () => { document.body.style.cursor = '' }, [])

  if (!texture) return null
  return (
    <group scale={[unscale, unscale, unscale]}>
      <group position={[PANEL_LOCAL.x, Math.max(PANEL_LOCAL.y, h * STATION_SCALE / 2 + 0.14) - object.position[1], PANEL_LOCAL.z]}
        scale={STATION_SCALE} rotation={[-PANEL_TILT_RAD, 0, 0]}>
        {/* The clickable face alone is the plate the click claim and the press test look for (Merge Kid, 9 Dec): a ray from
            behind meets the back first, which is not in it, so a click from behind stays the world's. */}
        <group ref={plate}>
          <mesh ref={face} onClick={press} onPointerMove={move} onPointerOut={leave} userData={{ studioPanel: object.id }}>
            <planeGeometry args={[w, h]} />
            <meshBasicMaterial color={lit ? '#ffffff' : '#cfcbc2'} map={texture} transparent toneMapped={false} side={THREE.FrontSide} />
          </mesh>
          {hover && hits.current.includes(hover) && <BoardHover hit={hover} height={heightPx} />}
          {key === 'music' && playing && <Playhead id={object.id} height={heightPx} hits={hits} />}
          <mesh visible={lit || playing} geometry={band} position={[0, 0, 0.002]}>
            <meshBasicMaterial ref={edgeMaterial} color={model.accent} transparent toneMapped={false} side={THREE.FrontSide} />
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
