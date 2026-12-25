'use client'
// ░▒▓ THE KEYS, FLOATING OVER THE LOUDSPEAKER YOU STAND AT ▓▒░
// The owner, 16 Dec: standing at a placed loudspeaker he could not tell F, E and G played it. While a loudspeaker holds the
// keys (videoForKeys in BrowserWindowFocus: the same answer the keys use, so the words are never a lie), its three keys float
// above it as crisp 3D text: 'E  -5 s    F  pause    G  +15 s'. Videos keep their own screen hint; in VR the floating buttons
// (components/vr/VRMediaControls.tsx) do this. Words and height: lib/video-keys.ts.

import { Billboard, Text } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import { Suspense, useEffect, useState } from 'react'
import { videoForKeys } from './BrowserWindowFocus'
import { useInputManager } from '@/lib/input-manager'
import { mediaSpotsNow, videoPlayState } from '@/lib/media-spots-now'
import { loudspeakerPromptHeight, loudspeakerPromptText, mediaKeysBlockedByFlight, type Vec3 } from '@/lib/video-keys'

const FONT = '/fonts/inter-latin-700.woff'
const CREAM = '#f5e6c8'
const TICK_MS = 250

interface Prompt { id: string; position: Vec3; text: string; height: number }

function promptNow(): Prompt | null {
  const input = useInputManager.getState()
  if (!input.can().enterFocuses || input._uiLayerStack.length > 0) return null
  const holder = videoForKeys()
  if (!holder) return null
  const spot = mediaSpotsNow().find(s => s.id === holder.id)
  if (!spot || spot.kind !== 'music') return null
  // Only the keys the handler lets through: in free flight E is fly-down, not 'back'.
  const text = loudspeakerPromptText(videoPlayState(spot.id), mediaKeysBlockedByFlight(input.inputState))
  return text ? { id: spot.id, position: spot.position, text, height: loudspeakerPromptHeight(spot.scale) } : null
}

export function MediaKeysPrompt() {
  const presenting = useThree(s => s.gl.xr.isPresenting)
  const [prompt, setPrompt] = useState<Prompt | null>(null)
  useEffect(() => {
    if (presenting) { setPrompt(null); return }
    const tick = () => setPrompt(current => {
      const next = promptNow()
      if (!next) return current ? null : current
      return current && current.id === next.id && current.text === next.text && current.height === next.height
        && current.position[0] === next.position[0] && current.position[1] === next.position[1] && current.position[2] === next.position[2] ? current : next
    })
    tick()
    const timer = setInterval(tick, TICK_MS)
    return () => clearInterval(timer)
  }, [presenting])
  if (!prompt) return null
  return (
    <Billboard position={[prompt.position[0], prompt.position[1] + prompt.height, prompt.position[2]]} renderOrder={1000}>
      {/* Its own boundary: while the font loads only these words wait, never the scene. */}
      <Suspense fallback={null}>
        <Text
          font={FONT}
          fontSize={0.17}
          color={CREAM}
          anchorX="center"
          anchorY="middle"
          outlineWidth={0.012}
          outlineColor="#0b1a1c"
          material-depthTest={false}
          material-toneMapped={false}
          renderOrder={1000}
        >
          {prompt.text}
        </Text>
      </Suspense>
    </Billboard>
  )
}
