'use client'

// ░▒▓ FIRST QUESTS — the reward moment (Hipster; the owner, 30 Nov: "not confetti, something more cyber, more lightning,
// something powerful") ▓▒░
// When a quest's XP is booked (Battlemage's window event oasis:quest-xp { id, xp, total, level, leveledUp }, about
// 100-300 ms after the tick), a bolt strikes from the quest tracker down to the player's body, the screen flickers once,
// and "+60 XP" counts up in gold under the tracker, with "Level 2" when a level was reached. Under 1.5 s, one crack of
// lightning (the shipped el-lightning-impact), nothing to click, never blocks input (pointer-events none). With reduced
// motion: no bolt and no flicker, only the line.
// 4 Dec (the owner's install film, 16:20: 'it should show which objective was achieved... I saw none of that'): the quest
// finished while his Character window was open, and the strike was drawn under every window. It is on the notice layer
// now, above them all, and names the quest over the number.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useIsMobileOasis } from '@/components/forge/MobileOasisControls'
import { GAME_HUD_TEXT } from '@/components/forge/GameKeycap'
import { useAudioManager } from '@/lib/audio-manager'
import { whenNotFilming } from '@/lib/film-mode'
import { questCopy } from '@/lib/first-quests/copy'
import { QUEST_XP_STRIKE_SOUND_URL } from '@/lib/first-quests/audio'
import type { QuestId } from '@/lib/first-quests/state'

const GOLD = '#f5c96a'
const CYAN = '#3ef3e0'
const STRIKE_MS = 1400

interface Strike { key: number; xp: number; level: number; leveledUp: boolean; seed: number; title: string | null }

/** A jagged bolt from a to b: a few kinks off the straight line, the middle ones wildest. */
function boltPath(ax: number, ay: number, bx: number, by: number, seed: number): string {
  let s = seed
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647 }
  const steps = 9
  const dx = bx - ax, dy = by - ay
  const len = Math.hypot(dx, dy) || 1
  const nx = -dy / len, ny = dx / len
  const points: string[] = [`M ${ax.toFixed(1)} ${ay.toFixed(1)}`]
  for (let i = 1; i < steps; i++) {
    const t = i / steps
    const off = (rnd() - 0.5) * 2 * Math.sin(Math.PI * t) * Math.min(70, len * 0.09)
    points.push(`L ${(ax + dx * t + nx * off).toFixed(1)} ${(ay + dy * t + ny * off).toFixed(1)}`)
  }
  points.push(`L ${bx.toFixed(1)} ${by.toFixed(1)}`)
  return points.join(' ')
}

function useCountUp(target: number, run: number): number {
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!target) return
    const start = performance.now()
    let raf = 0
    // performance.now(), not the frame's own timestamp: that can be earlier than `start`, which read "+-3 XP"
    // on the first frames (the 30 Nov stills).
    const tick = () => {
      const t = Math.max(0, Math.min(1, (performance.now() - start) / 450))
      setN(Math.round(target * (1 - Math.pow(1 - t, 3))))
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    setN(0)
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, run])
  return n
}

/** The finished quest's name, from its id (first quests only; an academy skill's id has none). */
function questTitle(id: unknown): string | null {
  if (typeof id !== 'string' || id.startsWith('academy-')) return null
  try { return questCopy(id as QuestId).title || null } catch { return null }
}

