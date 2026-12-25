// ░▒▓ THE VR RAIL, DRAWN — the desktop's row of buttons as a small bar for the headset (Hipster, 6 Dec) ▓▒░
// The owner (6 Dec, 13:16, on the VR menu): "that's the main menu, right?... where are the other buttons? Where is
// world? Where is spells? Where is character? Where is upgrade? Where is agents?" The desktop's rail (Scene.tsx, top
// left) is, top to bottom: Menu, World, Spells, Character, Upgrade (only while a new version is building or ready)
// and, under it, Agents (VillageAgentsMenu). Here the same buttons in the same order with the same words, each on its
// own gem plate as the desktop's Forged rail wears them (rail-look.ts railPlateFor: Menu silver, World blue, Spells
// gold, Character violet, Agents green, anything else ember), label in Cinzel gold, the small line under it.
//
// Split with VR visionary, as for the menu and the agent panel: this file only DRAWS and returns the press rectangles.

import { railIconFor, railPlateFor } from '@/lib/rail-look'
import { FORGED, drawForgedPanel, drawGoldRule, drawPlate, fillSpacedText, forgedFont, forgedImage, loadForgedKit, wrapCanvasText } from '@/lib/ui-kit/forged-canvas'
import type { VrMenuHit, VrMenuHitId } from '@/lib/vr/vr-menu-draw'

export type VrRailId = 'menu' | 'world' | 'spells' | 'character' | 'upgrade' | 'agents'

export interface VrRailItem {
  id: VrRailId
  label: string
  /** The small line under the label, as on the desktop ("level 7", "3 here", "needs you", "new version ready"). */
  sublabel?: string
  /** The desktop button's accent: the glow when lit or open. */
  accent: string
  /** Its menu is open (the desktop's data-active). */
  active?: boolean
  /** Wants the owner (Agents: one needs you; Upgrade: a version is ready): the accent pulses round it. */
  attention?: boolean
}

export interface VrRailHit { id: VrRailId; x: number; y: number; w: number; h: number }

export interface VrRailState {
  items: VrRailItem[]
  hover?: VrRailId | null
  pressed?: VrRailId | null
  /** 'vertical' (the desktop's column; default) or 'horizontal' (a strip). */
  orientation?: 'vertical' | 'horizontal'
}

/** A canvas for the column: six plates of the desktop's 142 x 58 shape and their gaps. */
export const VR_RAIL_SIZE = { vertical: { width: 384, height: 1024 }, horizontal: { width: 1536, height: 192 } } as const

/** The desktop's words and accents (GameMenuRailButton, WorldMenu, Spells, CharacterRailButton, UpgradeRailButton, VillageAgentsMenu). */
export const VR_RAIL_DEFAULTS: Record<VrRailId, Omit<VrRailItem, 'id'>> = {
  menu: { label: 'Menu', accent: '#7DD3FC' },
  world: { label: 'World', accent: '#22D3EE' },
  spells: { label: 'Spells', accent: '#FBBF24' },
  character: { label: 'Character', accent: '#C4B5FD' },
  upgrade: { label: 'Update', sublabel: 'ready', accent: '#34D399' },
  agents: { label: 'Agents', accent: '#34D399' },
}

/**
 * The rail's items in the desktop's order. Upgrade only when given (null: no version building or ready, as on the
 * desktop); the rest take any overrides (sublabels, active, attention). Hosted: no Upgrade, no Agents (none run there).
 */
export function vrRailItems(over: Partial<Record<VrRailId, Partial<Omit<VrRailItem, 'id'>> | null>> = {}, hosted = false): VrRailItem[] {
  const order: VrRailId[] = ['menu', 'world', 'spells', 'character', 'upgrade', 'agents']
  const items: VrRailItem[] = []
  for (const id of order) {
    if (hosted && (id === 'upgrade' || id === 'agents')) continue
    if (id === 'upgrade' && !over.upgrade) continue
    const extra = over[id]
    if (extra === null) continue
    items.push({ id, ...VR_RAIL_DEFAULTS[id], ...(extra ?? {}) })
  }
  return items
}

/** The plate picture each item wears (the desktop's Forged rail). */
export function vrRailPlate(id: VrRailId): string {
  const icon = id === 'character' ? 'profile' : id === 'upgrade' ? 'none' : railIconFor(id)
  return `/ui/rail/plate-${railPlateFor(icon).plate}.png`
}

