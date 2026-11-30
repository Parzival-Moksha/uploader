'use client'

import { create } from 'zustand'

interface VRState {
  active: boolean
  available: boolean
  checking: boolean
  message: string
  enter: (() => Promise<void>) | null
}

export const useOasisVR = create<VRState>(() => ({
  active: false, available: false, checking: true,
  message: 'Checking for a VR headset…', enter: null,
}))

/**
 * A headset is here (the owner, 28 Nov, scanning the talk's QR with his phone: "this weird popup telling me that headset
 * detected... we don't need that"): the browser says immersive VR is supported, and it is a headset's browser (Quest,
 * Pico, Wolvic) or not a phone. On a phone "supported" means the phone itself (Android's Cardboard), not a headset.
 */
const HEADSET_BROWSER = /OculusBrowser|\bQuest\b|\bPico\b|Wolvic/i
export function vrHeadsetHere({ supported, userAgent, mobile }: { supported: boolean; userAgent: string; mobile: boolean }): boolean {
  if (!supported) return false
  if (HEADSET_BROWSER.test(userAgent)) return true
  return !mobile
}

export const VR_LINK_CHECK = 'Launch Link on the headset, check that Meta Horizon Link is the active OpenXR runtime on the PC, then restart Chrome or Edge.'

export function vrFailureMessage(error: unknown, checkingSupport = false): string {
  const name = error instanceof Error || error instanceof DOMException ? error.name : ''
  switch (name) {
    case 'SecurityError':
    case 'NotAllowedError':
      return 'The browser blocked immersive VR. Open Oasis in its own foreground tab, click Enter VR yourself, and allow VR access if prompted. Check site permissions if you previously blocked access.'
    case 'NotSupportedError':
      return 'The browser cannot start this VR mode. ' + VR_LINK_CHECK
    case 'InvalidStateError':
      return 'The browser cannot start a new VR session right now. Exit VR in any other tab or app, bring Oasis to the front, and try again.'
    case 'AbortError':
    case 'OperationError':
    case 'NotReadableError':
      return 'VR was interrupted or the headset could not start. Reconnect Link and try Enter VR again.'
    default:
      return (checkingSupport ? 'The browser could not check for a headset. ' : 'VR did not start. ') + VR_LINK_CHECK
  }
}
