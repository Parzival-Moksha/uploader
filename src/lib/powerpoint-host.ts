// Dedicated PowerPoint subdomain (powerpoint.04515.xyz): keeps slide decks on their own host
// and suppresses demo-only chrome (credits, commons room chip, spells, vitals) from frame 1,
// before the deep-linked slide deck finishes loading.

export const POWERPOINT_HOSTNAME = 'powerpoint.04515.xyz'

export function isPowerpointHostName(hostname: string | null | undefined): boolean {
  const clean = String(hostname || '').split(',')[0].trim().toLowerCase().replace(/:\d+$/, '').replace(/\.+$/, '')
  return clean === POWERPOINT_HOSTNAME
}

export function isPowerpointSite(): boolean {
  if (typeof window === 'undefined') return false
  return isPowerpointHostName(window.location?.hostname)
}
