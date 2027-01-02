'use client'

// The browser's own "install this as an app" (Chrome, Edge, Brave), for the two places that offer it: the first visit
// (WelcomeConnections) and Settings > Misc. LocalServiceWorkerGuard keeps the browser's event; this shows its dialog.

import { useEffect, useState } from 'react'
import { INSTALL_STATE_EVENT, isLocalHost } from './LocalServiceWorkerGuard'

export function inAppWindow(): boolean {
  return typeof window !== 'undefined' && (window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: window-controls-overlay)').matches)
}

export function useAppWindow() {
  const [, setTick] = useState(0)
  const [outcome, setOutcome] = useState<'accepted' | 'dismissed' | null>(null)
  useEffect(() => {
    const bump = () => setTick(n => n + 1)
    window.addEventListener(INSTALL_STATE_EVENT, bump)
    bump()
    return () => window.removeEventListener(INSTALL_STATE_EVENT, bump)
  }, [])
  const here = typeof window !== 'undefined' && isLocalHost(window.location.hostname)
  const prompt = here ? window.__oasisInstallPrompt : null
  const install = async () => {
    if (!prompt) return
    await prompt.prompt()
    const choice = await prompt.userChoice.catch(() => null)
    window.__oasisInstallPrompt = null
    setOutcome(choice?.outcome === 'accepted' ? 'accepted' : 'dismissed')
  }
  return { here, installed: here && inAppWindow(), canInstall: Boolean(prompt), install, outcome }
}
