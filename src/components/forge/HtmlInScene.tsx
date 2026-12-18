'use client'
// ░▒▓ AN HTML PANEL INSIDE THE 3D SCENE (Anorak 6 Dec, after Debugger's spike; the owner 14:27: the Studio's HTML panels
// 'burn through the rest of the scene ... graphically doomed') ▓▒░
// Chrome 157+ (his Chrome and Brave are 158) lays out HTML inside a <canvas content="drawable"> and uploads its pixels into
// a WebGL texture (HTML-in-canvas: texElementSubImage2D, the canvas's 'paint' event, updateElementGeometry for clicks).
// The panel stays the same React and CSS as before, but it is drawn on a plane in the scene: whatever stands in front
// hides it, it is depth-tested like any mesh, and the browser still routes the mouse and the keyboard to the real
// elements (we tell it where the panel's corners are on the screen each frame). Where the browser does not have it
// (Safari, Firefox, the Quest's own browser) the same children go into drei's Html overlay, exactly as before.
// One more rule of ours: the browser's hit test knows nothing of depth, so while the mouse is over the panel but
// something nearer is in the way, the panel's place is withdrawn and the click goes to the scene.

import { Html } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { Component, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { SettingsContext } from '../scene-lib/contexts'
import * as THREE from 'three'

/** CSS pixels a metre, as drei's Html transform at distanceFactor 1 (400 / distanceFactor). */
export const HTML_IN_SCENE_PX_PER_M = 400

type DrawableCanvas = HTMLCanvasElement & {
  updateElementGeometry?: (el: Element, options: { canvasTransform: DOMMatrix }) => void
  clearElementGeometry?: (el: Element) => void
  getElementImageDefaultSize?: (el: Element) => { width: number; height: number }
}
type DrawableGl = WebGL2RenderingContext & { texElementSubImage2D?: (target: number, level: number, x: number, y: number, el: Element) => void }

let supported: boolean | null = null
/** The browser draws HTML into a WebGL canvas (Chrome 157+). Not in a server render. */
export function htmlInCanvasSupported(): boolean {
  if (supported !== null) return supported
  if (typeof document === 'undefined') return false
  try {
    const probe = document.createElement('canvas') as HTMLCanvasElement & { content?: string }
    probe.setAttribute('content', 'drawable')
    supported = probe.content === 'drawable' && typeof WebGL2RenderingContext !== 'undefined' && 'texElementSubImage2D' in WebGL2RenderingContext.prototype
  } catch { supported = false }
  return supported
}

/** Solve the projective map taking the element's box corners to four screen points (8 unknowns). */
export function homography(src: ReadonlyArray<readonly [number, number]>, dst: ReadonlyArray<readonly [number, number]>): number[] | null {
  const A: number[][] = [], b: number[] = []
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i]
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u)
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v)
  }
  for (let c = 0; c < 8; c++) {
    let p = c
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r
    if (Math.abs(A[p][c]) < 1e-12) return null
    ;[A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]]
    for (let r = 0; r < 8; r++) {
      if (r === c) continue
      const f = A[r][c] / A[c][c]
      for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k]
      b[r] -= f * b[c]
    }
  }
  return [...b.map((v, i) => v / A[i][i]), 1]
}

/** The 3x3 projective map as the CSS 4x4 matrix (column-major) the browser's hit test takes. */
export function homographyMatrix(h: readonly number[]): number[] {
  const [a, b, c, d, e, f, g, hh, i] = h
  return [a, d, 0, g, b, e, 0, hh, 0, 0, 1, 0, c, f, 0, i]
}

// One drawable mark on the scene canvas for every panel that uses it.
const users = new WeakMap<HTMLCanvasElement, number>()
function markDrawable(canvas: HTMLCanvasElement): () => void {
  users.set(canvas, (users.get(canvas) || 0) + 1)
  canvas.setAttribute('content', 'drawable')
  return () => {
    const n = (users.get(canvas) || 1) - 1
    users.set(canvas, n)
    if (n <= 0) canvas.removeAttribute('content')
  }
}

