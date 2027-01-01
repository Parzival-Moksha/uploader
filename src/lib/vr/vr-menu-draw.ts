// ░▒▓ THE VR MAIN MENU, DRAWN — the desktop's six tiles in the forged look, on a canvas for the headset (Hipster, 6 Dec) ▓▒░
// The owner (6 Dec, before going into VR): the VR panel was "flat, boring, non-interactive, super limited" and "the VR
// Oasis basically lives a life of its own... we need to make that distance go to zero". So the VR menu is the desktop
// main menu (Escape / M: GameMenu.tsx) with the same six entries, labels, paintings and colours, framed in the forged
// kit (src/lib/ui-kit/forged-canvas.ts).
//
// Split with VR visionary: this file only DRAWS. drawVrMenu paints one view into a canvas and returns where each
// pressable thing is (canvas pixels, ids below); OasisVR owns the input, the raycast, the state and what a press does.
// Pages that exist only as desktop panels (Mindcraft, Character, the full Settings) say so plainly: no page pretends.

import { HOSTED_MENU_TILES, MENU_TILES, menuTilePainting, type MenuTileDef, type MenuTileId } from '@/components/game-menu/GameMenuTileArt'
import { FULL_OASIS_AGENT_SENTENCE, INVITE_TEXT, OWN_OASIS_TEXT } from '@/lib/game-menu/invite-text'
import {
  FORGED,
  drawCover,
  drawForgedPanel,
  drawGoldRule,
  drawNineSlice,
  drawPlate,
  fillGoldText,
  fillSpacedText,
  forgedFont,
  forgedImage,
  loadForgedKit,
  wrapCanvasText,
  FORGED_PICTURES,
} from '@/lib/ui-kit/forged-canvas'

import { VR_CONFIG_PAGES, VR_CONFIG_PAGE_LABEL, VR_VOLUME_KEYS, VR_VOLUME_LABEL, shadowsLabel, viewDistanceLabel, volumeLabel, type VrConfigPage, type VrVolumeKey, type VrVolumes } from './vr-settings'
import type { ShadowMode } from '@/lib/graphics-prefs'

export type VrMenuView = 'tiles' | 'mindcraft' | 'books' | 'character' | 'config' | 'help' | 'invite' | 'feedback' | 'own'

/** Every id a press can carry: the tiles' own ids, then the menu's buttons. */
export type VrMenuHitId = MenuTileId | 'menu-back' | 'vr-sharpness' | 'vr-fps' | 'vr-always-sprint' | 'vr-dom-test' | 'vr-turning' | 'vr-shadows' | 'vr-view-distance' | VrConfigTabId | VrVolumeHitId | 'agent-panel' | 'exit-vr' | 'copy-invite' | 'copy-own'

export type VrConfigTabId = `cfg-${VrConfigPage}`
export type VrVolumeHitId = `vol-${VrVolumeKey}-${'down' | 'up'}`

export interface VrMenuHit { id: VrMenuHitId; x: number; y: number; w: number; h: number }

export interface VrMenuState {
  view: VrMenuView
  /** Hosted Oasis: the hosted tiles (Feedback first; no Mindcraft, no Continue) and no agent panel. */
  hosted?: boolean
  /** The id under the ray (lit), and the one the trigger holds down (pushed in). */
  hover?: VrMenuHitId | null
  pressed?: VrMenuHitId | null
  /** The saved VR picture choice (applies at the next entry) and the scale it runs at now. */
  sharpness?: 'full' | 'sharper' | 'faster'
  activeScale?: number
  alwaysSprint?: boolean
  showFps?: boolean
  /** The opt-in live-DOM test (vr-dom-mirror.ts): on or off, and its verdict line while it runs. */
  domTest?: boolean
  /** Settings: which of its four pages is open, and the values its rows show. */
  configPage?: VrConfigPage
  shadows?: ShadowMode
  viewDistance?: number
  /** null or absent: no Scene to ask (the Sound page says so). */
  volumes?: VrVolumes | null
  domLine?: string
  /** Smooth is the standing turn. Snap is the comfort option beside Always Sprint. */
  turning?: 'smooth' | 'snap'
  /** One line under the title (e.g. "Copied to the desktop's clipboard"). */
  notice?: string
  /** The Help page's lines: "Button: what it does". A default list stands in until OasisVR passes its own. */
  controls?: string[]
}

