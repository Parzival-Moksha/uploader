// The tag driver already measures every loaded avatar. Aim and summon placement can use the
// same height and horizontal body radius without traversing the skeleton again.
import { AGENT_AVATAR_CATALOG } from '../../lib/agent-avatar-catalog'

const tops = new Map<string, number>()
const radii = new Map<string, number>()
const agentMeasuredAvatar = new Map<string, string>()
const avatarRadii = new Map<string, number>()
const listeners = new Set<() => void>()
let version = 0

/** Default horizontal half-width (metres) of a standard upright avatar. */
export const DEFAULT_BODY_RADIUS = 0.38
/** Extra breathing room kept between two bodies' horizontal edges (0.38 + 0.38 + 0.29 = 1.05 m). */
export const BODY_SHOULDER_CLEARANCE = 0.29
/** Hard bounds for measured body radii so stray meshes never explode spacing. */
export const MAX_BODY_RADIUS = 1.25

/**
 * Known wide gallery avatars (metres, horizontal half-width) so even the very first summon of
 * a wide body reserves enough room before its VRM finishes loading and is measured live.
 */
const WIDE_AVATAR_RADII: Readonly<Record<string, number>> = {
  'king_mutatio.vrm': 1.05,
  'mimic_slime__classic.vrm': 0.98,
  'esktix__magma.vrm': 0.90,
  'coolcyclops.vrm': 0.85,
  'evilpendra.vrm': 0.85,
  'eyewizard.vrm': 0.72,
  'coolradish.vrm': 0.72,
  'pitcherdude.vrm': 0.72,
  'mushroomfairy.vrm': 0.68,
  'mocking_spit__sea_sick.vrm': 0.65,
  'captainlobster.vrm': 0.62,
  'eye_diviner.vrm': 0.62,
  'lordpiggington.vrm': 0.58,
  'mushy.vrm': 0.56,
  'coolspaguetti.vrm': 0.54,
  'witch.vrm': 0.52,
  'harvester__summer.vrm': 0.52,
  'two-tails.vrm': 0.52,
  'stingcake.vrm': 0.52,
  'goatghost.vrm': 0.52,
}

