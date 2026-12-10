'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { clampMissionSplit, type MissionLane } from '../../lib/village/mission-list'

export function MissionSplitPane({ lane, list, detail }: { lane: MissionLane; list: ReactNode; detail: ReactNode | null }) {
  const root = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  const [width, setWidth] = useState(0)
  const [ratio, setRatio] = useState(0.4)
  const key = 'oasis:mindcraft:split'
  useEffect(() => {
    try { const saved = localStorage.getItem(key); if (saved !== null && Number.isFinite(Number(saved))) setRatio(Number(saved)) } catch { /* storage optional */ }
    const box = root.current
    if (!box) return
    const measure = () => setWidth(box.getBoundingClientRect().width)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    return () => observer.disconnect()
  }, [key])
  const split = clampMissionSplit(ratio, width)
  const wide = width >= 760
  const change = (next: number) => {
    const value = clampMissionSplit(next, width)
    setRatio(value)
    try { localStorage.setItem(key, String(value)) } catch { /* storage optional */ }
  }
  return <div ref={root} data-mindcraft="mission-split" data-lane={lane} data-stacked={!wide && !!detail ? 'true' : 'false'} className="grid h-full min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto"
    style={{ gridTemplateColumns: detail && wide ? `minmax(0,${split}fr) 10px minmax(0,${1 - split}fr)` : 'minmax(0,1fr)', gridTemplateRows: detail && !wide ? 'minmax(120px,0.42fr) minmax(180px,0.58fr)' : 'minmax(0,1fr)', rowGap: detail && !wide ? 8 : 0 }}>
    <div key="list" className="flex min-h-0 min-w-0 flex-col overflow-y-auto">{list}</div>
    {detail && wide && <div key="border" role="separator" tabIndex={0} aria-label="Resize mission list" aria-orientation="vertical" aria-valuemin={Math.round(clampMissionSplit(0, width) * 100)} aria-valuemax={Math.round(clampMissionSplit(1, width) * 100)} aria-valuenow={Math.round(split * 100)}
      data-mindcraft="mission-divider" className="mx-0.5 cursor-col-resize rounded border-x border-amber-100/30 bg-white/5 hover:bg-amber-100/25 focus-visible:bg-amber-100/25" style={{ touchAction: 'none' }}
      onPointerDown={event => { dragging.current = true; event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault() }}
      onPointerMove={event => { if (dragging.current && root.current) change((event.clientX - root.current.getBoundingClientRect().left) / width) }}
      onPointerUp={event => { dragging.current = false; if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId) }}
      onLostPointerCapture={() => { dragging.current = false }}
      onKeyDown={event => {
        const next = event.key === 'ArrowLeft' ? split - 0.02 : event.key === 'ArrowRight' ? split + 0.02 : event.key === 'Home' ? 0.4 : event.key === 'End' ? 0.6 : null
        if (next !== null) { event.preventDefault(); event.stopPropagation(); change(next) }
      }} />}
    {detail && <div key="detail" data-mindcraft="mission-detail-pane" className="flex min-h-0 min-w-0 flex-col overflow-y-auto pl-1">{detail}</div>}
  </div>
}
