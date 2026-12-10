'use client'
// ░▒▓ A Studio station as a panel drawn in the world (show worlds, step 2; Architect's look, his mock in
// C:/7c_oasis/docs/missions/studio-panel-mock.html; the rules in lib/studio/station-panel.ts) ▓▒░
// Every station and the show selector use Debugger's HtmlInScene wrapper (400 px a metre): the browser draws their
// existing controls onto a depth-tested scene plane and routes clicks and typing to them. Walk up and face a station
// (station-focus): its accent edge glows and the key badge rises; E frees the mouse, E or Esc gives it back; F is the
// quick change. Its explainer fades in over a second as he comes near. From afar the station is its 3D plate showing
// the setting; within about 6 m, in front and facing it, the interactive panel fades in and the plate goes
// (StationPanelPair). Browser support, the graphics setting and drawing failures are handled by the shared wrapper.

import { useFrame } from '@react-three/fiber'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type SyntheticEvent } from 'react'
import * as THREE from 'three'
import type { SpatialWebObject } from '@/lib/spatial-web'
import { WORLD_Z_RANGE } from '@/lib/ui-kit/layers'
import { controlCode, keyShort, matchesControl } from '@/lib/controls/keybindings'
import { STATION_ACCENTS, stationById, stationExplain, stationStatus, stationStatusLine } from '@/lib/studio/studio-ids'
import { getPlayerAvatarPose } from '@/lib/player-avatar-runtime'
import { useInputManager } from '@/lib/input-manager'
import { useFeedStudioKeys, useStudioStationKeyName, useStudioStationLocked, useStudioStationWhy } from '@/lib/studio/use-studio'
import { useStationFocused } from '@/lib/studio/use-station-focus'
import {
  PANEL_LOCAL, PANEL_TILT_RAD, PANEL_WIDTH_PX, chipWord, chipsWord, keyStep, soonWord, levelSteps, modesFor, msLine, msOf, msStep, panelLine, panelShows,
  readPanel, stepCount, stepRange, withMode, writePanel, type PanelKind, type PanelMode, type PanelState,
} from '@/lib/studio/station-panel'
import { StationFarPlate3D, type FarPlateModel } from './StationFarPlate3D'
import { HtmlInScene } from './HtmlInScene'
import { SCENE_STATIONS, StationScenePanel3D } from './StationScenePanel3D'
import { BOARDS_SCENE_STATIONS, createBoardsStationPainter } from './boards-station-painter'
import { BoardsShowSceneBody } from './BoardsShowSceneBody'
import { paintFarPlate } from './StationFarPlate3D'
import { hasPreview, previewPlan } from '@/lib/studio/station-preview'
import { playStationPreview, stationPreviewLabel, stationPreviewPlaying, stopStationPreview, subscribeStationPreview, toggleStationPreview } from '@/lib/studio/station-preview-player'
import { closeStationPanel, openStationPanel, playerPress, quickChangePanel, setPanelValue, stationPanelOpen, useStationPanelOpen } from './station-panel-control'
import { useOasisStore } from '@/store/oasisStore'
import { SHOWS, SHOW_SWITCH_ID, isShowName, showColor, showLabel, showOf } from '@/lib/studio/shows'
import { addShow, applyShow, loadShows, showsLoaded, subscribeShows } from '@/lib/studio/shows-client'