export interface HtmlInSceneProps {
  children: ReactNode
  /** On the wrapper element (drei Html's style prop, for the fallback too). */
  style?: CSSProperties
  /** Draw it in the scene where the browser can (default true); false keeps drei's overlay (one station at a time). */
  inScene?: boolean
  /** drei Html's zIndexRange, for the fallback. */
  zIndexRange?: [number, number]
  /** drei Html's distanceFactor: the element is 400 / distanceFactor CSS px a metre, drawn or not (default 1). */
  distanceFactor?: number
  /**
   * How many screen CSS px one of its CSS px covers where it is seen (the F view knows this from its layout).
   * The content is laid out at that zoom without changing its size in the view. A drawn panel also snaps to the
   * render-pixel grid, so its texture lands on the canvas one texel to one render pixel, at whatever
   * resolution the renderer runs (FlopSaver's resolution steps lower it below the page's own DPR). Without it a
   * 1140 px screen stretched over 1400 px of screen was resampled 1.23x, and hinted glyph stems came out unevenly thick and thin (the owner, 12 Dec). Only for a panel that faces the camera square on.
   */
  screenScale?: number
  /**
   * Drawn in the scene only: this panel is what the person is looking AT (the village's F screen with its thread and text box),
   * not something standing in the world, so nothing in the world may hide any part of it. Drawn after the scene without the
   * depth test, and never withdrawn for something nearer. Without it, floor, a walkway or furniture between the camera and the
   * panel hid its lower part: in a square window the F camera is 3.3 m up looking down at it, and the text box went 'below the
   * surface' (the owner, 16 Dec, filming in the Observatory). Panels in the world (desk screens, stations) keep the depth rule.
   */
  onTop?: boolean
}

/** How the drawn panel meets the depth buffer: in the world (tested, written), or on top of it (neither, after everything). */
export function panelDepthRule(onTop: boolean | undefined): { depthTest: boolean; depthWrite: boolean; renderOrder: number } {
  return onTop ? { depthTest: false, depthWrite: false, renderOrder: 1000 } : { depthTest: true, depthWrite: true, renderOrder: 0 }
}

export function HtmlInScene({ children, style, inScene = true, zIndexRange, distanceFactor = 1, screenScale, onTop }: HtmlInSceneProps) {
  // Settings > Graphics > 'Panels inside the 3D world' (on unless turned off): off, every panel floats on top as before.
  const allowed = useContext(SettingsContext).settings.panelsInScene !== false
  const can = inScene && allowed && htmlInCanvasSupported()
  const zoom = screenScale && Number.isFinite(screenScale) && screenScale > 0 ? screenScale : 1
  const content = zoom === 1 ? children : <div style={{ zoom }}>{children}</div>
  const overlay = <Html transform distanceFactor={distanceFactor / zoom} zIndexRange={zIndexRange} style={style}>{content}</Html>
  if (!can) return overlay
  // Anything thrown while drawing it in the scene: the overlay instead, never a broken scene.
  // The panel's own markup renders in a root of its own (createRoot below), out of this boundary's reach: a boundary in
  // that root reports to this one (Merge Goat on 9542be8b).
  return <InSceneOrOverlay overlay={overlay} render={fail => <DrawnHtml style={style} onFail={fail} pxPerM={HTML_IN_SCENE_PX_PER_M * zoom / distanceFactor} snap={screenScale !== undefined} onTop={onTop}>{content}</DrawnHtml>} />
}

class InSceneOrOverlay extends Component<{ overlay: ReactNode; render: (fail: (error: unknown) => void) => ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: unknown) { this.fail(error) }
  fail = (error: unknown) => {
    console.warn('[html-in-scene] drawing in the scene failed, the overlay instead', error)
    this.setState({ failed: true })
  }
  render() { return this.state.failed ? this.props.overlay : this.props.render(this.fail) }
}

/** Inside the drawn root: a throw from the panel's markup sends the whole panel back to the overlay. */
class DrawnRootBoundary extends Component<{ onFail: (error: unknown) => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: unknown) { this.props.onFail(error) }
  render() { return this.state.failed ? null : this.props.children }
}

