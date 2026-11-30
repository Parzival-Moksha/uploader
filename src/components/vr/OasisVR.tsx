'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { useOasisStore } from '@/store/oasisStore'
import { useInputManager } from '@/lib/input-manager'
import { getPlayerAvatarPose, requestPlayerAvatarTeleport, setPlayerAvatarPose, type PlayerAvatarPose } from '@/lib/player-avatar-runtime'
import { sampleTerrainHeightAt } from '@/lib/forge/terrain-brush'
import { setCameraSnapshot } from '@/lib/camera-bridge'
import { useOasisVR, vrFailureMessage, vrHeadsetHere, VR_LINK_CHECK } from '@/lib/vr-state'
import { isProbablyMobileDevice } from '@/lib/mobile-controls'
import { vrSnapTurn, vrStick, vrTeleportAllowed, vrTextLines, vrWalkStep } from '@/lib/vr-controls'
import { getVillageAnchors, getVillageStation, leaveVillageFocus } from '../village/village-actions'
import { selectNextAgentForN } from '@/store/slices/agentEngineSlice'
import { startRecording, stopRecording, voiceMessageList } from '../village/VoiceMessage'
import { openMicrophone } from '@/lib/voice/mic-device'
import { VR_FRAMEBUFFER_SCALE, VrFrameMeter, vrBodyDrawn } from '@/lib/vr-perf'

const WIDTH = 1536
const HEIGHT = 1024
const UP = new THREE.Vector3(0, 1, 0)
const groundAt = (x: number, z: number) => sampleTerrainHeightAt(useOasisStore.getState().terrainHeights, x, z)
const currentWorldId = () => {
  const { viewingWorldId, activeWorldId } = useOasisStore.getState()
  return viewingWorldId || activeWorldId
}
type PanelButton = { x: number; y: number; w: number; h: number; action: () => void }

/** Outside Canvas: a user gesture is required to start an immersive session. */
export function VREntryButton() {
  const vr = useOasisVR()
  const [requested, setRequested] = useState(false)
  const [busy, setBusy] = useState(false)
  const [micMessage, setMicMessage] = useState('')
  // On load only a small button (the owner, 28 Nov: no popup); the play-area line and the real start come after it.
  const [open, setOpen] = useState(false)
  useEffect(() => { setRequested(new URLSearchParams(location.search).get('vr') === '1') }, [])
  if (vr.active || (!vr.available && !requested)) return null
  if (!open) {
    return (
      <button type="button" data-oasis-vr-entry onClick={() => setOpen(true)}
        className="fixed right-4 top-16 z-[300] rounded-lg border border-cyan-300/50 bg-slate-950/85 px-3 py-1.5 text-xs font-bold text-cyan-100 shadow">
        {vr.available ? 'Enter VR' : 'VR help'}
      </button>
    )
  }
  return (
    <div data-oasis-vr-entry className="fixed right-4 top-16 z-[300] max-w-xs rounded-xl border border-cyan-300/40 bg-slate-950/95 p-3 text-sm text-white shadow-xl">
      <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="float-right -mr-1 -mt-1 rounded px-2 py-1 text-xs text-slate-300 hover:bg-white/10">✕</button>
      {vr.available && (
        <>
          <button type="button" disabled={busy} className="rounded-lg bg-cyan-300 px-4 py-2 font-bold text-slate-950 disabled:opacity-40"
            onClick={() => {
              if (!vr.enter) return
              setBusy(true)
              void vr.enter().finally(() => setBusy(false))
            }}>{busy ? 'Starting VR…' : 'Enter VR'}</button>
          <button type="button" className="ml-2 rounded-lg border border-slate-500 px-2 py-2 text-xs"
            onClick={() => {
              setMicMessage('Checking microphone…')
              void openMicrophone({ echoCancellation: true, noiseSuppression: true }).then(stream => {
                stream.getTracks().forEach(track => track.stop())
                setMicMessage('Microphone ready. You can enter VR.')
              }).catch(() => setMicMessage('Allow microphone access in the browser, and choose the Quest microphone in Oasis Sound settings.'))
            }}>Check mic</button>
        </>
      )}
      <p className="mt-2 text-xs text-slate-300" role="status">{vr.message}</p>
      {micMessage && <p className="mt-1 text-xs text-slate-300" role="status">{micMessage}</p>}
    </div>
  )
}

