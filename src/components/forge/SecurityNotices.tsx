'use client'

// ░▒▓ SECURITY NOTICES — widened permissions, said in the page when the Oasis has no Telegram ▓▒░
// Anorak, 1 Dec (B): every 'Always allow', every mode raise and every agent summoned in bypass is told to the owner,
// on Telegram when it is set up, else here (engine confirm.js sends the lines on hello and as a 'security' message).
// Only his click here hides a line (kept in this browser): no engine command or API call can clear them.

import { useEffect, useState } from 'react'

import { ENGINE_SECURITY_EVENT, type EngineSecurityLine } from '../../lib/agent-engine-client'

const DISMISSED_KEY = 'oasis.security.dismissed'

function readDismissed(): Set<string> {
  try { return new Set(JSON.parse(window.localStorage.getItem(DISMISSED_KEY) || '[]') as string[]) } catch { return new Set() }
}

export function SecurityNotices() {
  const [lines, setLines] = useState<EngineSecurityLine[]>([])
  const [dismissed, setDismissed] = useState<Set<string>>(() => (typeof window === 'undefined' ? new Set() : readDismissed()))
  useEffect(() => {
    const on = (e: Event) => {
      const next = (e as CustomEvent<{ lines?: EngineSecurityLine[] }>).detail?.lines
      if (Array.isArray(next)) setLines(next.filter(l => l && typeof l.id === 'string' && typeof l.text === 'string'))
    }
    window.addEventListener(ENGINE_SECURITY_EVENT, on)
    return () => window.removeEventListener(ENGINE_SECURITY_EVENT, on)
  }, [])
  const shown = lines.filter(l => !dismissed.has(l.id))
  if (!shown.length) return null
  const hide = (id: string) => {
    const next = new Set(dismissed)
    next.add(id)
    // Only the ids still sent are worth keeping.
    const keep = [...next].filter(k => lines.some(l => l.id === k))
    try { window.localStorage.setItem(DISMISSED_KEY, JSON.stringify(keep)) } catch { /* private mode: hidden for this page only */ }
    setDismissed(new Set(keep))
  }
  return (
    <div data-security-notices className="pointer-events-none fixed bottom-24 left-3 z-[calc(var(--z-hud)_+_15)] flex max-w-[min(520px,calc(100vw-24px))] flex-col gap-1.5" role="status">
      {shown.map(line => (
        <div key={line.id} data-security={line.id} className="pointer-events-auto flex items-start gap-2 rounded-xl border border-amber-400/70 bg-amber-950/90 px-3 py-2 text-amber-50 shadow-[0_10px_30px_rgba(0,0,0,0.5)] backdrop-blur-md">
          <span className="shrink-0 text-[11px] font-black uppercase tracking-[0.12em]">Permission widened</span>
          <span className="text-[12px] text-amber-100/90">{line.text} <span className="text-amber-100/50">({new Date(line.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})</span></span>
          <button type="button" className="shrink-0 rounded-md border border-amber-200/40 bg-amber-200/15 px-2 py-0.5 text-[11px] font-bold hover:bg-amber-200/30" onClick={() => hide(line.id)}>Seen</button>
        </div>
      ))}
    </div>
  )
}
