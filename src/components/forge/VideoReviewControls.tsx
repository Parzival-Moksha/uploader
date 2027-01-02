'use client'
// ░▒▓ A REVIEW VIDEO'S TITLE AND BUTTONS — the owner, 1 Dec (Anorak 15:13): "they should be framed, and they should come
// with buttons to pause it and forward it and rewind it, and they should come out paused... the title above them as 3D
// text." Drawn by VideoPlaneRenderer for a video an agent placed (placement.reviewControls): its name above the frame,
// three small buttons under it, E back 5 s, F play / pause, G forward 15 s, each naming its key (lib/video-keys.ts). A
// click does what the key does (VIDEO_BUTTON_EVENT, BrowserWindowFocus applyVideoKey). Sizes follow the video's height.

import { Text } from '@react-three/drei'
import type { ThreeEvent } from '@react-three/fiber'
import { useState } from 'react'
import * as THREE from 'three'
import { useControlCodes } from '@/lib/controls/use-keybindings'
import { VIDEO_BUTTON_EVENT, videoButtonWords, type PlayState, type VideoKeyAction } from '@/lib/video-keys'

const FONT = '/fonts/inter-latin-700.woff'
const ONE_SIDED = { side: THREE.FrontSide } as unknown as Record<string, never>
const CREAM = '#f5e6c8'
const BRASS = '#c9a463'
const FACE = '#10262a'

function ReviewButton({ x, y, width, height, word, onPress }: { x: number; y: number; width: number; height: number; word: string; onPress: () => void }) {
  const [hot, setHot] = useState(false)
  const press = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation()
    onPress()
  }
  return (
    // On the group, not on the face: the word lies in front of the face, and a click on it went past the button to the video and picked it.
    <group
      position={[x, y, 0]}
      onClick={press}
      onPointerOver={event => { event.stopPropagation(); setHot(true) }}
      onPointerOut={() => setHot(false)}
    >
      {/* the brass rim */}
      <mesh position={[0, 0, -0.004]}>
        <boxGeometry args={[width + height * 0.12, height * 1.12, height * 0.12]} />
        <meshStandardMaterial color={BRASS} metalness={0.55} roughness={0.35} />
      </mesh>
      <mesh>
        <boxGeometry args={[width, height, height * 0.16]} />
        <meshStandardMaterial color={FACE} emissive={BRASS} emissiveIntensity={hot ? 0.35 : 0.08} />
      </mesh>
      <Text font={FONT} {...ONE_SIDED} position={[0, 0, height * 0.09]} fontSize={height * 0.46} letterSpacing={0.04} color={CREAM} anchorX="center" anchorY="middle">
        {word}
      </Text>
    </group>
  )
}

export function VideoReviewControls({ objectId, title, width, height, state }: {
  objectId: string
  title: string
  /** The video's own width and height (the frame sits round them). */
  width: number
  height: number
  state: PlayState | undefined
}) {
  useControlCodes() // the words follow a rebinding
  const words = videoButtonWords(state)
  const send = (action: VideoKeyAction) => window.dispatchEvent(new CustomEvent(VIDEO_BUTTON_EVENT, { detail: { id: objectId, action } }))
  const buttonH = height * 0.085
  const buttonW = height * 0.26
  const gap = buttonW * 0.14
  // Under the frame and the progress bar; the title above the frame.
  const buttonsY = -height / 2 - height * 0.2
  const titleY = height / 2 + height * 0.17
  return (
    <group position={[0, 0, 0.02]}>
      {title && (
        <Text font={FONT} {...ONE_SIDED} position={[0, titleY, 0]} fontSize={height * 0.075} maxWidth={Math.max(width, height)} textAlign="center" color={CREAM} outlineWidth={height * 0.006} outlineColor="#1a1008" anchorX="center" anchorY="bottom">
          {title}
        </Text>
      )}
      <ReviewButton x={-(buttonW + gap)} y={buttonsY} width={buttonW} height={buttonH} word={words.back} onPress={() => send('back')} />
      <ReviewButton x={0} y={buttonsY} width={buttonW} height={buttonH} word={words.play} onPress={() => send('toggle')} />
      <ReviewButton x={buttonW + gap} y={buttonsY} width={buttonW} height={buttonH} word={words.forward} onPress={() => send('forward')} />
    </group>
  )
}