const CSS_ID = 'oasis-station-panel-css'
// Architect's CSS, scoped under .osp (his mock, 2 Dec).
const CSS = `
.osp { --walnut:#6b3f22; --walnut-dark:#4a2a18; --face:#10262a; --brass:#c9a463; --brass-hi:#e8c88a; --cream:#ffe8c2; --muted:#d9c7a6;
  font-family: Inter, system-ui, sans-serif; font-weight: 700; color: var(--cream); width: ${PANEL_WIDTH_PX}px; box-sizing: border-box; padding: 14px;
  border-radius: 22px; background: linear-gradient(160deg, var(--walnut), var(--walnut-dark)); position: relative;
  box-shadow: 0 0 0 3px var(--brass) inset, 0 10px 30px #0008; backface-visibility: hidden; -webkit-backface-visibility: hidden;
  user-select: none; -webkit-user-select: none; touch-action: manipulation; transition: box-shadow .25s, filter .25s; }
.osp * { box-sizing: border-box; }
.osp .face { background: var(--face); border-radius: 12px; padding: 18px 22px 16px; position: relative;
  box-shadow: 0 0 0 2px #0006 inset, 0 -3px 0 0 var(--accent) inset, 0 3px 0 0 var(--accent) inset; }
.osp.near { box-shadow: 0 0 0 3px var(--brass) inset, 0 0 0 4px color-mix(in srgb, var(--accent) 70%, transparent), 0 0 46px 6px color-mix(in srgb, var(--accent) 45%, transparent), 0 10px 30px #0008; }
.osp.far { filter: saturate(.85) brightness(.92); }
.osp .key { position: absolute; top: -58px; left: 50%; transform: translateX(-50%); display: flex; gap: 10px; align-items: center; font-size: 22px; color: var(--cream); white-space: nowrap; }
.osp .key b { display: inline-grid; place-items: center; min-width: 44px; height: 44px; padding: 0 6px; border-radius: 10px; background: var(--cream); color: #1b1410; font-size: 26px;
  box-shadow: 0 4px 0 #8a6a40, 0 0 18px color-mix(in srgb, var(--accent) 60%, transparent); }
.osp:not(.near) .key { display: none; }
.osp .rivet { position: absolute; width: 12px; height: 12px; border-radius: 50%; background: radial-gradient(circle at 35% 35%, #fff2cc, var(--brass) 55%, #7a5b2e); }
.osp .rivet.a { top: 7px; left: 7px } .osp .rivet.b { top: 7px; right: 7px } .osp .rivet.c { bottom: 7px; left: 7px } .osp .rivet.d { bottom: 7px; right: 7px }
.osp h1 { margin: 0; font-size: 36px; letter-spacing: .12em; color: var(--brass-hi); text-align: center; line-height: 1.1; }
.osp .plaque { margin: 10px auto 16px; background: linear-gradient(180deg, #d8b878, var(--brass)); color: #2a1a0e; border-radius: 6px; padding: 8px 12px; font-size: 19px;
  line-height: 1.25; text-align: center; box-shadow: 0 2px 0 #7a5b2e; transition: opacity 1s ease; }
.osp .modes { display: flex; gap: 8px; margin-bottom: 16px; }
.osp button { font: inherit; cursor: pointer; }
.osp .modes button, .osp .chips button { flex: 1; font-size: 22px; letter-spacing: .05em; color: var(--muted); background: #0b1a1d; border: 2px solid #2b4a4f; border-radius: 12px; padding: 12px 4px; min-height: 60px; }
.osp .modes button.on, .osp .chips button.on { color: #1b1410; background: var(--accent); border-color: var(--cream); box-shadow: 0 0 16px color-mix(in srgb, var(--accent) 55%, transparent); }
.osp .modes button:hover, .osp .chips button:hover, .osp .arrow:hover, .osp .levels button:hover { border-color: var(--brass-hi); }
.osp .count { display: grid; grid-template-columns: 96px 1fr 96px; align-items: center; gap: 10px; }
.osp .arrow { height: 96px; border-radius: 16px; border: 3px solid var(--brass); background: linear-gradient(180deg, #24403f, #0f2426); color: var(--cream); font-size: 54px; line-height: 1; box-shadow: 0 5px 0 #6d5530; }
.osp .arrow:active { transform: translateY(4px); box-shadow: 0 1px 0 #6d5530; }
.osp .value { text-align: center; font-size: 112px; line-height: .95; color: var(--cream); text-shadow: 0 0 22px color-mix(in srgb, var(--accent) 50%, transparent); }
.osp .unit { text-align: center; font-size: 20px; color: var(--muted); margin-top: 2px; }
.osp .range { display: grid; grid-template-columns: 1fr auto 1fr; gap: 12px; align-items: center; margin-top: 14px; }
.osp .mini { display: grid; grid-template-columns: 56px 1fr 56px; align-items: center; gap: 6px; background: #0b1a1d; border: 2px solid #2b4a4f; border-radius: 14px; padding: 6px; }
.osp .mini .arrow { height: 56px; font-size: 30px; border-width: 2px; box-shadow: 0 3px 0 #6d5530; }
.osp .mini .v { text-align: center; font-size: 46px; }
.osp .range .to { font-size: 22px; color: var(--muted); }
.osp .chips { display: flex; flex-wrap: wrap; gap: 8px; }
.osp .chips button { flex: 1 1 30%; font-size: 21px; }
.osp .levels { display: flex; gap: 6px; align-items: flex-end; height: 120px; margin: 4px 0 6px; }
.osp .levels button { flex: 1; font-size: 19px; color: var(--muted); background: #0b1a1d; border: 2px solid #2b4a4f; border-radius: 12px; display: flex; align-items: flex-end; justify-content: center; padding-bottom: 8px; }
.osp .levels button.on { background: var(--accent); color: #1b1410; border-color: var(--cream); }
.osp .modes button.auto { border-style: dashed; }
.osp .state { font-size: 15px; color: var(--brass-hi); text-align: center; margin-top: -8px; margin-bottom: 10px; letter-spacing: .08em; }
.osp .line { text-align: center; font-size: 26px; color: var(--muted); margin: 6px 0 2px; letter-spacing: .04em; }
.osp .foot { display: flex; justify-content: space-between; margin-top: 14px; font-size: 16px; color: var(--muted); letter-spacing: .04em; }
.osp .foot kbd { font: inherit; color: var(--cream); background: #2b4a4f; border-radius: 6px; padding: 1px 7px; margin-right: 4px; }
.osp .hear { display: flex; align-items: center; justify-content: center; gap: 12px; width: 100%; margin: 12px 0 2px; min-height: 58px; font-size: 24px; letter-spacing: .08em;
  color: var(--cream); background: linear-gradient(180deg, #24403f, #0f2426); border: 3px solid var(--brass); border-radius: 14px; box-shadow: 0 4px 0 #6d5530; }
.osp .hear.on { background: var(--accent); color: #1b1410; border-color: var(--cream); box-shadow: 0 0 18px color-mix(in srgb, var(--accent) 60%, transparent); }
.osp .hear:hover { border-color: var(--brass-hi); }
.osp .hear:active { transform: translateY(3px); box-shadow: 0 1px 0 #6d5530; }
.osp .hear.on { animation: osp-hear-pulse 1.2s ease-in-out infinite alternate; }
@keyframes osp-hear-pulse { from { box-shadow: 0 0 18px color-mix(in srgb, var(--accent) 60%, transparent); } to { box-shadow: 0 0 28px color-mix(in srgb, var(--accent) 75%, transparent); } }
.osp .hear:disabled { opacity: .45; cursor: default; }
.osp .hear kbd { font: inherit; font-size: 18px; background: #0b1a1d; color: var(--cream); border-radius: 6px; padding: 1px 8px; }
.osp .chips button.playing, .osp .levels button.playing { outline: 3px solid var(--cream); outline-offset: 2px; }
.osp .needs { text-align: center; font-size: 20px; color: #fca5a5; margin: -6px 0 10px; }
.osp .msrow { display: grid; grid-template-columns: 64px 1fr 64px; align-items: center; gap: 10px; margin: 10px 0 2px; }
.osp .msrow .arrow { height: 60px; font-size: 32px; border-width: 2px; box-shadow: 0 3px 0 #6d5530; }
.osp .msrow .v { text-align: center; font-size: 46px; color: var(--cream); }
.osp .notyet { text-align: center; font-size: 40px; line-height: 1.15; color: var(--cream); margin: 14px 0 10px; }
.osp .needkey { text-align: center; font-size: 72px; line-height: 1.05; letter-spacing: .04em; color: var(--cream); margin: 6px 0 8px; }
.osp .soon { text-align: center; font-size: 72px; letter-spacing: .1em; color: var(--accent); margin: 6px 0 4px; line-height: 1.2; }
.osp .always { text-align: center; font-size: 30px; letter-spacing: .12em; color: var(--brass-hi); margin: 4px 0 4px; line-height: 1.2; }
.osp .always b { display: block; font-size: 84px; letter-spacing: .04em; color: var(--cream); line-height: 1.05; }
.osp .tag { display: block; width: max-content; margin: 6px auto 0; font-size: 15px; letter-spacing: .14em; color: #1b1410; background: var(--show); border-radius: 999px; padding: 3px 12px; }
.osp.show { width: 900px; }
.osp.station { opacity: 0; pointer-events: none; transition: opacity .35s ease, box-shadow .25s, filter .25s; }
.osp.station.shown { opacity: 1; pointer-events: auto; }
.osp .shows button { border-color: color-mix(in srgb, var(--c) 60%, #2b4a4f); color: var(--c); }
.osp .shows button.on { background: var(--c); color: #1b1410; border-color: var(--cream); }
.osp .shows button.add { border-style: dashed; color: var(--muted); border-color: #2b4a4f; }
.osp .newshow { display: flex; gap: 8px; margin-top: 10px; }
.osp .newshow input { flex: 1; font: inherit; font-size: 24px; color: var(--cream); background: #0b1a1d; border: 2px solid var(--brass); border-radius: 12px; padding: 8px 12px; outline: none; text-transform: lowercase; }
.osp .newshow button { font-size: 20px; color: #1b1410; background: var(--brass-hi); border: 2px solid var(--cream); border-radius: 12px; padding: 0 16px; }
.osp .newshow button.cancel { background: #0b1a1d; color: var(--muted); border-color: #2b4a4f; }
.osp .newerr { margin-top: 6px; font-size: 18px; color: #fca5a5; }
`