export function loadVrRailLook(onReady?: () => void): void {
  loadForgedKit((Object.keys(VR_RAIL_DEFAULTS) as VrRailId[]).map(vrRailPlate), onReady)
}

/** Where each plate goes. Pure: tested without a canvas. Plates keep the desktop's 142 : 58 shape. */
export function vrRailRects(count: number, width: number, height: number, orientation: 'vertical' | 'horizontal' = 'vertical') {
  const aspect = 142 / 58
  const rects: { x: number; y: number; w: number; h: number }[] = []
  if (!count) return rects
  if (orientation === 'vertical') {
    const pad = width * 0.06
    let w = width - pad * 2
    let h = w / aspect
    const gap = h * 0.14
    const need = count * h + (count - 1) * gap + pad * 2
    if (need > height) { const k = height / need; w *= k; h *= k }
    const g = h * 0.14
    const x = (width - w) / 2
    for (let i = 0; i < count; i++) rects.push({ x, y: pad + i * (h + g), w, h })
  } else {
    const pad = height * 0.1
    let h = height - pad * 2
    let w = h * aspect
    const gap = w * 0.06
    const need = count * w + (count - 1) * gap + pad * 2
    if (need > width) { const k = width / need; w *= k; h *= k }
    const g = w * 0.06
    const total = count * w + (count - 1) * g
    const x0 = (width - total) / 2
    for (let i = 0; i < count; i++) rects.push({ x: x0 + i * (w + g), y: (height - h) / 2, w, h })
  }
  return rects
}

/** Paints the rail into ctx (its whole canvas, transparent around the plates) and returns the press rectangles. */
export function drawVrRail(ctx: CanvasRenderingContext2D, state: VrRailState): { hits: VrRailHit[] } {
  const W = ctx.canvas.width, H = ctx.canvas.height
  const rects = vrRailRects(state.items.length, W, H, state.orientation)
  const hits: VrRailHit[] = []
  ctx.save()
  ctx.clearRect(0, 0, W, H)
  state.items.forEach((item, i) => {
    const r = rects[i]
    hits.push({ id: item.id, ...r })
    drawRailPlate(ctx, item, r, state.hover === item.id, state.pressed === item.id)
  })
  ctx.restore()
  return { hits }
}

function drawRailPlate(ctx: CanvasRenderingContext2D, item: VrRailItem, r: { x: number; y: number; w: number; h: number }, hover: boolean, pressed: boolean) {
  const s = r.h / 58 // canvas pixels per desktop CSS pixel
  const lit = hover || item.active
  ctx.save()
  const dy = pressed ? 2 * s : 0
  // The desktop: drop-shadow(0 5px 7px) at rest; plus the accent's glow when hovered (9px) or open (12px).
  if (item.attention || lit) {
    ctx.shadowColor = item.accent
    ctx.shadowBlur = (item.active ? 14 : item.attention ? 12 : 10) * s
  } else {
    ctx.shadowColor = 'rgba(0,0,0,0.55)'
    ctx.shadowBlur = 7 * s
    ctx.shadowOffsetY = 5 * s
  }
  const plate = forgedImage(vrRailPlate(item.id))
  if (plate) ctx.drawImage(plate, r.x, r.y + dy, r.w, r.h)
  else { ctx.fillStyle = '#2b2a2e'; ctx.fillRect(r.x, r.y + dy, r.w, r.h) }
  ctx.restore()
  if (lit) {
    // brightness(1.22) hovered, 1.38 open: a light wash over the plate's stone, kept inside its face.
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.fillStyle = `rgba(255,236,190,${item.active ? 0.16 : 0.1})`
    ctx.fillRect(r.x + r.w * 0.05, r.y + dy + r.h * 0.14, r.w * 0.9, r.h * 0.72)
    ctx.restore()
  }
  if (item.attention) {
    ctx.save()
    ctx.strokeStyle = item.accent; ctx.globalAlpha = 0.85; ctx.lineWidth = 1.5 * s
    ctx.strokeRect(r.x + r.w * 0.04, r.y + dy + r.h * 0.1, r.w * 0.92, r.h * 0.8)
    ctx.restore()
  }
  // The label: 14.5 px Cinzel bold, spaced 0.12em, the gold gradient top to bottom; the sublabel 8.5 px under it.
  const cx = r.x + r.w / 2
  const hasSub = Boolean(item.sublabel)
  const labelY = r.y + dy + r.h / 2 + (hasSub ? -1.5 : 5) * s
  ctx.textAlign = 'center'
  const text = item.label.toUpperCase()
  // 14.5 px, narrowed to fit inside the plate's rim (CHARACTER ran into the side gems at 14.5).
  let px = 14.5 * s
  ctx.font = forgedFont('title', px, 700)
  const natural = [...text].reduce((t, ch) => t + ctx.measureText(ch).width, 0) + 0.12 * px * Math.max(0, text.length - 1)
  const room = r.w * 0.74
  if (natural > room) { px *= room / natural; ctx.font = forgedFont('title', px, 700) }
  const spacing = 0.12 * px
  const g = ctx.createLinearGradient(0, labelY - 12 * s, 0, labelY + 2 * s)
  g.addColorStop(0, '#fff3cf'); g.addColorStop(0.55, '#e9c877'); g.addColorStop(1, '#b98a3a')
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.95)'; ctx.shadowOffsetY = 1 * s; ctx.shadowBlur = 4 * s
  ctx.fillStyle = g
  spacedCentered(ctx, text, cx, labelY, spacing)
  ctx.restore()
  if (hasSub) {
    ctx.font = forgedFont('title', 8.5 * s, 700)
    ctx.save()
    ctx.shadowColor = '#000'; ctx.shadowBlur = 2 * s; ctx.shadowOffsetY = 1 * s
    ctx.fillStyle = item.attention ? item.accent : 'rgba(236,222,190,0.78)'
    spacedCentered(ctx, item.sublabel!.toUpperCase(), cx, labelY + 12 * s, 0.14 * 8.5 * s)
    ctx.restore()
  }
}

