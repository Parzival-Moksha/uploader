'use client'

// ░▒▓ MISSION SCORE EDITOR — urgency, impact and ease, changed right in the expanded mission ▓▒░
// The owner, 7 Dec 2026: "the word, and the number below it about three times bigger, with a small arrow left and right.
// Ergonomic, not an afterthought." Each press writes the mission's `score:` line (POST /api/village/questions {score}),
// so the file, the board and the priority stay one truth. Hipster places it and styles it through className.

import { useState } from 'react'
import { parseCarbonMission, type CarbonMission } from '../../lib/village/carbon-missions'

type Axis = 'urgency' | 'impact' | 'ease'
const AXES: Axis[] = ['urgency', 'impact', 'ease']

export function MissionScoreEditor({ mission, onChange, className, compact = false }: { mission: CarbonMission; onChange: (next: CarbonMission) => void; className?: string; compact?: boolean }) {
  const [busy, setBusy] = useState<Axis | null>(null)
  const [error, setError] = useState('')
  const full = mission.urgency !== null && mission.impact !== null && mission.ease !== null
  if (!full) return null
  const change = async (axis: Axis, delta: number) => {
    const now = mission[axis] ?? 3
    const value = Math.min(5, Math.max(1, now + delta))
    if (value === now || busy) return
    setBusy(axis)
    setError('')
    try {
      const response = await fetch('/api/village/questions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ file: mission.file, score: { [axis]: value }, expected: mission.markdown }),
      })
      const data = await response.json().catch(() => ({})) as { mission?: { markdown?: string }; error?: string }
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`)
      if (data.mission?.markdown) onChange(parseCarbonMission(mission.file, data.mission.markdown))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }
  return (
    <div data-mindcraft="score-editor" className={className ?? 'flex flex-wrap items-end gap-4'} style={compact ? { display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 8, alignItems: 'center' } : undefined}>
      {AXES.map(axis => (
        <div key={axis} data-axis={axis} className={`flex flex-col ${compact ? 'gap-1' : ''} items-center`}>
          <span className="text-[13px] uppercase tracking-[0.14em] text-white/60">{axis}</span>
          <div className="flex items-center gap-1.5">
            <button type="button" aria-label={`less ${axis}`} disabled={busy !== null || (mission[axis] ?? 3) <= 1} onClick={() => void change(axis, -1)} className="px-1 text-[15px] leading-none text-white/70 hover:text-white disabled:opacity-30">◀</button>
            <span className="min-w-[1.2em] text-center font-bold leading-none text-white" style={{ fontSize: compact ? 22 : 40 }}>{mission[axis]}</span>
            <button type="button" aria-label={`more ${axis}`} disabled={busy !== null || (mission[axis] ?? 3) >= 5} onClick={() => void change(axis, 1)} className="px-1 text-[15px] leading-none text-white/70 hover:text-white disabled:opacity-30">▶</button>
          </div>
        </div>
      ))}
      {error && <span role="alert" className="text-[12px] text-red-300" style={compact ? { gridColumn: '1 / -1' } : undefined}>{error}</span>}
    </div>
  )
}
