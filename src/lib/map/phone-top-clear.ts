// ░▒▓ SHARED PHONE TOP-RIGHT CLEARANCE — one source of truth for top-right notices ▓▒░
// MobileTopRightChips (Fullscreen + Map) measures its rendered bottom edge + gap and publishes
// PHONE_TOP_RIGHT_CLEAR_VAR on :root. Every top phone notice (ConnectionWarning, VillageVoiceWidget,
// GlobalNotice, FPS, ProfilePill, OnlineSign, CollabMindcraftButtons) starts from this one variable
// so nothing can ever overlap Map or Fullscreen on 390x844, 360x740, or short landscape viewports.

export const PHONE_TOP_RIGHT_CLEAR_VAR = '--oasis-mobile-top-right-clear'
export const PHONE_TOP_RIGHT_CLEAR_GAP_PX = 8
/** Fallback when MobileTopRightChips is not mounted (e.g. desktop narrow window without mobile controls). */
export const PHONE_TOP_RIGHT_CLEAR_FALLBACK_PX = 60

/** Published by ConnectionWarning while visible so GlobalNotice stacks strictly below it (map open or closed). */
export const PHONE_CONNECTION_WARNING_CLEAR_VAR = '--oasis-connection-warning-clear'
export const PHONE_CONNECTION_WARNING_GAP_PX = 8

/** Pixel `top` coordinate that starts strictly below the top-right chip stack (`bottom + gap`). */
export function computePhoneTopRightClearPx(stackBottomPx: number, gapPx = PHONE_TOP_RIGHT_CLEAR_GAP_PX): number {
  if (!Number.isFinite(stackBottomPx) || stackBottomPx <= 0) return PHONE_TOP_RIGHT_CLEAR_FALLBACK_PX
  return Math.max(8, Math.ceil(stackBottomPx + gapPx))
}

/** Pixel `top` coordinate that starts strictly below ConnectionWarning (`bottom + gap`), or null when hidden. */
export function computePhoneConnectionWarningClearPx(warningBottomPx: number, gapPx = PHONE_CONNECTION_WARNING_GAP_PX): number | null {
  if (!Number.isFinite(warningBottomPx) || warningBottomPx <= 0) return null
  return Math.max(8, Math.ceil(warningBottomPx + gapPx))
}
