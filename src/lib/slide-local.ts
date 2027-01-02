import { encodeQr } from './collab/qr'
import type { FreshSlide } from './slide-manage'

export const LOCAL_SLIDE_KINDS = [
  { id: 'text', label: 'Text slide' },
  { id: 'qr', label: 'Link QR' },
  { id: 'reveal', label: 'Text reveal' },
] as const

export type LocalSlideKind = typeof LOCAL_SLIDE_KINDS[number]['id']

export function linkForSlide(value: string): string {
  const link = value.trim()
  let url: URL | undefined
  try { url = new URL(link) } catch { /* Report the invalid link below. */ }
  if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Enter a complete HTTP or HTTPS link without a username or password.')
  }
  if (new TextEncoder().encode(link).length > 213) throw new Error('Use a shorter link (up to 213 bytes).')
  return link
}

export function revealFrames(body: string, room: number): string[] {
  const lines = body.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  if (!lines.length) throw new Error('Write at least one line to reveal.')
  if (lines.length + 1 > room) {
    throw new Error(`The opening and each reveal need one slide. There are ${room} spaces left.`)
  }
  return ['', ...lines.map((_, index) => lines.slice(0, index + 1).join('\n'))]
}

function drawText(ctx: CanvasRenderingContext2D, text: string, top: number, bottom: number, startSize: number, weight: number) {
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  for (let size = startSize; size >= 24; size -= 2) {
    ctx.font = `${weight} ${size}px system-ui, sans-serif`
    const lines: string[] = []
    for (const paragraph of text.split('\n')) {
      let line = ''
      for (const word of paragraph.split(/\s+/)) {
        const joined = line ? `${line} ${word}` : word
        if (ctx.measureText(joined).width <= 1056) {
          line = joined
          continue
        }
        if (line) lines.push(line)
        line = ''
        for (const { segment } of segmenter.segment(word)) {
          if (ctx.measureText(line + segment).width > 1056) {
            lines.push(line)
            line = ''
          }
          line += segment
        }
      }
      lines.push(line)
    }
    const leading = size * 1.24
    if (top + lines.length * leading > bottom) continue
    lines.forEach((line, index) => ctx.fillText(line, 72, top + leading * index))
    return
  }
  throw new Error('That text is too long for the board. Shorten it or use another slide.')
}

function card(title: string, body: string, link?: string): FreshSlide {
  const canvas = document.createElement('canvas')
  canvas.width = 1200
  canvas.height = 750
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('This browser cannot draw the slide.')
  ctx.fillStyle = '#13152a'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#f6f2e7'
  ctx.textBaseline = 'top'
  drawText(ctx, title, 54, 203, 62, 700)
  if (link) {
    ctx.font = '26px system-ui, sans-serif'
    let caption = new URL(link).hostname
    while (ctx.measureText(caption).width > 1056) caption = caption.slice(0, -2) + '?'
    ctx.fillText(caption, 72, 651)
  } else drawText(ctx, body, 218, 726, 48, 400)
  if (link) {
    const qr = encodeQr(link)
    const unit = Math.floor(424 / (qr.size + 8))
    const edge = (qr.size + 8) * unit
    const left = Math.floor((canvas.width - edge) / 2)
    const top = 207
    ctx.fillStyle = '#fff'
    ctx.fillRect(left, top, edge, edge)
    ctx.fillStyle = '#000'
    qr.modules.forEach((row, y) => row.forEach((dark, x) => {
      if (dark) ctx.fillRect(left + (x + 4) * unit, top + (y + 4) * unit, unit, unit)
    }))
  }
  return { imageUrl: canvas.toDataURL('image/jpeg', 0.92), aspect: 1.6 }
}

export function makeLocalSlides(kind: LocalSlideKind, title: string, body: string, room: number): FreshSlide[] {
  const heading = title.trim()
  const text = body.trim()
  if (room < 1) throw new Error('A deck holds 40 slides. Delete one first.')
  if (heading.length > 100 || text.length > 700) throw new Error('Shorten the title or slide text.')
  if (kind === 'qr') {
    const link = linkForSlide(text)
    return [card(heading || 'Scan to open', link, link)]
  }
  if (!heading && !text) throw new Error('Enter a title or text for the slide.')
  if (kind === 'reveal') {
    const frames = revealFrames(text, room)
    return frames.map((frame, index) => ({
      ...card(heading || 'Text reveal', frame),
      ...(index < frames.length - 1 ? { step: 'still' as const } : {}),
    }))
  }
  return [card(heading, text)]
}
