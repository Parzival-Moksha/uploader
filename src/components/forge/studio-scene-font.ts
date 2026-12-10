'use client'

import { useEffect, useState } from 'react'

let fontLoad: Promise<boolean> | null = null
/** Register the already-bundled face; no remote font or installation. */
export function loadStudioSceneFont(): Promise<boolean> {
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') return Promise.resolve(false)
  if (!fontLoad) {
    const base = process.env.NEXT_PUBLIC_BASE_PATH || ''
    const font = new FontFace('Inter', `url("${base}/fonts/inter-latin-700.woff") format("woff")`, { weight: '700', style: 'normal' })
    fontLoad = font.load().then(face => { document.fonts.add(face); return true }).catch(() => false)
  }
  return fontLoad
}

export function useStudioSceneFont(): boolean {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let active = true
    void loadStudioSceneFont().then(loaded => { if (active) setReady(loaded) })
    return () => { active = false }
  }, [])
  return ready
}
