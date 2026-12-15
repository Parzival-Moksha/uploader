// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// REMOTE NAMEPLATE — crisp in-scene WebGL pill + circular avatar badge
// ─═̷─═̷─ॐ─═̷─═̷─ Pure 2D canvas layout & drawing for RemoteVRMAvatar ─═̷─═̷─ॐ─═̷─═̷─
//
// Drawn to a single CanvasTexture per remote player (1 draw call, depth-tested
// in 3D, zero DOM/HTML overlay, works on mobile & WebXR).
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import { badgeInitialsForName } from '../multiplayer-identity'
import { readableAccent } from '../village/village-tags'

export const NAMEPLATE_MAX_CHARS = 24
export const NAMEPLATE_CANVAS_HEIGHT = 112
export const NAMEPLATE_MIN_WIDTH = 220
export const NAMEPLATE_MAX_WIDTH = 640
export const NAMEPLATE_WORLD_HEIGHT = 0.25
export const NAMEPLATE_FONT = '700 38px system-ui, -apple-system, "Segoe UI", sans-serif'
export const NAMEPLATE_INITIALS_FONT = '800 30px system-ui, -apple-system, "Segoe UI", sans-serif'

export interface NameplateMetrics {
  label: string
  canvasWidth: number
  canvasHeight: number
  worldWidth: number
  worldHeight: number
  badgeCenterX: number
  badgeCenterY: number
  badgeRadius: number
  textX: number
}

/** Clamp long display names cleanly so nameplates never blow out horizontally. */
export function formatNameplateLabel(displayName: string | null | undefined): string {
  const clean = (displayName || '').replace(/\s+/g, ' ').trim()
  if (!clean) return 'Visitor'
  if (clean.length <= NAMEPLATE_MAX_CHARS) return clean
  return `${clean.slice(0, NAMEPLATE_MAX_CHARS - 1).trimEnd()}…`
}

/**
 * Pure sizing math for a centered pill containing a circular profile badge on
 * the left and the player's display name on the right.
 */
export function computeNameplateMetrics(
  displayName: string | null | undefined,
  measureTextWidth?: (text: string) => number,
): NameplateMetrics {
  const label = formatNameplateLabel(displayName)
  const height = NAMEPLATE_CANVAS_HEIGHT
  const padX = 16
  const badgeRadius = 36
  const gap = 16
  const rightPad = 26
  const estimatedTextWidth = measureTextWidth
    ? Math.max(40, Math.ceil(measureTextWidth(label)))
    : Math.max(40, Math.ceil(label.length * 22.5))

  const rawWidth = padX + badgeRadius * 2 + gap + estimatedTextWidth + rightPad
  const canvasWidth = Math.max(NAMEPLATE_MIN_WIDTH, Math.min(NAMEPLATE_MAX_WIDTH, Math.ceil(rawWidth)))
  const worldHeight = NAMEPLATE_WORLD_HEIGHT
  const worldWidth = (canvasWidth / height) * worldHeight

  return {
    label,
    canvasWidth,
    canvasHeight: height,
    worldWidth,
    worldHeight,
    badgeCenterX: padX + badgeRadius,
    badgeCenterY: height / 2,
    badgeRadius,
    textX: padX + badgeRadius * 2 + gap,
  }
}

export interface DrawNameplateOptions {
  displayName: string
  color: string
  badgeImage?: CanvasImageSource | null
  metrics?: NameplateMetrics
}

function traceRoundedPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.lineTo(x + w - radius, y)
  ctx.arcTo(x + w, y, x + w, y + radius, radius)
  ctx.lineTo(x + w, y + h - radius)
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius)
  ctx.lineTo(x + radius, y + h)
  ctx.arcTo(x, y + h, x, y + h - radius, radius)
  ctx.lineTo(x, y + radius)
  ctx.arcTo(x, y, x + radius, y, radius)
  ctx.closePath()
}

function sourceDimensions(image: CanvasImageSource): { width: number; height: number } | null {
  const anyImg = image as {
    naturalWidth?: number
    naturalHeight?: number
    videoWidth?: number
    videoHeight?: number
    width?: number
    height?: number
  }
  const width = anyImg.naturalWidth || anyImg.videoWidth || anyImg.width || 0
  const height = anyImg.naturalHeight || anyImg.videoHeight || anyImg.height || 0
  return width > 0 && height > 0 ? { width, height } : null
}

/**
 * Paint the rounded nameplate pill + circular avatar/profile picture badge onto
 * a 2D canvas context. Safe to call repeatedly when the portrait image loads.
 */
export function drawRemoteNameplate(
  ctx: CanvasRenderingContext2D,
  options: DrawNameplateOptions,
): NameplateMetrics {
  ctx.font = NAMEPLATE_FONT
  const metrics = options.metrics ?? computeNameplateMetrics(
    options.displayName,
    text => ctx.measureText(text).width,
  )
  const { canvasWidth: w, canvasHeight: h, badgeCenterX: cx, badgeCenterY: cy, badgeRadius: r, textX, label } = metrics
  const accent = readableAccent(options.color || '#38bdf8')

  ctx.clearRect(0, 0, w, h)

  // Outer translucent dark glass pill with subtle colored rim.
  const inset = 4
  traceRoundedPill(ctx, inset, inset, w - inset * 2, h - inset * 2, (h - inset * 2) / 2)
  ctx.fillStyle = 'rgba(7, 12, 26, 0.84)'
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = accent
  ctx.stroke()

  // Circular profile picture badge on the left.
  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.closePath()
  ctx.clip()

  const dims = options.badgeImage ? sourceDimensions(options.badgeImage) : null
  if (options.badgeImage && dims) {
    // Cover-crop square centered on the source image (slightly biased upward for portraits).
    const side = Math.min(dims.width, dims.height)
    const sx = (dims.width - side) / 2
    const sy = Math.max(0, (dims.height - side) * 0.25)
    ctx.drawImage(options.badgeImage, sx, sy, side, side, cx - r, cy - r, r * 2, r * 2)
  } else {
    // Vibrant fallback emblem with crisp initials.
    const grad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r)
    grad.addColorStop(0, accent)
    grad.addColorStop(1, '#1e293b')
    ctx.fillStyle = grad
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2)

    ctx.font = NAMEPLATE_INITIALS_FONT
    ctx.fillStyle = '#f8fafc'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(badgeInitialsForName(label), cx, cy + 1)
  }
  ctx.restore()

  // Crisp ring around the circular avatar badge.
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.lineWidth = 3.5
  ctx.strokeStyle = accent
  ctx.stroke()

  // Player display name to the right of the circular badge.
  const maxTextWidth = Math.max(40, w - textX - 22)
  ctx.font = NAMEPLATE_FONT
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.lineWidth = 6
  ctx.lineJoin = 'round'
  ctx.strokeStyle = 'rgba(2, 6, 23, 0.92)'
  ctx.strokeText(label, textX, cy + 1, maxTextWidth)
  ctx.fillStyle = '#f0f9ff'
  ctx.fillText(label, textX, cy + 1, maxTextWidth)

  return metrics
}
