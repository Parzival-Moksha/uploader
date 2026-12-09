'use client'

// The headset voice plate, drawn as a mesh in the scene. Not an HTML overlay, and not the shared agent window.
// Mount this inside the VR canvas. Nothing here edits OasisVR: until that mount exists, the plate is not in the live scene.
// While a voice message records, the seconds keep counting from the take's own clock. Spoken words come from the
// desktop's dictation, the same draft the desk shows.

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { SRGBColorSpace, Vector3, Quaternion, CanvasTexture, LinearFilter, PlaneGeometry, MeshBasicMaterial, DoubleSide, type PerspectiveCamera } from 'three'
import type { ThreeEvent } from '@react-three/fiber'
import { useOasisStore } from '@/store/oasisStore'
import { dictationVersion, dictationView, subscribeDictation } from '@/lib/voice/village-dictation'
import { subscribeVoiceMessages, voiceMessageList, voiceMessagesVersion } from '@/components/village/VoiceMessage'
import { vrRecordingSeconds, vrVoicePanelPosition } from '@/lib/vr/vr-panel-voice'
import { drawVrVoicePanel, vrVoicePanelHitFromUv, VR_VOICE_PANEL_NAME, VR_VOICE_PANEL_SIZE, VR_VOICE_PLATE_HITS, type VrVoicePanelHit } from '@/lib/vr/vr-panel-voice-draw'
import { subscribeVrVoicePanel, vrVoicePanelPress, vrVoicePanelSnapshot, vrVoicePanelVersion, vrVoicePanelWaiting } from './vr-panel-voice-session'

const head = new Vector3()
const quat = new Quaternion()
const forward = new Vector3()

export function VRVoicePanel() {
  const session = useSyncExternalStore(subscribeVrVoicePanel, vrVoicePanelSnapshot, vrVoicePanelSnapshot)
  useSyncExternalStore(subscribeVrVoicePanel, vrVoicePanelVersion, vrVoicePanelVersion)
  useSyncExternalStore(subscribeDictation, dictationVersion, dictationVersion)
  useSyncExternalStore(subscribeVoiceMessages, voiceMessagesVersion, voiceMessagesVersion)
  const agentName = useOasisStore(s => (session.agentId ? s.agentEngine.agents[session.agentId]?.name : null)) || 'Agent'
  const [tick, setTick] = useState(0)
  const hits = useRef<VrVoicePanelHit[]>([])
  const group = useRef<import('three').Group>(null)
  const plateMesh = useRef<import('three').Mesh>(null)
  const gl = useThree(state => state.gl)
  const camera = useThree(state => state.camera)

  const plate = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = VR_VOICE_PANEL_SIZE.width
    canvas.height = VR_VOICE_PANEL_SIZE.height
    const texture = new CanvasTexture(canvas)
    texture.colorSpace = SRGBColorSpace
    texture.minFilter = LinearFilter
    const geometry = new PlaneGeometry(1.6, 0.9)
    const material = new MeshBasicMaterial({ map: texture, side: DoubleSide, toneMapped: false })
    return { canvas, texture, geometry, material }
  }, [])

  useEffect(() => () => {
    plate.texture.dispose()
    plate.geometry.dispose()
    plate.material.dispose()
  }, [plate])

  const live = session.agentId
    ? voiceMessageList().find(row => row.agentId === session.agentId && row.owner !== 'desktop' && row.phase === 'recording') ?? null
    : null
  const spoken = session.agentId ? dictationView(session.agentId) : null
  const waitingMic = vrVoicePanelWaiting() && !live
  const recordingId = live?.id ?? ''

  useEffect(() => {
    if (!recordingId) return
    const timer = window.setInterval(() => setTick(n => n + 1), 250)
    return () => window.clearInterval(timer)
  }, [recordingId])

  useLayoutEffect(() => {
    if (!session.open) return
    const ctx = plate.canvas.getContext('2d')
    if (!ctx || !session.agentId) return
    const seconds = live ? vrRecordingSeconds(live.beforeMs, live.startedAt, Date.now()) : null
    const drawn = drawVrVoicePanel(ctx, {
      agentName,
      recordingSeconds: seconds,
      waitingMic,
      words: spoken?.text ?? '',
      listening: spoken?.listening ?? false,
      settling: spoken?.settling ?? false,
      canSend: (spoken?.text.trim().length ?? 0) > 0,
      notice: spoken?.error || undefined,
    })
    hits.current = drawn.hits
    if (plateMesh.current) plateMesh.current.userData[VR_VOICE_PLATE_HITS] = drawn.hits
    plate.texture.needsUpdate = true
  }, [session.open, session.agentId, agentName, spoken?.text, spoken?.listening, spoken?.settling, spoken?.error, live, waitingMic, tick, plate])

  useFrame(() => {
    const node = group.current
    if (!node) return
    if (!session.open || !gl.xr.isPresenting) {
      node.visible = false
      return
    }
    gl.xr.updateCamera(camera as PerspectiveCamera)
    const matrix = gl.xr.getCamera().matrixWorld
    head.setFromMatrixPosition(matrix)
    quat.setFromRotationMatrix(matrix)
    forward.set(0, 0, -1).applyQuaternion(quat)
    const place = vrVoicePanelPosition(head, forward)
    node.position.set(place.x, place.y, place.z)
    node.lookAt(head)
    node.visible = true
  })

  if (!session.open) return null

  const press = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation()
    const uv = event.uv
    if (!uv) return
    const id = vrVoicePanelHitFromUv(hits.current, uv.x, uv.y)
    if (id) vrVoicePanelPress(id)
  }

  return (
    <group ref={group} name={VR_VOICE_PANEL_NAME}>
      <mesh ref={plateMesh} geometry={plate.geometry} material={plate.material} onClick={press} />
    </group>
  )
}