function useInjectedCss(): void {
  useEffect(() => {
    if (typeof document === 'undefined' || document.getElementById(CSS_ID)) return
    const el = document.createElement('style')
    el.id = CSS_ID
    el.textContent = CSS
    document.head.appendChild(el)
  }, [])
}

/** Clicks, taps and the wheel on the panel stay on it (not the world behind: no cast, no camera drag, no zoom). */
const stop = (event: SyntheticEvent) => { event.stopPropagation() }

/** The show selector is readable within this distance, in front of it. */
const SWITCH_SEEN_M = 14
/** Its body (Architect, 2 Dec: a gate, not an empty gap from inside): the plate's size in metres (900 px wide). */
const GATE_W = 900 / 400
const GATE_H = 1.15
const GATE_POST_R = 0.06

/** The switch's mesh body, always there: two brass posts from the ground and a walnut back with brass rivets, behind
 *  the page plate (which draws over its front); from inside the Studio, looking back at the door, it is a gate. */
function GateBody({ groundY }: { groundY: number }) {
  const top = GATE_H / 2 + 0.12
  const postH = top - groundY
  const postY = (top + groundY) / 2
  const halfW = GATE_W / 2 + GATE_POST_R + 0.02
  return (
    <group>
      {[-halfW, halfW].map(x => (
        <mesh key={x} position={[x, postY, -0.04]}>
          <cylinderGeometry args={[GATE_POST_R, GATE_POST_R * 1.15, postH, 20]} />
          <meshStandardMaterial color="#c9a463" metalness={0.6} roughness={0.35} />
        </mesh>
      ))}
      <mesh position={[0, 0, -0.045]}>
        <boxGeometry args={[GATE_W + 0.06, GATE_H + 0.06, 0.05]} />
        <meshStandardMaterial color="#5a341d" roughness={0.75} />
      </mesh>
      {[[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([sx, sy]) => (
        <mesh key={`${sx}${sy}`} position={[sx * (GATE_W / 2 - 0.05), sy * (GATE_H / 2 - 0.05), -0.075]}>
          <sphereGeometry args={[0.025, 12, 8]} />
          <meshStandardMaterial color="#c9a463" metalness={0.7} roughness={0.3} />
        </mesh>
      ))}
    </group>
  )
}

const MODE_WORD: Record<PanelMode, string> = { off: 'OFF', auto: 'AUTO', on: 'ON', count: 'COUNT', range: 'RANGE' }
/** A level's bars, off lowest, its steps rising to full (Sound effects: low, medium, max; Pacing: its three). */
const levelHeight = (i: number, n: number) => `${Math.round(100 * (0.34 + (0.66 * i) / Math.max(1, n - 1)))}%`

/** Where he is for the panel's near rule: his body walking, else the view (flying, a frozen view). */
function viewerSpot(camera: THREE.Camera): [number, number] {
  const pose = getPlayerAvatarPose()
  if (pose && useInputManager.getState().inputState === 'third-person') return [pose.position[0], pose.position[2]]
  return [camera.position.x, camera.position.z]
}

/** Distance on the ground, metres in front of its face, and degrees between the view and the way to it. */
function standing(camera: THREE.Camera, at: THREE.Vector3, facing: THREE.Vector3, view: THREE.Vector3): { d: number; front: number; angle: number } {
  const [ax, az] = viewerSpot(camera)
  const vx = ax - at.x, vz = az - at.z
  const d = Math.hypot(vx, vz)
  const nl = Math.hypot(facing.x, facing.z) || 1
  const front = (vx * facing.x + vz * facing.z) / nl
  camera.getWorldDirection(view)
  const fl = Math.hypot(view.x, view.z)
  const cos = d > 1e-6 && fl > 1e-6 ? (view.x / fl) * (-vx / d) + (view.z / fl) * (-vz / d) : 1
  return { d, front, angle: (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI }
}

export function StationPanel3D({ object, kind, onShown, onSize }: { object: SpatialWebObject; kind: PanelKind; onShown?: (shown: boolean) => void; onSize?: (heightPx: number) => void }) {
  useInjectedCss()
  const station = stationById(object.id)
  const key = station?.key ?? ''
  const details = station?.details ?? []
  const noAuto = Boolean(station?.noAuto)
  // Tyler's job cannot do it yet (soon), or it runs on every clip (always): nothing to set, it says so.
  const status = stationStatus(key)
  const accent = STATION_ACCENTS[key] || '#f43f5e'
  const near = useStationFocused(object.id)
  const open = useStationPanelOpen(object.id)
  const locked = useStudioStationLocked(object.id)
  const why = useStudioStationWhy(object.id)
  // A key this person lacks (Architect, 6 Dec; Hipster's rule): NEEDS A KEY with the key's name, F opens the keychain.
  const keyName = useStudioStationKeyName(object.id)
  const worksHere = status === 'works' && !keyName
  const s = readPanel(kind, object.value, details)
  const explain = stationExplain(key)
  const scale = typeof object.scale === 'number' ? object.scale : Array.isArray(object.scale) ? object.scale[0] : 1
  const unscale = scale > 0 ? 1 / scale : 1
  const useKey = keyShort(controlCode('use'))
  const turnKey = keyShort(controlCode('focus'))

  // Music and Sound effects: hear the setting (lib/studio/station-preview.ts; the owner's Studio take, 5 Dec 11:13: 'it
  // should have a freaking play button'). The HEAR button and P (while it has the mouse) play or stop the setting; a chip or
  // a bar picks it and plays it, and stops it when it is the one playing; a step while one plays switches to the new one.
  const previews = hasPreview(key) && status === 'works'
  const styleValue = useOasisStore(st => st.spatialWebObjects.find(o => o.id === 'studio-style')?.value)
  const playingHere = useSyncExternalStore(subscribeStationPreview, () => stationPreviewPlaying() === object.id, () => false)
  const playingLabel = useSyncExternalStore(subscribeStationPreview, stationPreviewLabel, () => null)
  const planFor = (state: PanelState) => (previews ? previewPlan(key, state, styleValue) : null)
  const planForRef = useRef(planFor)
  planForRef.current = planFor

  // (The turn sound and its glows are the far plate's, which stays mounted beside it.)

  // The value now (the key handler below outlives a render): a step back after a step up is never taken for 'no change'.
  const latest = useRef(object.value)
  latest.current = object.value
  const set = (next: PanelState) => {
    const value = writePanel(kind, next)
    if (value !== latest.current) { latest.current = value; setPanelValue(object.id, value) }
    playerPress()
  }
  /** A pick that sounds: `start` (a chip, a bar) plays it, or stops it when it is what plays; a step or a mode switches
   *  only while one plays (off stops it). */
  const setAndHear = (next: PanelState, start: boolean) => {
    const plan = planForRef.current(next)
    const playing = stationPreviewPlaying() === object.id
    if (start && playing && plan && stationPreviewLabel() === plan.label) { stopStationPreview(); return }
    set(next)
    if (plan && (start || playing)) playStationPreview(object.id, plan)
    else if (playing) stopStationPreview()
  }
  const setAndHearRef = useRef(setAndHear)
  setAndHearRef.current = setAndHear

  // While it has the mouse: E or Esc gives it back; the arrow keys step it; F is the quick change.
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat && event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      let handled = true
      if (event.key === 'Escape' || matchesControl(event.code, 'use')) closeStationPanel()
      else if (matchesControl(event.code, 'focus')) quickChangePanel(object.id)
      // Every arrow walks the station's values in order (off, its 'on' values, auto; keyStep), Shorts' up and down its number.
      else if (event.key === 'ArrowUp') setAndHearRef.current(keyStep(kind, readPanel(kind, latest.current, details), 'up', details, noAuto), false)
      else if (event.key === 'ArrowDown') setAndHearRef.current(keyStep(kind, readPanel(kind, latest.current, details), 'down', details, noAuto), false)
      else if (event.key === 'ArrowRight') setAndHearRef.current(keyStep(kind, readPanel(kind, latest.current, details), 'right', details, noAuto), false)
      else if (event.key === 'ArrowLeft') setAndHearRef.current(keyStep(kind, readPanel(kind, latest.current, details), 'left', details, noAuto), false)
      // P: hear this setting, or stop it (Music, Sound effects).
      else if (event.code === 'KeyP' && planForRef.current(readPanel(kind, latest.current, details)) !== null) toggleStationPreview(object.id, planForRef.current(readPanel(kind, latest.current, details)))
      else if (event.code === 'KeyP' && stationPreviewPlaying() === object.id) stopStationPreview()
      else handled = false
      if (handled) { event.preventDefault(); event.stopImmediatePropagation() }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, kind, object.id])
  // Gone from the world (another world, deleted) while it had the mouse: give it back (only if it is still this one's).
  useEffect(() => () => { if (stationPanelOpen() === object.id) closeStationPanel() }, [object.id])

  // Shown near, in front and facing (panelShows), or while it has the mouse; it fades in and out (CSS), and tells the
  // pair so the far plate goes once it is up.
  const groupRef = useRef<THREE.Group>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const shown = useRef(false)
  // In the class list through React: a class added by hand was dropped by the next render (the owner, 2 Dec 21:30:
  // at Shorts the board came and went with the plate flashing over it; at Captions the plate faded in, then vanished).
  const [shownState, setShownState] = useState(false)
  useEffect(() => { if (!shownState && !open && stationPreviewPlaying() === object.id) stopStationPreview() }, [shownState, open, object.id])
  useEffect(() => () => { if (stationPreviewPlaying() === object.id) stopStationPreview() }, [object.id])
  const at = useRef(new THREE.Vector3())
  const facing = useRef(new THREE.Vector3())
  const view = useRef(new THREE.Vector3())
  const openRef = useRef(open)
  openRef.current = open
  useFrame(({ camera }) => {
    const g = groupRef.current, root = rootRef.current
    if (!g || !root) return
    g.getWorldPosition(at.current)
    g.getWorldDirection(facing.current)
    const st = standing(camera, at.current, facing.current, view.current)
    const want = openRef.current || panelShows(st.d, st.front, st.angle, shown.current)
    if (want === shown.current) return
    shown.current = want
    setShownState(want)
    onShown?.(want)
  })

  // The far plate is a picture of this panel at its size: it learns the height the page gave it.
  useEffect(() => {
    const el = rootRef.current
    if (!el || !onSize) return
    onSize(el.offsetHeight)
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(() => onSize(el.offsetHeight))
    watch.observe(el)
    return () => watch.disconnect()
  }, [onSize])

  const line = panelLine(key, s) || (kind === 'choice' && s.mode === 'on' && !details.length ? 'on' : '')
  // Which show this setting belongs to: a small tag in the show's colour (the station keeps its own accent; Architect).
  const show = useOasisStore(st => st.spatialWebObjects.find(o => o.id === SHOW_SWITCH_ID)?.value)
  return (
    <group scale={[unscale, unscale, unscale]}>
      <group ref={groupRef} position={[PANEL_LOCAL.x, PANEL_LOCAL.y - object.position[1], PANEL_LOCAL.z]} rotation={[-PANEL_TILT_RAD, 0, 0]}>
        {/* All station bodies use the same scene wrapper; new stations follow this path too. */}
        <HtmlInScene zIndexRange={WORLD_Z_RANGE} style={{ pointerEvents: 'auto' }}>
          <div
            ref={rootRef}
            className={`osp station${shownState ? ' shown' : ''} ${near || open ? 'near' : 'far'}`}
            style={{ '--accent': accent } as CSSProperties}
            data-studio-panel={object.id}
            onPointerDown={stop} onPointerUp={stop} onClick={stop} onWheel={stop} onMouseDown={stop} onContextMenu={stop}
          >
            <div className="key">{open ? <><b>{useKey}</b> close</> : <><b>{useKey}</b> open</>}&nbsp;&nbsp;<b>{turnKey}</b> {noAuto ? 'off · on' : 'off · auto · on'}</div>
            <span className="rivet a" /><span className="rivet b" /><span className="rivet c" /><span className="rivet d" />
            <div className="face">
              <h1>{(object.label || station?.label || '').toUpperCase()}</h1>
              {show !== undefined && <span className="tag" style={{ '--show': showColor(showOf(show)) } as CSSProperties}>{showLabel(showOf(show))}</span>}
              {/* The info shows itself: it fades in over a second as he comes near (the owner via Tyler, 2 Dec 14:25). */}
              {explain && <div className="plaque" style={{ opacity: near || open ? 1 : 0 }}>{explain}</div>}
              {locked && !keyName && <div className="needs">{why || 'Needs setup'} · click to learn</div>}
              {keyName && status === 'works' && <><div className="needkey">NEEDS<br />A KEY</div><div className="line">{keyName}</div><div className="unit">press {turnKey}</div></>}
              {status === 'soon' && (soonWord(stationStatusLine(key))
                ? <><div className="soon">SOON</div><div className="line">{stationStatusLine(key)}</div></>
                : <div className="notyet">{stationStatusLine(key)}</div>)}
              {status === 'always' && <><div className="always">ALWAYS<b>ON</b></div><div className="line">{stationStatusLine(key)}</div></>}
              {worksHere && kind !== 'level' && (
                <div className="modes">
                  {modesFor(kind, noAuto).map(mode => (
                    <button key={mode} className={s.mode === mode ? 'on' : ''} onClick={() => setAndHear(withMode(kind, s, mode, details), false)}>{MODE_WORD[mode]}</button>
                  ))}
                </div>
              )}
              {worksHere && kind === 'count' && s.mode === 'count' && (
                <div className="count">
                  <button className="arrow" aria-label="fewer" onClick={() => set(stepCount(s, -1))}>▼</button>
                  <div><div className="value">{s.count}</div><div className="unit">{s.count === 1 ? 'short per video' : 'shorts per video'}</div></div>
                  <button className="arrow" aria-label="more" onClick={() => set(stepCount(s, 1))}>▲</button>
                </div>
              )}
              {worksHere && kind === 'count' && s.mode === 'range' && (
                <>
                  <div className="range">
                    <div className="mini"><button className="arrow" onClick={() => set(stepRange(s, 'from', -1))}>▼</button><div className="v">{s.from}</div><button className="arrow" onClick={() => set(stepRange(s, 'from', 1))}>▲</button></div>
                    <div className="to">to</div>
                    <div className="mini"><button className="arrow" onClick={() => set(stepRange(s, 'to', -1))}>▼</button><div className="v">{s.to}</div><button className="arrow" onClick={() => set(stepRange(s, 'to', 1))}>▲</button></div>
                  </div>
                  <div className="unit" style={{ marginTop: 8 }}>shorts per video, Tyler picks within</div>
                </>
              )}
              {worksHere && kind === 'choice' && s.mode === 'on' && details.length > 0 && (
                <>
                  <div className="state">{chipsWord(key)}</div>
                  <div className="chips">
                    {details.map(d => <button key={d} className={`${s.mode === 'on' && s.choice === d ? 'on' : ''}${playingHere && playingLabel === d ? ' playing' : ''}`} onClick={() => setAndHear({ ...s, mode: 'on', choice: d }, previews)}>{chipWord(d)}</button>)}
                  </div>
                </>
              )}
              {worksHere && kind === 'level' && (
                <>
                  <div className="state">LEVEL</div>
                  <div className="levels">
                    {(['off', ...levelSteps(details)] as string[]).map((level, i, all) => {
                      const on = level === 'off' ? s.mode === 'off' : s.mode === 'on' && s.choice === level
                      return <button key={level} className={`${on ? 'on' : ''}${playingHere && playingLabel === level ? ' playing' : ''}`} style={{ height: levelHeight(i, all.length) }} onClick={() => setAndHear(level === 'off' ? { ...s, mode: 'off' } : { ...s, mode: 'on', choice: level }, previews && level !== 'off')}>{level.toUpperCase()}</button>
                    })}
                  </div>
                  {/* A level in milliseconds (Pacing): the pause length, one step shorter or longer (on:<ms>). */}
                  {station?.ms && (
                    <div className="msrow">
                      <button className="arrow" aria-label="shorter" onClick={() => set(msStep(s, -1, station.ms!))}>▼</button>
                      <div className="v">{msOf(s, station.ms)} ms</div>
                      <button className="arrow" aria-label="longer" onClick={() => set(msStep(s, 1, station.ms!))}>▲</button>
                    </div>
                  )}
                  {station?.ms && <div className="line">{msLine(s, station.ms)}</div>}
                  <div className="modes" style={{ margin: '8px 0 0' }}>
                    <button className={`auto ${s.mode === 'auto' ? 'on' : ''}`} onClick={() => setAndHear({ ...s, mode: 'auto' }, false)}>AUTO · Tyler decides</button>
                  </div>
                </>
              )}
              {previews && (() => {
                const plan = planFor(s)
                return (
                  <button className={`hear${playingHere ? ' on' : ''}`} disabled={!plan && !playingHere} onClick={() => (playingHere ? stopStationPreview() : toggleStationPreview(object.id, plan))}>
                    {playingHere ? `■ STOP ${(playingLabel || '').toUpperCase()}` : plan ? `▶ HEAR ${plan.label.toUpperCase()}` : 'OFF · NOTHING TO HEAR'}
                    {open && <kbd>P</kbd>}
                  </button>
                )
              })()}
              {worksHere && line && kind !== 'level' && <div className="line">{line}</div>}
              <div className="foot">
                <span>{status === 'works' && kind === 'level' ? (station?.ms ? 'a bar is a pause length: taller is longer' : 'a level is a bar: taller is louder') : 'click or tap'}</span>
                <span>{open ? <><kbd>▲</kbd><kbd>▼</kbd><kbd>◀</kbd><kbd>▶</kbd> keys too</> : `${useKey} for the mouse`}</span>
              </div>
            </div>
          </div>
        </HtmlInScene>
      </group>
    </group>
  )
}

