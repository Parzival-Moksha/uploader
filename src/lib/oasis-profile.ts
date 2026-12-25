import { isHostedBuild } from './hosted-build'

export type OasisMode = 'local' | 'hosted'
/**
 * WHERE the Oasis runs, decided by the server's env at build/start time, never by a URL or a menu: a local PC
 * (`local`, the One Oasis: agent engine, Summon, Mindcraft, Single Player or a Collab Room from the World menu) or a
 * hosted deployment (`hosted-openclaw`, the public demo: engine stripped). The old `village` profile is the local
 * Oasis now (One Oasis grill 1A, 19 Dec): `OASIS_PROFILE=village` and `NEXT_PUBLIC_OASIS_PROFILE=village` mean local.
 */
export type OasisProfile = 'local' | 'hosted-openclaw'

type EnvLike = {
  [key: string]: string | undefined
  OASIS_MODE?: string
  OASIS_PROFILE?: string
}

/**
 * Product profile is the explicit behavior switch. `OASIS_MODE=hosted`
 * remains supported for current deploy scripts, while `OASIS_PROFILE` gives
 * future hosted variants a clearer name than a bare mode flag.
 */
export function getOasisProfile(env: EnvLike = process.env): OasisProfile {
  const profile = env.OASIS_PROFILE?.trim()
  if (profile === 'hosted-openclaw') return 'hosted-openclaw'
  if (profile === 'local') return 'local'
  // The old 'village' name means local only AFTER the hosted check: a hosted server never turns local through it.
  if (env.OASIS_MODE === 'hosted') return 'hosted-openclaw'
  return 'local'
}

export function getOasisMode(env: EnvLike = process.env): OasisMode {
  return getOasisProfile(env) === 'hosted-openclaw' ? 'hosted' : 'local'
}

export function isHostedOasis(env: EnvLike = process.env): boolean {
  return getOasisMode(env) === 'hosted'
}

// ─── the One Oasis in the browser ───────────────────────────────────────────
//
// Every local page is the unified Oasis (what was `?profile=village`); no URL flag or stored choice turns it off, and
// none turns a hosted page local: a hosted session or a 04515.xyz hostname always wins.

export interface LocalOasisPageInput {
  /** Client mode from the session (local | hosted). */
  mode?: OasisMode | null
  /** window.location.hostname */
  hostname?: string | null
}

export function resolveLocalOasisPage({ mode, hostname }: LocalOasisPageInput): boolean {
  if (mode === 'hosted') return false
  return !/(?:^|\.)04515\.xyz$/i.test(hostname || '')
}

let cachedLocalPage: boolean | null = null

/** Browser-only: true on every local page (the One Oasis), false on a hosted one. Read once per page load. */
export function isLocalOasisPage(): boolean {
  if (typeof window === 'undefined' || isHostedBuild()) return false
  if (cachedLocalPage !== null) return cachedLocalPage
  const mode = (window as typeof window & { __oasisModeFallback?: OasisMode }).__oasisModeFallback
  cachedLocalPage = resolveLocalOasisPage({ mode: mode || 'local', hostname: window.location.hostname })
  return cachedLocalPage
}
