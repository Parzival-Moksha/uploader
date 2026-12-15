'use client'

import { create } from 'zustand'

interface VRState {
  active: boolean
  available: boolean
  checking: boolean
  message: string
  enter: (() => Promise<void>) | null
  /** Ends the running immersive session from the desktop page (the owner had to put the headset back on to press Exit VR). */
  exit: (() => Promise<void>) | null
  check: (() => Promise<void>) | null
}

export const useOasisVR = create<VRState>(() => ({
  active: false, available: false, checking: true,
  message: 'Checking for a VR headset…', enter: null, exit: null, check: null,
}))

/**
 * A headset is here (the owner, 28 Nov, scanning the talk's QR with his phone: "this weird popup telling me that headset
 * detected... we don't need that"): the browser says immersive VR is supported, and it is a headset's browser (Quest,
 * Pico, Wolvic) or not a phone. On a phone "supported" means the phone itself (Android's Cardboard), not a headset.
 */
const HEADSET_BROWSER = /OculusBrowser|\bQuest\b|\bPico\b|Wolvic/i
export function vrBrowserCanUseHeadset({ userAgent, mobile }: { userAgent: string; mobile: boolean }): boolean {
  return HEADSET_BROWSER.test(userAgent) || !mobile
}

export function vrHeadsetHere({ supported, userAgent, mobile }: { supported: boolean; userAgent: string; mobile: boolean }): boolean {
  return supported && vrBrowserCanUseHeadset({ userAgent, mobile })
}

export const VR_LINK_CHECK = 'Launch Link inside the headset and make Meta Horizon Link the active OpenXR runtime on the PC. Restart Chrome after installing Link. If Chrome was open before Link launched, fully quit and reopen Chrome. In chrome://gpu, check that GL_RENDERER uses NVIDIA. If it shows Intel, select High performance for Chrome in Windows Graphics settings and restart Chrome.'

/**
 * A browser driven by a test (Playwright and every WebDriver set navigator.webdriver) asks no headset question unless its
 * address carries vr=1 (the one VR flag the page keeps when it cleans its address, OasisClient). On Windows the question
 * alone connects the browser to the Oculus runtime, and Link then encodes frames for a page nobody wears: on 7 Dec 07:28
 * that read as the owner in VR, raised a false VR hold, and stopped the release test (Hacker + Perf; 53 such connections
 * from our headless tests 5-7 Dec). Never for a person's browser: navigator.webdriver is false there.
 */
export function vrCheckSkipped({ webdriver, search }: { webdriver?: boolean; search: string }): boolean {
  return webdriver === true && new URLSearchParams(search).get('vr') !== '1'
}

function automatedPage(): boolean {
  if (typeof navigator === 'undefined' || typeof location === 'undefined') return false
  return vrCheckSkipped({ webdriver: navigator.webdriver, search: location.search })
}

export const VR_TEST_BROWSER = 'A test browser: no headset check here (add vr=1 to the address to check).'

export async function checkVRSupport({ secure, xr, userAgent, mobile, hosted = false, automated = automatedPage() }: {
  secure: boolean
  xr?: Pick<XRSystem, 'isSessionSupported'>
  userAgent: string
  mobile: boolean
  hosted?: boolean
  /** Driven by a test without vr=1 (vrCheckSkipped): read from the page unless given. */
  automated?: boolean
}): Promise<Pick<VRState, 'available' | 'message'>> {
  if (!secure) return { available: false, message: 'VR needs HTTPS or localhost. Open your local Oasis at localhost.' }
  if (!xr) return { available: false, message: 'This browser does not expose WebXR. ' + VR_LINK_CHECK }
  if (automated) return { available: false, message: VR_TEST_BROWSER }
  try {
    const supported = await xr.isSessionSupported('immersive-vr')
    const available = vrHeadsetHere({ supported, userAgent, mobile })
    return {
      available,
      message: available ? 'Clear your play area, then enter VR.' : supported
        ? 'This phone reports VR support for itself. Use Chrome or Edge on the Windows PC with Quest Link running.'
        : hosted ? 'No immersive headset is available to this browser. Reopen this page in your headset browser.'
          : 'No immersive headset is available to this browser. ' + VR_LINK_CHECK,
    }
  } catch (error) {
    return { available: false, message: vrFailureMessage(error, true, { hosted }) }
  }
}

export function vrFailureMessage(error: unknown, checkingSupport = false, { hosted = false }: { hosted?: boolean } = {}): string {
  const name = error instanceof Error || error instanceof DOMException ? error.name : ''
  const connectionHelp = hosted
    ? 'Close other immersive apps, reload this page in your headset browser, and try again.'
    : VR_LINK_CHECK
  switch (name) {
    case 'SecurityError':
    case 'NotAllowedError':
      return 'The browser blocked immersive VR. Open Oasis in its own foreground tab, click Enter VR yourself, and allow VR access if prompted. Check site permissions if you previously blocked access.'
    case 'NotSupportedError':
      return 'The browser cannot start this VR mode. ' + connectionHelp
    case 'InvalidStateError':
      return 'The browser cannot start a new VR session right now. Exit VR in any other tab or app, bring Oasis to the front, and try again.'
    case 'AbortError':
    case 'OperationError':
    case 'NotReadableError':
      return hosted ? 'VR was interrupted or the headset could not start. ' + connectionHelp
        : 'VR was interrupted or the headset could not start. Reconnect Link and try Enter VR again.'
    default:
      return (checkingSupport ? 'The browser could not check for a headset. ' : 'VR did not start. ') + connectionHelp
  }
}
