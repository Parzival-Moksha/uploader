'use client'

// ░▒▓ LEVEL UP — the banner (Hipster, 14 Dec: the owner's phone playtest: a crisp 2-second LEVEL UP in the middle of the screen) ▓▒░
// Shown when a level higher than any seen before arrives (src/lib/level-watch.ts), after the first profile read, from
// any side: an XP award, a quest's XP, the vitals, a profile change. No new backend event. It plays the level-up cue
// exactly once (this is the only caller; useXp no longer draws its own celebration). Never takes a tap (pointer-events
// none), sits over the world and under the windows' notice layer, 2 seconds, then gone. With reduced motion: no burst,
// no spin, a plain fade.

import { useEffect, useRef, useState } from 'react'
import { GAME_HUD_TEXT } from '@/components/forge/GameKeycap'
import { confirmedLevelOfDetail, createLevelWatch, levelOfDetail, LEVEL_UP_MS } from '@/lib/level-watch'
import { readProfile } from '@/lib/profile-client'
import { playLevelUpSound } from '@/lib/sound-moments'
import { whenNotFilming } from '@/lib/film-mode'

const GOLD = '#f5c96a'
const SPARKS = 14

interface Banner { key: number; level: number }

export function LevelUpBanner() {
  const [banner, setBanner] = useState<Banner | null>(null)
  const counter = useRef(0)

  useEffect(() => {
    if (typeof window === 'undefined') return
    const watch = createLevelWatch()
    let alive = true
    let timer: number | undefined
    // Film mode: after it, and only the highest level reached meanwhile.
    let cancelWait = () => {}
    const celebrate = (level: number | null) => {
      if (level === null || !alive) return
      cancelWait()
      cancelWait = whenNotFilming(() => show(level))
    }
    const show = (level: number) => {
      counter.current += 1
      playLevelUpSound()
      setBanner({ key: counter.current, level })
      window.clearTimeout(timer)
      // It ends with its own animation; this is only the fallback if no animation runs.
      timer = window.setTimeout(() => setBanner(null), LEVEL_UP_MS + 400)
    }
    const read = async (fresh: boolean) => {
      try {
        const profile = await readProfile<{ level?: unknown }>(fresh)
        if (!alive || !profile) return
        celebrate(watch.fromProfile(profile.level))
      } catch { /* the next event reads again */ }
    }
    void read(false)
    const onEvent = (event: Event) => {
      const detail = (event as CustomEvent).detail
      // An award that says it levelled the player up shows at once, whatever the profile read says.
      const sure = confirmedLevelOfDetail(detail)
      if (sure !== null) { celebrate(watch.confirmed(sure)); return }
      const level = levelOfDetail(detail)
      if (level !== null) { celebrate(watch.seen(level)); return }
      // An event without a level (a bare XP number, a profile change): the profile says.
      void read(true)
    }
    const names = ['oasis:xp-awarded', 'oasis:quest-xp', 'oasis:player-vitals', 'oasis:profile-updated']
    for (const name of names) window.addEventListener(name, onEvent)
    return () => {
      alive = false
      cancelWait()
      window.clearTimeout(timer)
      for (const name of names) window.removeEventListener(name, onEvent)
    }
  }, [])

  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  if (!banner) return null
  return (
    <div
      className="pointer-events-none fixed inset-0 flex items-center justify-center"
      style={{ zIndex: 'calc(var(--z-notice) + 6)' }}
      data-level-up={banner.level}
      aria-live="polite"
    >
      <style>{`@keyframes oasisLvlPop{0%{transform:scale(.55);opacity:0}14%{transform:scale(1.1);opacity:1}24%{transform:scale(1)}80%{transform:scale(1);opacity:1}100%{transform:scale(1.04) translateY(-10px);opacity:0}}
@keyframes oasisLvlFade{0%{opacity:0}15%{opacity:1}80%{opacity:1}100%{opacity:0}}
@keyframes oasisLvlRays{0%{transform:rotate(0) scale(.4);opacity:0}15%{opacity:.85}100%{transform:rotate(50deg) scale(1.15);opacity:0}}
@keyframes oasisLvlSpark{0%{transform:translate(-50%,-50%) rotate(var(--a)) translateX(0) scale(1);opacity:1}100%{transform:translate(-50%,-50%) rotate(var(--a)) translateX(var(--d)) scale(.2);opacity:0}}`}</style>
      <div
        key={banner.key}
        className="relative flex flex-col items-center"
        style={{ animation: `${reduced ? 'oasisLvlFade' : 'oasisLvlPop'} ${LEVEL_UP_MS}ms ease-out forwards`, transform: 'translateY(-6vh)', opacity: 0 }}
        onAnimationEnd={event => { if (event.target === event.currentTarget) setBanner(null) }}
      >
        {!reduced && (
          <>
            <div
              data-level-up-rays
              className="absolute left-1/2 top-1/2"
              style={{
                width: 'min(86vw, 520px)', height: 'min(86vw, 520px)', marginLeft: 'calc(min(86vw, 520px) / -2)', marginTop: 'calc(min(86vw, 520px) / -2)',
                background: `repeating-conic-gradient(from 0deg, ${GOLD}66 0deg 6deg, transparent 6deg 24deg)`,
                WebkitMaskImage: 'radial-gradient(circle, #000 0%, transparent 68%)', maskImage: 'radial-gradient(circle, #000 0%, transparent 68%)',
                animation: `oasisLvlRays ${LEVEL_UP_MS}ms ease-out forwards`, opacity: 0,
              }}
            />
            {Array.from({ length: SPARKS }, (_, i) => (
              <span
                key={i}
                data-level-up-spark
                className="absolute left-1/2 top-1/2 block rounded-full"
                style={{
                  width: i % 3 === 0 ? 7 : 4, height: i % 3 === 0 ? 7 : 4, background: i % 2 ? '#fff6d6' : GOLD, boxShadow: `0 0 8px ${GOLD}`,
                  ['--a' as string]: `${Math.round((360 / SPARKS) * i + (i % 2 ? 9 : 0))}deg`,
                  ['--d' as string]: `${110 + (i % 4) * 26}px`,
                  animation: `oasisLvlSpark ${900 + (i % 3) * 140}ms cubic-bezier(.2,.7,.3,1) ${60 + (i % 5) * 20}ms forwards`, opacity: 0,
                }}
              />
            ))}
          </>
        )}
        <div
          className="relative rounded-[6px] px-8 py-3 text-center max-[700px]:px-5"
          style={{
            background: 'linear-gradient(180deg, rgba(34,22,8,.92), rgba(14,9,4,.92))',
            border: `2px solid ${GOLD}`,
            boxShadow: `0 0 28px ${GOLD}66, inset 0 0 0 1px #000, inset 0 0 18px rgba(245,201,106,.18)`,
          }}
        >
          <div data-level-up-title className="text-[26px] font-black uppercase max-[700px]:text-[20px]" style={{ ...GAME_HUD_TEXT, color: GOLD, letterSpacing: '0.34em', paddingLeft: '0.34em', textShadow: `0 0 14px ${GOLD}aa, 0 2px 0 #000` }}>Level up</div>
          <div data-level-up-level className="mt-0.5 text-[40px] font-black leading-none max-[700px]:text-[32px]" style={{ ...GAME_HUD_TEXT, color: '#fff6d6', textShadow: `0 0 18px ${GOLD}, 0 2px 0 #000` }}>Level {banner.level}</div>
        </div>
      </div>
    </div>
  )
}
