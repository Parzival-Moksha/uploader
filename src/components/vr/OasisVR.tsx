'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { advance, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { useOasisStore } from '@/store/oasisStore'
import { useInputManager } from '@/lib/input-manager'
import { getPlayerAvatarPose, requestPlayerAvatarTeleport, setPlayerAvatarPose, type PlayerAvatarPose } from '@/lib/player-avatar-runtime'
import { rigForward, setTrackedOwnerStand } from '@/lib/village/owner-stand'
import { sampleTerrainHeightAt } from '@/lib/forge/terrain-brush'
import { geometryVersion } from '@/lib/forge/ground-guard'
import { solidsOn } from '@/lib/forge/solids'
import { worldSolidIndex } from '@/lib/forge/world-solids'
import { bodySolids, withBodySolids } from '@/lib/forge/body-solids'
import { setCameraSnapshot } from '@/lib/camera-bridge'
import { useOasisVR, checkVRSupport, vrBrowserCanUseHeadset, vrFailureMessage } from '@/lib/vr-state'
import { takeVrReenter } from '@/lib/vr-reenter'
import { isProbablyMobileDevice } from '@/lib/mobile-controls'
import { VR_WALK_SPEED, vrFeetOnSpot, vrStepAgainstSolids, vrStick, vrStickScrollsPanel, vrTeleportAllowed, vrTeleportRigY, vrTextLines, vrWalkStep } from '@/lib/vr-controls'
import { loadPlayerSpeedStat, playerSprintSpeed } from '@/lib/forge/player-speed'
import { getVillageAnchors, getVillageStation, leaveVillageFocus } from '../village/village-actions'
import { selectAttentionQueue, selectNextAgentForN } from '@/store/slices/agentEngineSlice'
import { beginTake, keepTake, sendTake, takeState, voiceMessageList, type PendingTake, type TakeHandle } from '../village/VoiceMessage'
import { openMicrophone } from '@/lib/voice/mic-device'
import { createVrGpuTimer, vrDrawBreakdownOf, vrFramebufferScale, VrFrameMeter, VrFrameTiming, VrHookTimer, vrBodyDrawn } from '@/lib/vr-perf'
import { getGraphicsPrefs, setGraphicsPref } from '@/lib/graphics-prefs'
import { useSavedGraphicsPrefs } from '@/lib/use-graphics-prefs'
import { useIsHostedOasis } from '@/lib/oasis-mode-client'
import { vrLog, vrLogEnd, vrLogFlush, vrLogFrame, vrLogNow, vrLogOnce, vrLogStart } from '@/lib/vr-log'
import { getAwayState } from '@/lib/away-mode'
import { installVrFrameBridge } from '@/lib/vr-frame-bridge'
import { withVrBaseLayer } from '@/lib/vr-base-layer'
import { VrInputSession, vrCurrentSource, vrPanelCanInteract } from '@/lib/vr-input-session'
import { vrTakeEndsOn, vrVoiceView } from '@/lib/vr/vr-voice-view'
import { VRVoicePanel } from './panel/VRVoicePanel'
import { vrVoicePanelPress, vrVoicePanelPressA } from './panel/vr-panel-voice-session'
import { vrVoicePanelHitFromUv, vrVoicePlateInChain, VR_VOICE_PANEL_NAME, VR_VOICE_PLATE_HITS, type VrVoicePanelHit } from '@/lib/vr/vr-panel-voice-draw'
import { drawVrMenu, loadVrMenuLook, type VrMenuHitId, type VrMenuView } from '@/lib/vr/vr-menu-draw'
import { vrMenuAction, vrMenuShortcut } from '@/lib/vr-menu-state'
import { INVITE_TEXT } from '@/lib/game-menu/invite-text'
import { drawVrRail, drawVrRailPage, loadVrRailLook, vrRailItems, VR_RAIL_SIZE, type VrRailId, type VrRailPageId } from '@/lib/vr/vr-rail-draw'
import { drawVrWorldPage, loadVrWorldPageLook, vrWorldLists, type VrWorldHitId } from '@/lib/vr/vr-world-page-draw'
import { drawVrAgentsPage, loadVrAgentsPageLook, vrAgentRows, vrAgentsScroll, type VrAgentsHitId } from '@/lib/vr/vr-agents-page-draw'
import { drawVrSpellsPage, loadVrSpellsPageLook, vrSpellRows, vrSpellsScroll, type VrSpellsHitId } from '@/lib/vr/vr-spells-page-draw'
import { HOSTED_NOT_IN_BUILD, HOSTED_USER_LOCKED_SPELL_IDS, SPELL_DEFS, type SpellId } from '@/lib/spellbook'
import { VR_WORLD_PAGE_START, vrWorldArrival, vrWorldPress } from '@/lib/vr/vr-world-page-state'
import { waitForTravelOutcome } from '@/lib/world-travel'
import { isWorldTravelActive } from '@/lib/world-travel-exit'
import { registerVrPortalTravel } from '@/lib/vr/vr-world-travel'
import { WELCOME_HUB_WORLD_ID } from '@/lib/portal-gates'
import { getViewerUserIdClient } from '@/lib/viewer-identity-client'
import { useOasisUpdate } from '@/lib/oasis-update-client'
import { setVrGunRay } from '@/lib/vr-gun-ray'
import { vrUpgradeView } from '@/lib/vr-rail-state'

const WIDTH = 1536
const HEIGHT = 1024
const UP = new THREE.Vector3(0, 1, 0)
const LOOK_RIGHT = new THREE.Vector3()
const groundAt = (x: number, z: number) => sampleTerrainHeightAt(useOasisStore.getState().terrainHeights, x, z)
const currentWorldId = () => {
  const { viewingWorldId, activeWorldId } = useOasisStore.getState()
  return viewingWorldId || activeWorldId
}
type PanelButtonId = VrMenuHitId | VrWorldHitId | VrAgentsHitId | VrSpellsHitId
type PanelButton = { id?: PanelButtonId; railId?: VrRailId; key: string; x: number; y: number; w: number; h: number; action: () => void }
type PanelHit = { button?: PanelButton; distance: number }
/** The machine gun held on a controller stops: the trigger's release, a lost controller, lost focus, the session's end. */
function stopVrGunFire(controllers: THREE.Object3D[]): void {
  if (!controllers.some(c => c.userData.xrGunFiring)) return
  controllers.forEach(c => { c.userData.xrGunFiring = false })
  setVrGunRay(null)
  window.dispatchEvent(new CustomEvent('oasis:machine-gun-trigger', { detail: { down: false } }))
}
const vrPageContext = (frameloop: string) => ({ frameloop, awayResting: getAwayState().resting,
  visibility: document.visibilityState, focus: document.hasFocus() })

/** Outside Canvas: a user gesture is required to start an immersive session. */
export function VREntryButton() {
  const vr = useOasisVR()
  const hosted = useIsHostedOasis()
  const graphics = useSavedGraphicsPrefs()
  const [busy, setBusy] = useState(false)
  const [micMessage, setMicMessage] = useState('')
  const [browserEligible, setBrowserEligible] = useState(true)
  useEffect(() => {
    setBrowserEligible(vrBrowserCanUseHeadset({ userAgent: navigator.userAgent, mobile: isProbablyMobileDevice() }))
  }, [])
  // On load only a small button (the owner, 28 Nov: no popup); the play-area line and the real start come after it.
  const [open, setOpen] = useState(false)
  // After an Upgrade pressed in VR the panel opens at once with a big Enter VR: one press and he is back in.
  const [back, setBack] = useState(false)
  useEffect(() => { if (takeVrReenter()) { setBack(true); setOpen(true) } }, [])
  if (vr.active || !browserEligible || (hosted && !vr.available)) return null
  if (!open) {
    return (
      <button type="button" data-oasis-vr-entry onClick={() => setOpen(true)}
        className="pointer-events-auto rounded-lg border border-cyan-300/50 bg-slate-950/85 px-3 py-1.5 text-xs font-bold text-cyan-100 shadow">
        {vr.available ? 'Enter VR' : 'VR'}
      </button>
    )
  }
  return (
    <div data-oasis-vr-entry className="pointer-events-auto max-h-[calc(100dvh-1rem)] w-80 max-w-full overflow-y-auto rounded-xl border border-cyan-300/40 bg-slate-950/95 p-3 text-sm text-white shadow-xl">
      <button type="button" aria-label="Close" onClick={() => { setOpen(false); setBack(false) }} className="float-right -mr-1 -mt-1 rounded px-2 py-1 text-xs text-slate-300 hover:bg-white/10">✕</button>
      {back && <p className="mb-2 pr-6 text-sm font-semibold text-cyan-100">New version loaded. One press and you are back in VR.</p>}
      {vr.available && (
        <>
          <button type="button" disabled={busy || vr.checking || !vr.enter}
            className={back ? 'block w-full rounded-xl bg-cyan-300 px-6 py-5 text-2xl font-black text-slate-950 shadow-lg shadow-cyan-500/30 disabled:opacity-40'
              : 'rounded-lg bg-cyan-300 px-4 py-2 font-bold text-slate-950 disabled:opacity-40'}
            onClick={() => {
              if (!vr.enter) return
              setBack(false)
              setBusy(true)
              void vr.enter().finally(() => setBusy(false))
            }}>{busy ? 'Starting VR…' : 'Enter VR'}</button>
          {!hosted && <button type="button" className="ml-2 rounded-lg border border-slate-500 px-2 py-2 text-xs"
            onClick={() => {
              setMicMessage('Checking microphone…')
              void openMicrophone({ echoCancellation: true, noiseSuppression: true }).then(stream => {
                stream.getTracks().forEach(track => track.stop())
                setMicMessage('Microphone ready. You can enter VR.')
              }).catch(() => setMicMessage('Allow microphone access in the browser, and choose the Quest microphone in Oasis Sound settings.'))
            }}>Check mic</button>}
        </>
      )}
      {!hosted && <button type="button" disabled={vr.checking || busy || !vr.check}
        onClick={() => { void vr.check?.() }}
        className="mt-2 rounded-lg border border-slate-500 px-2 py-2 text-xs disabled:opacity-40">
        {vr.checking ? 'Checking…' : 'Check again'}
      </button>}
      <button type="button" disabled={busy} className="mt-2 rounded-lg border border-slate-500 px-2 py-2 text-xs disabled:opacity-40"
        onClick={() => setGraphicsPref('vrSharpness', graphics.vrSharpness === 'faster' ? 'sharper' : 'faster')}>
        Picture: {graphics.vrSharpness === 'faster' ? 'Faster (0.6)' : 'Sharper (0.8)'} · change
      </button>
      <p className="mt-1 text-xs text-slate-400">Picture quality applies when you enter VR.</p>
      <p className="mt-2 text-xs text-slate-300" role="status">{vr.message}</p>
      {micMessage && <p className="mt-1 text-xs text-slate-300" role="status">{micMessage}</p>}
    </div>
  )
}

