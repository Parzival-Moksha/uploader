'use client'

// ░▒▓ OASIS VR HOST — Lightweight WebXR support probe that lazy-loads OasisVR only when needed ▓▒░
// Non-XR desktop, mobile, and automated browsers run the exact same checkVRSupport() probe
// (respecting vrCheckSkipped) and drive VREntryButton without downloading the 2,200-line OasisVR
// rig and its 37 VR modules. Once a headset is detected (on boot or via "Check again"), OasisVR
// mounts immediately and takes over enter/exit/check and the XR loop. If the VR chunk fails to
// load, we never auto-loop: show the notice once and wait for the user's explicit "Check again".

import { useCallback, useEffect, useRef, useState } from 'react'
import { isProbablyMobileDevice } from '@/lib/mobile-controls'
import { useIsHostedOasis } from '@/lib/oasis-mode-client'
import { getCachedQuestXrSupport } from '@/lib/quest-lite'
import { checkVRSupport, useOasisVR, vrHeadsetHere } from '@/lib/vr-state'
import { createLazyPanel } from '../forge/lazy-panels'

const LazyOasisVR = createLazyPanel(
  () => import('./OasisVR').then((m) => m.OasisVR),
  { label: 'VR rig' },
)

export function OasisVRHost() {
  const hosted = useIsHostedOasis()
  const [loadVr, setLoadVr] = useState(false)
  const autoProbedRef = useRef(false)

  useEffect(() => {
    autoProbedRef.current = false
  }, [hosted])

  useEffect(() => {
    if (loadVr) return
    let disposed = false
    let checkingSupport = false
    const check = async (allowCached = false) => {
      if (disposed || checkingSupport) return
      checkingSupport = true
      if (allowCached) {
        const cached = getCachedQuestXrSupport()
        if (cached.checked && cached.supported !== null) {
          const available = vrHeadsetHere({
            supported: cached.supported,
            userAgent: navigator.userAgent,
            mobile: isProbablyMobileDevice(),
          })
          checkingSupport = false
          if (disposed) return
          useOasisVR.setState({
            available,
            checking: false,
            message: available
              ? 'Clear your play area, then enter VR.'
              : hosted
                ? 'No immersive headset is available to this browser. Reopen this page in your headset browser.'
                : 'No immersive headset is available to this browser.',
          })
          if (available) setLoadVr(true)
          return
        }
      }
      useOasisVR.setState({ checking: true, message: 'Checking for a VR headset…' })
      const result = await checkVRSupport({
        secure: window.isSecureContext,
        xr: navigator.xr,
        userAgent: navigator.userAgent,
        mobile: isProbablyMobileDevice(),
        hosted,
      })
      checkingSupport = false
      if (disposed) return
      useOasisVR.setState({ ...result, checking: false })
      if (result.available) setLoadVr(true)
    }
    const manualCheck = () => check(false)
    useOasisVR.setState({ check: manualCheck })
    if (!autoProbedRef.current) {
      autoProbedRef.current = true
      void check(true)
    }
    return () => {
      disposed = true
      if (useOasisVR.getState().check === manualCheck) {
        useOasisVR.setState({ check: null })
      }
    }
  }, [hosted, loadVr])

  const handleLazyError = useCallback(() => {
    setLoadVr(false)
    useOasisVR.setState({
      available: false,
      checking: false,
      message: 'VR could not load. Press Check again or reload the page.',
    })
  }, [])

  return loadVr ? <LazyOasisVR onLazyError={handleLazyError} /> : null
}