export function QuestXpStrike() {
  const [strike, setStrike] = useState<Strike | null>(null)
  const mobile = useIsMobileOasis()
  const counter = useRef(0)

  useEffect(() => {
    let timer: number | undefined
    // Film mode: after it, and only the last one.
    let cancelWait = () => {}
    const onXp = (event: Event) => {
      cancelWait()
      cancelWait = whenNotFilming(() => strikeNow(event))
    }
    const strikeNow = (event: Event) => {
      const d = (event as CustomEvent<{ id?: unknown; xp?: unknown; level?: unknown; leveledUp?: unknown; replay?: unknown }>).detail || {}
      const xp = typeof d.xp === 'number' && Number.isFinite(d.xp) ? Math.max(0, Math.round(d.xp)) : 0
      // A replay books no XP (Battlemage, e9eb40e2): the bolt still strikes, without a number.
      if (!xp && d.replay !== true) return
      counter.current += 1
      setStrike({ key: counter.current, xp, level: typeof d.level === 'number' ? d.level : 0, leveledUp: d.leveledUp === true, seed: 1 + Math.floor(Math.random() * 2147483000), title: questTitle(d.id) })
      try { useAudioManager.getState().playUrl(QUEST_XP_STRIKE_SOUND_URL, 0.8) } catch { /* a sound never breaks the moment */ }
      window.clearTimeout(timer)
      // It ends with its own animation (below); this is only the fallback if no animation runs.
      timer = window.setTimeout(() => setStrike(null), STRIKE_MS + 2500)
    }
    window.addEventListener('oasis:quest-xp', onXp)
    return () => { window.removeEventListener('oasis:quest-xp', onXp); cancelWait(); window.clearTimeout(timer) }
  }, [])

  const count = useCountUp(strike?.xp ?? 0, strike?.key ?? 0)
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

  const geometry = useMemo(() => {
    if (!strike || typeof window === 'undefined') return null
    const w = window.innerWidth, h = window.innerHeight
    // From the tracker (top right on a desktop, top centre on a phone) down to about where the body stands.
    const start = mobile ? { x: 116 + (w - 124) / 2, y: 110 } : { x: w - 168 - 150, y: 150 }
    // About where the body stands with the walking camera (a little lower than the middle).
    const end = { x: w * 0.47, y: h * 0.66 }
    return { w, h, main: boltPath(start.x, start.y, end.x, end.y, strike.seed), fork: boltPath(start.x, start.y, (start.x + end.x) / 2 + (mobile ? 60 : -40), start.y + (end.y - start.y) * 0.55, strike.seed + 7) }
  }, [strike, mobile])

  if (!strike) return null
  return (
    <div className="pointer-events-none fixed inset-0" style={{ zIndex: 'calc(var(--z-notice) + 5)' }} data-quest-xp-strike={strike.xp} aria-hidden
      onAnimationEnd={event => { if (event.animationName === 'oasisXpLine' || (strike.xp === 0 && event.animationName === 'oasisXpFlash')) setStrike(null) }}>
      <style>{`@keyframes oasisXpBolt{0%{stroke-dashoffset:1;opacity:1}18%{stroke-dashoffset:0;opacity:1}40%{opacity:.25}48%{opacity:1}100%{stroke-dashoffset:0;opacity:0}}
@keyframes oasisXpFlash{0%{opacity:0}10%{opacity:.16}22%{opacity:0}30%{opacity:.08}100%{opacity:0}}
@keyframes oasisXpLine{0%{transform:translateY(6px) scale(.9);opacity:0}15%{transform:translateY(0) scale(1.08);opacity:1}30%{transform:scale(1)}80%{opacity:1}100%{opacity:0}}`}</style>
      {!reduced && geometry && (
        <>
          <div className="absolute inset-0" style={{ background: `radial-gradient(circle at 50% 60%, ${CYAN}55, transparent 60%)`, animation: `oasisXpFlash ${STRIKE_MS}ms ease-out forwards` }} />
          <svg key={strike.key} className="absolute inset-0" width={geometry.w} height={geometry.h} viewBox={`0 0 ${geometry.w} ${geometry.h}`}>
            <defs>
              <filter id="oasis-xp-glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="5" /></filter>
            </defs>
            {[geometry.main, geometry.fork].map((d, i) => (
              <g key={i} style={{ animation: `oasisXpBolt ${i ? 700 : 900}ms ease-out ${i ? 60 : 0}ms forwards`, opacity: 0 }}>
                {/* A dark halo first, so the bolt reads on bright sand and snow too (the 30 Nov phone still). */}
                <path d={d} pathLength={1} strokeDasharray="1" fill="none" stroke="#06223f" strokeOpacity={0.55} strokeWidth={i ? 12 : 22} filter="url(#oasis-xp-glow)" strokeLinejoin="round" />
                <path d={d} pathLength={1} strokeDasharray="1" fill="none" stroke={CYAN} strokeWidth={i ? 8 : 14} filter="url(#oasis-xp-glow)" strokeLinejoin="round" />
                <path d={d} pathLength={1} strokeDasharray="1" fill="none" stroke={CYAN} strokeWidth={i ? 2.5 : 5} strokeLinejoin="round" />
                <path d={d} pathLength={1} strokeDasharray="1" fill="none" stroke="#ffffff" strokeWidth={i ? 1.4 : 2.6} strokeLinejoin="round" />
              </g>
            ))}
          </svg>
        </>
      )}
      {strike.xp > 0 && <div
        key={`line-${strike.key}`}
        className="absolute flex flex-col items-end gap-0.5 max-[700px]:items-center"
        style={{ ...(mobile ? { left: 116 + (typeof window === 'undefined' ? 0 : (window.innerWidth - 124) / 2), top: 178, transform: 'translateX(-50%)' } : { right: 178, top: 170 }), animation: `oasisXpLine ${STRIKE_MS}ms ease-out forwards` }}
      >
        {strike.title && <span data-quest-done-title className="text-[12px] font-black uppercase tracking-[0.14em]" style={{ ...GAME_HUD_TEXT, color: CYAN, textShadow: `0 0 10px ${CYAN}88, 0 1px 0 #000, 0 0 3px #000` }}>Quest done · {strike.title}</span>}
        <span className="text-[22px] font-black" style={{ ...GAME_HUD_TEXT, color: GOLD, textShadow: `0 0 12px ${GOLD}aa, 0 1px 0 #000, 0 0 3px #000` }}>+{count} XP</span>
        {strike.leveledUp && strike.level > 0 && (
          <span className="text-[13px] font-black" style={{ ...GAME_HUD_TEXT, color: CYAN, letterSpacing: '0.2em', textShadow: `0 0 10px ${CYAN}, 0 1px 0 #000` }}>Level {strike.level}</span>
        )}
      </div>}
    </div>
  )
}
