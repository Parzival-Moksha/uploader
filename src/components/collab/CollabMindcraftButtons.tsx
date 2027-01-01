'use client'

/**
 * A Collab Room guest's two Mindcraft buttons (the owner, 18 Dec: "both mindcraft buttons the left and right one"):
 * left Carbon, the people's own time and today's leaderboard; right Silicon, every agent with its owner. The numbers
 * are the host's Company Mindcraft, sent through the room only while the host shares them (lib/collab/collab-stats.ts).
 * Plain text only: no markdown, links or pictures, and this page fetches nothing for them.
 */
import { useState } from 'react'
import { useCollabStats } from '@/lib/collab/collab-stats'
import { useCollabSession } from '@/lib/collab/collab-session'

const clock = (minutes: number) => {
  const m = Math.max(0, Math.round(minutes))
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
}
const BUTTON = 'pointer-events-auto rounded-xl border px-3 py-2 text-left shadow-xl backdrop-blur transition hover:scale-[1.02]'
const DRAWER = 'pointer-events-auto mb-2 max-h-[60vh] w-[min(360px,calc(100vw-24px))] overflow-y-auto rounded-xl border border-white/15 bg-slate-950/90 p-3 text-[13px] text-white shadow-2xl'
const NONE = 'The host is not sharing the team\u2019s numbers right now.'

export function CollabMindcraftButtons() {
  const stats = useCollabStats(s => s.guestStats)
  const [open, setOpen] = useState<'carbon' | 'silicon' | null>(null)
  // Only while this page is a guest in a room: once the room ends (the host's Stop, expiry) the buttons go too.
  const inRoom = useCollabSession(s => s.role === 'guest' && !s.visitor)
  const toggle = (side: 'carbon' | 'silicon') => setOpen(current => (current === side ? null : side))
  if (!inRoom) return null
  const carbonTotal = stats ? stats.users.reduce((sum, u) => sum + u.carbonMin, 0) : 0
  const siliconTotal = stats ? Math.round(stats.agents.reduce((sum, a) => sum + a.netSec, 0) / 60) : 0

  return (
    <>
      <div className="pointer-events-none fixed bottom-3 left-3 z-[calc(var(--z-hud)_+_10)] flex flex-col items-start max-[700px]:bottom-auto max-[700px]:top-[64px]" data-collab-mindcraft="carbon">
        {open === 'carbon' && (
          <div className={DRAWER} data-collab-mindcraft-drawer="carbon">
            <div className="text-[11px] font-black uppercase tracking-[0.18em] text-amber-200/80">Carbon: people today</div>
            {!stats ? <div className="mt-2 text-white/55">{NONE}</div> : (
              <>
                <table className="mt-2 w-full text-left">
                  <thead className="text-[11px] uppercase tracking-wider text-white/45"><tr><th className="py-1 pr-2">Person</th><th className="pr-2">Own time</th><th>Agents net</th></tr></thead>
                  <tbody>
                    {stats.users.map(u => (
                      <tr key={u.user} className="border-t border-white/10"><td className="py-1 pr-2">{u.user}</td><td className="pr-2 tabular-nums">{clock(u.carbonMin)}</td><td className="tabular-nums">{clock(u.siliconNetMin)}</td></tr>
                    ))}
                  </tbody>
                </table>
                <div className="mt-3 text-[11px] font-black uppercase tracking-[0.18em] text-amber-200/80">Today&rsquo;s leaderboard</div>
                <table className="mt-1 w-full text-left">
                  <thead className="text-[11px] uppercase tracking-wider text-white/45"><tr><th className="py-1 pr-2">#</th><th className="pr-2">Person</th><th>Total</th></tr></thead>
                  <tbody>
                    {stats.leaderboard.map(row => (
                      <tr key={`${row.rank}-${row.user}`} className="border-t border-white/10"><td className="py-1 pr-2 font-bold">{row.rank}</td><td className="pr-2">{row.user}</td><td className="tabular-nums font-bold">{clock(row.score)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </div>
        )}
        <button type="button" onClick={() => toggle('carbon')} className={`${BUTTON} border-amber-200/30 bg-amber-950/60 text-amber-50`} data-collab-mindcraft-button="carbon">
          <div className="text-[10px] font-black uppercase tracking-[0.18em] text-amber-200/80">Mindcraft · Carbon</div>
          <div className="text-[15px] font-bold tabular-nums">{stats ? `${clock(carbonTotal)} · ${stats.users.length} people` : 'people'}</div>
        </button>
      </div>
      <div className="pointer-events-none fixed bottom-3 right-3 z-[calc(var(--z-hud)_+_10)] flex flex-col items-end max-[700px]:bottom-auto max-[700px]:top-[calc(var(--oasis-mobile-top-right-clear,60px)_+_4px)]" data-collab-mindcraft="silicon">
        {open === 'silicon' && (
          <div className={DRAWER} data-collab-mindcraft-drawer="silicon">
            <div className="text-[11px] font-black uppercase tracking-[0.18em] text-purple-200/80">Silicon: every agent</div>
            {!stats ? <div className="mt-2 text-white/55">{NONE}</div> : stats.agents.length === 0 ? <div className="mt-2 text-white/55">No agent work on the board yet today.</div> : (
              <table className="mt-2 w-full text-left">
                <thead className="text-[11px] uppercase tracking-wider text-white/45"><tr><th className="py-1 pr-2">Agent</th><th className="pr-2">Owner</th><th>Net</th></tr></thead>
                <tbody>
                  {stats.agents.map(a => (
                    <tr key={`${a.owner}/${a.name}`} className="border-t border-white/10"><td className="py-1 pr-2">{a.name}</td><td className="pr-2">{a.owner}</td><td className="tabular-nums">{clock(a.netSec / 60)}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
        <button type="button" onClick={() => toggle('silicon')} className={`${BUTTON} border-purple-200/30 bg-purple-950/60 text-purple-50`} data-collab-mindcraft-button="silicon">
          <div className="text-[10px] font-black uppercase tracking-[0.18em] text-purple-200/80">Mindcraft · Silicon</div>
          <div className="text-[15px] font-bold tabular-nums">{stats ? `${clock(siliconTotal)} · ${stats.agents.length} agents` : 'agents'}</div>
        </button>
      </div>
    </>
  )
}
