'use client'
// ░▒▓ PICTURE FRAME — the one place a frame is chosen and drawn ▓▒░
// Pictures, videos and agent windows all draw their frame here (before 29 Nov each kept its own copy of the switch).
// The id is resolved by the registry (a retired frame maps to its nearest current one, so no placed picture loses its
// frame); a frame from Animator's new set (frames/index.ts) is drawn by its component, alive unless this is a phone or
// the visitor asked for reduced motion; any other registered id by the old components.

import { useEffect, useState } from 'react'
import { resolveFrameId } from '@/lib/frames/frame-registry'
import { isProbablyMobileDevice } from '@/lib/mobile-controls'
import { FRAME_COMPONENTS } from './frames'
import { LegacyPictureFrame, LegacyWindowFrame } from './FrameComponents'

/** Frames move on a desktop; on a phone, or with prefers-reduced-motion, they are drawn still. */
export function framesMayMove(mobile: boolean, reducedMotion: boolean): boolean {
  return !mobile && !reducedMotion
}

let cachedMotion: boolean | null = null

function readMotion(): boolean {
  if (typeof window === 'undefined') return false
  const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  return framesMayMove(isProbablyMobileDevice(), reduced)
}

/** Whether frames may move on this device (read once per page; many frames share it). */
export function useFrameMotion(): boolean {
  const [alive, setAlive] = useState(() => cachedMotion ?? false)
  useEffect(() => {
    if (cachedMotion === null) cachedMotion = readMotion()
    setAlive(cachedMotion)
  }, [])
  return alive
}

export function PictureFrame({
  styleId,
  w,
  h,
  scale,
  thickness = 1,
  surface = 'picture',
}: {
  styleId: string | null | undefined
  w: number
  h: number
  /** The picture's scale; an agent window passes 1. */
  scale: number
  thickness?: number
  /** A picture or video (z offsets relative to its scale), or an agent window (fixed frame sizes). */
  surface?: 'picture' | 'window'
}) {
  const id = resolveFrameId(styleId)
  const alive = useFrameMotion()
  if (!id) return null
  const NewFrame = FRAME_COMPONENTS[id]
  if (NewFrame) {
    return surface === 'window'
      ? <group position={[0, 0, -0.01]}><NewFrame w={w} h={h} scale={1} thickness={thickness} alive={alive} /></group>
      : <NewFrame w={w} h={h} scale={scale} thickness={thickness} alive={alive} />
  }
  return surface === 'window'
    ? <LegacyWindowFrame styleId={id} w={w} h={h} thickness={thickness} />
    : <LegacyPictureFrame styleId={id} w={w} h={h} scale={scale} thickness={thickness} />
}
