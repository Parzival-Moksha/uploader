'use client'

// Puts the Smooth UI setting on the page (html[data-smooth-ui]) so CSS-only folds (<details>, the grid rolls, the unroll
// animation) follow it too: globals.css switches their transitions off when it reads "off". Draws nothing.

import { useEffect } from 'react'
import { useSmoothUi } from '@/lib/use-graphics-prefs'

export function SmoothUiFlag() {
  const smooth = useSmoothUi()
  useEffect(() => {
    document.documentElement.dataset.smoothUi = smooth ? 'on' : 'off'
  }, [smooth])
  return null
}