export const VR_MENU_SIZE = { width: 1536, height: 1024 } as const

/** The tile paintings (the desktop menu's, public/ui/menu/tiles; Feedback shows Help's). */
export const vrMenuPainting = (id: MenuTileId) => menuTilePainting(id === 'feedback' ? 'help' : id)

/** The tiles a menu shows: the desktop's, in its order. */
export const vrMenuTiles = (hosted = false): MenuTileDef[] => (hosted ? HOSTED_MENU_TILES : MENU_TILES)

/** Starts loading every picture and font the menu draws; onReady once they are in (redraw then). */
export function loadVrMenuLook(onReady?: () => void): void {
  loadForgedKit([...MENU_TILES, ...HOSTED_MENU_TILES].map(t => vrMenuPainting(t.id)), onReady)
}

export const VR_DEFAULT_CONTROLS = [
  'Left stick: move. Click or hold left grip to sprint.',
  'Right stick: turn sideways, scroll the open thread up or down.',
  'Left trigger, pointed at the ground: teleport',
  'Right trigger: press what the ray points at',
  'Agent panel: drag to read. Press REC to return to the recording.',
  'B: go back',
  'X: next agent',
  'Y: this menu',
  'A: jump',
]

/** The pressable thing at canvas point x, y (top-left origin), or null. */
export function vrMenuHitAt(hits: readonly VrMenuHit[], x: number, y: number): VrMenuHitId | null {
  for (let i = hits.length - 1; i >= 0; i--) {
    const h = hits[i]
    if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h.id
  }
  return null
}

/** Where the tiles go: three a row (the desktop's 3 x 2), a short last row centred. Pure: tested without a canvas. */
export function vrMenuTileRects(count: number, area: { x: number; y: number; w: number; h: number }, gap: number) {
  const cols = 3
  const rows = Math.max(1, Math.ceil(count / cols))
  const w = (area.w - gap * (cols - 1)) / cols
  const h = Math.min((area.h - gap * (rows - 1)) / rows, w * 0.78)
  const top = area.y + (area.h - (h * rows + gap * (rows - 1))) / 2
  const rects: { x: number; y: number; w: number; h: number }[] = []
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / cols)
    const inRow = Math.min(cols, count - row * cols)
    const left = area.x + (area.w - (w * inRow + gap * (inRow - 1))) / 2
    rects.push({ x: left + (i % cols) * (w + gap), y: top + row * (h + gap), w, h })
  }
  return rects
}

const PAGE_TITLES: Record<Exclude<VrMenuView, 'tiles'>, string> = {
  mindcraft: 'Mindcraft',
  books: 'Receipts & Books',
  character: 'Character',
  config: 'Settings',
  help: 'Help',
  invite: 'Invite a friend',
  own: 'Your own Oasis',
  feedback: 'Feedback',
}