/** Same scene and local engine, with an XR rig and WebGL UI. No DOM-overlay dependency. */
export function OasisVR() {
  const hosted = useIsHostedOasis()
  const { gl, camera: baseCamera, scene } = useThree()
  const getCanvas = useThree(state => state.get)
  const camera = baseCamera as THREE.PerspectiveCamera
  const runtime = useMemo(() => {
    const rig = new THREE.Group()
    rig.name = 'Oasis VR rig'
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.2), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }))
    panel.name = 'Oasis VR panel'
    panel.visible = false
    const canvas = document.createElement('canvas')
    canvas.width = WIDTH; canvas.height = HEIGHT
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.minFilter = THREE.LinearFilter
    panel.material.map = texture
    const railCanvas = document.createElement('canvas')
    railCanvas.width = VR_RAIL_SIZE.vertical.width; railCanvas.height = VR_RAIL_SIZE.vertical.height
    const railTexture = new THREE.CanvasTexture(railCanvas)
    railTexture.colorSpace = THREE.SRGBColorSpace
    railTexture.minFilter = THREE.LinearFilter
    const rail = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 1.2),
      new THREE.MeshBasicMaterial({ map: railTexture, transparent: true, side: THREE.DoubleSide, toneMapped: false }))
    rail.name = 'Oasis VR shortcuts'
    rail.position.set(-1.155, 0, 0.01)
    rail.visible = false
    panel.add(rail)
    const controllers = [gl.xr.getController(0), gl.xr.getController(1)]
    const rays = controllers.map((controller, i) => {
      const ray = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]),
        new THREE.LineBasicMaterial({ color: i === 0 ? '#c4b5fd' : '#67e8f9', toneMapped: false }))
      ray.scale.z = 8
      return ray
    })
    // The frame-rate line (vr-perf.ts): a small plate fixed below the line of sight, shown only under 60 fps.
    const fpsCanvas = document.createElement('canvas')
    fpsCanvas.width = 512; fpsCanvas.height = 80
    const fpsTexture = new THREE.CanvasTexture(fpsCanvas)
    fpsTexture.colorSpace = THREE.SRGBColorSpace
    const fpsPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.066),
      new THREE.MeshBasicMaterial({ map: fpsTexture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }))
    fpsPlate.name = 'Oasis VR frame rate'
    fpsPlate.renderOrder = 10_000
    fpsPlate.position.set(0.65, -0.4, -2)
    fpsPlate.visible = false
    return {
      rig, panel, canvas, texture, rail, railCanvas, railTexture, controllers, rays,
      exitReason: '', endMessage: '', entryFrames: 0,
      input: new VrInputSession(vrLog), scale: 0.8,
      // What the agent panel last uploaded (Perf, 6 Dec: it was re-uploaded 4 times a second unchanged; with it up, Blank
      // Slate fell from 60 to 34 fps). '' = the texture holds something else (menu, a rail page): the next agent draw uploads.
      agentSig: '',
      timing: new VrFrameTiming(), renderTiming: new VrFrameTiming(), gpuTimer: null as ReturnType<typeof createVrGpuTimer>,
      panelNormal: new THREE.Vector3(), panelOffset: new THREE.Vector3(),
      fpsCanvas, fpsTexture, fpsPlate, meter: new VrFrameMeter(), fpsText: '' as string,
      bodies: [] as THREE.Object3D[], bodiesScannedAt: -Infinity, bodiesCheckedAt: -Infinity, bodyPosition: new THREE.Vector3(),
      raycaster: new THREE.Raycaster(), origin: new THREE.Vector3(), direction: new THREE.Vector3(),
      head: new THREE.Vector3(), forward: new THREE.Vector3(), quat: new THREE.Quaternion(),
      headQuaternion: new THREE.Quaternion(), snapshotCamera: new THREE.PerspectiveCamera(),
      worldId: null as string | null, lastPose: null as PlayerAvatarPose | null,
      normal: new THREE.Vector3(), normalMatrix: new THREE.Matrix3(),
      sphere: new THREE.Sphere(new THREE.Vector3(), 0.85), hit: new THREE.Vector3(),
      buttons: [] as PanelButton[], pointed: null as string | null, recording: null as string | null,
      // The VR take by its exact handle (VoiceMessage beginTake, quest-vr.md): a desktop take is never adopted or sent.
      take: null as TakeHandle | null, pendingTake: null as PendingTake | null,
      recordingOrigin: 'grip' as 'grip' | 'panel', voicePending: false, voiceToken: 0,
      scroll: 0,
      surface: 'agent' as 'agent' | 'menu', menuView: 'tiles' as VrMenuView,
      railPage: null as VrRailPageId | null, railButtons: [] as PanelButton[],
      railHover: null as VrRailId | null, railPressed: null as VrRailId | null,
      menuLookAsked: false,
      surfaceEpoch: 0,
      hover: null as PanelButtonId | null, pressed: null as PanelButtonId | null,
      // The rail's World page (Hipster's drawing, Debugger's presses): tab, scroll, the world a trip is on its way to.
      world: VR_WORLD_PAGE_START,
      // The rail's Agents page (Hipster's drawing; never on the hosted Oasis: names and tasks are private): its scroll.
      agentsOffset: 0, agentsNotice: '', agentsDrawnAt: 0,
      spellsOffset: 0,
      lastDraw: 0, lastScroll: 0, shownAgent: '',
      notice: '',
      feetY: 0,
    }
  }, [gl])
  const actions = useRef<{ draw: () => void; openPanel: () => void; reopen: () => void; toggleMenu: () => void; back: () => void;
    next: () => void; voice: (start: boolean) => void; keepVoice: (reason: string) => void;
    panelHit: (controller: THREE.Group) => PanelHit | null; scrollSpells: (by: 1 | -1) => void } | null>(null)
  const headPose = useCallback(() => {
    // XR's ArrayCamera has no parent. Its getWorldPosition() would overwrite the rig transform.
    runtime.rig.updateMatrixWorld(true)
    gl.xr.updateCamera(camera)
    const matrix = gl.xr.getCamera().matrixWorld
    runtime.head.setFromMatrixPosition(matrix)
    runtime.headQuaternion.setFromRotationMatrix(matrix)
    runtime.forward.set(0, 0, -1).applyQuaternion(runtime.headQuaternion).setY(0).normalize()
  }, [gl, camera, runtime])

  const publishTrackedPose = useCallback(() => {
    const { head } = runtime
    if (runtime.worldId !== currentWorldId()) return
    // Where he stands is the tracked head. Where followers treat him as facing is the rig, the way he walks,
    // not the head look: a glance is not a turn, or they walk through him to get behind the look.
    const facing = rigForward(runtime.rig.rotation.y)
    const feetY = Number.isFinite(runtime.feetY) ? runtime.feetY : groundAt(head.x, head.z)
    runtime.lastPose = {
      position: [head.x, feetY, head.z],
      yaw: Math.atan2(facing.x, facing.z),
      forward: [facing.x, 0, facing.z],
    }
    setPlayerAvatarPose(runtime.lastPose)
    setTrackedOwnerStand({ x: head.x, z: head.z, forwardX: facing.x, forwardZ: facing.z })
  }, [runtime])

  // The desktop walk's solids (PlayerAvatar): crafted pieces, placed models, and the same body cylinders.
  const playerSolids = () => {
    if (!solidsOn()) return null
    const store = useOasisStore.getState()
    const world = String(store.activeWorldId || '')
    return withBodySolids(
      worldSolidIndex({
        world, scene,
        craftedScenes: store.craftedScenes,
        placedCatalogAssets: store.placedCatalogAssets,
        worldConjuredAssetIds: store.worldConjuredAssetIds,
        transforms: store.transforms,
        version: geometryVersion,
      }),
      bodySolids(world, Object.values(getVillageAnchors())),
    )
  }
  // Head at the feet plus the headset height. Pitch stays in the gap this undoes. A solid does not add a rise on top.
  const placeHeadAt = (feetY: number) => {
    const r = runtime
    r.origin.copy(r.head).sub(r.rig.position)
    const headAboveRig = r.origin.y
    r.origin.applyQuaternion(r.quat.copy(r.rig.quaternion).invert())
    return vrTeleportRigY(feetY, r.origin.y, headAboveRig)
  }

  useEffect(() => {
    const r = runtime
    let disposed = false
    let activeSession: XRSession | null = null
    let tracing = false
    let frameTimer = 0
    // Which per-frame hooks cost the processor's time, and what each part of the scene draws (Perf, 6 Dec: Oasis Dusk
    // sits at 30 fps in VR; Anorak's plan for 60: measure both halves in his real session first). vr-perf.ts.
    const hooks = new VrHookTimer()
    let hookFrames = 0
    let renders = 0
    let stopFrameBridge: (() => void) | null = null
    let nativeProbe: number | null = null
    let watching = true
    const isXrDraw = () => gl.xr.enabled && gl.xr.isPresenting &&
      (gl.getRenderTarget() as (THREE.WebGLRenderTarget & { isXRRenderTarget?: boolean }) | null)?.isXRRenderTarget === true
    const renderBefore = scene.onBeforeRender
    const renderAfter = scene.onAfterRender
    const before: typeof scene.onBeforeRender = function (...args) {
      if (watching && tracing && isXrDraw()) {
        if (!hosted) r.renderTiming.begin(performance.now())
        const target = gl.getRenderTarget()
        vrLogOnce('first-render-begin', { width: target?.width, height: target?.height,
          background: scene.background instanceof THREE.Texture ? 'texture' : scene.background ? 'color' : 'none', near: camera.near, far: camera.far })
      }
      renderBefore.apply(scene, args)
    }
    const after: typeof scene.onAfterRender = function (...args) {
      if (watching && isXrDraw()) {
        if (!hosted) { r.timing.end(performance.now()); r.renderTiming.end(performance.now()) }
        try { r.gpuTimer?.end() } catch { r.gpuTimer = null }
        renders++; vrLogOnce('first-render-end')
      }
      renderAfter.apply(scene, args)
    }
    scene.onBeforeRender = before
    scene.onAfterRender = after
    const startFrameWatch = () => {
      if (hosted) return
      window.clearInterval(frameTimer); hooks.unwrap()
      renders = 0
      let seconds = 0
      let previousRenders = 0
      const start = performance.now()
      frameTimer = window.setInterval(() => {
        vrLog('XR heartbeat', { seconds: ++seconds, elapsedMs: Math.round(performance.now() - start),
          frameloop: getCanvas().frameloop, active: useOasisVR.getState().active, presenting: gl.xr.isPresenting,
          renders: renders - previousRenders, calls: gl.info.render.calls, triangles: gl.info.render.triangles,
          programs: gl.info.programs?.length, contextLost: gl.getContext().isContextLost() })
        const cpu = r.timing.report(), render = r.renderTiming.report()
        let gpu: ReturnType<NonNullable<typeof r.gpuTimer>['take']> | null = null
        try { gpu = r.gpuTimer?.take() ?? null } catch { r.gpuTimer = null }
        vrLog('XR timing', { ...cpu, renderCpuAvgMs: render.cpuAvgMs, renderCpuP95Ms: render.cpuP95Ms,
          gpuMs: gpu?.gpuFrames ? gpu.gpuAvgMs : null, gpuFrames: gpu?.gpuFrames ?? 0, scale: r.scale })
        vrLog('input-state', { ...r.input.snapshot(), recording: r.recording, voicePending: r.voicePending,
          recordingOrigin: r.recording ? r.recordingOrigin : null, worldId: currentWorldId(), panelVisible: r.panel.visible,
          surface: r.surface, menuView: r.surface === 'menu' ? r.menuView : null,
          head: [r.head.x, r.head.y, r.head.z],
          controllers: Array.from(activeSession?.inputSources ?? []).map(source => ({ hand: source.handedness,
            axes: source.gamepad ? Array.from(source.gamepad.axes) : [],
            pressed: source.gamepad ? source.gamepad.buttons.map(button => button.pressed) : [],
            connected: source.gamepad?.connected ?? false, profiles: source.profiles })) })
        // The hooks are wrapped from second 5 (again each second: a re-render brings a fresh callback); at second 10 and
        // every 60 s after: the costliest hooks per frame drawn since the last report, and the draw breakdown by part.
        if (seconds >= 5) { try { hooks.wrap(getCanvas().internal.subscribers) } catch { /* never into the XR loop */ } }
        if (seconds > 5) hookFrames += renders - previousRenders
        if (seconds === 10 || (seconds > 10 && (seconds - 10) % 60 === 0)) {
          try { vrLog('frame hooks', hooks.report(hookFrames)) } catch { /* logging only */ }
          hookFrames = 0
          try { vrLog('draw breakdown', vrDrawBreakdownOf(scene, gl.xr.getCamera())) } catch { /* logging only */ }
        }
        previousRenders = renders
        vrLogFlush()
      }, 1000)
    }
    let saved: { parent: THREE.Object3D | null; position: THREE.Vector3; quaternion: THREE.Quaternion; near: number; far: number; fov: number; zoom: number; aspect: number } | null = null
    const selected = () => useOasisStore.getState().agentEngine.focusedAgentId
    const setSelected = (id: string | null) => {
      if (r.recording && r.recording !== id) keepVoice('agent-change')
      // Focus only: desktop framing must never move a VR user's head.
      useOasisStore.getState().agentEngineDispatch({ type: 'focus', agentId: id })
      r.scroll = 0
    }
    const placePanel = (surface: 'agent' | 'menu') => {
      headPose()
      ++r.surfaceEpoch
      r.surface = surface; r.hover = null; r.pressed = null; r.railHover = null; r.railPressed = null
      r.panel.position.copy(r.head).addScaledVector(r.forward, 2.2)
      r.panel.lookAt(r.head)
      r.panel.visible = true
      draw()
    }
    const openPanel = () => placePanel('agent')
    const reopen = () => placePanel(r.surface)
    const toggleMenu = () => {
      if (r.panel.visible && r.surface === 'menu') { r.panel.visible = false; ++r.surfaceEpoch; vrLog('menu-close', { reason: 'button' }); return }
      if (!r.menuLookAsked) {
        r.menuLookAsked = true
        // Lazy, nonblocking: a visitor who never opens the XR menu downloads no extra menu art.
        loadVrMenuLook(() => { if (!disposed && r.panel.visible && r.surface === 'menu') draw() })
        loadVrRailLook(() => { if (!disposed && r.panel.visible && r.surface === 'menu') draw() })
      }
      r.menuView = 'tiles'; r.railPage = null; r.notice = ''
      placePanel('menu')
      vrLog('menu-open', { view: 'tiles' })
    }
    const back = () => {
      if (r.recording) { keepVoice('B'); draw(); return }
      if (r.panel.visible && r.surface === 'menu' && (r.menuView !== 'tiles' || r.railPage)) {
        r.menuView = 'tiles'; r.railPage = null; ++r.surfaceEpoch; r.notice = ''; r.hover = null; r.pressed = null; draw(); return
      }
      r.panel.visible = false
      ++r.surfaceEpoch
      useOasisStore.getState().agentEngineDispatch({ type: 'focus', agentId: null })
    }
    const menuPress = (id: VrMenuHitId) => {
      if (!r.input.canInteract || r.surface !== 'menu') return
      const action = vrMenuAction(id, r.railPage || r.menuView, hosted)
      vrLog('menu-action', { id, view: r.railPage || r.menuView, action: action?.kind || 'ignored' })
      if (!action) return
      r.hover = null; r.pressed = null; r.notice = ''
      if (action.kind === 'continue') { r.panel.visible = false; ++r.surfaceEpoch; return }
      if (action.kind === 'agent') { openPanel(); return }
      if (action.kind === 'exit') { r.exitReason = 'menu-exit'; void activeSession?.end(); return }
      if (action.kind === 'page') { r.menuView = action.view; r.railPage = null; ++r.surfaceEpoch }
      if (action.kind === 'walking') r.input.setWalking(!r.input.walking)
      if (action.kind === 'turning') r.input.setTurnMode(r.input.turnMode === 'snap' ? 'smooth' : 'snap')
      if (action.kind === 'picture') {
        const next = getGraphicsPrefs().vrSharpness === 'faster' ? 'sharper' : 'faster'
        setGraphicsPref('vrSharpness', next)
        vrLog('quality-selected', { sharpness: next, activeScale: r.scale, nextScale: vrFramebufferScale(getGraphicsPrefs()), applies: 'next-entry' })
      }
      if (action.kind === 'copy-invite') {
        const copyEpoch = r.surfaceEpoch
        r.notice = 'Copying the invitation to the desktop clipboard…'
        const copied = (ok: boolean) => {
          if (disposed || !gl.xr.isPresenting || r.surface !== 'menu' || r.menuView !== 'invite' || copyEpoch !== r.surfaceEpoch) return
          r.notice = ok ? 'Invitation copied. Nothing was sent.' : 'Clipboard unavailable here. Exit VR to copy the invitation on the desktop.'
          draw()
        }
        if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(INVITE_TEXT).then(() => copied(true), () => copied(false))
        else copied(false)
      }
      draw()
    }
    const railPress = (id: VrRailId) => {
      if (!r.input.canInteract || r.surface !== 'menu') return
      if (hosted && (id === 'agents' || id === 'upgrade')) return
      ++r.surfaceEpoch
      r.railPage = null; r.menuView = id === 'character' ? 'character' : 'tiles'
      if (id !== 'menu' && id !== 'character') r.railPage = id
      r.hover = null; r.pressed = null; r.railHover = null; r.railPressed = null; r.notice = ''
      if (id === 'world') {
        loadVrWorldPageLook(() => { if (!disposed && r.panel.visible && r.railPage === 'world') draw() })
        if (!r.world.loading) r.world = { ...r.world, notice: '' }
      }
      if (id === 'agents') {
        loadVrAgentsPageLook(() => { if (!disposed && r.panel.visible && r.railPage === 'agents') draw() })
        r.agentsNotice = ''
      }
      if (id === 'spells') {
        r.spellsOffset = 0
        loadVrSpellsPageLook(() => { if (!disposed && r.panel.visible && r.surface === 'menu' && r.railPage === 'spells') draw() })
      }
      vrLog('rail-action', { id, view: r.railPage || r.menuView })
      draw()
    }
    // ── The World page: the desktop's own lists, and a world loads inside the running session ──
    // The owner, 6 Dec, out of the headset: "worlds are unavailable... that sucked". A trip here is the plain switch
    // (store.switchWorld) with travelToWorld's own checks (not the world he is in, not while a trip is on, only ids the
    // page drew); never the portal walk, which drives the desktop camera, the avatar and a page overlay (none of it
    // shown in VR). The session is not tied to a world, so it stays up; when the new world is ready he stands at its
    // landing (worldSpawn, else (0, 0, 3) facing +z), facing its way.
    const worldLists = () => {
      const s = useOasisStore.getState()
      return vrWorldLists(s.worldRegistry, { activeWorldId: currentWorldId(), local: !hosted, viewerUserId: getViewerUserIdClient(), hubId: WELCOME_HUB_WORLD_ID })
    }
    const worldName = (id: string | null) => useOasisStore.getState().worldRegistry.find(w => w.id === id)?.name || 'that world'
    const landInWorld = (arrival?: PlayerAvatarPose | null) => {
      const spawn = useOasisStore.getState().worldSpawn
      // A portal's return pose wins. The world's spawn, then (0, 0, 3), is the fallback. Same turn about the head.
      const gateLanding = arrival && [arrival.position[0], arrival.position[2], arrival.yaw].every(Number.isFinite)
        ? {
          x: arrival.position[0],
          y: Number.isFinite(arrival.position[1]) ? arrival.position[1] : null,
          z: arrival.position[2],
          yaw: arrival.yaw,
        }
        : null
      const spawnY = !gateLanding && spawn && Number.isFinite(spawn.position[1]) ? spawn.position[1] : null
      const target: [number, number, number] = gateLanding
        ? [gateLanding.x, gateLanding.y ?? 0, gateLanding.z]
        : spawn ? [spawn.position[0], spawnY ?? 0, spawn.position[2]] : [0, 0, 3]
      const targetYaw = gateLanding ? gateLanding.yaw : spawn ? spawn.yaw : 0
      headPose()
      // Face the landing's way: turn the rig about the head (as a snap turn does), then put the head over the spot.
      const turn = targetYaw - Math.atan2(r.forward.x, r.forward.z)
      r.origin.copy(r.head).sub(r.rig.position).applyAxisAngle(UP, turn)
      r.rig.position.copy(r.head).sub(r.origin)
      r.rig.rotation.y += turn
      headPose()
      const groundY = groundAt(target[0], target[2])
      const explicitY = gateLanding ? gateLanding.y : spawnY
      const solidFeetY = vrFeetOnSpot(playerSolids(), explicitY ?? groundY, target[0], target[2], groundY)
      r.feetY = explicitY !== null ? Math.max(explicitY, solidFeetY) : solidFeetY
      const landedY = placeHeadAt(r.feetY)
      r.rig.position.x += target[0] - r.head.x
      r.rig.position.z += target[2] - r.head.z
      r.rig.position.y = landedY
      headPose()
      r.worldId = currentWorldId()
      publishTrackedPose()
    }
    // One trip at a time, whether the menu or a portal started it. Set before the first await.
    let tripOn = false
    let tripWorld: string | null = null
    const readPortalPose = (): PlayerAvatarPose | null => {
      if (disposed || !gl.xr.isPresenting || !r.input.canInteract || tripOn || isWorldTravelActive()) return null
      if (!useOasisStore.getState()._worldReady || r.worldId !== currentWorldId()) return null
      return r.lastPose
    }
    const goWorld = async (worldId: string, resolveArrival?: () => PlayerAvatarPose | null) => {
      const store = useOasisStore.getState()
      const origin = currentWorldId()
      if (!origin || worldId === origin) {
        r.world = { ...r.world, loading: null, notice: r.world.notice }
        draw(); return
      }
      if (tripOn || isWorldTravelActive()) {
        // The menu marks the row Loading before this runs. A desktop trip did not start here, so that mark
        // comes off or every row stays disabled after it ends. A headset trip already in flight keeps its own mark.
        const notice = 'Another trip is on its way. Try again in a moment.'
        const keepLoading = tripOn && r.world.loading === tripWorld
        r.world = keepLoading ? { ...r.world, notice } : { ...r.world, loading: null, notice }
        if (!disposed && r.panel.visible && r.surface === 'menu') draw()
        return
      }
      vrLog('world-trip', { from: origin, to: worldId })
      // Whatever throws (the switch, the wait, the landing), the Loading row clears and the page says so: a stuck
      // Loading would refuse every later trip until he left VR (Merge Goat's LOW on 01f4e48f).
      tripWorld = worldId
      tripOn = true
      try {
        store.switchWorld(worldId)
        const outcome = await waitForTravelOutcome({
          read: () => useOasisStore.getState(), target: worldId, origin, skipped: () => disposed || !gl.xr.isPresenting,
          now: () => performance.now(), wait: ms => new Promise(done => setTimeout(done, ms)), issuedAt: performance.now(),
        })
        vrLog('world-trip-end', { to: worldId, outcome, now: currentWorldId() })
        if (disposed) return
        if (outcome === 'arrived') landInWorld(resolveArrival?.() ?? null)
        r.world = vrWorldArrival(r.world, outcome, { target: worldName(worldId), here: worldName(currentWorldId()) })
      } catch (error) {
        vrLog('world-trip-error', { to: worldId, message: error instanceof Error ? error.message : String(error).slice(0, 200) })
        r.world = vrWorldArrival(r.world, 'failed', { target: worldName(worldId), here: worldName(currentWorldId()) })
      } finally {
        tripOn = false
        tripWorld = null
        if (r.world.loading === worldId) r.world = { ...r.world, loading: null }
        if (!disposed && r.panel.visible && r.surface === 'menu') draw()
      }
    }
    const worldPress = (id: VrWorldHitId) => {
      if (!r.input.canInteract || r.surface !== 'menu' || r.railPage !== 'world') return
      const result = vrWorldPress(r.world, id, worldLists(), Date.now())
      r.world = result.model
      r.hover = null; r.pressed = null
      vrLog('world-press', { id, go: result.go ?? null, nav: result.nav ?? null })
      if (result.nav === 'back') { back(); return }
      if (result.nav === 'exit') { r.exitReason = 'menu-exit'; void activeSession?.end(); return }
      if (result.nav === 'agent') { openPanel(); return }
      draw()
      if (result.go) void goWorld(result.go)
    }
    // ── The Agents page (Hipster's 4e14dd43): the agents standing here, those needing him first, as N orders them ──
    // Never on the hosted Oasis: the rail hides it there and this page draws and answers nothing (names, tasks private).
    const agentRowsNow = () => {
      const engine = useOasisStore.getState().agentEngine
      const here = engine.order.filter(id => getVillageStation(id))
      const agents = here.map(id => engine.agents[id]).filter(Boolean)
      return vrAgentRows(agents, { selectedId: selected(), attention: selectAttentionQueue({ ...engine, order: here }) })
    }
    const agentsPress = (id: VrAgentsHitId) => {
      if (hosted || !r.input.canInteract || r.surface !== 'menu' || r.railPage !== 'agents') return
      r.hover = null; r.pressed = null
      vrLog('agents-press', { id })
      if (id === 'menu-back') { back(); return }
      if (id === 'exit-vr') { r.exitReason = 'menu-exit'; void activeSession?.end(); return }
      if (id === 'agent-panel') { openPanel(); return }
      if (id === 'agents-up' || id === 'agents-down') {
        r.agentsOffset = vrAgentsScroll(r.agentsOffset, agentRowsNow().length, id === 'agents-up' ? -1 : 1); draw(); return
      }
      const agentId = id.slice('agent:'.length)
      // Only an agent the page drew (standing here now).
      if (!agentRowsNow().some(row => row.hit === id)) { r.agentsNotice = 'That agent has left the village.'; draw(); return }
      setSelected(agentId)
      openPanel()
    }
    const next = () => {
      if (hosted) return
      const engine = useOasisStore.getState().agentEngine
      const here = engine.order.filter(id => getVillageStation(id))
      const attention = selectNextAgentForN({ ...engine, order: here })
      const id = attention || here[(here.indexOf(selected() || '') + 1) % Math.max(1, here.length)]
      if (id) setSelected(id)
      openPanel()
    }
    const voice = (start: boolean, origin: 'grip' | 'panel' = 'panel') => {
      if (hosted) return
      if (start && !r.input.canInteract) { r.notice = r.input.statusLine; draw(); return }
      if (start) {
        const id = selected() || r.pointed || useOasisStore.getState().agentEngine.nearbyAgentId
        if (r.recording) return
        if (!id) { r.notice = 'Select an agent with right trigger before recording.'; openPanel(); return }
        setSelected(id)
        r.notice = ''
        // Its own take: whatever the desktop was recording is stopped and KEPT by beginTake (one microphone), its
        // drafts and sends stay where they are.
        r.recording = id
        r.recordingOrigin = origin; r.voicePending = true
        const token = ++r.voiceToken
        const pending = beginTake(id, origin === 'grip' ? 'xr-grip' : 'xr-panel')
        r.pendingTake = pending; r.take = pending.take
        vrLog('voice-start', { agentId: id, origin, take: pending.take.id, visibility: r.input.visibility })
        void pending.started.then(result => {
          if (token !== r.voiceToken || r.take?.id !== pending.take.id) return
          r.voicePending = false; r.pendingTake = null
          if (!result.ok) {
            r.recording = null; r.take = null
            if (result.reason !== 'aborted') r.notice = 'Microphone unavailable. Exit VR and use Check mic before re-entering.'
          }
          draw()
        }).catch(() => {
          if (token !== r.voiceToken) return
          keepVoice('start-error'); r.notice = 'Microphone unavailable. Exit VR and use Check mic before re-entering.'; draw()
        })
        openPanel()
      } else if (r.recording && r.recordingOrigin === origin) {
        if (r.voicePending || activeSession?.visibilityState !== 'visible') keepVoice('release-before-ready-or-focus-lost')
        else {
          const take = r.take
          const live = Boolean(take && takeState(take).phase === 'recording')
          vrLog('voice-release', { agentId: r.recording, origin, take: take?.id ?? null, send: live, visibility: r.input.visibility })
          if (take && live) sendTake(take)
          r.recording = null; r.take = null; ++r.voiceToken
        }
      }
      draw()
    }
    const keepVoice = (reason: string) => {
      if (!r.recording) return
      // A controller gone for a moment ends only a grip take; a panel take records on (lib/vr/vr-voice-view.ts).
      if (!vrTakeEndsOn(r.recordingOrigin, reason)) { vrLog('voice-continues', { reason, agentId: r.recording, origin: r.recordingOrigin }); return }
      const pending = r.pendingTake, take = r.take
      vrLog('voice-keep', { reason, agentId: r.recording, take: take?.id ?? null, origin: r.recordingOrigin, pending: Boolean(pending) })
      r.recording = null; r.take = null; r.pendingTake = null; r.voicePending = false; ++r.voiceToken
      // Still waiting for the microphone: nothing is recorded at all. Recording: exactly this take is kept as a draft.
      if (pending) pending.abort()
      else if (take) keepTake(take)
    }
    const spellRowsNow = () => vrSpellRows({
      selectedId: useOasisStore.getState().selectedSpellId,
      locked: hosted ? HOSTED_USER_LOCKED_SPELL_IDS : undefined,
      notInBuild: hosted ? HOSTED_NOT_IN_BUILD : undefined,
    })
    const scrollSpells = (by: 1 | -1) => {
      const offset = vrSpellsScroll(r.spellsOffset, spellRowsNow().length, by)
      if (offset === r.spellsOffset) return
      r.spellsOffset = offset
      r.hover = null; r.pressed = null
      draw()
    }
    const spellsPress = (id: VrSpellsHitId) => {
      if (!r.input.canInteract || !r.panel.visible || r.surface !== 'menu' || r.railPage !== 'spells') return
      if (id === 'spells-up' || id === 'spells-down') { scrollSpells(id === 'spells-up' ? -1 : 1); return }
      if (id === 'menu-back' || id === 'agent-panel' || id === 'exit-vr') { menuPress(id); return }
      if (!spellRowsNow().some(row => row.hit === id && !row.disabled)) return
      const spellId = id.slice('spell:'.length) as SpellId
      // Combat only. The page sets the spell itself: the desktop listener also does, but its sound runs first,
      // and a throw there used to leave the gun unselected.
      if (SPELL_DEFS[spellId]?.category !== 'combat') return
      useOasisStore.getState().setSelectedSpellId(spellId)
      r.hover = null; r.pressed = null
      stopVrGunFire(r.controllers)
      // The open plate swallows the next trigger. Hide it before the event, so a throw in that listener
      // still leaves this spell in hand and the plate gone.
      r.panel.visible = false
      ++r.surfaceEpoch
      vrLog('spells-press', { spellId, selected: true })
      window.dispatchEvent(new CustomEvent('oasis:cast-spell', { detail: { spellId } }))
    }
    const draw = () => {
      const ctx = r.canvas.getContext('2d')
      if (!ctx) return
      r.rail.visible = r.surface === 'menu'
      if (r.surface === 'menu') {
        const upgrade = vrUpgradeView(useOasisUpdate.getState().status)
        const railContext = r.railCanvas.getContext('2d')
        if (railContext) {
          const active: VrRailId = r.railPage || (r.menuView === 'character' ? 'character' : 'menu')
          const items = vrRailItems({ upgrade: { sublabel: upgrade.label, attention: upgrade.ready } }, hosted)
            .map(item => ({ ...item, active: item.id === active }))
          r.railButtons = drawVrRail(railContext, { items, hover: r.railHover, pressed: r.railPressed }).hits
            .map(hit => ({ ...hit, id: undefined, railId: hit.id, key: `rail:${hit.id}`, action: () => railPress(hit.id) }))
          r.railTexture.needsUpdate = true
        }
        const notice = !r.input.canInteract ? r.input.statusLine : r.recording ?
          (r.voicePending ? 'Waiting for the microphone. Release grip to stop waiting.' :
            `Recording voice · ${r.recordingOrigin === 'grip' ? 'release left grip' : 'Agent panel: Send voice'} to send · B keeps`) :
          r.notice || r.input.statusLine
        if (r.railPage === 'agents') {
          // Hosted: the rail never offers this page; if it is ever set, it draws as the menu's tiles instead.
          if (hosted) { r.railPage = null }
          else {
            const agentHits = drawVrAgentsPage(ctx, { rows: agentRowsNow(), offset: r.agentsOffset,
              notice: !r.input.canInteract ? r.input.statusLine : r.agentsNotice,
              hover: r.hover as VrAgentsHitId | null, pressed: r.pressed as VrAgentsHitId | null }).hits
            r.buttons = agentHits.map(hit => ({ ...hit, key: `agents:${hit.id}`, action: () => agentsPress(hit.id) }))
            r.agentsDrawnAt = performance.now()
            r.agentSig = ''; r.texture.needsUpdate = true
            return
          }
        }
        if (r.railPage === 'world') {
          const worldHits = drawVrWorldPage(ctx, { tab: r.world.tab, ...worldLists(), offset: r.world.offset, loading: r.world.loading,
            notice: !r.input.canInteract ? r.input.statusLine : r.world.notice, hosted,
            hover: r.hover as VrWorldHitId | null, pressed: r.pressed as VrWorldHitId | null }).hits
          r.buttons = worldHits.map(hit => ({ ...hit, key: `world:${hit.id}`, action: () => worldPress(hit.id) }))
          r.agentSig = ''; r.texture.needsUpdate = true
          return
        }
        if (r.railPage === 'spells') {
          const spellHits = drawVrSpellsPage(ctx, { rows: spellRowsNow(), offset: r.spellsOffset, hosted,
            notice: !r.input.canInteract ? r.input.statusLine : 'Point at one. It goes in hand, and the right trigger casts it.',
            hover: r.hover as VrSpellsHitId | null, pressed: r.pressed as VrSpellsHitId | null }).hits
          r.buttons = spellHits.map(hit => ({ ...hit, key: `spells:${hit.id}`, action: () => spellsPress(hit.id) }))
          r.agentSig = ''; r.texture.needsUpdate = true
          return
        }
        const { hits } = r.railPage ? drawVrRailPage(ctx, { id: r.railPage, hosted, hover: r.hover as VrMenuHitId | null, pressed: r.pressed as VrMenuHitId | null,
          notice, upgradeReady: upgrade.ready, upgradeLabel: upgrade.label }) :
          drawVrMenu(ctx, { view: r.menuView, hosted, hover: r.hover as VrMenuHitId | null, pressed: r.pressed as VrMenuHitId | null,
          sharpness: getGraphicsPrefs().vrSharpness, activeScale: r.scale, walking: r.input.walking, turning: r.input.turnMode,
          controls: ['Left stick: walk; click to run, centre the stick to stop', 'Right stick: smooth turn; up and down look, or scroll an open panel',
            'Left trigger: teleport on ground; press a panel control', 'Right trigger: select an agent or panel control',
            ...(hosted ? [] : ['Left grip: hold a voice message; release sends', 'X: next agent needing you']),
            'Y / left Menu: Oasis menu (Menu if Link exposes it)', 'A: open the agent panel and start voice typing',
            'Right grip: open or close the agent panel',
            'B: stop and keep voice, or back'],
          notice })
        r.buttons = hits.map(hit => ({ ...hit, key: `panel:${hit.id}`, action: () => menuPress(hit.id) }))
        r.agentSig = ''; r.texture.needsUpdate = true
        return
      }
      const engine = useOasisStore.getState().agentEngine
      const clips = voiceMessageList()
      if (r.recording && !r.voicePending && (!r.take || takeState(r.take).phase !== 'recording')) {
        vrLog('voice-ended-outside-grip', { agentId: r.recording, take: r.take?.id ?? null })
        r.recording = null; r.take = null; ++r.voiceToken
      }
      const id = selected()
      const agent = !hosted && id ? engine.agents[id] : null
      if ((id || '') !== r.shownAgent) { r.scroll = 0; r.shownAgent = id || '' }
      ctx.fillStyle = '#0c1628'; ctx.fillRect(0, 0, WIDTH, HEIGHT)
      ctx.strokeStyle = '#67e8f9'; ctx.lineWidth = 5; ctx.strokeRect(4, 4, WIDTH - 8, HEIGHT - 8)
      ctx.font = 'bold 46px sans-serif'; ctx.fillStyle = '#a5f3fc'
      ctx.fillText((agent?.name || 'Oasis · VR').slice(0, 45), 42, 65)
      ctx.font = '24px sans-serif'; ctx.fillStyle = r.recording ? '#fda4af' : '#a5b4cc'
      const recording = r.take ? clips.find(v => v.id === r.take!.id) : clips.find(v => v.agentId === id && v.owner !== 'desktop')
      // The desk's own voice messages are only named here: kept safe, sent from the desk.
      const blockedVoice = hosted || !id ? '' : vrVoiceView(clips, id, Date.now()).desk.line
      const status = r.recording ? (r.voicePending ? 'Waiting for the microphone. Release grip to stop waiting.' :
        `RECORDING · ${r.recordingOrigin === 'grip' ? 'release left grip' : 'press Send'} to send · B stops and keeps`) : blockedVoice || r.notice ||
        (hosted ? 'Explore this world in VR. Agent voice is available in your local Oasis.' :
        `${engine.connection.status === 'open' ? 'Agents connected' : 'Agent engine: ' + engine.connection.status} · ${recording?.phase || agent?.status || 'point at an agent and press right trigger'}`)
      vrTextLines(status, 100).slice(0, 2).forEach((line, i) => ctx.fillText(line, 42, 110 + i * 27))
      const text = hosted ?
        'Left stick: walk; click to run, centre to stop. Walking: off in this panel stops stick movement. Left trigger: point down at ground and teleport.\nRight stick left / right: smooth turn. Up and down look. Turn: snap, beside Walking, is the comfort option.\nA opens this panel and starts voice typing. Y: Oasis menu.\nEither trigger: press a panel button.\n\nChoose Exit VR to return to the browser.\nUploads and other browser panels are available there.\n\nVoice conversations with local agents require your local Oasis.' : agent ? agent.log.filter(e => e.type === 'text' || e.type === 'user').slice(-24)
        .map(e => e.type === 'text' ? `${agent.name}: ${e.text}` : e.type === 'user' ? `You: ${e.text}` : '').join('\n\n')
        + (agent.live?.text ? `\n\n${agent.name}: ${agent.live.text}` : '') :
        'Welcome to the same Oasis world in VR.\n\nLeft stick: walk; click to run, centre to stop. Walking: off in this panel stops stick movement. Left trigger: point down at ground and teleport.\nRight stick left / right: smooth turn. Up and down look. Turn: snap, beside Walking, is the comfort option.\nRight trigger: select a pointed agent or panel button.\nLeft grip: hold to record; release to send to selected agent.\nA opens this panel and starts voice typing. Y: Oasis menu.\nX: next agent. B: stop and keep voice, or back. B does not open the panel.\nWhile a panel is open, right stick up / down scrolls it.\nOther worlds: Oasis menu (Y), World; pick one and it loads here.\n\nFull browser windows, building and permission dialogs\nare on the desktop: Exit VR to use them.'
      const lines = vrTextLines(text || 'No messages yet. Hold left grip to talk.', 72)
      const visibleLines = 14
      r.scroll = Math.min(r.scroll, Math.max(0, lines.length - visibleLines))
      const start = Math.max(0, lines.length - visibleLines - r.scroll)
      ctx.font = '30px monospace'; ctx.fillStyle = '#f1f5f9'
      lines.slice(start, start + visibleLines).forEach((line, i) => ctx.fillText(line, 42, 167 + i * 37))
      if (agent?.decisions.length) {
        ctx.fillStyle = '#fcd34d'; ctx.font = 'bold 28px sans-serif'
        ctx.fillText('Decision waiting. Exit VR to review the full request.', 42, 709)
      }
      r.buttons = []
      const button = (label: string, index: number, action: () => void, y = 855, w = 240, h = 94) => {
        const x = 18 + index * 252
        ctx.fillStyle = '#183b52'; ctx.fillRect(x, y, w, h)
        ctx.strokeStyle = '#508fa3'; ctx.lineWidth = 2; ctx.strokeRect(x, y, w, h)
        ctx.fillStyle = '#fff'; ctx.font = 'bold 27px sans-serif'; ctx.fillText(label, x + 16, y + h / 2 + 10)
        r.buttons.push({ key: label, x, y, w, h, action: () => { vrLog('panel-button', { label, ...r.input.snapshot() }); action() } })
      }
      const sharpness = getGraphicsPrefs().vrSharpness
      button(`Picture: ${sharpness === 'faster' ? 'Faster' : 'Sharper'} · change`, 0, () => {
        const next = getGraphicsPrefs().vrSharpness === 'faster' ? 'sharper' : 'faster'
        setGraphicsPref('vrSharpness', next)
        vrLog('quality-selected', { sharpness: next, activeScale: r.scale, nextScale: vrFramebufferScale(getGraphicsPrefs()), applies: 'next-entry' })
        draw()
      }, 765, 660, 66)
      ctx.fillStyle = '#cbd5e1'; ctx.font = '25px sans-serif'
      ctx.fillText(`Now ${r.scale}; next entry ${vrFramebufferScale(getGraphicsPrefs())}.`, 730, 785)
      ctx.fillText('Exit and re-enter to apply.', 730, 817)
      if (!hosted) {
        button('Next agent', 0, next)
        button(r.recording ? 'Send voice' : 'Record voice', 1, () => voice(!r.recording, r.recording ? r.recordingOrigin : 'panel'))
      }
      button(r.input.walking ? 'Walking: on' : 'Walking: off', 2, () => { r.input.setWalking(!r.input.walking); draw() })
      button(r.input.turnMode === 'snap' ? 'Turn: snap' : 'Turn: smooth', 3, () => { r.input.setTurnMode(r.input.turnMode === 'snap' ? 'smooth' : 'snap'); draw() })
      button('Close panel', 4, () => { r.panel.visible = false; ++r.surfaceEpoch })
      button('Exit VR', 5, () => { r.exitReason = 'panel-exit'; void activeSession?.end() })
      ctx.fillStyle = '#94a3b8'; ctx.font = '25px sans-serif'
      ctx.fillText(r.input.statusLine, 42, 993)
      // Upload only when what it shows has changed: the canvas is redrawn 4 times a second, but an unchanged picture is
      // not sent to the graphics card again (each 1536x1024 upload costs the headset frames).
      const sig = JSON.stringify([agent?.name ?? '', status, lines.slice(start, start + visibleLines), agent?.decisions.length ?? 0, sharpness,
        r.scale, vrFramebufferScale(getGraphicsPrefs()), r.input.walking, r.input.turnMode, r.recording, r.input.statusLine, hosted])
      if (sig !== r.agentSig) { r.agentSig = sig; r.texture.needsUpdate = true }
    }
    const setRay = (controller: THREE.Group) => {
      controller.getWorldPosition(r.origin); controller.getWorldQuaternion(r.quat)
      r.direction.set(0, 0, -1).applyQuaternion(r.quat).normalize()
      r.raycaster.set(r.origin, r.direction); r.raycaster.far = 12
    }
    const aimedAgent = () => {
      let nearest = 12
      let id: string | null = null
      for (const [candidate, anchor] of Object.entries(getVillageAnchors())) {
        const live = getVillageStation(candidate)?.anchor || anchor
        r.sphere.center.set(live[0], live[1] + 1.2, live[2])
        if (!r.raycaster.ray.intersectSphere(r.sphere, r.hit)) continue
        const distance = r.origin.distanceTo(r.hit)
        if (distance < nearest) { nearest = distance; id = candidate }
      }
      return id
    }
    const voicePlateButton = (controller: THREE.Group) => {
      const plate = scene.getObjectByName(VR_VOICE_PANEL_NAME)
      if (!plate?.visible) return null
      setRay(controller)
      plate.updateWorldMatrix(true, true)
      const hit = r.raycaster.intersectObject(plate, true).find(item => item.uv && (item.object as THREE.Mesh).isMesh)
      if (!hit?.uv) return null
      const buttons = hit.object.userData[VR_VOICE_PLATE_HITS] as VrVoicePanelHit[] | undefined
      return vrVoicePanelHitFromUv(buttons ?? [], hit.uv.x, hit.uv.y)
    }
    const panelButton = (controller: THREE.Group) => {
      if (!r.panel.visible) return null
      setRay(controller)
      r.panel.getWorldDirection(r.panelNormal)
      if (!vrPanelCanInteract(r.panelOffset.copy(r.head).sub(r.panel.position).dot(r.panelNormal))) return null
      r.panel.updateWorldMatrix(true, true)
      const hit = r.raycaster.intersectObjects(r.rail.visible ? [r.panel, r.rail] : [r.panel], false)[0]
      if (!hit?.uv) return null
      const rail = hit.object === r.rail
      const x = hit.uv.x * (rail ? r.railCanvas.width : WIDTH), y = (1 - hit.uv.y) * (rail ? r.railCanvas.height : HEIGHT)
      const button = (rail ? r.railButtons : r.buttons).find(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)
      // Transparent space between rail plates does not swallow a teleport or an agent selection.
      return rail && !button ? null : { button, distance: hit.distance }
    }
    actions.current = { draw, openPanel, reopen, toggleMenu, back, next, voice, keepVoice, panelHit: panelButton, scrollSpells }
    const stopUpdateWatch = useOasisUpdate.subscribe((state, previous) => {
      if (state.status !== previous.status && r.panel.visible && r.surface === 'menu') draw()
    })
    // The World page follows the desktop's lists: redrawn when the registry, the active world or its readiness changes.
    // The Agents page follows the agents (status, todos): at most about 3 redraws a second, the last change always shown.
    let agentsRedraw: ReturnType<typeof setTimeout> | null = null
    const stopWorldWatch = useOasisStore.subscribe((state, previous) => {
      if (!r.panel.visible || r.surface !== 'menu') return
      if (r.railPage === 'spells' && state.selectedSpellId !== previous.selectedSpellId) draw()
      if (r.railPage === 'agents' && !hosted && state.agentEngine !== previous.agentEngine) {
        const wait = 330 - (performance.now() - r.agentsDrawnAt)
        if (wait <= 0) draw()
        else if (!agentsRedraw) agentsRedraw = setTimeout(() => { agentsRedraw = null; if (!disposed && r.panel.visible && r.railPage === 'agents') draw() }, wait)
        return
      }
      if (r.railPage !== 'world') return
      if (state.worldRegistry !== previous.worldRegistry || state.activeWorldId !== previous.activeWorldId || state._worldReady !== previous._worldReady) draw()
    })
    const select = (controller: THREE.Group) => {
      if (!r.input.canInteract) { vrLog('select-ignored', r.input.snapshot()); return }
      setRay(controller)
      // A combat bolt in hand: the right trigger casts it along this controller's ray, as the left mouse button does on
      // the desktop (an agent pointed at is a target then, not a pick). CombatBoltLayer reads the ray from the detail.
      const spell = useOasisStore.getState().selectedSpellId
      // The machine gun fires while the trigger is held (selectstart / selectend below), not on its release.
      if (spell === 'machine-gun') return
      const castEvent = spell === 'firebolt' ? 'oasis:cast-firebolt'
        : spell === 'lightning-bolt' ? 'oasis:cast-lightning-bolt'
        : spell === 'ice-bolt' ? 'oasis:cast-ice-bolt'
        : null
      if (castEvent) {
        window.dispatchEvent(new CustomEvent(castEvent, { detail: { origin: r.origin.toArray(), direction: r.direction.toArray() } }))
        vrLog('cast', { spell })
        return
      }
      const id = hosted ? null : aimedAgent()
      if (id) { setSelected(id); openPanel() }
    }
    const teleport = (controller: THREE.Group) => {
      if (!r.input.canInteract || !r.lastPose || r.worldId !== currentWorldId()) {
        vrLog('teleport-ignored', { ...r.input.snapshot(), entryWorld: r.worldId, worldId: currentWorldId() }); return
      }
      setRay(controller)
      const hit = r.raycaster.intersectObjects(scene.children, true).find(hit => {
        if (hit.object === r.panel || hit.object === r.rail || !hit.face || !(hit.object as THREE.Mesh).isMesh) return false
        // The voice plate hangs in front of the face. Aiming through it still teleports to the ground behind.
        if (vrVoicePlateInChain(hit.object)) return false
        for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) if (!o.visible || o === r.rig) return false
        return true
      })
      if (!hit?.face) return
      const terrainY = groundAt(hit.point.x, hit.point.z)
      r.normal.copy(hit.face.normal).applyMatrix3(r.normalMatrix.getNormalMatrix(hit.object.matrixWorld)).normalize()
      headPose()
      if (!vrTeleportAllowed(r.head.distanceTo(hit.point), r.normal.y, hit.point.y, terrainY)) return
      // Put the head above the destination even if the user is standing away from the tracking origin.
      // A held stick pitch must not drop that head to h*cos(pitch) by planting the origin on the ground.
      // The same body solids as the desktop walk stop the teleport on x and z.
      // The sweep height is only the floor reference. The feet are the floor under the stop, or the ground.
      const solids = playerSolids()
      const fromFeet = Number.isFinite(r.feetY) ? r.feetY : groundAt(r.head.x, r.head.z)
      const step = vrStepAgainstSolids(solids, r.head.x, r.head.z, hit.point.x, hit.point.z, fromFeet)
      r.feetY = vrFeetOnSpot(solids, step.sweepY, step.x, step.z, groundAt(step.x, step.z))
      const landedY = placeHeadAt(r.feetY)
      r.rig.position.x += step.x - r.head.x
      r.rig.position.z += step.z - r.head.z
      r.rig.position.y = landedY
      headPose()
      publishTrackedPose()
      vrLog('teleport', { x: r.head.x, y: r.head.y, z: r.head.z })
    }
    const controllerCleanups = r.controllers.map(controller => {
      const connected = (event: { data: XRInputSource }) => {
        controller.userData.xrInput = event.data
        controller.userData.xrHand = event.data.handedness
        r.input.sourceChanged(event.data.handedness)
        vrLog('controller-connected', { hand: event.data.handedness, profiles: event.data.profiles,
          gamepad: Boolean(event.data.gamepad), mapping: event.data.gamepad?.mapping, buttons: event.data.gamepad?.buttons.length })
      }
      const disconnected = () => {
        // The controller gone (or its input source removed) with the trigger held: no selectend will come.
        if (controller.userData.xrGunFiring) stopVrGunFire([controller])
        const hand = (controller.userData.xrInput as XRInputSource | undefined)?.handedness || controller.userData.xrHand || 'none'
        vrLog('controller-disconnected', { hand })
        if (hand === 'left') keepVoice('controller-disconnected')
        delete controller.userData.xrInput
        r.input.sourceChanged(hand)
      }
      const onSelect = () => {
        const source = controller.userData.xrInput as XRInputSource | undefined
        const pressed = controller.userData.xrPanelPress as { surface: string; view: string; epoch: number; key?: string } | null
        delete controller.userData.xrPanelPress
        if (!source || !r.input.selectAllowed(source.handedness)) {
          vrLog('select-without-current-press', { hand: source?.handedness || 'none', ...r.input.snapshot() }); return
        }
        const plateId = voicePlateButton(controller)
        if (plateId) { vrVoicePanelPress(plateId); return }
        const target = panelButton(controller)
        if (pressed || target) {
          const sameButton = Boolean(pressed && target?.button && pressed.epoch === r.surfaceEpoch && pressed.surface === r.surface && pressed.view === r.menuView && pressed.key === target.button.key)
          // The gun is the last row. A trigger that leaves that row, or the plate, still arms the spell it went down on.
          // A release on a different button stays a cancel, and a missing row does not fall through to a world cast.
          const slippedSpell = !sameButton && pressed && !target?.button && pressed.epoch === r.surfaceEpoch && pressed.surface === r.surface && pressed.view === r.menuView && pressed.key?.startsWith('spells:spell:')
          if (sameButton) target?.button?.action()
          else if (slippedSpell) {
            const held = r.buttons.find(b => b.key === pressed.key)
            if (held) held.action()
            else vrLog('panel-press-cancelled', { hand: source.handedness, from: pressed.key, to: target?.button?.key })
          } else vrLog('panel-press-cancelled', { hand: source.handedness, from: pressed?.key, to: target?.button?.key })
          return
        }
        if (source?.handedness === 'left') {
          teleport(controller)
        }
        else if (source?.handedness === 'right') select(controller)
      }
      const squeezeStart = () => {
        if (!r.input.canInteract) { vrLog('squeeze-ignored', r.input.snapshot()); return }
        const hand = (controller.userData.xrInput as XRInputSource | undefined)?.handedness
        if (hand === 'left') voice(true, 'grip')
        else if (hand === 'right') {
          if (r.panel.visible && r.surface === 'agent') { r.panel.visible = false; ++r.surfaceEpoch }
          else openPanel()
        }
      }
      const squeezeEnd = () => { if ((controller.userData.xrInput as XRInputSource | undefined)?.handedness === 'left') voice(false, 'grip') }
      const logged = (['selectstart', 'selectend', 'select', 'squeezestart', 'squeezeend', 'squeeze'] as const).map(type => {
        const handler = () => {
          const hand = controller.userData.xrHand || 'none'
          if (type === 'selectstart') {
            r.input.armSelect(hand)
            const plateId = r.input.canInteract ? voicePlateButton(controller) : null
            const target = plateId ? null : (r.input.canInteract ? panelButton(controller) : null)
            controller.userData.xrPanelPress = target ? { surface: r.surface, view: r.menuView, epoch: r.surfaceEpoch, key: target.button?.key } : null
            if (r.input.canInteract && r.surface === 'menu') {
              r.pressed = target?.button?.id || null; r.railPressed = target?.button?.railId || null; draw()
            }
            // The machine gun in hand, the right trigger held (not on a panel): it fires along this controller, the ray
            // read fresh at each round (lib/vr-gun-ray.ts), until the trigger is let go (Anorak, 6 Dec).
            if (hand === 'right' && !target && !plateId && r.input.canInteract && useOasisStore.getState().selectedSpellId === 'machine-gun') {
              setVrGunRay(() => { setRay(controller); return { origin: r.origin.clone(), direction: r.direction.clone() } })
              controller.userData.xrGunFiring = true
              window.dispatchEvent(new CustomEvent('oasis:machine-gun-trigger', { detail: { down: true } }))
            }
          }
          if (type === 'selectend' && controller.userData.xrGunFiring) stopVrGunFire([controller])
          if (type === 'selectend' && (r.pressed || r.railPressed)) { r.pressed = null; r.railPressed = null; draw() }
          vrLog('controller-event', { type, hand, ...r.input.snapshot() })
        }
        controller.addEventListener(type, handler)
        return () => controller.removeEventListener(type, handler)
      })
      controller.addEventListener('connected', connected)
      controller.addEventListener('disconnected', disconnected)
      controller.addEventListener('select', onSelect)
      controller.addEventListener('squeezestart', squeezeStart)
      controller.addEventListener('squeezeend', squeezeEnd)
      return () => {
        logged.forEach(off => off())
        controller.removeEventListener('connected', connected); controller.removeEventListener('disconnected', disconnected)
        controller.removeEventListener('select', onSelect); controller.removeEventListener('squeezestart', squeezeStart)
        controller.removeEventListener('squeezeend', squeezeEnd)
      }
    })
    const onStart = () => {
      vrLog('sessionstart', { ...vrPageContext(getCanvas().frameloop), presenting: gl.xr.isPresenting })
      vrLogFlush()
      r.entryFrames = 0
      if (!hosted) void loadPlayerSpeedStat().catch(() => {})
      startFrameWatch()
      const pose = getPlayerAvatarPose()
      r.worldId = currentWorldId()
      r.lastPose = null
      saved = { parent: camera.parent, position: camera.position.clone(), quaternion: camera.quaternion.clone(), near: camera.near,
        far: camera.far, fov: camera.fov, zoom: camera.zoom, aspect: camera.aspect }
      leaveVillageFocus()
      // A desktop book or menu left open keeps a UI layer, and then no headset cast lands.
      // Pop each id once. The last real pop already leaves ui-focused. Return only when that did not happen
      // (agent-focus never auto-returns, and a mock pop that leaves the state stuck).
      const desktopInput = () => useInputManager.getState() as {
        inputState?: string
        _uiLayerStack?: readonly string[]
        popUILayer?: (id: string) => void
        returnToPrevious?: () => void
      }
      const beforeLayers = desktopInput()
      const openLayers = beforeLayers._uiLayerStack ? [...beforeLayers._uiLayerStack] : []
      if (typeof beforeLayers.popUILayer === 'function') {
        for (const id of openLayers) beforeLayers.popUILayer(id)
      }
      const afterLayers = desktopInput()
      const layersLeft = afterLayers._uiLayerStack?.length ?? 0
      const focusStuck = afterLayers.inputState === 'ui-focused' || afterLayers.inputState === 'agent-focus'
      if (layersLeft === 0 && focusStuck && typeof afterLayers.returnToPrevious === 'function') afterLayers.returnToPrevious()
      const store = useOasisStore.getState()
      if (store.focusedAgentWindowId) store.focusAgentWindow(null)
      if (store.focusedImageId) store.focusImage(null)
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      useInputManager.getState().releasePointerLock()
      vrLog('start-focus-released')
      r.rig.position.set(pose?.position[0] ?? camera.position.x, 0, pose?.position[2] ?? camera.position.z)
      const entryGroundY = groundAt(r.rig.position.x, r.rig.position.z)
      const entryPoseY = pose && Number.isFinite(pose.position[1]) ? pose.position[1] : null
      const entrySolidY = vrFeetOnSpot(playerSolids(), entryPoseY ?? entryGroundY, r.rig.position.x, r.rig.position.z, entryGroundY)
      r.feetY = entryPoseY !== null ? Math.max(entryPoseY, entrySolidY) : entrySolidY
      r.rig.position.y = r.feetY
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(saved.quaternion)
      r.rig.rotation.order = 'YXZ'
      r.rig.rotation.set(0, Math.atan2(-forward.x, -forward.z), 0)
      r.rig.add(camera); camera.position.set(0, 0, 0); camera.quaternion.identity()
      vrLog('start-camera-attached')
      camera.add(r.fpsPlate); r.fpsPlate.visible = false; r.fpsText = ''; r.meter.reset()
      r.bodies = []; r.bodiesScannedAt = -Infinity; r.bodiesCheckedAt = -Infinity
      camera.near = 0.05; camera.updateProjectionMatrix()
      r.rig.updateMatrixWorld(true)
      r.input.start(activeSession?.visibilityState || 'visible')
      r.timing = new VrFrameTiming(); r.renderTiming = new VrFrameTiming()
      try { r.gpuTimer = hosted ? null : createVrGpuTimer(gl.getContext()) } catch { r.gpuTimer = null }
      r.lastScroll = 0; r.notice = ''
      r.surface = 'agent'; r.menuView = 'tiles'; ++r.surfaceEpoch; r.hover = null; r.pressed = null
      const rates = activeSession as (XRSession & { frameRate?: number; supportedFrameRates?: ArrayLike<number> }) | null
      vrLogNow('session-frame-rate', { frameRate: rates?.frameRate ?? null,
        supportedFrameRates: rates?.supportedFrameRates ? Array.from(rates.supportedFrameRates) : null, scale: r.scale })
      useOasisVR.setState({ active: true, message: 'VR is running. A opens the voice plate and starts typing.' })
      vrLog('start-store-active', { active: useOasisVR.getState().active, frameloop: getCanvas().frameloop })
      const state = getCanvas()
      if (state.frameloop !== 'always') state.setFrameloop('always')
      stopFrameBridge?.()
      stopFrameBridge = installVrFrameBridge(gl.xr, getCanvas, advance, error => {
        r.exitReason = 'frame-error'
        r.endMessage = 'VR stopped while drawing the world. The error was saved in the VR log. Try again from Blank Slate.'
        vrLogNow('xr-frame-error', { name: error instanceof Error ? error.name : 'Error', message: error instanceof Error ? error.message : String(error).slice(0, 300) })
        void activeSession?.end().catch(() => {})
      }, current => vrLogOnce('three-xr-frame', { frameloop: current.frameloop, presenting: current.gl.xr.isPresenting }))
      vrLogNow('xr-frame-bridge-installed', { frameloop: getCanvas().frameloop })
      if (activeSession) {
        // One independent callback, no GL work: distinguishes browser frame delivery from the Three/Fiber handoff.
        nativeProbe = activeSession.requestAnimationFrame(() => {
          nativeProbe = null
          vrLogNow('native-xr-frame', { visibility: activeSession?.visibilityState })
        })
      }
      // The first XR frame supplies the real head pose; then place the panel.
      r.lastDraw = -1
    }
    const onEnd = () => {
      stopFrameBridge?.(); stopFrameBridge = null
      // Leaving VR with the trigger held: the gun stops (no selectend comes after the session).
      stopVrGunFire(r.controllers)
      if (nativeProbe !== null && activeSession) activeSession.cancelAnimationFrame(nativeProbe)
      nativeProbe = null
      if (tracing) vrLog('sessionend', { reason: r.exitReason || 'runtime-or-user-end', frameloop: getCanvas().frameloop })
      tracing = false
      window.clearInterval(frameTimer); hooks.unwrap()
      keepVoice('session-end')
      r.input.setVisibility('hidden')
      if (!hosted) vrLogEnd(r.exitReason || 'runtime-or-user-end')
      try { r.gpuTimer?.dispose() } catch { /* telemetry must not prevent exit */ }
      r.gpuTimer = null
      activeSession = null
      r.panel.visible = false
      camera.remove(r.fpsPlate); r.fpsPlate.visible = false
      // Far bodies hidden in VR come back for the desktop view.
      for (const body of r.bodies) body.visible = true
      r.bodies = []
      // Effect cleanup also runs on ordinary desktop mounts (React StrictMode / hot reload).
      if (!saved) return
      // Drop VR focus before restoring desktop cameras and input state.
      useOasisStore.getState().agentEngineDispatch({ type: 'focus', agentId: null })
      r.rig.remove(camera); (saved.parent || scene).add(camera)
      camera.position.copy(saved.position); camera.quaternion.copy(saved.quaternion)
      camera.near = saved.near; camera.far = saved.far; camera.fov = saved.fov
      camera.zoom = saved.zoom; camera.aspect = saved.aspect; camera.updateProjectionMatrix()
      saved = null
      // The desktop avatar keeps its own position and only takes a new one through the teleport event.
      // Followers go back to that avatar; the headset stand must not keep winning after the session.
      setTrackedOwnerStand(null)
      if (r.lastPose && r.worldId === currentWorldId()) {
        requestPlayerAvatarTeleport(r.lastPose)
      }
      r.lastPose = null
      useOasisVR.setState({ active: false, message: r.endMessage || 'VR ended. You can enter again.' })
    }
    const enter = async () => {
      if (!navigator.xr || activeSession) return
      if (!useOasisStore.getState()._worldReady) {
        useOasisVR.setState({ message: 'Wait for the world to finish loading, then try again.' })
        return
      }
      if (['placement', 'paint'].includes(useInputManager.getState().inputState)) {
        useOasisVR.setState({ message: 'Finish or cancel placement or painting before entering VR.' })
        return
      }
      let session: XRSession | null = null
      try {
        if (!hosted) vrLogStart()
        tracing = true; r.exitReason = ''; r.endMessage = ''
        r.scale = vrFramebufferScale(getGraphicsPrefs())
        vrLog('enter-button', { worldId: currentWorldId(), ...vrPageContext(getCanvas().frameloop), scale: r.scale })
        const context = gl.getContext()
        try {
          const debug = context.getExtension('WEBGL_debug_renderer_info')
          vrLog('context', { contextLost: context.isContextLost(),
            renderer: debug ? String(context.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : 'unavailable' })
        } catch { vrLog('context-details-unavailable') }
        useOasisVR.setState({ message: hosted ? 'Starting VR. Check the headset for any prompt.' :
          'Connecting to the headset. This Link setup has taken about 35 seconds. Please wait for it to finish connecting.' })
        vrLog('request-session-begin')
        vrLogFlush()
        session = await navigator.xr.requestSession('immersive-vr', { requiredFeatures: ['local-floor'] })
        vrLog('request-session-resolved', { visibility: session.visibilityState })
        if (disposed) { await session.end(); return }
        activeSession = session
        session.addEventListener('visibilitychange', () => {
          if (disposed || session !== activeSession) return
          vrLog('session-visibility', { visibility: session?.visibilityState || 'ended' })
          if (r.input.setVisibility(session?.visibilityState || 'hidden')) {
            if (session?.visibilityState !== 'visible') { keepVoice('xr-focus-lost'); stopVrGunFire(r.controllers) }
            else r.lastDraw = -1
            draw()
          }
        })
        session.addEventListener('inputsourceschange', event => {
          if (disposed || session !== activeSession) return
          vrLog('input-sources-change', { added: Array.from(event.added).map(source => source.handedness),
            removed: Array.from(event.removed).map(source => source.handedness) })
          r.input.reset('input-sources-change')
          if (Array.from(event.removed).some(source => source.handedness === 'left')) keepVoice('input-source-removed')
        })
        gl.xr.setReferenceSpaceType('local-floor')
        gl.xr.enabled = true
        gl.xr.setFramebufferScaleFactor(r.scale)
        gl.xr.setFoveation(1)
        vrLog('renderer-set-session-begin', { frameloop: getCanvas().frameloop })
        vrLogFlush()
        // Three awaits this native GPU/context migration before it creates the XR layer. Log that boundary
        // separately: even Blank Slate hung on the first attempt, so shader count alone cannot explain it.
        const compatible = context.makeXRCompatible
        let wrapped: typeof compatible | null = null
        try {
          if (compatible) {
            wrapped = function () {
              vrLog('make-xr-compatible-begin'); vrLogFlush()
              return compatible.call(context).then(() => { vrLog('make-xr-compatible-resolved'); vrLogFlush() }, error => {
                vrLog('make-xr-compatible-error', { message: String(error).slice(0, 300) }); vrLogFlush()
                throw error
              })
            }
            try { context.makeXRCompatible = wrapped } catch { wrapped = null }
          }
          const baseLayer = /Windows/i.test(navigator.userAgent)
          vrLogNow('layer-compatibility', { baseLayer, scope: 'Windows desktop', reason: 'native XR frames absent with projection layer' })
          await withVrBaseLayer(session, baseLayer, () => gl.xr.setSession(session))
          const reference = gl.xr.getReferenceSpace()
          reference?.addEventListener('reset', () => {
            if (disposed || session !== activeSession) return
            r.input.reset('reference-space-reset')
            keepVoice('reference-space-reset')
            r.lastDraw = -1
            vrLogNow('reference-space-reset', { x: r.head.x, y: r.head.y, z: r.head.z })
          })
        } finally {
          if (wrapped && context.makeXRCompatible === wrapped) context.makeXRCompatible = compatible
        }
        vrLog('renderer-set-session-resolved', { frameloop: getCanvas().frameloop, presenting: gl.xr.isPresenting,
          layer: gl.xr.getBaseLayer()?.constructor.name, enabledFeatures: session.enabledFeatures })
        vrLogFlush()
        const listener = camera.children.find(c => c.type === 'AudioListener') as THREE.AudioListener | undefined
        if (listener?.context.state === 'suspended') void listener.context.resume().catch(() => {})
      } catch (error) {
        vrLog('entry-error', { name: error instanceof Error ? error.name : 'Error', message: error instanceof Error ? error.message : String(error).slice(0, 300) }); r.exitReason = 'entry-error'
        if (!hosted) vrLogEnd('entry-error')
        if (session) { try { await session.end() } catch { /* already ended */ } }
        activeSession = null
        tracing = false
        window.clearInterval(frameTimer); hooks.unwrap()
        if (!disposed) useOasisVR.setState({ message: vrFailureMessage(error, false, { hosted }) })
      }
    }
    gl.xr.addEventListener('sessionstart', onStart)
    gl.xr.addEventListener('sessionend', onEnd)
    r.controllers.forEach((controller, i) => { controller.add(r.rays[i]); r.rig.add(controller) })
    scene.add(r.rig, r.panel)
    let checkingSupport = false
    const check = async () => {
      if (disposed || activeSession || checkingSupport) return
      checkingSupport = true
      useOasisVR.setState({ checking: true, message: 'Checking for a VR headset…' })
      const result = await checkVRSupport({
        secure: window.isSecureContext, xr: navigator.xr, userAgent: navigator.userAgent,
        mobile: isProbablyMobileDevice(), hosted,
      })
      checkingSupport = false
      if (!disposed) useOasisVR.setState({ ...result, checking: false })
    }
    useOasisVR.setState({ enter, check })
    void check()
    const unregisterPortalTravel = registerVrPortalTravel({
      readPose: readPortalPose,
      go: (id, resolveArrival) => { void goWorld(id, resolveArrival) },
    })
    return () => {
      unregisterPortalTravel()
      stopUpdateWatch()
      stopWorldWatch()
      if (agentsRedraw) clearTimeout(agentsRedraw)
      disposed = true
      r.exitReason = 'component-cleanup'
      if (activeSession) void activeSession.end().catch(() => {})
      onEnd()
      watching = false
      if (scene.onBeforeRender === before) scene.onBeforeRender = renderBefore
      if (scene.onAfterRender === after) scene.onAfterRender = renderAfter
      controllerCleanups.forEach(off => off())
      gl.xr.removeEventListener('sessionstart', onStart); gl.xr.removeEventListener('sessionend', onEnd)
      scene.remove(r.rig, r.panel)
      useOasisVR.setState({ enter: null, check: null, available: false })
      actions.current = null
    }
  }, [gl, camera, scene, runtime, headPose, publishTrackedPose, hosted, getCanvas])

  // Earliest callback: distinguishes no XR driver, tracking loss, a later callback failure and a stalled render.
  useFrame(state => {
    if (!gl.xr.isPresenting || hosted) return
    runtime.timing.begin(performance.now())
    try { runtime.gpuTimer?.begin() } catch { runtime.gpuTimer = null }
    vrLogOnce('first-xr-callback', { frameloop: state.frameloop, presenting: true, priority: state.internal.priority })
    if (++runtime.entryFrames <= 5) vrLogNow(`XR frame ${runtime.entryFrames}`, { ...vrPageContext(state.frameloop), priority: state.internal.priority })
    vrLogFrame()
  }, -1000)

  // Before the ordinary scene callbacks; desktop camera writers yield while gl.xr.isPresenting.
  useFrame((state, delta, frame) => {
    if (!gl.xr.isPresenting) return
    const r = runtime
    const referenceSpace = gl.xr.getReferenceSpace()
    // Lost tracking can leave the XR camera's last matrix in place, including across sessions.
    const tracked = Boolean(referenceSpace && frame?.getViewerPose(referenceSpace))
    if (r.input.setTracked(tracked)) {
      if (!tracked) actions.current?.keepVoice('tracking-lost')
      actions.current?.draw()
    }
    if (!tracked) return
    vrLogOnce('first-tracked-frame')
    vrLogOnce('head-pose-begin')
    headPose()
    vrLogOnce('head-pose-end', { x: r.head.x, y: r.head.y, z: r.head.z })
    const yaw = Math.atan2(-r.forward.x, -r.forward.z)
    r.pointed = null
    if (r.panel.visible) {
      r.panel.getWorldDirection(r.panelNormal)
      if (!vrPanelCanInteract(r.panelOffset.copy(r.head).sub(r.panel.position).dot(r.panelNormal))) {
        r.panel.visible = false
        ++r.surfaceEpoch
        vrLog('panel-hidden-near-head', { ...r.input.snapshot() })
      }
    }
    let menuHover: PanelButtonId | null = null
    let railHover: VrRailId | null = null
    for (const [controllerIndex, controller] of r.controllers.entries()) {
      const previousSource = controller.userData.xrInput as XRInputSource | undefined
      const source = vrCurrentSource(previousSource, controller.userData.xrHand, controllerIndex, gl.xr.getSession()?.inputSources ?? [])
      if (source !== previousSource) {
        if (previousSource?.handedness === 'left') actions.current?.keepVoice('controller-source-changed')
        controller.userData.xrInput = source
        if (source) controller.userData.xrHand = source.handedness
        r.input.sourceChanged(source?.handedness || controller.userData.xrHand || 'none')
        vrLog('controller-rebound', { hand: source?.handedness || controller.userData.xrHand || 'none', connected: Boolean(source) })
      }
      r.rays[controllerIndex].visible = Boolean(source && r.input.canInteract)
      if (source?.handedness === 'left' && (!r.panel.visible || r.surface !== 'menu')) {
        r.rays[controllerIndex].scale.z = 8; r.rays[controllerIndex].material.color.set('#c4b5fd')
      }
      if (!source?.gamepad) continue
      const rising = r.input.buttons(source.handedness, source.gamepad.buttons)
      if (!r.input.canInteract) continue
      const [x, y] = vrStick(source.gamepad.axes)
      if (source.handedness === 'right') {
        if (r.rig.rotation.order !== 'YXZ') r.rig.rotation.order = 'YXZ'
        const stickScrolls = vrStickScrollsPanel(r.panel.visible, y)
        const look = r.input.lookStep(x, y, delta, stickScrolls)
        if (look.yaw) {
          // Turn around the head, not the centre of the user's real room.
          r.origin.copy(r.head).sub(r.rig.position).applyAxisAngle(UP, look.yaw)
          r.rig.position.copy(r.head).sub(r.origin)
          r.rig.rotation.y += look.yaw
          headPose()
          if (r.input.turnMode === 'snap') vrLog('snap-turn', { radians: look.yaw })
        }
        if (Math.abs(look.pitch - r.rig.rotation.x) > 1e-5) {
          const pitchDelta = look.pitch - r.rig.rotation.x
          LOOK_RIGHT.set(1, 0, 0).applyQuaternion(r.rig.quaternion)
          r.origin.copy(r.head).sub(r.rig.position).applyAxisAngle(LOOK_RIGHT, pitchDelta)
          r.rig.position.copy(r.head).sub(r.origin)
          r.rig.rotation.x = look.pitch
          headPose()
        }
        if (stickScrolls && state.clock.elapsedTime - r.lastScroll > 0.18) {
          r.lastScroll = state.clock.elapsedTime
          if (r.panel.visible && r.surface === 'menu' && r.railPage === 'spells') actions.current?.scrollSpells(y < 0 ? -1 : 1)
          else {
            r.scroll = Math.max(0, r.scroll + (y < 0 ? 3 : -3))
            actions.current?.draw()
          }
        }
        controller.getWorldPosition(r.origin); controller.getWorldQuaternion(r.quat)
        r.direction.set(0, 0, -1).applyQuaternion(r.quat)
        r.raycaster.set(r.origin, r.direction)
        let nearest = 12
        for (const [id, anchor] of Object.entries(getVillageAnchors())) {
          const live = getVillageStation(id)?.anchor || anchor
          r.sphere.center.set(live[0], live[1] + 1.2, live[2])
          if (r.raycaster.ray.intersectSphere(r.sphere, r.hit)) {
            const distance = r.origin.distanceTo(r.hit)
            if (distance < nearest) { nearest = distance; r.pointed = id }
          }
        }
        const ray = r.rays[r.controllers.indexOf(controller)]
        ray.scale.z = nearest
        ray.material.color.set(r.pointed ? '#fcd34d' : '#67e8f9')
      } else if (source.handedness === 'left' && r.input.canWalk) {
        const running = r.input.runStep(rising.includes(3), x !== 0 || y !== 0)
        const speed = running ? playerSprintSpeed() : VR_WALK_SPEED
        const [dx, dz] = vrWalkStep(x, y, yaw, delta, speed)
        const solids = playerSolids()
        if (!Number.isFinite(r.feetY)) r.feetY = groundAt(r.head.x, r.head.z)
        const step = vrStepAgainstSolids(solids, r.head.x, r.head.z, r.head.x + dx, r.head.z + dz, r.feetY)
        // Place the head before the rig moves. A held pitch mixes x into the headset height, so the gap has to be read while the head and the rig still match.
        const nextFeet = vrFeetOnSpot(solids, step.sweepY, step.x, step.z, groundAt(step.x, step.z))
        const landedY = placeHeadAt(nextFeet)
        r.feetY = nextFeet
        r.rig.position.x += step.x - r.head.x
        r.rig.position.z += step.z - r.head.z
        r.rig.position.y = landedY
        headPose()
      }
      if (r.panel.visible && r.surface === 'menu') {
        const hit = actions.current?.panelHit(controller)
        const button = hit?.button
        if (button && (source.handedness === 'right' || (!menuHover && !railHover))) {
          menuHover = button.id || null; railHover = button.railId || null
        }
        const ray = r.rays[controllerIndex]
        ray.scale.z = hit?.distance ?? 12
        ray.material.color.set(button ? '#fcd34d' : source.handedness === 'left' ? '#c4b5fd' : '#67e8f9')
      }
      if (vrMenuShortcut(source, rising)) actions.current?.toggleMenu()
      for (const index of rising.filter(index => index === 4 || index === 5)) {
        if (source.handedness === 'left' && index === 4) actions.current?.next()
        else if (source.handedness === 'right' && index === 5) {
          actions.current?.back()
        } else if (source.handedness === 'right' && index === 4) vrVoicePanelPressA(useOasisStore.getState().agentEngine.focusedAgentId)
      }
    }
    if (r.surface === 'menu' && (menuHover !== r.hover || railHover !== r.railHover)) {
      r.hover = menuHover; r.railHover = railHover; actions.current?.draw()
    }
    if (r.lastDraw === -1) { actions.current?.reopen(); r.lastDraw = state.clock.elapsedTime }
    else if (r.panel.visible && r.surface === 'agent' && state.clock.elapsedTime - r.lastDraw > 0.25) { actions.current?.draw(); r.lastDraw = state.clock.elapsedTime }
    headPose()
    // The frame-rate line: one second's average, only while under 60 (vr-perf.ts). Redrawn only when its text changes.
    r.meter.frame(delta)
    const fpsLine = r.meter.line()
    if ((fpsLine ?? '') !== r.fpsText) {
      r.fpsText = fpsLine ?? ''
      if (fpsLine) {
        const ctx = r.fpsCanvas.getContext('2d')
        if (ctx) {
          ctx.clearRect(0, 0, r.fpsCanvas.width, r.fpsCanvas.height)
          ctx.fillStyle = 'rgba(2, 6, 23, 0.78)'; ctx.fillRect(0, 0, r.fpsCanvas.width, r.fpsCanvas.height)
          ctx.fillStyle = '#fcd34d'; ctx.font = 'bold 44px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
          ctx.fillText(fpsLine, r.fpsCanvas.width / 2, r.fpsCanvas.height / 2)
          r.fpsTexture.needsUpdate = true
        }
      }
      r.fpsPlate.visible = Boolean(fpsLine)
    }
    // Village bodies further than VR_BODY_DRAW_M from the head are not drawn (found every 2 s, checked 5 times a second).
    const t = state.clock.elapsedTime
    if (t - r.bodiesScannedAt > 2) {
      r.bodiesScannedAt = t
      const found: THREE.Object3D[] = []
      scene.traverse(object => { if (object.userData.oasisVillageBody) found.push(object) })
      for (const body of r.bodies) if (!found.includes(body)) body.visible = true
      r.bodies = found
    }
    if (t - r.bodiesCheckedAt > 0.2) {
      r.bodiesCheckedAt = t
      for (const body of r.bodies) {
        body.getWorldPosition(r.bodyPosition)
        body.visible = vrBodyDrawn(r.head.x, r.head.z, r.bodyPosition.x, r.bodyPosition.z)
      }
    }
    publishTrackedPose()
    r.snapshotCamera.position.copy(r.head); r.snapshotCamera.quaternion.copy(r.headQuaternion)
    setCameraSnapshot(r.snapshotCamera)
    vrLogOnce('vr-callback-end')
  }, -0.5)

  useEffect(() => () => {
    runtime.panel.geometry.dispose(); runtime.panel.material.dispose(); runtime.texture.dispose()
    runtime.rail.geometry.dispose(); runtime.rail.material.dispose(); runtime.railTexture.dispose()
    runtime.fpsPlate.geometry.dispose(); runtime.fpsPlate.material.dispose(); runtime.fpsTexture.dispose()
    runtime.rays.forEach((ray, i) => { runtime.controllers[i].remove(ray); ray.geometry.dispose(); ray.material.dispose() })
  }, [runtime])
  return <VRVoicePanel />
}