/** Normalized asset identity key (full path/URL without query/hash, preserving path case). */
function avatarKey(avatarUrl: string | null | undefined): string {
  if (!avatarUrl) return ''
  return avatarUrl.replace(/[?#].*$/, '').replace(/\\/g, '/').trim()
}

/** Gallery preset basename for known built-in wide avatars (only `/avatars/gallery/<file>` or bare filename). */
function galleryPresetKey(avatarUrl: string | null | undefined): string {
  const key = avatarKey(avatarUrl).toLowerCase()
  if (!key) return ''
  const galleryMatch = /(?:^|\/)avatars\/gallery\/([^/]+)$/.exec(key)
  if (galleryMatch) return galleryMatch[1]
  return key.includes('/') ? '' : key
}

export function clampBodyRadius(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0.1) return DEFAULT_BODY_RADIUS
  return Math.min(MAX_BODY_RADIUS, Math.max(DEFAULT_BODY_RADIUS, raw))
}

/** Estimate standing body half-width from an avatar's world bounding box (X/Z), capping T-pose arm reach. */
export function bodyRadiusFromSpan(spanX: number, spanZ: number): number {
  if (!Number.isFinite(spanX) || !Number.isFinite(spanZ)) return DEFAULT_BODY_RADIUS
  const standingHalfX = Math.min(spanX * 0.5, Math.max(0.48, spanZ * 0.95))
  return clampBodyRadius(Math.max(spanZ * 0.5, standingHalfX))
}

export const villageBodyHeights: ReadonlyMap<string, number> = tops
export const villageBodyRadii: ReadonlyMap<string, number> = radii
export const bodyHeightVersion = () => version

export function subscribeBodyHeights(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function noteBodyHeight(agentId: string, top: number): void {
  const before = tops.get(agentId)
  if (before !== undefined && Math.abs(before - top) < 0.01) return
  tops.set(agentId, top)
  version += 1
  listeners.forEach(listener => listener())
}

export function noteBodyRadius(agentId: string, radius: number, avatarUrl?: string | null, rigged = true): void {
  // Never let an unrigged loading stand-in capsule overwrite a known or previously measured body width.
  if (!rigged) return
  const key = avatarKey(avatarUrl)
  const preset = galleryPresetKey(avatarUrl)
  const clean = Math.max(clampBodyRadius(radius), preset ? (WIDE_AVATAR_RADII[preset] ?? 0) : 0)
  if (key) {
    avatarRadii.set(key, clean)
    agentMeasuredAvatar.set(agentId, key)
  } else {
    agentMeasuredAvatar.delete(agentId)
  }
  const before = radii.get(agentId)
  if (before !== undefined && Math.abs(before - clean) < 0.01) return
  radii.set(agentId, clean)
}

export function avatarBodyRadius(avatarUrl: string | null | undefined): number {
  const key = avatarKey(avatarUrl)
  if (!key) return DEFAULT_BODY_RADIUS
  const measured = avatarRadii.get(key)
  if (measured !== undefined) return measured
  const preset = galleryPresetKey(avatarUrl)
  return (preset ? WIDE_AVATAR_RADII[preset] : undefined) ?? DEFAULT_BODY_RADIUS
}

export function agentBodyRadius(agentId: string | null | undefined, avatarUrl?: string | null): number {
  const reqKey = avatarKey(avatarUrl)
  if (reqKey) {
    if (agentId && agentMeasuredAvatar.get(agentId) === reqKey) {
      const measured = radii.get(agentId)
      if (measured !== undefined) return measured
    }
    return avatarBodyRadius(avatarUrl)
  }
  if (agentId) {
    const measured = radii.get(agentId)
    if (measured !== undefined) return measured
  }
  return DEFAULT_BODY_RADIUS
}

/** Required centre-to-centre separation between two bodies given their horizontal radii. */
export function bodyPairGap(radiusA: number, radiusB: number, baseMinGap = 1.05): number {
  return Math.max(baseMinGap, clampBodyRadius(radiusA) + clampBodyRadius(radiusB) + BODY_SHOULDER_CLEARANCE)
}

/** Humanoid bodies that read well at a desk; the rest of the gallery is the fallback pool. */
const PREFERRED_VILLAGE_BODIES = [
  'Orion', 'Anna', 'Bruno', 'David', 'Eugenia', 'Amazonas', 'CosmicBot', 'Cyberpal', 'EYECleric', 'GoodKnight',
  'HodlerKing', 'MushroomFairy', 'PitcherDude', 'SportTV', 'UnicornPerson', 'CaptainLobster', 'DreamFighter',
  'EYEWizard', 'Juanita', 'LadyFawn', 'Mr', 'StitchWitch', 'Witch', 'VIPE_Hero__2723', 'VIPE_Hero__2784',
  'VIPE_Hero__2799', 'VIPE_Hero__2770', 'CoolAlien', 'CoolGuitar', 'EYE_Diviner', 'King_Mutatio',
].map(name => `/avatars/gallery/${name}.vrm`)

let cachedBodyPool: string[] | null = null

/** Ordered avatar pool used by VillageWorld and summon placement to predict auto-dealt bodies. */
export function villageBodyPool(): string[] {
  if (!cachedBodyPool) {
    const catalog = AGENT_AVATAR_CATALOG.map(entry => entry.path)
    const preferred = PREFERRED_VILLAGE_BODIES.filter(path => catalog.includes(path))
    cachedBodyPool = [...preferred, ...catalog.filter(path => !preferred.includes(path))]
  }
  return cachedBodyPool
}

/** For tests. */
export function resetBodyRadiiForTests(): void {
  radii.clear()
  agentMeasuredAvatar.clear()
  avatarRadii.clear()
}