/**
 * The show switch at the door (show worlds, step 2; Architect's look: one plate across the runner's end, a gate you
 * walk through): the current show as the biggest word in the room, five chips in their colours. A click or a tap on a
 * chip, F for the next show, E for the mouse. When the Studio opens it loads all five shows and sets the stations to the
 * current one (only what differs, quietly); a switch then is a state change with a ~300 ms sweep (Tyler 14:25).
 */
export function ShowSwitch3D({ object }: { object: SpatialWebObject }) {
  return SCENE_SHOW ? <ShowSwitchScene object={object} /> : <ShowSwitchHtml object={object} />
}

/** The show switch drawn with no HTML (Boards, 9 Dec): the gate as it stands, Boards' scene body at its origin; the body keeps
 *  the shows' loading, the picks, the new-show field and E / F / the arrows, so the HTML switch's effects are not mounted. */
const SCENE_SHOW = true
function ShowSwitchScene({ object }: { object: SpatialWebObject }) {
  const scale = typeof object.scale === 'number' ? object.scale : Array.isArray(object.scale) ? object.scale[0] : 1
  const unscale = scale > 0 ? 1 / scale : 1
  return (
    <group scale={[unscale, unscale, unscale]}>
      <GateBody groundY={-object.position[1]} />
      <BoardsShowSceneBody object={object} />
    </group>
  )
}