function spacedCentered(ctx: CanvasRenderingContext2D, text: string, cx: number, y: number, spacing: number) {
  const widths = [...text].map(ch => ctx.measureText(ch).width)
  const total = widths.reduce((a, b) => a + b, 0) + spacing * Math.max(0, text.length - 1)
  let x = cx - total / 2
  const align = ctx.textAlign
  ctx.textAlign = 'left'
  ;[...text].forEach((ch, i) => { ctx.fillText(ch, x, y); x += widths[i] + spacing })
  ctx.textAlign = align
}

// ── A rail button's page in VR (VR visionary, 6 Dec afternoon) ──────────────────────────────────────────────────────
// What the rail's World, Spells, Agents and Upgrade open on the main panel until their real VR pages exist: the same
// forged page as the menu's, the button's own plate as its emblem, and one honest line of what to do instead. No page
// opens a desktop panel from VR. Upgrade only says how things stand: switching reloads the page, so it happens on the
// desktop, never from here.

export type VrRailPageId = 'world' | 'spells' | 'agents' | 'upgrade'

export interface VrRailPageState {
  id: VrRailPageId
  notice?: string
  upgradeReady?: boolean
  /** The update's own words ("Building · 40%", "Update · ready"), shown as its status. */
  upgradeLabel?: string
  /** Current button word ("Build", "Building", "Update", "Updating", "Build failed", "Restart"). */
  upgradeButtonLabel?: string
  hosted?: boolean
  hover?: VrMenuHitId | null
  pressed?: VrMenuHitId | null
}

/** The page's words: a heading and its lines. Pure: tested without a canvas. */
export function vrRailPageText(state: VrRailPageState): { heading: string; lines: string[] } {
  switch (state.id) {
    case 'world':
      return { heading: 'Not in VR yet', lines: ['Worlds and portals open on the desktop.', 'To change world: Exit VR, then World.'] }
    case 'spells':
      return { heading: 'Not in VR yet', lines: ['The spell book opens on the desktop.', 'To cast or learn a spell: Exit VR, then Spells (B).'] }
    case 'agents':
      return state.hosted
        ? { heading: 'No agents here', lines: ['No agents run on this Oasis. They live in your own Oasis, on your computer.'] }
        : { heading: 'The list is not in VR yet', lines: ['Point at an agent and press the right trigger to choose it, or X for the next one needing you.', 'The agent panel shows the one you chose.'] }
    case 'upgrade':
      if (state.hosted) return { heading: 'Nothing to update here', lines: ['New versions are for your own Oasis.'] }
      return state.upgradeReady
        ? { heading: state.upgradeLabel || 'Update · ready', lines: ['Updating reloads the page, so it happens on the desktop.', 'Take the headset off (or Exit VR), then press Update on the desktop.'] }
        : { heading: state.upgradeLabel || 'No update waiting', lines: ['Building happens on the desktop. When a copy is ready, press Update on the desktop.'] }
  }
}

