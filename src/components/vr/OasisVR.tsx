'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { advance, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { useOasisStore } from '@/store/oasisStore'
import { useInputManager } from '@/lib/input-manager'
import { getPlayerAvatarPose, requestPlayerAvatarTeleport, setPlayerAvatarPose, type PlayerAvatarPose } from '@/lib/player-avatar-runtime'
import { sampleTerrainHeightAt } from '@/lib/forge/terrain-brush'
import { setCameraSnapshot } from '@/lib/camera-bridge'
import { useOasisVR, checkVRSupport, vrBrowserCanUseHeadset, vrFailureMessage } from '@/lib/vr-state'
import { isProbablyMobileDevice } from '@/lib/mobile-controls'
import { vrSnapTurn, vrStick, vrTeleportAllowed, vrTextLines, vrWalkStep } from '@/lib/vr-controls'
import { getVillageAnchors, getVillageStation, leaveVillageFocus } from '../village/village-actions'
import { selectNextAgentForN } from '@/store/slices/agentEngineSlice'
import { startRecording, stopRecording, voiceMessageList } from '../village/VoiceMessage'
import { openMicrophone } from '@/lib/voice/mic-device'
import { createVrGpuTimer, vrFramebufferScale, VrFrameMeter, VrFrameTiming, vrBodyDrawn } from '@/lib/vr-perf'
import { getGraphicsPrefs, setGraphicsPref } from '@/lib/graphics-prefs'
import { useSavedGraphicsPrefs } from '@/lib/use-graphics-prefs'
import { useIsHostedOasis } from '@/lib/oasis-mode-client'
import { vrLog, vrLogEnd, vrLogFlush, vrLogFrame, vrLogNow, vrLogOnce, vrLogStart } from '@/lib/vr-log'
import { getAwayState } from '@/lib/away-mode'
import { installVrFrameBridge } from '@/lib/vr-frame-bridge'
import { withVrBaseLayer } from '@/lib/vr-base-layer'
import { VrInputSession, vrCurrentSource, vrPanelCanInteract } from '@/lib/vr-input-session'
import { vrVoiceBlockMessage } from '@/lib/vr-voice'

