'use client'

// The one sign that says "online", for as long as the player stands in an online world: its name, who is there, the way back.
import { KitChip, useKitStyle } from '@/components/ui-kit'
import { useCollabSession } from '@/lib/collab/collab-session'
import { cleanText } from './online-forms'
import { openOnlineWorlds, useOnlineAction, useOnlineUI, type OnlineUI } from './online-ui'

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
const PLACE = 'pointer-events-none fixed z-[calc(var(--z-hud)_+_4)] left-[10.25rem] top-4 flex max-w-[min(340px,calc(100vw-11.5rem))] select-none'
  + ' max-[700px]:left-[116px] max-[700px]:right-2 max-[700px]:top-[124px] max-[700px]:max-w-none'
  + ' [@media(max-height:480px)_and_(pointer:coarse)]:top-[124px]'

export function OnlineSign() {
  const ui = useOnlineUI()
  return ui ? <Sign ui={ui} /> : null
}

function Sign({ ui }: { ui: OnlineUI }) {
  const kit = useKitStyle()
  const controls = useOnlineAction(ui)
  const online = useCollabSession(s => s.role === 'online')
  const restoring = useCollabSession(s => s.restoringLocal)
  const seats = useCollabSession(s => s.seats)
  const hidden = useCollabSession(s => s.hiddenSeats)
  if (!ui.going && !online && !restoring) return null
  const there = online && !ui.going && ui.room
  const line = restoring ? 'Returning to your local world…' : `Going to ${cleanText(ui.going || 'the online world', 64)}…`
  return (
    <div className={PLACE} data-online-sign={restoring ? 'returning' : there ? 'in' : 'going'}>
      <div data-kit-style={kit} className="kit-panel min-w-0 items-center gap-3 px-3 py-1.5" style={{ flexDirection: 'row' }}>
        {there ? <>
          <button type="button" className="pointer-events-auto min-w-0 text-left" title="Who is here, invites and settings" onClick={openOnlineWorlds}>
            <strong className="block truncate text-[13px]">
              <span aria-hidden="true" className="mr-1.5 inline-block h-2 w-2 rounded-full bg-emerald-400" />{cleanText(there.name, 64)}
            </strong>
            <span className="block truncate text-[12px] opacity-85">{whoIsHere(seats.map(s => s.name), hidden)}</span>
          </button>
          <KitChip className="pointer-events-auto shrink-0 max-[700px]:min-h-[44px]" disabled={controls.busy}
            onClick={() => void controls.send({ type: 'go-local' })}>Go Local</KitChip>
        </> : <span role="status" className="min-w-0 truncate text-[13px] font-semibold">{line}</span>}
      </div>
    </div>
  )
}
