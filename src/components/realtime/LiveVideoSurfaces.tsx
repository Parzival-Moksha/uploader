'use client'

// Live video from a realtime call, drawn in the world as a video texture (WebGL, so it sits in the depth
// buffer like any object, unlike the HTML agent windows). It floats above the avatar that speaks for the
// agent and turns to face the camera. Sound does not come from here: the call panel routes the agent's voice
// through a 3D panner at the same avatar and into its lip-sync.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'

import { getLiveObjectTransform } from '@/lib/live-object-transforms'
import { useLiveVideos, type LiveVideoEntry } from '@/lib/realtime/live-video-registry'
import { useOasisStore } from '@/store/oasisStore'

const SURFACE_WIDTH = 1.7
const ABOVE_AVATAR = 2.95

function LiveVideoPlane({ entry }: { entry: LiveVideoEntry }) {
  const groupRef = useRef<THREE.Group>(null)
  const [texture, setTexture] = useState<THREE.VideoTexture | null>(null)
  const [aspect, setAspect] = useState(1)
  const avatar = useOasisStore(state => entry.avatarId ? state.placedAgentAvatars.find(a => a.id === entry.avatarId) || null : null)
  const lookTarget = useMemo(() => new THREE.Vector3(), [])

  // The texture's element carries video only: the voice is played once, by the panel, through the panner.
  const videoTrackKey = entry.stream.getVideoTracks().map(track => track.id).join(',')
  useEffect(() => {
    const videoTracks = entry.stream.getVideoTracks()
    if (!videoTracks.length) return
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.autoplay = true
    video.srcObject = new MediaStream(videoTracks)
    // Minimally on the page: some browsers stop decoding a video element that is fully hidden.
    video.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0.001;pointer-events:none;z-index:-1'
    document.body.appendChild(video)
    const tex = new THREE.VideoTexture(video)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.minFilter = THREE.LinearFilter
    tex.magFilter = THREE.LinearFilter
    tex.generateMipmaps = false
    const onSize = () => {
      if (video.videoWidth && video.videoHeight) setAspect(video.videoWidth / video.videoHeight)
    }
    video.addEventListener('loadedmetadata', onSize)
    video.addEventListener('resize', onSize)
    void video.play().catch(() => {})
    setTexture(tex)
    return () => {
      video.removeEventListener('loadedmetadata', onSize)
      video.removeEventListener('resize', onSize)
      video.pause()
      video.srcObject = null
      video.remove()
      tex.dispose()
      setTexture(null)
    }
  }, [entry.stream, videoTrackKey])

  useFrame(({ camera }) => {
    const group = groupRef.current
    if (!group) return
    const live = entry.avatarId ? getLiveObjectTransform(entry.avatarId) : null
    const base = live?.position || avatar?.position || entry.anchor
    if (!base) {
      group.visible = false
      return
    }
    group.visible = true
    const scale = avatar?.scale && Number.isFinite(avatar.scale) ? avatar.scale : 1
    group.position.set(base[0], base[1] + ABOVE_AVATAR * Math.max(0.6, Math.min(2, scale)), base[2])
    // Face the camera around the vertical axis only, so the picture stays upright.
    lookTarget.set(camera.position.x, group.position.y, camera.position.z)
    group.lookAt(lookTarget)
  })

  if (!texture) return null
  const width = SURFACE_WIDTH
  const height = width / Math.max(0.3, Math.min(3, aspect))
  return (
    <group ref={groupRef}>
      <mesh position={[0, 0, -0.012]}>
        <planeGeometry args={[width + 0.08, height + 0.08]} />
        <meshBasicMaterial color={entry.accent} toneMapped={false} />
      </mesh>
      <mesh>
        <planeGeometry args={[width, height]} />
        <meshBasicMaterial map={texture} toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
    </group>
  )
}

export function LiveVideoSurfaces() {
  const videos = useLiveVideos()
  const shown = videos.filter(entry => entry.inWorld && entry.stream.getVideoTracks().length > 0)
  if (!shown.length) return null
  return (
    <>
      {shown.map(entry => <LiveVideoPlane key={entry.id} entry={entry} />)}
    </>
  )
}

export default LiveVideoSurfaces
