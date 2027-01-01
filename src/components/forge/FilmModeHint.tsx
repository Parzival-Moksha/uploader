'use client'

// The one line Film mode shows itself (lib/film-mode.ts): for two seconds after it starts, the key that brings everything
// back, so nobody is lost in an empty screen (Anorakdev, 1 Jan 2027). Then nothing.

import { useEffect, useState } from 'react'
import { controlCode, keyShort } from '@/lib/controls/keybindings'
import { useFilmMode } from '@/lib/film-mode'

export const FILM_HINT_MS = 2000

export function FilmModeHint() {
  const filming = useFilmMode()
  return filming ? <Line /> : null
}

function Line() {
  const [shown, setShown] = useState(true)
  useEffect(() => {
    const timer = window.setTimeout(() => setShown(false), FILM_HINT_MS)
    return () => window.clearTimeout(timer)
  }, [])
  if (!shown) return null
  return (
    <div
      data-film-keep=""
      data-film-hint=""
      role="status"
      className="pointer-events-none fixed bottom-6 left-1/2 z-[var(--z-notice)] -translate-x-1/2 select-none whitespace-nowrap text-[13px] text-white/85 [text-shadow:0_1px_3px_#000,0_0_8px_#000]"
    >
      {keyShort(controlCode('film-mode'))} brings everything back
    </div>
  )
}
