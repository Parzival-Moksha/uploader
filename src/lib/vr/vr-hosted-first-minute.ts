// ░▒▓ HOSTED VR FIRST MINUTE — small low-side hint card, Firebolt in hand, FPS badge placement ▓▒░
// Hosted demo only: the owner's local VR keeps its existing agent panel, FPS default, and spell state.
// Pure helpers + canvas drawing so every rule can be tested without a browser or GPU.

import {
  FORGED,
  drawForgedPanel,
  fillGoldText,
  forgedFont,
  loadForgedKit,
} from '@/lib/ui-kit/forged-canvas'
import type { SpellId } from '@/lib/spellbook'

export type Vec3 = readonly [number, number, number]

/** Three plain lines at most. No mention of agents or computers. */
export const VR_HOSTED_HINT_LINES = [
  'Left stick to walk',
  'Right trigger to shoot',
  'Y for the menu',
] as const

export const VR_HOSTED_HINT_SIZE = { width: 768, height: 320 } as const
export const VR_HOSTED_HINT_WORLD = { width: 0.72, height: 0.3 } as const

/** Horizontal walking distance (metres) that dismisses the arrival hint card automatically. */
export const VR_HOSTED_HINT_WALK_DISMISS_M = 0.5

/** Persisted flag so a visitor who has already picked a spell (or returned to Hand) keeps their choice. */
export const VR_HOSTED_SPELL_PICKED_KEY = 'oasis.vr.spellPicked'

/** Where the FPS plate sits on the HUD plane (z = -2 m): below the menu's footer when a panel is open so it never covers EXIT VR. */
export const VR_FPS_PLATE_Y_OPEN = -0.68
export const VR_FPS_PLATE_Y_CLOSED = -0.4

export function vrFpsPlateY(panelVisible: boolean): number {
  return panelVisible ? VR_FPS_PLATE_Y_OPEN : VR_FPS_PLATE_Y_CLOSED
}

/**
 * Where the hosted arrival card stands: low and slightly to the viewer's left so the centre sightline
 * (The Sun's Keyhole and the straw target straight ahead) stays completely free.
 */
export function vrHostedHintSpot(head: Vec3, forward: Vec3): [number, number, number] {
  const flat = Math.hypot(forward[0], forward[2]) || 1
  const fx = forward[0] / flat
  const fz = forward[2] / flat
  // Viewer's right vector on the horizontal plane (forward x up).
  const rx = -fz
  const rz = fx
  const ahead = 1.9
  const leftOffset = 0.5
  const downOffset = 0.42
  return [
    head[0] + fx * ahead - rx * leftOffset,
    head[1] - downOffset,
    head[2] + fz * ahead - rz * leftOffset,
  ]
}

/**
 * First hosted VR entry starts with Firebolt in the right hand so the first trigger pull shoots.
 * Anyone who already picked a spell (now or in an earlier visit) keeps what they chose.
 */
export function vrHostedEntrySpell(currentSpellId: SpellId | null, hasPickedBefore: boolean): SpellId | null {
  if (currentSpellId) return currentSpellId
  return hasPickedBefore ? null : 'firebolt'
}

export function readVrSpellPicked(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(VR_HOSTED_SPELL_PICKED_KEY) === '1'
  } catch {
    return false
  }
}

export function markVrSpellPicked(): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(VR_HOSTED_SPELL_PICKED_KEY, '1')
  } catch {
    /* session only */
  }
}

export function loadVrHostedHintLook(onReady?: () => void): void {
  loadForgedKit([], onReady)
}

/** Draws the small 3-line arrival card in the forged kit look. */
export function drawVrHostedHint(ctx: CanvasRenderingContext2D): void {
  const W = ctx.canvas.width
  const H = ctx.canvas.height
  const u = W / 420
  ctx.save()
  ctx.clearRect(0, 0, W, H)
  ctx.textBaseline = 'middle'
  const box = drawForgedPanel(ctx, 0, 0, W, H, u, { wash: 0.9 })
  const count = VR_HOSTED_HINT_LINES.length
  const step = box.h / count
  ctx.textAlign = 'center'
  ctx.font = forgedFont('body', 20 * u, 600)
  VR_HOSTED_HINT_LINES.forEach((line, index) => {
    const y = box.y + step * (index + 0.5)
    fillGoldText(ctx, line, box.x + box.w / 2, y, u, index === 1 ? FORGED.gold : FORGED.body)
  })
  ctx.restore()
}

/** Lifecycle of the small hosted arrival card: disappears on the first shot, first steps, teleport, or menu open. */
export class VrHostedHintTracker {
  visible = false
  private walkedM = 0

  show(): void {
    this.visible = true
    this.walkedM = 0
  }

  dismiss(): boolean {
    if (!this.visible) return false
    this.visible = false
    return true
  }

  noteShot(): boolean {
    return this.dismiss()
  }

  noteTeleport(): boolean {
    return this.dismiss()
  }

  noteStep(distanceM: number): boolean {
    if (!this.visible || !Number.isFinite(distanceM) || distanceM <= 0) return false
    this.walkedM += distanceM
    if (this.walkedM >= VR_HOSTED_HINT_WALK_DISMISS_M) return this.dismiss()
    return false
  }
}
