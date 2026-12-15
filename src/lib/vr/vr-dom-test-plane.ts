// The VR side of the live-DOM test (vr-dom-mirror.ts): one plane, placed in the room in front of the head when the test is
// switched on in VR Settings, showing the painted page card with the verdict line under it. World-fixed, so it can be walked
// round and looked at from either side of a head turn. Nothing runs while the test is off.

import * as THREE from 'three'
import { DOM_MIRROR_SIZE, DomMirror, domMirrorStatusLine } from './vr-dom-mirror'
import { FORGED } from '@/lib/ui-kit/forged-canvas'

const STRIP = 110
export const DOM_TEST_PLANE_WORLD = { width: 1.2, height: 1.2 * (DOM_MIRROR_SIZE.height + STRIP) / DOM_MIRROR_SIZE.width } as const
/** Distance in front of the head where the plane appears. */
export const DOM_TEST_PLACE_M = 1.6

export class VrDomTestPlane {
  readonly mesh: THREE.Mesh
  private readonly canvas: HTMLCanvasElement
  private readonly texture: THREE.CanvasTexture
  private mirror: DomMirror | null = null
  private drawnAt = -Infinity
  private enabled = false

  constructor(private readonly doc: Document) {
    this.canvas = doc.createElement('canvas')
    this.canvas.width = DOM_MIRROR_SIZE.width; this.canvas.height = DOM_MIRROR_SIZE.height + STRIP
    this.texture = new THREE.CanvasTexture(this.canvas)
    this.texture.colorSpace = THREE.SRGBColorSpace
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(DOM_TEST_PLANE_WORLD.width, DOM_TEST_PLANE_WORLD.height),
      new THREE.MeshBasicMaterial({ map: this.texture, side: THREE.DoubleSide, toneMapped: false }))
    this.mesh.name = 'Oasis VR live DOM test'
    this.mesh.visible = false
  }

  /** Switched on (the plane may still be hidden while a menu is open: a ray from the menu must not cross it). */
  get on(): boolean { return this.enabled }

  /** Hidden while the menu or an agent panel is open, shown again when it closes. */
  suppress(hidden: boolean): void { this.mesh.visible = this.enabled && !hidden }

  /** Switch on: the plane stands DOM_TEST_PLACE_M ahead of `head` along `forward` (horizontal), turned to face the head. */
  show(head: THREE.Vector3, forward: THREE.Vector3): void {
    this.mirror ??= new DomMirror(this.doc)
    this.mirror.start()
    this.mesh.position.set(head.x + forward.x * DOM_TEST_PLACE_M, head.y - 0.05, head.z + forward.z * DOM_TEST_PLACE_M)
    this.mesh.lookAt(head.x, head.y - 0.05, head.z)
    this.enabled = true; this.mesh.visible = true
    this.drawnAt = -Infinity
    this.paint(0)
  }

  hide(): void {
    this.mirror?.stop()
    this.enabled = false; this.mesh.visible = false
  }

  /** The verdict line the plane shows (for the menu note and the tests). */
  line(): string { return this.mirror ? domMirrorStatusLine(this.mirror.status) : '' }

  /** Called every frame: redraws at most 10 times a second. */
  paint(nowSeconds: number): void {
    if (!this.mesh.visible || !this.mirror || nowSeconds - this.drawnAt < 0.1) return
    this.drawnAt = nowSeconds
    const ctx = this.canvas.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = '#05070d'; ctx.fillRect(0, 0, this.canvas.width, this.canvas.height)
    try { ctx.drawImage(this.mirror.canvas, 0, 0) } catch { /* nothing painted yet: the strip says so */ }
    const state = this.mirror.status.state
    ctx.fillStyle = state === 'painting' ? '#14532d' : state === 'unsupported' || state === 'error' ? '#7f1d1d' : '#78350f'
    ctx.fillRect(0, DOM_MIRROR_SIZE.height, this.canvas.width, STRIP)
    ctx.fillStyle = FORGED.body; ctx.font = '600 22px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'
    const words = domMirrorStatusLine(this.mirror.status).split(' · ')
    words.forEach((w, i) => ctx.fillText(w, 22, DOM_MIRROR_SIZE.height + 34 + i * 36, this.canvas.width - 44))
    this.texture.needsUpdate = true
  }

  dispose(): void {
    this.hide()
    this.mesh.geometry.dispose(); (this.mesh.material as THREE.MeshBasicMaterial).dispose(); this.texture.dispose()
  }
}
