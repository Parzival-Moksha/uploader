import { FORGED, drawForgedPanel, drawGoldRule, drawPlate, forgedFont } from '@/lib/ui-kit/forged-canvas'

export const VR_INKS = ['#ff3df0', '#f83b52', '#ff9333', '#ffdb42', '#60ed84', '#32dedf', '#4183ff', '#9e68ff', '#ffffff', '#23202b']
export type WandHit = 'wand-back' | 'wand-less' | 'wand-more' | 'wand-draw' | 'wand-undo' | 'wand-clear' | 'wand-confirm' | 'wand-cancel' | `ink:${number}`
type WandState = {
  color: string; thickness: number; count: number; confirm: boolean
  disabled?: string; hover?: string | null; pressed?: string | null
}

export function drawVrWand(ctx: CanvasRenderingContext2D, state: WandState) {
  const { width, height } = ctx.canvas, u = width / 768
  const hits: { id: WandHit; x: number; y: number; w: number; h: number }[] = []
  ctx.save()
  ctx.clearRect(0, 0, width, height)
  drawForgedPanel(ctx, 0, 0, width, height, u, { wash: 0.96 })
  ctx.scale(u, u)
  const plate = (id: WandHit, label: string, x: number, y: number, w: number, kind: 'silver' | 'gold' | 'red' = 'silver', disabled = false) => {
    drawPlate(ctx, kind, label, x, y, w, 52, 1, { size: 18, hover: state.hover === id, pressed: state.pressed === id, disabled })
    if (!disabled) hits.push({ id, x: x * u, y: y * u, w: w * u, h: 52 * u })
  }
  const text = (value: string, y: number, size = 17, color: string = FORGED.body) => {
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.font = forgedFont('body', size, 700); ctx.fillStyle = color; ctx.fillText(value, 384, y)
  }
  text('Brush Wand', 71, 29, FORGED.gold)
  plate('wand-back', '‹ Spells', 63, 45, 122)
  drawGoldRule(ctx, 205, 98, 358, 1)
  text(state.disabled || 'Hold the right trigger and draw in the air with the coloured tip.', 124)
  VR_INKS.forEach((color, i) => {
    const id = `ink:${i}` as const, x = 105 + i * 62
    ctx.beginPath(); ctx.arc(x, 189, 24, 0, 2 * Math.PI)
    ctx.fillStyle = color; ctx.fill()
    ctx.strokeStyle = state.hover === id || state.pressed === id ? '#fff' : FORGED.gold
    ctx.lineWidth = color === state.color ? 5 : state.hover === id ? 3 : 1
    ctx.stroke()
    if (color === state.color) {
      ctx.fillStyle = i >= 2 && i <= 5 || i === 8 ? '#17141c' : '#fff'
      ctx.beginPath(); ctx.arc(x, 189, 6, 0, 2 * Math.PI); ctx.fill()
    }
    hits.push({ id, x: (x - 27) * u, y: 162 * u, w: 54 * u, h: 54 * u })
  })
  const mm = Math.round(state.thickness * 1000)
  text(`Thickness   ${mm} mm`, 273, 20)
  plate('wand-less', '−', 184, 247, 76, 'silver', mm <= 5)
  plate('wand-more', '+', 508, 247, 76, 'silver', mm >= 200)
  text(state.confirm ? `Clear your ${state.count} VR strokes here?` : 'Undo and Clear affect only your VR strokes here this session.', 337, 15)
  if (state.confirm) {
    plate('wand-cancel', 'Cancel', 190, 369, 176)
    plate('wand-confirm', 'Clear mine', 402, 369, 176, 'red')
  } else {
    plate('wand-undo', 'Undo', 88, 369, 147, 'silver', !state.count)
    plate('wand-draw', 'Draw', 256, 369, 256, 'gold', !!state.disabled)
    plate('wand-clear', 'Clear', 533, 369, 147, 'red', !state.count)
  }
  text('Y opens the menu. Press the right stick to put the wand away.', 448, 15)
  ctx.restore()
  return hits
}