const WIDTH = 1536
const HEIGHT = 1024
const UP = new THREE.Vector3(0, 1, 0)
const groundAt = (x: number, z: number) => sampleTerrainHeightAt(useOasisStore.getState().terrainHeights, x, z)
const currentWorldId = () => {
  const { viewingWorldId, activeWorldId } = useOasisStore.getState()
  return viewingWorldId || activeWorldId
}
type PanelButton = { x: number; y: number; w: number; h: number; action: () => void }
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
      <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="float-right -mr-1 -mt-1 rounded px-2 py-1 text-xs text-slate-300 hover:bg-white/10">✕</button>
      {vr.available && (
        <>
          <button type="button" disabled={busy || vr.checking || !vr.enter} className="rounded-lg bg-cyan-300 px-4 py-2 font-bold text-slate-950 disabled:opacity-40"
            onClick={() => {
              if (!vr.enter) return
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
      rig, panel, canvas, texture, controllers, rays,
      exitReason: '', endMessage: '', entryFrames: 0,
      input: new VrInputSession(vrLog), scale: 0.8,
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
      recordingStartedAt: 0, recordingOrigin: 'grip' as 'grip' | 'panel', voicePending: false, voiceToken: 0,
      scroll: 0,
      lastDraw: 0, lastScroll: 0, shownAgent: '',
      notice: '',
    }
  }, [gl])
  const actions = useRef<{ draw: () => void; openPanel: () => void; next: () => void; voice: (start: boolean) => void; keepVoice: (reason: string) => void } | null>(null)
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
    const { head, forward } = runtime
    if (runtime.worldId !== currentWorldId()) return
    runtime.lastPose = {
      position: [head.x, groundAt(head.x, head.z), head.z],
      yaw: Math.atan2(forward.x, forward.z),
      forward: [forward.x, 0, forward.z],
    }
    setPlayerAvatarPose(runtime.lastPose)
  }, [runtime])

  useEffect(() => {
    const r = runtime
    let disposed = false
    let activeSession: XRSession | null = null
    let tracing = false
    let frameTimer = 0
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
      window.clearInterval(frameTimer)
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
          head: [r.head.x, r.head.y, r.head.z],
          controllers: Array.from(activeSession?.inputSources ?? []).map(source => ({ hand: source.handedness,
            axes: source.gamepad ? Array.from(source.gamepad.axes) : [],
            pressed: source.gamepad ? source.gamepad.buttons.map(button => button.pressed) : [],
            connected: source.gamepad?.connected ?? false, profiles: source.profiles })) })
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
    const openPanel = () => {
      headPose()
      r.panel.position.copy(r.head).addScaledVector(r.forward, 2.2)
      r.panel.lookAt(r.head)
      r.panel.visible = true
      draw()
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
        const blocked = vrVoiceBlockMessage(voiceMessageList(), id)
        if (blocked) { vrLog('voice-blocked', { agentId: id, origin, reason: blocked }); openPanel(); return }
        r.recording = id
        r.recordingOrigin = origin; r.voicePending = true
        const token = ++r.voiceToken
        const started = startRecording(id)
        r.recordingStartedAt = voiceMessageList().find(v => v.agentId === id)?.startedAt ?? 0
        vrLog('voice-start', { agentId: id, origin, startedAt: r.recordingStartedAt, visibility: r.input.visibility })
        void started.then(() => {
          if (token !== r.voiceToken || r.recording !== id) return
          r.voicePending = false
          if (!voiceMessageList().some(v => v.agentId === id && v.startedAt === r.recordingStartedAt && v.phase === 'recording')) {
            r.recording = null
            r.notice = 'Microphone unavailable. Exit VR and use Check mic before re-entering.'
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
          const ours = voiceMessageList().find(v => v.agentId === r.recording && v.startedAt === r.recordingStartedAt && v.phase === 'recording')
          vrLog('voice-release', { agentId: r.recording, origin, startedAt: r.recordingStartedAt, send: Boolean(ours), visibility: r.input.visibility })
          if (ours) stopRecording(ours.agentId)
          r.recording = null; ++r.voiceToken
        }
      }
      draw()
    }
    const keepVoice = (reason: string) => {
      if (!r.recording) return
      const ours = voiceMessageList().find(v => v.agentId === r.recording && v.startedAt === r.recordingStartedAt && v.phase === 'recording')
      vrLog('voice-keep', { reason, agentId: r.recording, startedAt: r.recordingStartedAt, origin: r.recordingOrigin, matched: Boolean(ours) })
      r.recording = null; r.voicePending = false; ++r.voiceToken
      if (ours) stopRecording(ours.agentId, { keep: true })
    }
    const draw = () => {
      const ctx = r.canvas.getContext('2d')
      if (!ctx) return
      const engine = useOasisStore.getState().agentEngine
      const clips = voiceMessageList()
      if (r.recording && !r.voicePending && !clips.some(v => v.agentId === r.recording && v.startedAt === r.recordingStartedAt && v.phase === 'recording')) {
        vrLog('voice-ended-outside-grip', { agentId: r.recording, startedAt: r.recordingStartedAt })
        r.recording = null; ++r.voiceToken
      }
      const id = selected()
      const agent = !hosted && id ? engine.agents[id] : null
      if ((id || '') !== r.shownAgent) { r.scroll = 0; r.shownAgent = id || '' }
      ctx.fillStyle = '#0c1628'; ctx.fillRect(0, 0, WIDTH, HEIGHT)
      ctx.strokeStyle = '#67e8f9'; ctx.lineWidth = 5; ctx.strokeRect(4, 4, WIDTH - 8, HEIGHT - 8)
      ctx.font = 'bold 46px sans-serif'; ctx.fillStyle = '#a5f3fc'
      ctx.fillText((agent?.name || 'Oasis · VR').slice(0, 45), 42, 65)
      ctx.font = '24px sans-serif'; ctx.fillStyle = r.recording ? '#fda4af' : '#a5b4cc'
      const recording = clips.find(v => v.agentId === id)
      const blockedVoice = hosted ? '' : vrVoiceBlockMessage(clips, id, r.recording ? { agentId: r.recording, startedAt: r.recordingStartedAt } : undefined)
      const status = r.recording ? (r.voicePending ? 'Waiting for the microphone. Release grip to stop waiting.' :
        `RECORDING · ${r.recordingOrigin === 'grip' ? 'release left grip' : 'press Send'} to send · B stops and keeps`) : blockedVoice || r.notice ||
        (hosted ? 'Explore this world in VR. Agent voice is available in your local Oasis.' :
        `${engine.connection.status === 'open' ? 'Agents connected' : 'Agent engine: ' + engine.connection.status} · ${recording?.phase || agent?.status || 'point at an agent and press right trigger'}`)
      vrTextLines(status, 100).slice(0, 2).forEach((line, i) => ctx.fillText(line, 42, 110 + i * 27))
      const text = hosted ?
        'Left stick: walk. Walking: off in this panel stops stick movement. Left trigger: point down at ground and teleport.\nRight stick left / right: snap turn.\nRight grip or Y: open / hide this panel.\nRight trigger: press a panel button.\n\nChoose Exit VR to return to the browser.\nUploads and other browser panels are available there.\n\nVoice conversations with local agents require your local Oasis.' : agent ? agent.log.filter(e => e.type === 'text' || e.type === 'user').slice(-24)
        .map(e => e.type === 'text' ? `${agent.name}: ${e.text}` : e.type === 'user' ? `You: ${e.text}` : '').join('\n\n')
        + (agent.live?.text ? `\n\n${agent.name}: ${agent.live.text}` : '') :
        'Welcome to the same Oasis world in VR.\n\nLeft stick: walk. Walking: off in this panel stops stick movement. Left trigger: point down at ground and teleport.\nRight stick left / right: snap turn.\nRight trigger: select a pointed agent or panel button.\nLeft grip: hold to record; release to send to selected agent.\nRight grip or Y: open / hide this panel.\nX: next agent. A: reopen this panel. B: stop and keep voice / close.\nRight stick up / down: scroll this transcript.\n\nFull browser windows, building, world portals and permission\ndialogs are on the desktop: Exit VR to use them.'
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
      const button = (label: string, index: number, action: () => void, y = 855, w = 280, h = 94) => {
        const x = 35 + index * 300
        ctx.fillStyle = '#183b52'; ctx.fillRect(x, y, w, h)
        ctx.strokeStyle = '#508fa3'; ctx.lineWidth = 2; ctx.strokeRect(x, y, w, h)
        ctx.fillStyle = '#fff'; ctx.font = 'bold 27px sans-serif'; ctx.fillText(label, x + 16, y + h / 2 + 10)
        r.buttons.push({ x, y, w, h, action: () => { vrLog('panel-button', { label, ...r.input.snapshot() }); action() } })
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
      button('Close panel', 3, () => { r.panel.visible = false })
      button('Exit VR', 4, () => { r.exitReason = 'panel-exit'; void activeSession?.end() })
      ctx.fillStyle = '#94a3b8'; ctx.font = '25px sans-serif'
      ctx.fillText(r.input.statusLine, 42, 993)
      r.texture.needsUpdate = true
    }
    actions.current = { draw, openPanel, next, voice, keepVoice }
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
    const select = (controller: THREE.Group) => {
      if (!r.input.canInteract) { vrLog('select-ignored', r.input.snapshot()); return }
      setRay(controller)
      if (r.panel.visible) {
        r.panel.getWorldDirection(r.panelNormal)
        if (!vrPanelCanInteract(r.panelOffset.copy(r.head).sub(r.panel.position).dot(r.panelNormal))) return
        const hit = r.raycaster.intersectObject(r.panel)[0]
        if (hit?.uv) {
          const x = hit.uv.x * WIDTH, y = (1 - hit.uv.y) * HEIGHT
          r.buttons.find(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)?.action()
          return
        }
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
        if (hit.object === r.panel || !hit.face || !(hit.object as THREE.Mesh).isMesh) return false
        for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) if (!o.visible || o === r.rig) return false
        return true
      })
      if (!hit?.face) return
      const terrainY = groundAt(hit.point.x, hit.point.z)
      r.normal.copy(hit.face.normal).applyMatrix3(r.normalMatrix.getNormalMatrix(hit.object.matrixWorld)).normalize()
      headPose()
      if (!vrTeleportAllowed(r.head.distanceTo(hit.point), r.normal.y, hit.point.y, terrainY)) return
      // Put the head above the destination even if the user is standing away from the tracking origin.
      r.rig.position.x += hit.point.x - r.head.x
      r.rig.position.z += hit.point.z - r.head.z
      r.rig.position.y = terrainY
      headPose()
      publishTrackedPose()
      vrLog('teleport', { x: r.head.x, y: r.head.y, z: r.head.z })
    }
    const controllerCleanups = r.controllers.map(controller => {
      const connected = (event: { data: XRInputSource }) => {
        controller.userData.xrInput = event.data
        controller.userData.xrHand = event.data.handedness
        r.input.sourceChanged(event.data.handedness)
        vrLog('controller-connected', { hand: event.data.handedness, profiles: event.data.profiles, gamepad: Boolean(event.data.gamepad) })
      }
      const disconnected = () => {
        const hand = (controller.userData.xrInput as XRInputSource | undefined)?.handedness || controller.userData.xrHand || 'none'
        vrLog('controller-disconnected', { hand })
        if (hand === 'left') keepVoice('controller-disconnected')
        delete controller.userData.xrInput
        r.input.sourceChanged(hand)
      }
      const onSelect = () => {
        const source = controller.userData.xrInput as XRInputSource | undefined
        if (!source || !r.input.selectAllowed(source.handedness)) {
          vrLog('select-without-current-press', { hand: source?.handedness || 'none', ...r.input.snapshot() }); return
        }
        if (source?.handedness === 'left') teleport(controller)
        else if (source?.handedness === 'right') select(controller)
      }
      const squeezeStart = () => {
        if (!r.input.canInteract) { vrLog('squeeze-ignored', r.input.snapshot()); return }
        const hand = (controller.userData.xrInput as XRInputSource | undefined)?.handedness
        if (hand === 'left') voice(true, 'grip')
        else if (hand === 'right') { if (r.panel.visible) r.panel.visible = false; else openPanel() }
      }
      const squeezeEnd = () => { if ((controller.userData.xrInput as XRInputSource | undefined)?.handedness === 'left') voice(false, 'grip') }
      const logged = (['selectstart', 'selectend', 'select', 'squeezestart', 'squeezeend', 'squeeze'] as const).map(type => {
        const handler = () => {
          const hand = controller.userData.xrHand || 'none'
          if (type === 'selectstart') r.input.armSelect(hand)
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
      startFrameWatch()
      const pose = getPlayerAvatarPose()
      r.worldId = currentWorldId()
      r.lastPose = null
      saved = { parent: camera.parent, position: camera.position.clone(), quaternion: camera.quaternion.clone(), near: camera.near,
        far: camera.far, fov: camera.fov, zoom: camera.zoom, aspect: camera.aspect }
      leaveVillageFocus()
      const store = useOasisStore.getState()
      if (store.focusedAgentWindowId) store.focusAgentWindow(null)
      if (store.focusedImageId) store.focusImage(null)
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      useInputManager.getState().releasePointerLock()
      vrLog('start-focus-released')
      r.rig.position.set(pose?.position[0] ?? camera.position.x, 0, pose?.position[2] ?? camera.position.z)
      r.rig.position.y = groundAt(r.rig.position.x, r.rig.position.z)
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(saved.quaternion)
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
      const rates = activeSession as (XRSession & { frameRate?: number; supportedFrameRates?: ArrayLike<number> }) | null
      vrLogNow('session-frame-rate', { frameRate: rates?.frameRate ?? null,
        supportedFrameRates: rates?.supportedFrameRates ? Array.from(rates.supportedFrameRates) : null, scale: r.scale })
      useOasisVR.setState({ active: true, message: 'VR is running. Right grip opens the VR panel.' })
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
      if (nativeProbe !== null && activeSession) activeSession.cancelAnimationFrame(nativeProbe)
      nativeProbe = null
      if (tracing) vrLog('sessionend', { reason: r.exitReason || 'runtime-or-user-end', frameloop: getCanvas().frameloop })
      tracing = false
      window.clearInterval(frameTimer)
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
            if (session?.visibilityState !== 'visible') keepVoice('xr-focus-lost')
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
        window.clearInterval(frameTimer)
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
    return () => {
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
        vrLog('panel-hidden-near-head', { ...r.input.snapshot() })
      }
    }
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
      if (!source?.gamepad) continue
      const rising = r.input.buttons(source.handedness, source.gamepad.buttons)
      if (!r.input.canInteract) continue
      const [x, y] = vrStick(source.gamepad.axes)
      if (source.handedness === 'right') {
        const turn = vrSnapTurn(x, r.input.snapLatched); r.input.snapLatched = turn.latched
        if (turn.radians) {
          // Turn around the head, not the centre of the user's real room.
          r.origin.copy(r.head).sub(r.rig.position).applyAxisAngle(UP, turn.radians)
          r.rig.position.copy(r.head).sub(r.origin)
          r.rig.rotation.y += turn.radians
          headPose()
          vrLog('snap-turn', { radians: turn.radians })
        }
        if (Math.abs(y) > 0.5 && state.clock.elapsedTime - r.lastScroll > 0.18) {
          r.scroll = Math.max(0, r.scroll + (y < 0 ? 3 : -3)); r.lastScroll = state.clock.elapsedTime
          actions.current?.draw()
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
        const [dx, dz] = vrWalkStep(x, y, yaw, delta)
        r.rig.position.x += dx; r.rig.position.z += dz
        r.rig.position.y = groundAt(r.head.x + dx, r.head.z + dz)
        headPose()
      }
      for (const index of rising.filter(index => index === 4 || index === 5)) {
        if (source.handedness === 'left' && index === 4) actions.current?.next()
        else if (source.handedness === 'right' && index === 5) {
          if (r.recording) { actions.current?.keepVoice('B'); actions.current?.draw() }
          else { r.panel.visible = false; useOasisStore.getState().agentEngineDispatch({ type: 'focus', agentId: null }) }
        } else if (source.handedness === 'right' && index === 4) actions.current?.openPanel()
        else if (source.handedness === 'left' && index === 5) {
          if (r.panel.visible) r.panel.visible = false; else actions.current?.openPanel()
        }
      }
    }
    if (r.lastDraw === -1) { actions.current?.openPanel(); r.lastDraw = state.clock.elapsedTime }
    else if (r.panel.visible && state.clock.elapsedTime - r.lastDraw > 0.25) { actions.current?.draw(); r.lastDraw = state.clock.elapsedTime }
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
    runtime.fpsPlate.geometry.dispose(); runtime.fpsPlate.material.dispose(); runtime.fpsTexture.dispose()
    runtime.rays.forEach((ray, i) => { runtime.controllers[i].remove(ray); ray.geometry.dispose(); ray.material.dispose() })
  }, [runtime])
  return null
}
