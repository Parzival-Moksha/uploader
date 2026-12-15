'use client'
// ░▒▓ FLOATING MEDIA BUTTONS IN VR — -5s, Play / Pause, +15s right above the nearest loudspeaker, object with an MP3,
// or video (Anorak for the owner, 14 Dec). Point a controller ray at one and pull the trigger. A press does what the
// desktop keys do (E back 5 s, F play / pause, G forward 15 s): it sends VIDEO_BUTTON_EVENT, which BrowserWindowFocus
// applies. The choice of object and the pose are lib/vr/vr-media-controls.ts; the trigger reaches the buttons through
// lib/vr/vr-world-buttons.ts, which OasisVR asks before any world action (teleport, cast, gun, agent pick).
// Mounted by Scene beside OasisVR, only while VR is on.

import { Text } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { mediaSpotsNow, videoPlayState } from '@/lib/media-spots-now'
import { useOasisStore } from '@/store/oasisStore'
import { VIDEO_BUTTON_EVENT, type PlayState, type Vec3, type VideoKeyAction } from '@/lib/video-keys'
import { createMediaTargetBinding, mediaBox, mediaWorldNow, pressMediaButton, vrMediaButtonsPose, vrMediaTarget, vrMediaWords, type Box } from '@/lib/vr/vr-media-controls'
import { registerVrWorldButton, vrWorldButtonUnder } from '@/lib/vr/vr-world-buttons'

const FONT = '/fonts/inter-latin-700.woff'
const CREAM = '#f5e6c8'
const BRASS = '#c9a463'
const FACE = '#10262a'
/** Arm's-length sizes, in metres. */
const BUTTON_H = 0.2
const SIDE_W = 0.34
const PLAY_W = 0.46
const GAP = 0.06
/** How often the object, its bounds and its play state are read again. */
const TICK_S = 0.25

const box3 = new THREE.Box3()
const head = new THREE.Vector3()

function findObject(scene: THREE.Object3D, id: string): THREE.Object3D | null {
  let found: THREE.Object3D | null = null
  scene.traverse(o => { if (!found && o.userData?.oasisObjectId === id) found = o })
  return found
}

type MediaBinding = ReturnType<typeof createMediaTargetBinding>

/** The media in this world at the moment a press runs (not the last 250 ms read). */
function liveMedia() {
  const world = mediaWorldNow(useOasisStore.getState())
  return { liveIds: world ? mediaSpotsNow().map(spot => spot.id) : [], world }
}

function sendMediaPress(id: string, action: VideoKeyAction) {
  window.dispatchEvent(new CustomEvent(VIDEO_BUTTON_EVENT, { detail: { id, action } }))
}

function MediaButton({ action, x, width, word, hot, binding }: {
  action: VideoKeyAction
  x: number
  width: number
  word: string
  hot: boolean
  binding: MediaBinding
}) {
  const hit = useRef<THREE.Mesh>(null)
  useEffect(() => {
    const object = hit.current
    if (!object) return
    return registerVrWorldButton({
      key: `vr-media:${action}`,
      object,
      // A press is bound to the target it went down on: let go after the buttons moved to another object, or away
      // and back, and it is cancelled (lib/vr/vr-world-buttons.ts).
      bound: binding.token,
      // Still there, in the world it was chosen in (deleted or left between two target reads: dropped, still consumed).
      action: () => { pressMediaButton(binding, action, liveMedia, sendMediaPress) },
    })
  }, [action, binding])
  return (
    <group position={[x, 0, 0]} scale={hot ? 1.08 : 1}>
      {/* the brass rim */}
      <mesh position={[0, 0, -0.012]}>
        <boxGeometry args={[width + 0.03, BUTTON_H + 0.03, 0.02]} />
        <meshStandardMaterial color={BRASS} metalness={0.55} roughness={0.35} />
      </mesh>
      <mesh ref={hit}>
        <boxGeometry args={[width, BUTTON_H, 0.03]} />
        <meshStandardMaterial color={FACE} emissive={BRASS} emissiveIntensity={hot ? 0.6 : 0.12} />
      </mesh>
      <Text font={FONT} position={[0, 0, 0.017]} fontSize={BUTTON_H * 0.46} letterSpacing={0.03} color={CREAM} anchorX="center" anchorY="middle">
        {word}
      </Text>
    </group>
  )
}

export function VRMediaControls() {
  const { gl, camera, scene } = useThree()
  const group = useRef<THREE.Group>(null)
  const [binding] = useState(createMediaTargetBinding)
  const objectRef = useRef<THREE.Object3D | null>(null)
  const clock = useRef(TICK_S)
  const [target, setTarget] = useState<string | null>(null)
  const [state, setState] = useState<PlayState | undefined>(undefined)
  const [hot, setHot] = useState<string | null>(null)

  useFrame((_, delta) => {
    const g = group.current
    if (!g) return
    if (!gl.xr.isPresenting) {
      if (g.visible) g.visible = false
      if (binding.set(null)) setTarget(null)
      return
    }
    // Which button a controller points at, every frame, so the light follows the ray.
    let under: string | null = null
    if (g.visible) {
      for (const index of [0, 1]) {
        const button = vrWorldButtonUnder(gl.xr.getController(index))
        if (button?.key.startsWith('vr-media:')) { under = button.key; break }
      }
    }
    if (under !== hot) setHot(under)

    clock.current += delta
    if (clock.current < TICK_S) return
    clock.current = 0
    camera.getWorldPosition(head)
    const at: Vec3 = [head.x, head.y, head.z]
    // A world still arriving has no media yet: its outgoing rows are never bound to it.
    const world = mediaWorldNow(useOasisStore.getState())
    const spots = world ? mediaSpotsNow() : []
    const chosen = vrMediaTarget(spots, at)
    const spot = chosen ? spots.find(s => s.id === chosen.id) : undefined
    if (!chosen || !spot || !world) {
      g.visible = false
      objectRef.current = null
      if (binding.set(null)) setTarget(null)
      return
    }
    const changed = binding.set(chosen.id, world)
    if (changed || !objectRef.current?.parent) objectRef.current = findObject(scene, chosen.id)
    if (changed) setTarget(chosen.id)
    let bounds: Box | null = null
    const object = objectRef.current
    if (object) {
      box3.setFromObject(object)
      if (!box3.isEmpty()) bounds = { min: [box3.min.x, box3.min.y, box3.min.z], max: [box3.max.x, box3.max.y, box3.max.z] }
    }
    const pose = vrMediaButtonsPose(mediaBox(bounds, spot), at)
    g.position.set(pose.position[0], pose.position[1], pose.position[2])
    g.rotation.set(0, pose.yaw, 0)
    g.scale.setScalar(pose.grow)
    g.visible = true
    const playing = videoPlayState(chosen.id)
    if (playing !== state) setState(playing)
  })

  const words = vrMediaWords(state)
  const side = PLAY_W / 2 + GAP + SIDE_W / 2
  return (
    <group ref={group} visible={false} userData={{ noPlacementSurface: true, vrMediaControls: target }}>
      <MediaButton action="back" x={-side} width={SIDE_W} word={words.back} hot={hot === 'vr-media:back'} binding={binding} />
      <MediaButton action="toggle" x={0} width={PLAY_W} word={words.play} hot={hot === 'vr-media:toggle'} binding={binding} />
      <MediaButton action="forward" x={side} width={SIDE_W} word={words.forward} hot={hot === 'vr-media:forward'} binding={binding} />
    </group>
  )
}
