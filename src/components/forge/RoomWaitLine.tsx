'use client'
// The one line while this page waits for its place in the world's room (src/lib/room-rejoin.ts). It comes after two
// seconds of seeing the world without the others and goes by itself once they are here. Nothing to press, never in the way.

import { useEffect, useRef, useState } from 'react'
import { useKitStyle } from '@/components/ui-kit'
import { ROOM_WAIT_TEXT, roomWaitLineShown, useRoomWait } from '@/lib/room-rejoin'

/** A loading picture or a trip through a gate covers the world: those say what is going on themselves. */
const covered = () => Boolean(document.querySelector('.oasis-intro, [data-portal-transition-overlay]'))

export function RoomWaitLine() {
  const waiting = useRoomWait(s => s.worldId !== null && !s.quiet)
  const worldId = useRoomWait(s => s.worldId)
  const kit = useKitStyle()
  const [shown, setShown] = useState(false)
  const shownAt = useRef<number | null>(null)

  useEffect(() => {
    if (!waiting && shownAt.current === null) return
    let inViewSince: number | null = null
    const look = () => {
      const now = Date.now()
      if (covered()) { inViewSince = null; shownAt.current = null; setShown(false); return }
      inViewSince ??= now
      const show = roomWaitLineShown(now, waiting, inViewSince, shownAt.current)
      if (show) shownAt.current ??= now
      else shownAt.current = null
      setShown(show)
      if (!show && !waiting) window.clearInterval(timer)
    }
    const timer = window.setInterval(look, 200)
    look()
    return () => window.clearInterval(timer)
  }, [waiting, worldId])

  if (!shown) return null
  return (
    <div
      data-room-wait
      data-kit-style={kit}
      data-compact
      role="status"
      // Desktop: between the spell button and the notices. Phone: under the rail's last button, over the player's head.
      className="kit-panel pointer-events-none fixed left-1/2 top-[112px] z-[var(--z-hud,40)] w-max max-w-[min(420px,86vw)] -translate-x-1/2 px-4 py-2 text-center text-[13px] leading-snug max-[700px]:top-[36%]"
    >
      {ROOM_WAIT_TEXT}
    </div>
  )
}