/** Same scene and local engine, with an XR rig and WebGL UI. No DOM-overlay dependency. */
export function OasisVR() {
  const { gl, camera: baseCamera, scene } = useThree()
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
    fpsPlate.position.set(0, -0.3, -1)
    fpsPlate.visible = false
    return {
      rig, panel, canvas, texture, controllers, rays,
      fpsCanvas, fpsTexture, fpsPlate, meter: new VrFrameMeter(), fpsText: '' as string,
      bodies: [] as THREE.Object3D[], bodiesScannedAt: -Infinity, bodiesCheckedAt: -Infinity, bodyPosition: new THREE.Vector3(),
      raycaster: new THREE.Raycaster(), origin: new THREE.Vector3(), direction: new THREE.Vector3(),
      head: new THREE.Vector3(), forward: new THREE.Vector3(), quat: new THREE.Quaternion(),
      headQuaternion: new THREE.Quaternion(), snapshotCamera: new THREE.PerspectiveCamera(),
      worldId: null as string | null, lastPose: null as PlayerAvatarPose | null,
      normal: new THREE.Vector3(), normalMatrix: new THREE.Matrix3(),
      sphere: new THREE.Sphere(new THREE.Vector3(), 0.85), hit: new THREE.Vector3(),
      buttons: [] as PanelButton[], pointed: null as string | null, recording: null as string | null,
      smooth: false, scroll: 0, snapLatched: false, previous: new Map<string, boolean>(),
      lastDraw: 0, lastScroll: 0, shownAgent: '',
      notice: '',
    }
  }, [gl])
  const actions = useRef<{ draw: () => void; openPanel: () => void; next: () => void; voice: (start: boolean) => void } | null>(null)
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
    let saved: { parent: THREE.Object3D | null; position: THREE.Vector3; quaternion: THREE.Quaternion; near: number; far: number; fov: number; zoom: number; aspect: number } | null = null
    const selected = () => useOasisStore.getState().agentEngine.focusedAgentId
    const setSelected = (id: string | null) => {
      if (r.recording && r.recording !== id) { stopRecording(r.recording, { keep: true }); r.recording = null }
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
      const engine = useOasisStore.getState().agentEngine
      const here = engine.order.filter(id => getVillageStation(id))
      const attention = selectNextAgentForN({ ...engine, order: here })
      const id = attention || here[(here.indexOf(selected() || '') + 1) % Math.max(1, here.length)]
      if (id) setSelected(id)
      openPanel()
    }
    const voice = (start: boolean) => {
      if (start) {
        const id = selected() || r.pointed || useOasisStore.getState().agentEngine.nearbyAgentId
        if (r.recording) return
        if (!id) { r.notice = 'Select an agent with right trigger before recording.'; openPanel(); return }
        setSelected(id)
        r.notice = ''
        r.recording = id
        void startRecording(id).then(() => {
          if (!voiceMessageList().some(v => v.agentId === id && v.phase === 'recording') && r.recording === id) {
            r.recording = null
            r.notice = 'Microphone unavailable. Exit VR and use Check mic before re-entering.'
          }
          draw()
        })
        openPanel()
      } else if (r.recording) {
        stopRecording(r.recording)
        r.recording = null
      }
      draw()
    }
    const draw = () => {
      const ctx = r.canvas.getContext('2d')
      if (!ctx) return
      const engine = useOasisStore.getState().agentEngine
      const id = selected()
      const agent = id ? engine.agents[id] : null
      if ((id || '') !== r.shownAgent) { r.scroll = 0; r.shownAgent = id || '' }
      ctx.fillStyle = '#0c1628'; ctx.fillRect(0, 0, WIDTH, HEIGHT)
      ctx.strokeStyle = '#67e8f9'; ctx.lineWidth = 5; ctx.strokeRect(4, 4, WIDTH - 8, HEIGHT - 8)
      ctx.font = 'bold 46px sans-serif'; ctx.fillStyle = '#a5f3fc'
      ctx.fillText((agent?.name || 'Oasis · VR').slice(0, 45), 42, 65)
      ctx.font = '28px sans-serif'; ctx.fillStyle = r.recording ? '#fda4af' : '#a5b4cc'
      const recording = voiceMessageList().find(v => v.agentId === id)
      ctx.fillText(r.recording ? 'RECORDING · release left grip to send · B cancels' : r.notice ||
        `${engine.connection.status === 'open' ? 'Agents connected' : 'Agent engine: ' + engine.connection.status} · ${recording?.phase || agent?.status || 'point at an agent and press right trigger'}`, 42, 110)
      const text = agent ? agent.log.filter(e => e.type === 'text' || e.type === 'user').slice(-24)
        .map(e => e.type === 'text' ? `${agent.name}: ${e.text}` : e.type === 'user' ? `You: ${e.text}` : '').join('\n\n')
        + (agent.live?.text ? `\n\n${agent.name}: ${agent.live.text}` : '') :
        'Welcome to the same Oasis world in VR.\n\nLeft trigger: point down at ground and teleport.\nRight stick left / right: snap turn.\nRight trigger: select a pointed agent or panel button.\nLeft grip: hold to record; release to send to selected agent.\nRight grip or Y: open / hide this panel.\nX: next agent. A: reopen this panel. B: cancel / close.\nRight stick up / down: scroll this transcript.\n\nFull browser windows, building, world portals and permission\ndialogs are on the desktop: Exit VR to use them.'
      const lines = vrTextLines(text || 'No messages yet. Hold left grip to talk.', 72)
      const visibleLines = 17
      r.scroll = Math.min(r.scroll, Math.max(0, lines.length - visibleLines))
      const start = Math.max(0, lines.length - visibleLines - r.scroll)
      ctx.font = '30px monospace'; ctx.fillStyle = '#f1f5f9'
      lines.slice(start, start + visibleLines).forEach((line, i) => ctx.fillText(line, 42, 167 + i * 37))
      if (agent?.decisions.length) {
        ctx.fillStyle = '#fcd34d'; ctx.font = 'bold 28px sans-serif'
        ctx.fillText('Decision waiting. Exit VR to review the full request.', 42, 822)
      }
      r.buttons = []
      const button = (label: string, index: number, action: () => void) => {
        const x = 35 + index * 300, y = 855, w = 280, h = 94
        ctx.fillStyle = '#183b52'; ctx.fillRect(x, y, w, h)
        ctx.strokeStyle = '#508fa3'; ctx.lineWidth = 2; ctx.strokeRect(x, y, w, h)
        ctx.fillStyle = '#fff'; ctx.font = 'bold 27px sans-serif'; ctx.fillText(label, x + 16, y + 57)
        r.buttons.push({ x, y, w, h, action })
      }
      button('Next agent', 0, next)
      button(r.recording ? 'Send voice' : 'Record voice', 1, () => voice(!r.recording))
      button(r.smooth ? 'Walking: on' : 'Walking: off', 2, () => { r.smooth = !r.smooth; draw() })
      button('Close panel', 3, () => { r.panel.visible = false })
      button('Exit VR', 4, () => { void activeSession?.end() })
      ctx.fillStyle = '#94a3b8'; ctx.font = '25px sans-serif'
      ctx.fillText('Teleport + snap turn by default · Meta button stays with the headset', 42, 993)
      r.texture.needsUpdate = true
    }
    actions.current = { draw, openPanel, next, voice }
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
      setRay(controller)
      if (r.panel.visible) {
        const hit = r.raycaster.intersectObject(r.panel)[0]
        if (hit?.uv) {
          const x = hit.uv.x * WIDTH, y = (1 - hit.uv.y) * HEIGHT
          r.buttons.find(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)?.action()
          return
        }
      }
      const id = aimedAgent()
      if (id) { setSelected(id); openPanel() }
    }
    const teleport = (controller: THREE.Group) => {
      if (!r.lastPose || r.worldId !== currentWorldId()) return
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
    }
    const controllerCleanups = r.controllers.map(controller => {
      const connected = (event: { data: XRInputSource }) => { controller.userData.xrInput = event.data }
      const disconnected = () => {
        if ((controller.userData.xrInput as XRInputSource | undefined)?.handedness === 'left' && r.recording) {
          stopRecording(r.recording, { keep: true }); r.recording = null
        }
        delete controller.userData.xrInput
        r.snapLatched = false; r.previous.clear()
      }
      const onSelect = () => {
        const source = controller.userData.xrInput as XRInputSource | undefined
        if (source?.handedness === 'left') teleport(controller)
        else if (source?.handedness === 'right') select(controller)
      }
      const squeezeStart = () => {
        const hand = (controller.userData.xrInput as XRInputSource | undefined)?.handedness
        if (hand === 'left') voice(true)
        else if (hand === 'right') { if (r.panel.visible) r.panel.visible = false; else openPanel() }
      }
      const squeezeEnd = () => { if ((controller.userData.xrInput as XRInputSource | undefined)?.handedness === 'left') voice(false) }
      controller.addEventListener('connected', connected)
      controller.addEventListener('disconnected', disconnected)
      controller.addEventListener('select', onSelect)
      controller.addEventListener('squeezestart', squeezeStart)
      controller.addEventListener('squeezeend', squeezeEnd)
      return () => {
        controller.removeEventListener('connected', connected); controller.removeEventListener('disconnected', disconnected)
        controller.removeEventListener('select', onSelect); controller.removeEventListener('squeezestart', squeezeStart)
        controller.removeEventListener('squeezeend', squeezeEnd)
      }
    })
    const onStart = () => {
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
      r.rig.position.set(pose?.position[0] ?? camera.position.x, 0, pose?.position[2] ?? camera.position.z)
      r.rig.position.y = groundAt(r.rig.position.x, r.rig.position.z)
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(saved.quaternion)
      r.rig.rotation.set(0, Math.atan2(-forward.x, -forward.z), 0)
      r.rig.add(camera); camera.position.set(0, 0, 0); camera.quaternion.identity()
      camera.add(r.fpsPlate); r.fpsPlate.visible = false; r.fpsText = ''; r.meter.reset()
      r.bodies = []; r.bodiesScannedAt = -Infinity; r.bodiesCheckedAt = -Infinity
      camera.near = 0.05; camera.updateProjectionMatrix()
      r.rig.updateMatrixWorld(true)
      r.previous.clear(); r.snapLatched = false; r.smooth = false; r.lastScroll = 0; r.notice = ''
      useOasisVR.setState({ active: true, message: 'VR is running. Right grip opens the VR panel.' })
      // The first XR frame supplies the real head pose; then place the panel.
      r.lastDraw = -1
    }
    const onEnd = () => {
      if (r.recording) { stopRecording(r.recording, { keep: true }); r.recording = null }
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
      useOasisVR.setState({ active: false, message: 'VR ended. You can enter again.' })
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
        useOasisVR.setState({ message: 'Starting VR. Check the PC browser and headset for any prompt.' })
        session = await navigator.xr.requestSession('immersive-vr', { requiredFeatures: ['local-floor'] })
        if (disposed) { await session.end(); return }
        activeSession = session
        session.addEventListener('visibilitychange', () => {
          if (session?.visibilityState !== 'visible' && r.recording) {
            stopRecording(r.recording, { keep: true }); r.recording = null
          }
        })
        gl.xr.setReferenceSpaceType('local-floor')
        gl.xr.enabled = true
        gl.xr.setFramebufferScaleFactor(VR_FRAMEBUFFER_SCALE)
        gl.xr.setFoveation(1)
        await gl.xr.setSession(session)
        const listener = camera.children.find(c => c.type === 'AudioListener') as THREE.AudioListener | undefined
        if (listener?.context.state === 'suspended') void listener.context.resume().catch(() => {})
      } catch (error) {
        if (session) { try { await session.end() } catch { /* already ended */ } }
        activeSession = null
        if (!disposed) useOasisVR.setState({ message: vrFailureMessage(error) })
      }
    }
    gl.xr.addEventListener('sessionstart', onStart)
    gl.xr.addEventListener('sessionend', onEnd)
    r.controllers.forEach((controller, i) => { controller.add(r.rays[i]); r.rig.add(controller) })
    scene.add(r.rig, r.panel)
    useOasisVR.setState({ enter, checking: true })
    if (!window.isSecureContext) useOasisVR.setState({ available: false, checking: false, message: 'VR needs HTTPS or localhost. Use PC Link with local Oasis, or a trusted HTTPS address.' })
    else if (!navigator.xr) useOasisVR.setState({ available: false, checking: false, message: 'This browser does not expose WebXR. Use current Chrome or Edge on the PC. ' + VR_LINK_CHECK })
    else void navigator.xr.isSessionSupported('immersive-vr').then(supported => {
      // Only a real headset: a phone answers "supported" for itself (vr-state.ts vrHeadsetHere).
      const available = vrHeadsetHere({ supported, userAgent: navigator.userAgent, mobile: isProbablyMobileDevice() })
      if (!disposed) useOasisVR.setState({
        available,
        checking: false,
        message: available ? 'Clear your play area, then enter VR.' : supported
          ? 'This phone reports VR support for itself. Use Chrome or Edge on the Windows PC with Quest Link running.'
          : 'No immersive headset is available to this browser. ' + VR_LINK_CHECK,
      })
    }).catch(error => { if (!disposed) useOasisVR.setState({ available: false, checking: false, message: vrFailureMessage(error, true) }) })
    return () => {
      disposed = true
      if (activeSession) void activeSession.end().catch(() => {})
      onEnd()
      controllerCleanups.forEach(off => off())
      gl.xr.removeEventListener('sessionstart', onStart); gl.xr.removeEventListener('sessionend', onEnd)
      scene.remove(r.rig, r.panel)
      useOasisVR.setState({ enter: null, available: false })
      actions.current = null
    }
  }, [gl, camera, scene, runtime, headPose, publishTrackedPose])

  // Before the ordinary scene callbacks; desktop camera writers yield while gl.xr.isPresenting.
  useFrame((state, delta, frame) => {
    if (!gl.xr.isPresenting) return
    const referenceSpace = gl.xr.getReferenceSpace()
    // Lost tracking can leave the XR camera's last matrix in place, including across sessions.
    if (!referenceSpace || !frame?.getViewerPose(referenceSpace)) return
    const r = runtime
    headPose()
    const yaw = Math.atan2(-r.forward.x, -r.forward.z)
    r.pointed = null
    for (const controller of r.controllers) {
      const source = controller.userData.xrInput as XRInputSource | undefined
      if (!source?.gamepad) continue
      const [x, y] = vrStick(source.gamepad.axes)
      if (source.handedness === 'right') {
        const turn = vrSnapTurn(x, r.snapLatched); r.snapLatched = turn.latched
        if (turn.radians) {
          // Turn around the head, not the centre of the user's real room.
          r.origin.copy(r.head).sub(r.rig.position).applyAxisAngle(UP, turn.radians)
          r.rig.position.copy(r.head).sub(r.origin)
          r.rig.rotation.y += turn.radians
          headPose()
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
      } else if (source.handedness === 'left' && r.smooth && !r.recording) {
        const [dx, dz] = vrWalkStep(x, y, yaw, delta)
        r.rig.position.x += dx; r.rig.position.z += dz
        r.rig.position.y = groundAt(r.head.x + dx, r.head.z + dz)
        headPose()
      }
      for (const index of [4, 5]) {
        const key = `${source.handedness}:${index}`
        const down = Boolean(source.gamepad.buttons[index]?.pressed)
        const edge = down && !r.previous.get(key)
        r.previous.set(key, down)
        if (!edge) continue
        if (source.handedness === 'left' && index === 4) actions.current?.next()
        else if (source.handedness === 'right' && index === 5) {
          if (r.recording) { stopRecording(r.recording, { cancel: true }); r.recording = null; actions.current?.draw() }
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
  }, -0.5)

  useEffect(() => () => {
    runtime.panel.geometry.dispose(); runtime.panel.material.dispose(); runtime.texture.dispose()
    runtime.fpsPlate.geometry.dispose(); runtime.fpsPlate.material.dispose(); runtime.fpsTexture.dispose()
    runtime.rays.forEach((ray, i) => { runtime.controllers[i].remove(ray); ray.geometry.dispose(); ray.material.dispose() })
  }, [runtime])
  return null
}
