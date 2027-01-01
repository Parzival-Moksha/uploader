'use client'

import { STUDIO_STATIONS, optionMood } from '@/lib/studio/studio-ids'
import { chipWord } from '@/lib/studio/station-panel'
import { previewPlan } from '@/lib/studio/station-preview'
import type { FarPlateModel } from '@/components/forge/StationFarPlate3D'

export const BOARDS_SCENE_STATIONS: ReadonlySet<string> = new Set(STUDIO_STATIONS.filter(station => station.key !== 'pacing').map(station => station.key))

/** Structural seam for Tyler's c0429a3a painter; no duplicate renderer or dependency on an unlanded module. */
interface PlateHit { id: string; x: number; y: number; w: number; h: number }
interface PaintOptions { hits?: PlateHit[]; px?: number; near?: boolean; hover?: string | null; open?: boolean; keys?: { use: string; focus: string } }
type ReferencePainter = (ctx: CanvasRenderingContext2D, model: FarPlateModel, heightPx: number, options?: PaintOptions) => number

function wrapMood(ctx: CanvasRenderingContext2D, value: string, width: number): string[] {
  const lines: string[] = []; let line = ''
  for (const word of value.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word
    if (line && ctx.measureText(next).width > width) { lines.push(line); line = word } else line = next
  }
  if (line) lines.push(line)
  return lines
}

/** All geometry, controls, status and words stay with the reference; Music retains its canonical mood captions. */
export function createBoardsStationPainter(reference: ReferencePainter): ReferencePainter {
  return (ctx, model, heightPx, options = {}) => {
    const hits = options.hits ?? []
    const end = reference(ctx, model, heightPx, { ...options, hits })
    if (model.stationKey !== 'music') return end
    ctx.save()
    const px = options.px ?? 2
    ctx.setTransform(px, 0, 0, px, 0, 0)
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    const track = previewPlan('music', model.state, model.styleValue)?.label
    for (const hit of hits) {
      if (!hit.id.startsWith('chip:')) continue
      const detail = hit.id.slice(5), mood = optionMood(model.stationKey, `on:${detail}`)
      if (!mood) continue
      const active = track === detail
      ctx.fillStyle = active ? model.accent : '#0b1a1d'
      ctx.fillRect(hit.x + 5, hit.y + 5, hit.w - 10, hit.h - 10)
      ctx.fillStyle = active ? '#1b1410' : '#d9c7a6'
      ctx.font = '700 21px Inter, system-ui, sans-serif'
      ctx.fillText(chipWord(detail), hit.x + hit.w / 2, hit.y + 17, hit.w - 16)
      let size = 12
      ctx.font = `700 ${size}px Inter, system-ui, sans-serif`
      let lines = wrapMood(ctx, mood, hit.w - 16)
      while (lines.length > 2 && size > 7) { --size; ctx.font = `700 ${size}px Inter, system-ui, sans-serif`; lines = wrapMood(ctx, mood, hit.w - 16) }
      const first = lines.length === 1 ? 44 : 37
      lines.forEach((line, i) => ctx.fillText(line, hit.x + hit.w / 2, hit.y + first + i * 13))
    }
    ctx.restore()
    return end
  }
}