/** Paints the menu's view into ctx (its whole canvas) and returns the pressable rectangles. */
export function drawVrMenu(ctx: CanvasRenderingContext2D, state: VrMenuState): { hits: VrMenuHit[] } {
  const W = ctx.canvas.width, H = ctx.canvas.height
  const u = W / 768
  const hits: VrMenuHit[] = []
  ctx.save()
  ctx.clearRect(0, 0, W, H)
  ctx.textBaseline = 'alphabetic'
  const box = drawForgedPanel(ctx, 0, 0, W, H, u, { wash: state.view === 'tiles' ? 0.9 : 0.93 })

  const plate = (id: VrMenuHitId, kind: 'silver' | 'gold' | 'red', label: string, x: number, y: number, w: number, h: number, size = 13 * u) => {
    drawPlate(ctx, kind, label, x, y, w, h, u, { hover: state.hover === id, pressed: state.pressed === id, size })
    hits.push({ id, x, y, w, h })
  }

  // The title: the page's name in spaced Cinzel gold, a gold rule, and the notice line under it.
  const title = state.view === 'tiles' ? 'OASIS' : PAGE_TITLES[state.view]
  ctx.textAlign = 'center'
  ctx.font = forgedFont('title', (state.view === 'tiles' ? 30 : 24) * u)
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowOffsetY = 2 * u; ctx.shadowBlur = 6 * u
  ctx.fillStyle = FORGED.gold
  fillSpacedText(ctx, title.toUpperCase(), W / 2, box.y + 30 * u, (state.view === 'tiles' ? 0.32 : 0.18) * 30 * u)
  ctx.restore()
  drawGoldRule(ctx, W / 2 - 150 * u, box.y + 42 * u, 300 * u, u)
  if (state.notice) {
    ctx.font = forgedFont('body', 12 * u, 600)
    fillGoldText(ctx, state.notice, W / 2, box.y + 60 * u, u, FORGED.body)
  }

  const footerH = 30 * u
  const footerY = box.y + box.h - footerH
  const bodyTop = box.y + (state.notice ? 72 : 62) * u
  const body = { x: box.x, y: bodyTop, w: box.w, h: footerY - 12 * u - bodyTop }

  if (state.view === 'tiles') {
    const tiles = vrMenuTiles(state.hosted)
    const rects = vrMenuTileRects(tiles.length, body, 14 * u)
    tiles.forEach((tile, i) => {
      drawTile(ctx, tile, rects[i], u, state.hover === tile.id, state.pressed === tile.id)
      hits.push({ id: tile.id, ...rects[i] })
    })
    // The footer: the agent panel (local only), turning, and the way out, red as on the desktop.
    const pw = 150 * u
    const buttons: [VrMenuHitId, 'silver' | 'gold' | 'red', string][] = [
      ...(state.hosted ? [] : [['agent-panel', 'gold', 'Agent panel'] as [VrMenuHitId, 'gold', string]]),
      ['vr-turning', 'silver', state.turning === 'snap' ? 'Turn: snap' : 'Turn: smooth'],
      ['exit-vr', 'red', 'Exit VR'],
    ]
    const gap = 14 * u
    let x = W / 2 - (buttons.length * pw + (buttons.length - 1) * gap) / 2
    for (const [id, kind, label] of buttons) { plate(id, kind, label, x, footerY, pw, footerH); x += pw + gap }
  } else {
    // Every page: Back at the top left, its own body, Exit VR at the bottom right.
    plate('menu-back', 'silver', '‹ Back', box.x, box.y + 8 * u, 100 * u, 26 * u)
    plate('exit-vr', 'red', 'Exit VR', box.x + box.w - 130 * u, footerY, 130 * u, footerH)
    drawPage(ctx, state, body, u, plate)
  }
  ctx.restore()
  return { hits }
}

type PlateFn = (id: VrMenuHitId, kind: 'silver' | 'gold' | 'red', label: string, x: number, y: number, w: number, h: number, size?: number) => void

