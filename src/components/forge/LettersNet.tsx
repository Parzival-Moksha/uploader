'use client'
// 3D letters whose font does not arrive cost those letters, never the page (28 Dec: one missing font file, over a bad
// line or a 404, took the whole Oasis down to "Application error"). Around every <Text3D>: while its font is missing the
// same words stand there in the page's plain font, and the font is asked for again after 2, 5 and 15 s and when the line
// comes back (body-retry.ts). A gate, a sign, a button keeps standing and working meanwhile.

import { Component, Suspense, useEffect, useMemo, type ReactNode } from 'react'
import { useFont } from '@react-three/drei'
import * as THREE from 'three'
import { BodyRetries } from '../../lib/village/body-retry'

const drei = new BodyRetries(font => useFont.clear(font))

interface NetProps {
  /** The font file the letters need. */
  font: string
  /** What stands there without it: usually <PlainLetters>. */
  plain?: ReactNode
  /** Who asks again: drei's fonts, or a loader with a cache of its own. */
  retries?: BodyRetries
  children: ReactNode
}

export class LettersNet extends Component<NetProps, { failed: boolean; again: boolean }> {
  state = { failed: false, again: false }
  private waitsFor: { font: string; retries: BodyRetries } | null = null
  private tryAgain = () => this.setState({ failed: false, again: true })

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error) {
    const { font, retries = drei } = this.props
    console.warn(`[letters] ${font} did not load, plain letters for now: ${error.message}`)
    this.leave(font)
    this.waitsFor = { font, retries }
    retries.failed(font, this.tryAgain)
  }

  componentDidUpdate(before: NetProps) {
    if (before.font === this.props.font) return
    this.leave()
    if (this.state.failed || this.state.again) this.setState({ failed: false, again: false })
  }

  componentWillUnmount() {
    this.leave()
  }

  private leave(unless?: string) {
    if (!this.waitsFor || this.waitsFor.font === unless) return
    this.waitsFor.retries.leave(this.waitsFor.font, this.tryAgain)
    this.waitsFor = null
  }

  render() {
    const { plain = null, children } = this.props
    if (this.state.failed) return plain
    // A slow font holds up its letters alone. At a new try the plain letters stay until the real ones are in.
    return <Suspense fallback={this.state.again ? plain : null}>{children}</Suspense>
  }
}

const PX = 96
const FACE = `600 ${PX}px "Segoe UI", system-ui, -apple-system, Roboto, "Oasis Emoji", sans-serif`

/** Words painted by the browser itself, so no file is needed. Centred, seen from both sides, `size` as in <Text3D>. */
export function PlainLetters({ text, size, color, maxWidth, opacity = 1, position }: {
  text: string
  size: number
  color: string
  maxWidth?: number
  opacity?: number
  position?: [number, number, number]
}) {
  const made = useMemo(() => {
    const canvas = document.createElement('canvas')
    const pen = canvas.getContext('2d')
    const lines = text.split('\n').map(line => line.trim()).filter(Boolean)
    if (!pen || !lines.length) return null
    pen.font = FACE
    const line = PX * 1.3
    canvas.width = Math.min(4096, Math.ceil(Math.max(...lines.map(words => pen.measureText(words).width)) + PX * 0.4))
    canvas.height = Math.min(4096, Math.ceil(line * lines.length))
    pen.font = FACE // a new size clears the pen
    pen.textAlign = 'center'
    pen.textBaseline = 'middle'
    pen.fillStyle = '#ffffff'
    lines.forEach((words, i) => pen.fillText(words, canvas.width / 2, line * (i + 0.5), canvas.width))
    const map = new THREE.CanvasTexture(canvas)
    map.colorSpace = THREE.SRGBColorSpace
    map.anisotropy = 4
    return { map, wide: canvas.width / PX, high: canvas.height / PX }
  }, [text])
  useEffect(() => () => made?.map.dispose(), [made])
  if (!made) return null
  // Text3D's size is the height of a capital, about 0.7 of a font's own size.
  const scale = Math.min(size / 0.7, maxWidth ? maxWidth / made.wide : Infinity)
  return (
    <mesh position={position} name="plain-letters">
      <planeGeometry args={[made.wide * scale, made.high * scale]} />
      <meshBasicMaterial map={made.map} color={color} transparent opacity={opacity} alphaTest={0.02} side={THREE.DoubleSide} toneMapped={false} />
    </mesh>
  )
}
