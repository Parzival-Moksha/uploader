// ░▒▓ THE NEW FRAMES — Animator's (the owner, 29 Nov: "make the frames look fucking amazing... alive") ▓▒░
// One component per new frame, all with FrameProps. Each id here also needs its entry in src/lib/frames/frame-registry.ts
// (Wizard's: label, description, alive). PictureFrame (src/components/forge/PictureFrame.tsx) draws a registered id with
// its component from this record, and falls back to the old frame components for ids not here yet.
// Seeded empty by Wizard; Animator owns this folder.

import type { ComponentType } from 'react'

export interface FrameProps {
  /** The picture's width and height in metres (the frame goes around this). */
  w: number
  h: number
  /** The picture's scale (its height in metres for a picture; 1 for an agent window). */
  scale: number
  /** The Joystick's frame-thickness multiplier (1 = as designed). */
  thickness: number
  /** false on a phone or with reduced motion: draw a still of the same look, with no per-frame work (no useFrame). */
  alive: boolean
}

export const FRAME_COMPONENTS: Record<string, ComponentType<FrameProps>> = {}