function drawTile(ctx: CanvasRenderingContext2D, tile: MenuTileDef, r: { x: number; y: number; w: number; h: number }, u: number, hover: boolean, pressed: boolean) {
  ctx.save()
  // Lit tiles lift toward you (a little bigger), pushed ones sink.
  const k = pressed ? 0.97 : hover ? 1.035 : 1
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2
  ctx.translate(cx, cy); ctx.scale(k, k); ctx.translate(-cx, -cy)
  ctx.shadowColor = hover ? tile.accent : 'rgba(0,0,0,0.7)'
  ctx.shadowBlur = (hover ? 26 : 14) * u
  ctx.shadowOffsetY = (hover ? 0 : 8) * u
  ctx.fillStyle = '#0b0f1a'
  ctx.fillRect(r.x, r.y, r.w, r.h)
  ctx.shadowColor = 'transparent'
  const art = forgedImage(vrMenuPainting(tile.id))
  if (art) drawCover(ctx, art, r.x, r.y, r.w, r.h, hover ? 1.06 : 1)
  // The label's shade, as on the desktop tile.
  const g = ctx.createLinearGradient(0, r.y + r.h * 0.45, 0, r.y + r.h)
  g.addColorStop(0, 'rgba(4,6,12,0)')
  g.addColorStop(1, 'rgba(4,6,12,0.88)')
  ctx.fillStyle = g
  ctx.fillRect(r.x, r.y, r.w, r.h)
  if (!hover) { ctx.fillStyle = 'rgba(4,6,12,0.16)'; ctx.fillRect(r.x, r.y, r.w, r.h) }
  // The kit tile's gold plate border (kit-css: plate-gold 46 / 14px).
  const gold = forgedImage(FORGED_PICTURES.gold)
  const b = 7 * u
  if (gold) drawNineSlice(ctx, gold, [46, 46, 46, 46], [b, b, b, b], r.x - 2 * u, r.y - 2 * u, r.w + 4 * u, r.h + 4 * u)
  // The label: Cinzel, spaced, with the accent bar that grows when lit; the line under it in Cormorant.
  const pad = 14 * u
  ctx.textAlign = 'left'
  ctx.font = forgedFont('title', 15 * u, 700)
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = 8 * u; ctx.shadowOffsetY = 2 * u
  ctx.fillStyle = hover ? '#fff3cf' : FORGED.gold
  fillSpacedText(ctx, tile.label.toUpperCase(), r.x + pad, r.y + r.h - 34 * u, 0.12 * 15 * u)
  ctx.restore()
  ctx.fillStyle = tile.accent
  const barW = (hover ? 4.6 : 2.2) * 15 * u
  roundRect(ctx, r.x + pad, r.y + r.h - 28 * u, barW, 2.4 * u, 1.2 * u)
  ctx.font = forgedFont('body', 12 * u, 600)
  ctx.fillStyle = 'rgba(255,255,255,0.78)'
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = 6 * u
  ctx.fillText(tile.sub, r.x + pad, r.y + r.h - 12 * u)
  ctx.restore()
  ctx.restore()
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
  ctx.fill()
}

/** Body text in Cormorant, wrapped; returns the y under the last line. */
function paragraph(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, w: number, u: number, size = 15, color: string = FORGED.body): number {
  ctx.font = forgedFont('body', size * u, 500)
  ctx.textAlign = 'left'
  ctx.fillStyle = color
  const lh = size * 1.32 * u
  for (const line of wrapCanvasText(ctx, text, w)) { if (line) ctx.fillText(line, x, y); y += lh }
  return y
}

/** A small section heading in spaced gold Cinzel. */
function heading(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, u: number) {
  ctx.font = forgedFont('title', 12 * u, 700)
  ctx.textAlign = 'left'
  ctx.fillStyle = FORGED.goldDeep
  fillSpacedText(ctx, text.toUpperCase(), x, y, 0.14 * 12 * u)
}