/** Paints a rail button's page into ctx (its whole canvas) and returns the press rectangles (menu ids). */
export function drawVrRailPage(ctx: CanvasRenderingContext2D, state: VrRailPageState): { hits: VrMenuHit[] } {
  const W = ctx.canvas.width, H = ctx.canvas.height
  const u = W / 768
  const hits: VrMenuHit[] = []
  ctx.save()
  ctx.clearRect(0, 0, W, H)
  ctx.textBaseline = 'alphabetic'
  const box = drawForgedPanel(ctx, 0, 0, W, H, u, { wash: 0.93 })
  const plate = (id: VrMenuHit['id'], kind: 'silver' | 'gold' | 'red', label: string, x: number, y: number, w: number, h: number) => {
    drawPlate(ctx, kind, label, x, y, w, h, u, { hover: state.hover === id, pressed: state.pressed === id, size: 13 * u })
    hits.push({ id, x, y, w, h })
  }
  const baseItem = { id: state.id, ...VR_RAIL_DEFAULTS[state.id] }
  const item = state.id === 'upgrade' && state.upgradeButtonLabel ? { ...baseItem, label: state.upgradeButtonLabel } : baseItem
  // The title, as the menu's pages have it.
  ctx.textAlign = 'center'
  ctx.font = forgedFont('title', 24 * u)
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowOffsetY = 2 * u; ctx.shadowBlur = 6 * u
  ctx.fillStyle = FORGED.gold
  fillSpacedText(ctx, item.label.toUpperCase(), W / 2, box.y + 30 * u, 0.18 * 30 * u)
  ctx.restore()
  drawGoldRule(ctx, W / 2 - 150 * u, box.y + 42 * u, 300 * u, u)
  if (state.notice) {
    ctx.font = forgedFont('body', 12 * u, 600)
    ctx.fillStyle = FORGED.body
    ctx.fillText(state.notice, W / 2, box.y + 60 * u)
  }
  plate('menu-back', 'silver', '‹ Back', box.x, box.y + 8 * u, 100 * u, 26 * u)

  // The emblem: the button's own plate, large, with its accent under it.
  const ew = 230 * u, eh = ew * 58 / 142
  const ex = box.x, ey = box.y + 92 * u
  // Not lit: lit, it reads as a button to press, and the emblem presses nothing.
  drawRailPlate(ctx, { ...item, sublabel: undefined, active: false, attention: false }, { x: ex, y: ey, w: ew, h: eh }, false, false)
  ctx.fillStyle = item.accent
  ctx.fillRect(ex, ey + eh + 14 * u, 34 * u, 2.4 * u)

  // The words.
  const tx = ex + ew + 30 * u, tw = box.x + box.w - tx
  let y = ey + 18 * u
  const text = vrRailPageText(state)
  ctx.textAlign = 'left'
  ctx.font = forgedFont('title', 13 * u, 700)
  ctx.fillStyle = state.id === 'upgrade' && state.upgradeReady ? '#86efac' : FORGED.goldDeep
  fillSpacedText(ctx, text.heading.toUpperCase(), tx, y, 0.14 * 12 * u)
  y += 28 * u
  ctx.font = forgedFont('body', 16 * u, 500)
  ctx.fillStyle = FORGED.body
  for (const line of text.lines) {
    for (const l of wrapCanvasText(ctx, line, tw)) { ctx.fillText(l, tx, y); y += 21 * u }
    y += 8 * u
  }

  // The foot: the agent panel (local only) and the way out.
  const footH = 30 * u
  const footY = box.y + box.h - footH
  if (!state.hosted) plate('agent-panel', 'gold', 'Agent panel', box.x, footY, 150 * u, footH)
  plate('exit-vr', 'red', 'Exit VR', box.x + box.w - 130 * u, footY, 130 * u, footH)
  ctx.restore()
  return { hits }
}
