import {
  VISITOR_STARTER_AVATARS,
  visitorAvatarForSeed,
  visitorDisplayNameForSeed,
} from './multiplayer-identity'

export const DEFAULT_PROFILE_DISPLAY_NAME = 'Player 1'

/** Runtime check so tests and server envs both reflect OASIS_MODE accurately. */
export function isHostedProfileDefaults(): boolean {
  return process.env.OASIS_MODE === 'hosted' || process.env.NEXT_PUBLIC_OASIS_MODE === 'hosted'
}

// A hosted visitor's fallback body is the small CC0 Cool Alien (1.67 MB; the local default is 5.15 MB).
// The server reads OASIS_MODE; the browser reads NEXT_PUBLIC_OASIS_MODE, set from it at build time (next.config.mjs).
const HOSTED = isHostedProfileDefaults()
export const HOSTED_PROFILE_AVATAR_3D_URL = '/avatars/gallery/CoolAlien.vrm'
// A local profile's first body: the one place that names it (the package's cut swaps it for a CC0 body it ships).
export const LOCAL_PROFILE_AVATAR_3D_URL = '/avatars/gallery/UnicornPerson.vrm'
export const DEFAULT_PROFILE_AVATAR_3D_URL = HOSTED ? HOSTED_PROFILE_AVATAR_3D_URL : LOCAL_PROFILE_AVATAR_3D_URL

// Curated pool of 16 small CC0 bodies shipped in the public package (each <= 2.05 MB so first load stays fast
// on phones, including the owner's 10 Dec picks), so a room of strangers is never a room of identical aliens.
export const HOSTED_STARTER_BODIES = VISITOR_STARTER_AVATARS

/**
 * The default display name a new profile starts with. Hosted visitors get a fun
 * Adjective + Animal name (e.g. "Neon Fox", "Solar Otter"); local keeps Player 1.
 */
export function starterDisplayName(seed?: string, hosted = isHostedProfileDefaults()): string {
  if (!hosted) return DEFAULT_PROFILE_DISPLAY_NAME
  return visitorDisplayNameForSeed(seed || 'oasis-visitor')
}

/**
 * The body a new profile starts with. On the hosted Oasis each new visitor is dealt
 * deterministically from the 16-body small CC0 pool (by userId seed, or by count
 * modulo pool length for legacy numeric callers). Locally it is the default.
 */
export function starterAvatar3dUrl(
  seedOrCount: number | string = 0,
  hosted = isHostedProfileDefaults(),
): string {
  if (!hosted) return LOCAL_PROFILE_AVATAR_3D_URL
  if (typeof seedOrCount === 'string' && seedOrCount.trim()) {
    return visitorAvatarForSeed(seedOrCount)
  }
  const n = HOSTED_STARTER_BODIES.length
  const i = ((Math.floor(Number(seedOrCount) || 0) % n) + n) % n
  return HOSTED_STARTER_BODIES[i]
}