function DrawnHtml({ children, style, onFail, pxPerM, snap, onTop }: { children: ReactNode; style?: CSSProperties; onFail: (error: unknown) => void; pxPerM: number; snap: boolean; onTop?: boolean }) {
  const { gl, camera, scene, size } = useThree()
  const canvas = gl.domElement as DrawableCanvas
  const el = useMemo(() => {
    const div = document.createElement('div')
    div.setAttribute('drawable', '')
    // Laid out by the browser inside the canvas at its own size; never shown on the page itself.
    div.style.position = 'absolute'; div.style.left = '0'; div.style.top = '0'; div.style.width = 'max-content'
    return div
  }, [])
  const root = useRef<Root | null>(null)
  const mesh = useRef<THREE.Mesh>(null)
  const [box, setBox] = useState<{ w: number; h: number } | null>(null)
  const state = useRef({ tex: null as THREE.DataTexture | null, painted: false, hidden: false, pointer: null as THREE.Vector2 | null, moved: false })
  // alphaTest: a panel faded out (opacity 0) writes no depth, so it hides nothing behind it (the far plate there).
  const material = useMemo(() => new THREE.MeshBasicMaterial({ transparent: true, alphaTest: 0.02, toneMapped: false, side: THREE.FrontSide, visible: false }), [])

  useLayoutEffect(() => {
    const unmark = markDrawable(canvas)
    canvas.appendChild(el)
    const r = root.current = createRoot(el)
    return () => {
      canvas.clearElementGeometry?.(el)
      // The root unmounts after this render pass (React warns on a synchronous unmount inside one).
      setTimeout(() => r.unmount())
      el.remove()
      unmark()
    }
  }, [canvas, el])
  useLayoutEffect(() => {
    Object.assign(el.style, style || {})
    el.style.position = 'absolute'; el.style.left = '0'; el.style.top = '0'
    root.current?.render(<DrawnRootBoundary onFail={onFail}>{children}</DrawnRootBoundary>)
  })

  // Its size in the scene follows its laid-out size (400 CSS px a metre, as the overlay was).
  useEffect(() => {
    const measure = () => {
      const w = el.offsetWidth, h = el.offsetHeight
      setBox(prev => (w > 0 && h > 0 && (!prev || prev.w !== w || prev.h !== h) ? { w, h } : prev))
    }
    measure()
    const watch = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    watch?.observe(el)
    return () => watch?.disconnect()
  }, [el])

  // Its pixels: on each paint of the element, into its texture (sized to the element's image, device pixels).
  useEffect(() => {
    const ctx = gl.getContext() as DrawableGl
    const s = state.current
    const upload = () => {
      if (!s.painted || !ctx.texElementSubImage2D || !canvas.getElementImageDefaultSize) return
      const image = canvas.getElementImageDefaultSize(el)
      const w = Math.ceil(image.width), h = Math.ceil(image.height)
      if (!(w > 0 && h > 0)) return
      if (!s.tex || s.tex.image.width !== w || s.tex.image.height !== h) {
        const old = s.tex
        const tex = new THREE.DataTexture(new Uint8Array(w * h * 4), w, h)
        tex.colorSpace = THREE.SRGBColorSpace; tex.flipY = false; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false
        tex.needsUpdate = true
        s.tex = tex; material.map = tex; material.visible = true; material.needsUpdate = true
        old?.dispose()
      }
      try {
        gl.initTexture(s.tex)
        const handle = (gl.properties.get(s.tex) as { __webglTexture?: WebGLTexture }).__webglTexture
        if (!handle) return
        gl.state.bindTexture(ctx.TEXTURE_2D, handle)
        ctx.pixelStorei(ctx.UNPACK_FLIP_Y_WEBGL, true)
        ctx.texElementSubImage2D(ctx.TEXTURE_2D, 0, 0, 0, el)
        ctx.pixelStorei(ctx.UNPACK_FLIP_Y_WEBGL, false)
      } catch { /* not painted yet this frame: the next paint brings it */ }
    }
    const onPaint = (event: Event) => {
      const changed = (event as Event & { changedElements?: Element[] }).changedElements
      if (changed && !changed.includes(el)) return
      s.painted = true
      upload()
    }
    canvas.addEventListener('paint', onPaint)
    return () => {
      canvas.removeEventListener('paint', onPaint)
      s.tex?.dispose(); s.tex = null
    }
  }, [gl, canvas, el, material])
  useEffect(() => () => material.dispose(), [material])
  const depth = panelDepthRule(onTop)
  useEffect(() => {
    material.depthTest = depth.depthTest
    material.depthWrite = depth.depthWrite
    material.needsUpdate = true
  }, [material, depth.depthTest, depth.depthWrite])

  // Where the mouse is (for the depth rule below).
  useEffect(() => {
    const s = state.current
    const onMove = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect()
      s.pointer = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
      s.moved = true
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    return () => window.removeEventListener('pointermove', onMove)
  }, [canvas])

  // Each frame: tell the browser where the panel's corners are on the screen, so clicks and the keyboard reach it; and
  // withdraw it while the mouse is over it with something nearer in the way.
  const corner = useMemo(() => new THREE.Vector3(), [])
  const raycaster = useMemo(() => new THREE.Raycaster(), [])
  const occluded = useRef(false)
  useFrame(() => {
    const m = mesh.current, s = state.current
    if (!m || !box || !canvas.updateElementGeometry) return
    if (s.moved && s.pointer) {
      s.moved = false
      raycaster.setFromCamera(s.pointer, camera)
      const mine = raycaster.intersectObject(m, false)[0]
      if (!mine || onTop) occluded.current = false
      else {
        const nearer = raycaster.intersectObjects(scene.children, true).find(hit => hit.distance < mine.distance - 0.01 && hit.object !== m && hitIsDrawn(hit))
        occluded.current = Boolean(nearer)
      }
    }
    const visible = shownInScene(m) && material.visible
    if (!visible || occluded.current) {
      if (!s.hidden) { canvas.clearElementGeometry?.(el); s.hidden = true }
      return
    }
    const hw = box.w / pxPerM / 2, hh = box.h / pxPerM / 2
    if (snap) snapToPixels(m, hw, hh)
    const dst: Array<[number, number]> = []
    for (const [x, y] of [[-hw, hh], [hw, hh], [hw, -hh], [-hw, -hh]] as const) {
      corner.set(x, y, 0); m.localToWorld(corner)
      corner.project(camera)
      if (corner.z > 1 || corner.z < -1) { if (!s.hidden) { canvas.clearElementGeometry?.(el); s.hidden = true } return }
      dst.push([((corner.x + 1) / 2) * size.width, ((1 - corner.y) / 2) * size.height])
    }
    const h = homography([[0, 0], [box.w, 0], [box.w, box.h], [0, box.h]], dst)
    if (!h) return
    try { canvas.updateElementGeometry(el, { canvasTransform: new DOMMatrix(homographyMatrix(h)) }); s.hidden = false } catch { /* not laid out yet */ }
  })

  // Its top-left corner onto a whole device pixel, so each texel sits on one pixel (a half-pixel offset blurs every
  // stroke by a pixel). Moves only the mesh inside its group: a fraction of a millimetre, never felt.
  const tl = useMemo(() => new THREE.Vector3(), [])
  const tr = useMemo(() => new THREE.Vector3(), [])
  const bl = useMemo(() => new THREE.Vector3(), [])
  function snapToPixels(m: THREE.Mesh, hw: number, hh: number) {
    m.position.set(0, 0, 0); m.updateMatrixWorld()
    const dpr = gl.getPixelRatio()
    const toDevice = (v: THREE.Vector3, x: number, y: number) => {
      v.set(x, y, 0); m.localToWorld(v); v.project(camera)
      v.set(((v.x + 1) / 2) * size.width * dpr, ((1 - v.y) / 2) * size.height * dpr, v.z)
    }
    toDevice(tl, -hw, hh); toDevice(tr, hw, hh); toDevice(bl, -hw, -hh)
    const sx = (tr.x - tl.x) / (2 * hw), sy = (bl.y - tl.y) / (2 * hh)
    if (!(Math.abs(sx) > 1e-6 && Math.abs(sy) > 1e-6) || tl.z > 1 || tl.z < -1) return
    m.position.set((Math.round(tl.x) - tl.x) / sx, -(Math.round(tl.y) - tl.y) / sy, 0)
    m.updateMatrixWorld()
  }

  if (!box) return null
  return (
    <mesh ref={mesh} material={material} name="html-in-scene" renderOrder={depth.renderOrder}>
      <planeGeometry args={[box.w / pxPerM, box.h / pxPerM]} />
    </mesh>
  )
}

/** A ray hit on something actually drawn: the object and every parent visible, and the material of the face it met
 *  visible and not fully transparent (asset hit boxes are meshes with material.visible = false; Merge Kid, 12 Dec). */
export function hitIsDrawn(hit: THREE.Intersection): boolean {
  if (!shownInScene(hit.object)) return false
  const m = (hit.object as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined
  const mat = Array.isArray(m) ? m[hit.face?.materialIndex ?? 0] : m
  if (!mat) return true
  return mat.visible !== false && !(mat.transparent && mat.opacity <= 0.001)
}

/** Drawn now: it and every parent visible (a raycast also meets hidden objects). */
export function shownInScene(object: THREE.Object3D): boolean {
  for (let o: THREE.Object3D | null = object; o; o = o.parent) if (!o.visible) return false
  return true
}