function ShowSwitchHtml({ object }: { object: SpatialWebObject }) {
  useInjectedCss()
  const near = useStationFocused(object.id)
  const open = useStationPanelOpen(object.id)
  const current = showOf(object.value)
  const scale = typeof object.scale === 'number' ? object.scale : Array.isArray(object.scale) ? object.scale[0] : 1
  const unscale = scale > 0 ? 1 / scale : 1
  const useKey = keyShort(controlCode('use'))
  const turnKey = keyShort(controlCode('focus'))

  // The Studio opened: the five shows, and the stations set to the current one.
  useEffect(() => {
    let live = true
    void loadShows(true).then(loaded => {
      if (!live || !loaded) return
      const st = useOasisStore.getState()
      const value = st.spatialWebObjects.find(o => o.id === object.id)?.value
      applyShow(value, st.spatialWebObjects, (id, v) => useOasisStore.getState().updateSpatialWebObject(id, { value: v }))
    })
    return () => { live = false }
  }, [object.id])

  // Every show: the five built in, then each one he added (the shows' own list once loaded).
  const loaded = useSyncExternalStore(subscribeShows, showsLoaded, () => null)
  const keys = useMemo(() => {
    const out: string[] = SHOWS.map(x => x.key)
    for (const k of Object.keys(loaded || {})) if (!out.includes(k)) out.push(k)
    if (isShowName(current) && !out.includes(current)) out.push(current)
    return out
  }, [loaded, current])
  const keysRef = useRef(keys)
  keysRef.current = keys

  const pick = (show: string) => {
    // A show he added that this world's switch does not list yet: listed first (the store takes only listed values).
    const sw = useOasisStore.getState().spatialWebObjects.find(o => o.id === object.id)
    if (sw && !(sw.options || []).some(o => o.value === show)) {
      useOasisStore.getState().updateSpatialWebObject(object.id, { options: [...(sw.options || []), { value: show, label: showLabel(show) }] })
    }
    if (show !== object.value) void useOasisStore.getState().interactSpatialWebObject(object.id, 'change', show)
    playerPress()
  }
  const step = (dir: 1 | -1) => {
    const list = keysRef.current
    const i = Math.max(0, list.indexOf(showOf(useOasisStore.getState().spatialWebObjects.find(o => o.id === object.id)?.value)))
    pick(list[(i + dir + list.length) % list.length])
  }

  // A new show (the owner, 2 Dec 18:10: "would be nice to be able to add", Reactions first): a name box; starting it
  // frees the mouse and holds the walk (the panel's UI layer), so typing never moves him.
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [addError, setAddError] = useState('')
  const startAdding = () => { setAdding(true); setAddError(''); openStationPanel(object.id) }
  const create = async () => {
    const wanted = name.trim().toLowerCase().replace(/\s+/g, '-')
    if (!isShowName(wanted)) { setAddError('Lowercase letters and dashes, like reactions or late-night.'); return }
    const made = await addShow(wanted)
    if (!made.ok) { setAddError(made.error); return }
    setAdding(false); setName(''); setAddError('')
    // pick lists it on the switch first (the world keeps it, other viewers see it), then makes it the show.
    pick(made.show)
  }

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat) return
      // Typing a show's name: the keys are the box's.
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      let handled = true
      if (event.key === 'Escape' || matchesControl(event.code, 'use')) closeStationPanel()
      else if (matchesControl(event.code, 'focus') || event.key === 'ArrowRight' || event.key === 'ArrowDown') step(1)
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') step(-1)
      else handled = false
      if (handled) { event.preventDefault(); event.stopImmediatePropagation() }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, object.id])
  useEffect(() => () => { if (stationPanelOpen() === object.id) closeStationPanel() }, [object.id])

  const groupRef = useRef<THREE.Group>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const shown = useRef(true)
  const [shownState, setShownState] = useState(true)
  const at = useRef(new THREE.Vector3())
  const facing = useRef(new THREE.Vector3())
  const view = useRef(new THREE.Vector3())
  useFrame(({ camera }) => {
    const g = groupRef.current, root = rootRef.current
    if (!g || !root) return
    g.getWorldPosition(at.current)
    g.getWorldDirection(facing.current)
    // In front of it and within SWITCH_SEEN_M: keep its established reading distance and one-sided face.
    const st = standing(camera, at.current, facing.current, view.current)
    const show = st.front > 0 && st.d <= SWITCH_SEEN_M
    // Keep its drawable area measured while hidden, as at every station: opacity zero uploads clear pixels.
    // display:none collapses the image size, so the wrapper cannot replace the last painted texture.
    if (show !== shown.current) { shown.current = show; setShownState(show) }
  })

  const accent = showColor(current)
  return (
    <group scale={[unscale, unscale, unscale]}>
      <GateBody groundY={-object.position[1]} />
      <group ref={groupRef}>
        <HtmlInScene zIndexRange={WORLD_Z_RANGE} style={{ pointerEvents: 'auto' }}>
          <div
            ref={rootRef}
            className={`osp show station${shownState ? ' shown' : ''} ${near || open ? 'near' : 'far'}`}
            style={{ '--accent': accent } as CSSProperties}
            data-studio-panel={object.id}
            onPointerDown={stop} onPointerUp={stop} onClick={stop} onWheel={stop} onMouseDown={stop} onContextMenu={stop}
          >
            <div className="key">{open ? <><b>{useKey}</b> close</> : <><b>{useKey}</b> open</>}&nbsp;&nbsp;<b>{turnKey}</b> next show</div>
            <span className="rivet a" /><span className="rivet b" /><span className="rivet c" /><span className="rivet d" />
            <div className="face">
              <h1>THE SHOW</h1>
              <div className="plaque">Every station keeps its own settings for each show. Switch the show, and the whole Studio is set for it.</div>
              <div className="value" style={{ fontSize: 88, margin: '6px 0 14px' }}>{showLabel(current)}</div>
              <div className="chips shows">
                {keys.map(k => (
                  <button key={k} className={k === current ? 'on' : ''} style={{ '--c': showColor(k) } as CSSProperties} onClick={() => pick(k)}>{showLabel(k)}</button>
                ))}
                {!adding && <button className="add" onClick={startAdding}>+ NEW SHOW</button>}
              </div>
              {adding && (
                <>
                  <div className="newshow">
                    <input
                      autoFocus
                      value={name}
                      maxLength={32}
                      placeholder="reactions"
                      onChange={e => { setName(e.target.value); setAddError('') }}
                      onKeyDown={e => {
                        e.stopPropagation()
                        if (e.key === 'Enter') void create()
                        else if (e.key === 'Escape') { setAdding(false); setName(''); setAddError('') }
                      }}
                    />
                    <button onClick={() => { void create() }}>CREATE</button>
                    <button className="cancel" onClick={() => { setAdding(false); setName(''); setAddError('') }}>✕</button>
                  </div>
                  {addError
                    ? <div className="newerr">{addError}</div>
                    : <div className="unit" style={{ marginTop: 6 }}>starts as a copy of DEFAULT; set its stations after</div>}
                </>
              )}
              <div className="foot"><span>click or tap a show</span><span>{open ? <><kbd>◀</kbd><kbd>▶</kbd> keys too</> : `${useKey} for the mouse`}</span></div>
            </div>
          </div>
        </HtmlInScene>
      </group>
    </group>
  )
}

