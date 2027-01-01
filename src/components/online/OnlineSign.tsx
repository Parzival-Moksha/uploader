'use client'

// Transient travel status while entering an online world or returning local.
// The always-present arrived Online HUD badge (map name + "Just you" + "Go Local") is banned;
// once arrived, OnlineSign renders nothing and Settings / Go Local live inside World -> Online Worlds.
import { useEffect, useState } from 'react'
import { useKitStyle } from '@/components/ui-kit'
import { useCollabSession } from '@/lib/collab/collab-session'
import { cleanText } from './online-forms'
import { useOnlineUI, type OnlineUI } from './online-ui'

export function whoIsHere(names: readonly string[], hidden: number): string {
  const shown = names.slice(0, 2).map(name => cleanText(name, 20) || 'Guest')
  const more = names.length - shown.length + hidden
  if (!shown.length) return more ? `${more} hidden` : 'Just you'
  return shown.join(', ') + (more ? ` and ${more} more` : '')
}

/**
 * Desktop: beside the button rail, left of the middle (warnings, dictation). Phone: right of the rail, under the row of
 * Menu, vitals and Fullscreen and under the quest card; stick and action buttons are at the bottom.
 */
const PHONE_TOP_PX = 124
const PLACE = 'pointer-events-none fixed z-[calc(var(--z-hud)_+_4)] left-[10.25rem] top-4 flex max-w-[min(340px,calc(100vw-11.5rem))] select-none'
  + ' max-[700px]:left-[116px] max-[700px]:right-2 max-[700px]:top-[calc(var(--oasis-mobile-top-right-clear,60px)_+_64px)] max-[700px]:max-w-none'
  + ' [@media(max-height:480px)_and_(pointer:coarse)]:top-[calc(var(--oasis-mobile-top-right-clear,60px)_+_64px)]'

export function phoneSignTopForWarning(warningBottom: number | null): number | undefined {
  if (warningBottom === null || !Number.isFinite(warningBottom)) return undefined
  const needed = Math.ceil(warningBottom) + 8
  return needed > PHONE_TOP_PX ? needed : undefined
}

export function OnlineSign() {
  const ui = useOnlineUI()
  return ui ? <Sign ui={ui} /> : null
}

function Sign({ ui }: { ui: OnlineUI }) {
  const kit = useKitStyle()
  const restoring = useCollabSession(s => s.restoringLocal)
  const visible = Boolean(ui.going || restoring)
  const [phoneTop, setPhoneTop] = useState<number | undefined>(undefined)

  // On phone, a tall connection warning at top 60 px (e.g. Engine offline) can extend past 124 px; step below it.
  useEffect(() => {
    if (!visible) { setPhoneTop(undefined); return }
    const measure = () => {
      const phone = window.innerWidth <= 700 || (window.innerHeight <= 480 && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches)
      const warning = phone ? document.querySelector('[data-connection-warning]') : null
      const rect = warning ? warning.getBoundingClientRect() : null
      const next = rect && rect.height > 0 ? phoneSignTopForWarning(rect.bottom) : undefined
      setPhoneTop(prev => (prev === next ? prev : next))
    }
    measure()
    const timer = window.setInterval(measure, 400)
    window.addEventListener('resize', measure)
    return () => { window.clearInterval(timer); window.removeEventListener('resize', measure) }
  }, [visible])

  if (!visible) return null
  const line = restoring ? 'Returning to your local world…' : `Going to ${cleanText(ui.going || 'the online world', 64)}…`
  return (
    <div className={PLACE} style={phoneTop !== undefined ? { top: phoneTop } : undefined} data-online-sign={restoring ? 'returning' : 'going'}>
      <div data-kit-style={kit} className="kit-panel min-w-0 items-center gap-3 px-3 py-1.5" style={{ flexDirection: 'row' }}>
        <span role="status" className="min-w-0 truncate text-[13px] font-semibold">{line}</span>
      </div>
    </div>
  )
}
