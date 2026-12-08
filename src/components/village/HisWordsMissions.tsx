'use client'
// Missions the agents work from the owner's own words (5 Dec 2026): he said it, it became work, and here he sees that.
// Read from the mission files (header lines `his-words`, `stands`, `needs`), newest first. A mission that waits on him
// names its one question card; the rest say "needs nothing from you".

import { useEffect, useState } from 'react'
import type { Mission } from '@/lib/village/village-missions'

type Row = Pick<Mission, 'file' | 'title' | 'state' | 'column' | 'who'> & { hisWords?: string; stands?: string; needs?: string }

export function hisWordsRows(missions: Row[]): Row[] {
  return missions
    .filter(m => m.hisWords && m.column !== 'done')
    .sort((a, b) => ((a.hisWords || '') < (b.hisWords || '') ? 1 : (a.hisWords || '') > (b.hisWords || '') ? -1 : a.file < b.file ? -1 : 1))
}

export function waitsOnHim(needs?: string): boolean {
  return Boolean(needs) && !/^(nothing|none|no)(\s|$|,|\.)/i.test((needs || '').trim())
}

export function HisWordsMissions() {
  const [rows, setRows] = useState<Row[] | null>(null)
  useEffect(() => {
    let alive = true
    const load = () => fetch('/api/village/missions', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(j => { if (alive && j && Array.isArray(j.missions)) setRows(hisWordsRows(j.missions as Row[])) })
      .catch(() => { /* leave what is shown */ })
    void load()
    const timer = setInterval(load, 60_000)
    return () => { alive = false; clearInterval(timer) }
  }, [])
  if (!rows || !rows.length) return null
  return (
    <div data-mindcraft="his-words" className="mc-card flex flex-col gap-1 px-3 py-2">
      <div className="mc-strong text-[14px]">Your words, now work</div>
      <div className="text-[12.5px] text-white/55">What you asked for that agents are building, newest first. It says who, what stands and what is next, and whether it needs anything from you.</div>
      {rows.map(m => (
        <div key={m.file} data-mindcraft="his-words-row" className="flex flex-col border-t border-white/10 py-1 text-[13px]">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="mc-strong">{m.title}</span>
            <span className="text-white/45">{m.hisWords}</span>
          </div>
          <div className="text-white/80">{m.stands || m.state}</div>
          <div className={waitsOnHim(m.needs) ? 'text-amber-300' : 'text-emerald-300/80'}>
            {waitsOnHim(m.needs) ? `Needs you: ${m.needs}` : 'Needs nothing from you.'}
          </div>
        </div>
      ))}
    </div>
  )
}