function drawPage(ctx: CanvasRenderingContext2D, state: VrMenuState, body: { x: number; y: number; w: number; h: number }, u: number, plate: PlateFn) {
  const view = state.view as Exclude<VrMenuView, 'tiles'>
  const tile = vrMenuTiles(state.hosted).find(t => t.id === view) ?? MENU_TILES.find(t => t.id === view)
  // The page's painting as a band on the left, the same picture as its tile.
  const art = forgedImage(vrMenuPainting(view === 'feedback' ? 'help' : view))
  const band = { x: body.x, y: body.y + 6 * u, w: 230 * u, h: Math.min(body.h - 12 * u, 230 * 0.75 * u) }
  if (art) {
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,0.7)'; ctx.shadowBlur = 14 * u; ctx.shadowOffsetY = 6 * u
    ctx.fillStyle = '#0b0f1a'; ctx.fillRect(band.x, band.y, band.w, band.h)
    ctx.restore()
    drawCover(ctx, art, band.x, band.y, band.w, band.h)
    const gold = forgedImage(FORGED_PICTURES.gold)
    if (gold) drawNineSlice(ctx, gold, [46, 46, 46, 46], [7 * u, 7 * u, 7 * u, 7 * u], band.x - 2 * u, band.y - 2 * u, band.w + 4 * u, band.h + 4 * u)
    if (tile) { ctx.fillStyle = tile.accent; roundRect(ctx, band.x, band.y + band.h + 10 * u, 34 * u, 2.4 * u, 1.2 * u) }
  }
  const x = body.x + band.w + 28 * u
  const w = body.x + body.w - x
  let y = body.y + 22 * u

  if (view === 'mindcraft' || view === 'books' || view === 'character') {
    heading(ctx, 'Not in VR yet', x, y, u); y += 26 * u
    const what = view === 'mindcraft' ? 'your days, missions and XP' : view === 'books' ? 'what came in and what went out' : 'your level, skills and keys'
    const key = view === 'mindcraft' || view === 'books' ? `M (the menu), then ${tile?.label}` : 'K'
    y = paragraph(ctx, `${tile?.label ?? 'This page'} (${what}) is a desktop panel, and it doesn't draw in the headset yet.`, x, y, w, u)
    y += 6 * u
    paragraph(ctx, `To open it: Exit VR, then ${key} on the desktop.`, x, y, w, u, 15, FORGED.bodyDim)
    return
  }

  if (view === 'feedback') {
    heading(ctx, 'Not in VR yet', x, y, u); y += 26 * u
    paragraph(ctx, 'Feedback needs typing. Exit VR and write it from the desktop menu: what broke, what you loved.', x, y, w, u)
    return
  }

  if (view === 'own') {
    heading(ctx, 'On your computer', x, y, u); y += 26 * u
    y = paragraph(ctx, OWN_OASIS_TEXT, x, y, w, u)
    y = paragraph(ctx, FULL_OASIS_AGENT_SENTENCE, x, y + 10 * u, w, u)
    plate('copy-own', 'gold', 'Copy the sentence', x, Math.min(y + 8 * u, body.y + body.h - 34 * u), 210 * u, 32 * u)
    return
  }

  if (view === 'invite') {
    heading(ctx, 'One paragraph to send', x, y, u); y += 26 * u
    y = paragraph(ctx, INVITE_TEXT, x, y, w, u, 15)
    plate('copy-invite', 'gold', 'Copy the paragraph', x, Math.min(y + 8 * u, body.y + body.h - 34 * u), 210 * u, 32 * u)
    return
  }

  if (view === 'config') {
    drawConfigPage(ctx, state, x, y, w, u, plate)
    return
  }

  // Help: the controls as a table, the button in gold on the left, what it does on the right (wrapped).
  heading(ctx, 'Controls', x, y, u); y += 26 * u
  const lines = state.controls?.length ? state.controls : VR_DEFAULT_CONTROLS
  const keyW = 150 * u
  const whatX = x + keyW + 14 * u
  const whatW = x + w - whatX
  const bottom = body.y + body.h
  for (const line of lines) {
    const at = line.indexOf(':')
    const key = at > 0 ? line.slice(0, at) : line
    const what = at > 0 ? line.slice(at + 1).trim() : ''
    ctx.font = forgedFont('title', 10.5 * u, 700); ctx.textAlign = 'left'
    const keyLines = wrapCanvasText(ctx, key, keyW)
    ctx.font = forgedFont('body', 14 * u, 500)
    const whatLines = wrapCanvasText(ctx, what, whatW)
    const rows = Math.max(keyLines.length, whatLines.length)
    if (y + (rows - 1) * 16 * u > bottom) break
    ctx.font = forgedFont('title', 10.5 * u, 700)
    keyLines.forEach((l, j) => fillGoldText(ctx, l, x, y + j * 16 * u, u))
    ctx.font = forgedFont('body', 14 * u, 500); ctx.fillStyle = FORGED.body
    whatLines.forEach((l, j) => ctx.fillText(l, whatX, y + j * 16 * u))
    y += rows * 16 * u + 9 * u
  }
}