/**
 * A panel station, both layers (Architect, 2 Dec): its 3D plate at the panel's place from afar (a mesh, so walls hide it;
 * its wheel shows the setting, its own turn sound and glows), and the interactive panel fading in near, in front and
 * facing; the plate goes once the panel is up, and comes back the moment the panel goes.
 */
export function StationPanelPair({ object, kind, canClickInteract }: { object: SpatialWebObject; kind: PanelKind; canClickInteract: boolean }) {
  // Redrawn with no HTML (Anorak 8 Dec): one mesh panel, near and far (StationScenePanel3D). Pacing paints with the far plate's
  // painter; every other station with Boards' (the same plate, plus Music's mood under each chip word).
  const key = stationById(object.id)?.key ?? ''
  if (SCENE_STATIONS.has(key)) return <StationScenePanel3D object={object} kind={kind} canClickInteract={canClickInteract} />
  if (BOARDS_SCENE_STATIONS.has(key)) return <StationScenePanel3D object={object} kind={kind} canClickInteract={canClickInteract} paint={BOARDS_PAINT} />
  return <StationPanelPairHtml object={object} kind={kind} canClickInteract={canClickInteract} />
}

const BOARDS_PAINT = createBoardsStationPainter(paintFarPlate)

function StationPanelPairHtml({ object, kind, canClickInteract }: { object: SpatialWebObject; kind: PanelKind; canClickInteract: boolean }) {
  const station = stationById(object.id)
  const key = station?.key ?? ''
  const accent = STATION_ACCENTS[key] || '#f43f5e'
  const [panelUp, setPanelUp] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onShown = useCallback((shown: boolean) => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    if (shown) timer.current = setTimeout(() => setPanelUp(true), 350)
    else setPanelUp(false)
  }, [])
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  // The far plate is a picture of the panel (StationFarPlate3D; the owner, 4 Dec: one format per station, never the old
  // drum beside the new panel), at the live panel's measured height.
  const [heightPx, setHeightPx] = useState(520)
  const onSize = useCallback((h: number) => { if (h > 0) setHeightPx(prev => (Math.abs(prev - h) > 1 ? h : prev)) }, [])
  useFeedStudioKeys()
  const locked = useStudioStationLocked(object.id)
  const why = useStudioStationWhy(object.id)
  const keyName = useStudioStationKeyName(object.id)
  const show = useOasisStore(st => st.spatialWebObjects.find(o => o.id === SHOW_SWITCH_ID)?.value)
  const details = station?.details ?? []
  const model = useMemo<FarPlateModel>(() => ({
    stationKey: key,
    title: object.label || station?.label || '',
    accent,
    kind,
    state: readPanel(kind, object.value, details),
    details,
    noAuto: Boolean(station?.noAuto),
    status: stationStatus(key),
    statusLine: stationStatus(key) === 'works' ? '' : stationStatusLine(key),
    locked: Boolean(locked),
    why: why || '',
    needsKey: keyName || undefined,
    explain: stationExplain(key),
    tag: show !== undefined ? { label: showLabel(showOf(show)), color: showColor(showOf(show)) } : null,
    ms: station?.ms ? { value: `${msOf(readPanel(kind, object.value, details), station.ms)} ms`, line: msLine(readPanel(kind, object.value, details), station.ms) } : null,
  }), [key, object.label, object.value, station, accent, kind, details, locked, why, keyName, show])
  const scale = typeof object.scale === 'number' ? object.scale : Array.isArray(object.scale) ? object.scale[0] : 1
  const unscale = scale > 0 ? 1 / scale : 1
  // E and F would act on this one now (station-focus.ts): the plate's edge lights (Anorak, 4 Dec).
  const lit = useStationFocused(object.id)
  // Its preview plays (station-preview-player.ts): the far plate's HEAR row reads STOP and its edge pulses (Architect, 5 Dec).
  const playing = useSyncExternalStore(subscribeStationPreview, () => stationPreviewPlaying() === object.id, () => false)
  return (
    <>
      {/* The plate stands where the panel is: the same place, tilt and size (the panel's own group). */}
      <group scale={[unscale, unscale, unscale]}>
        <group position={[PANEL_LOCAL.x, PANEL_LOCAL.y - object.position[1], PANEL_LOCAL.z]} rotation={[-PANEL_TILT_RAD, 0, 0]}>
          <StationFarPlate3D model={{ ...model, playing }} heightPx={heightPx} visible={!panelUp} lit={lit} playing={playing} onPress={canClickInteract && !panelUp ? () => { quickChangePanel(object.id) } : undefined} />
        </group>
      </group>
      <StationPanel3D object={object} kind={kind} onShown={onShown} onSize={onSize} />
    </>
  )
}
