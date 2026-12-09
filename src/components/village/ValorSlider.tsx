'use client'

// ░▒▓ VALOR SLIDER — a mission's valor, 0 to 3 in steps of 0.1, default 1 (the owner, 7 Dec 2026) ▓▒░
// It multiplies the final XP of the minutes he spends on the mission. Hipster places it and styles it with className.

import { useEffect, useState } from 'react'
import type { CarbonMission } from '../../lib/village/carbon-missions'
import { missionStem } from '../../lib/village/mission-valor'
import { VALOR_DEFAULT, VALOR_MAX, VALOR_MIN, VALOR_STEP, clampValor } from '../../lib/village/mission-xp'

function keepKeys(event: React.KeyboardEvent) {
  if (event.key !== 'Escape') event.stopPropagation()
}

export function ValorSlider({ mission, onChange, className }: { mission: Pick<CarbonMission, 'file'>; onChange?: (valor: number) => void; className?: string }) {
  const stem = missionStem(mission.file)
  const [valor, setValor] = useState(VALOR_DEFAULT)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    setValor(VALOR_DEFAULT)
    fetch('/api/village/valor', { cache: 'no-store' }).then(r => r.json()).then((d: { current?: Record<string, Record<string, number>> }) => {
      const value = d.current?.[stem]?.owner
      if (live && typeof value === 'number') setValor(clampValor(value))
    }).catch(() => {})
    return () => { live = false }
  }, [stem])
  const save = async (next: number) => {
    const value = clampValor(next)
    setValor(value)
    setError('')
    try {
      const response = await fetch('/api/village/valor', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mission: mission.file, valor: value }) })
      if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as { error?: string }).error || `HTTP ${response.status}`)
      onChange?.(value)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <div data-mindcraft="valor" className={className ?? 'flex items-center gap-3'}>
      <span className="text-[13px] uppercase tracking-[0.14em] text-white/60">valor</span>
      <input type="range" aria-label="valor" min={VALOR_MIN} max={VALOR_MAX} step={VALOR_STEP} value={valor} onChange={event => setValor(Number(event.target.value))} onPointerUp={event => void save(Number((event.target as HTMLInputElement).value))} onKeyUp={event => { if (event.key.startsWith('Arrow') || event.key === 'Home' || event.key === 'End') void save(Number((event.target as HTMLInputElement).value)) }} onKeyDown={keepKeys} className="w-44" />
      <span className="min-w-[2.4em] text-[26px] font-bold leading-none text-white">{valor.toFixed(1)}</span>
      {error && <span role="alert" className="text-[12px] text-red-300">{error}</span>}
    </div>
  )
}