/** Settings: four small pages (a tab row), each at most four big rows with a short note beside. */
function drawConfigPage(ctx: CanvasRenderingContext2D, state: VrMenuState, x: number, y: number, w: number, u: number, plate: PlateFn) {
  const page: VrConfigPage = state.configPage ?? 'picture'
  const tabW = (w - 3 * 10 * u) / 4, tabH = 30 * u
  VR_CONFIG_PAGES.forEach((id, i) => {
    plate(('cfg-' + id) as VrMenuHitId, page === id ? 'gold' : 'silver', VR_CONFIG_PAGE_LABEL[id], x + i * (tabW + 10 * u), y - 8 * u, tabW, tabH, 12 * u)
  })
  y += tabH + 24 * u
  const pw = 170 * u, ph = 32 * u, pitch = ph + 22 * u
  const noteX = x + pw + 14 * u, noteW = x + w - noteX
  const row = (i: number, id: VrMenuHitId, kind: 'silver' | 'gold', label: string, note: string[]) => {
    const ry = y + i * pitch
    plate(id, kind, label, x, ry, pw, ph)
    sideNote(ctx, note, noteX, ry + (note.length > 1 ? 12 : 20) * u, noteW, u)
  }
  if (page === 'picture') {
    const picture = state.sharpness === 'full' || state.sharpness === 'faster' ? state.sharpness : 'sharper'
    row(0, 'vr-sharpness', 'gold', picture === 'full' ? 'Full' : picture === 'faster' ? 'Faster' : 'Sharper',
      [picture === 'faster' ? 'Press for Sharper: more detail.' : picture === 'sharper' ? 'Press for Full: 56% more pixels.' : 'Press for Faster: fewer pixels.',
        `Applies when you next enter VR${state.activeScale ? ` (now ${state.activeScale})` : ''}.`])
    row(1, 'vr-shadows', 'silver', 'Shadows: ' + shadowsLabel(state.shadows ?? 'avatars'), ['Press to change: Off, Avatars, All.'])
    row(2, 'vr-view-distance', 'silver', 'See: ' + viewDistanceLabel(state.viewDistance ?? 500), ['How far the world is drawn. Shorter is faster.'])
    row(3, 'vr-fps', 'silver', state.showFps === false ? 'VR FPS: OFF' : 'VR FPS: ON', ['Show the frame rate below your line of sight.'])
  } else if (page === 'moving') {
    row(0, 'vr-always-sprint', 'silver', state.alwaysSprint ? 'Always Sprint: ON' : 'Always Sprint: OFF',
      [state.alwaysSprint ? 'Move the left stick to sprint.' : 'Hold left grip or click the left stick to sprint.'])
    row(1, 'vr-turning', 'silver', state.turning === 'snap' ? 'Turn: snap' : 'Turn: smooth',
      [state.turning === 'snap' ? 'The right stick snaps. Smooth is beside this.' : 'Turn smoothly with the right stick. Look up or down with your head.'])
  } else if (page === 'sound') {
    if (!state.volumes) { sideNote(ctx, ['Sound settings are on the desktop page while this world loads.'], x, y + 12 * u, w, u); return }
    VR_VOLUME_KEYS.forEach((key, i) => {
      const ry = y + i * pitch, sw = 64 * u
      ctx.font = forgedFont('title', 12 * u, 700); ctx.textAlign = 'left'; ctx.fillStyle = FORGED.goldDeep
      fillSpacedText(ctx, VR_VOLUME_LABEL[key].toUpperCase(), x, ry + 21 * u, 0.12 * 12 * u)
      plate(('vol-' + key + '-down') as VrMenuHitId, 'silver', '−', x + 150 * u, ry, sw, ph, 18 * u)
      ctx.font = forgedFont('body', 18 * u, 700); ctx.textAlign = 'center'; ctx.fillStyle = FORGED.body
      ctx.fillText(volumeLabel(state.volumes![key]), x + 150 * u + sw + 42 * u, ry + 22 * u)
      plate(('vol-' + key + '-up') as VrMenuHitId, 'silver', '+', x + 150 * u + sw + 84 * u, ry, sw, ph, 18 * u)
    })
  } else {
    row(0, 'vr-dom-test', 'silver', state.domTest ? 'Live DOM test: ON' : 'Test live DOM panel',
      state.domTest && state.domLine ? [state.domLine] : ['Shows a live web card in front of you: does the page paint in VR?'])
  }
}

/** Small dim lines beside a button, wrapped to the space left of the page's edge. */
function sideNote(ctx: CanvasRenderingContext2D, lines: string[], x: number, y: number, w: number, u: number) {
  ctx.font = forgedFont('body', 13 * u, 500); ctx.textAlign = 'left'; ctx.fillStyle = FORGED.bodyDim
  const wrapped = lines.flatMap(l => wrapCanvasText(ctx, l, w))
  wrapped.slice(0, 3).forEach((l, i) => ctx.fillText(l, x, y + i * 14 * u))
}
