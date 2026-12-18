// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// MULTIPLAYER IDENTITY — fun default names, varied starter bodies, portraits
// ─═̷─═̷─ॐ─═̷─═̷─ Strangers arrive as characters, not identical aliens ─═̷─═̷─ॐ─═̷─═̷─
//
// Pure isomorphic helpers shared by MultiplayerPresenceLayer, RemoteVRMAvatar,
// ProfileButton, CharacterMenu, WorldChatOverlay, and profile-defaults.
//   - Fun game-studio Adjective + Animal default names (2,304 pairs) replacing
//     legacy emitted placeholders ("Player 1", "Brave", "Wanderer", "Visitor XXXX").
//   - Varied starter avatars from our curated small CC0 gallery pool (16 bodies,
//     all <= 2.05 MB and verified shipped by scripts/slim/left-out.mjs), so a
//     room of strangers is never a room of identical Cool Aliens.
//   - Automatic portrait badge fallback from each 3D avatar's gallery thumbnail
//     when a visitor has no custom uploaded 2D profile picture.
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import { withAvatarThumbVersion } from './avatar-thumb-version'
import { normalizeProfileAvatarUrl } from './profile-avatar-url'

export const PRESENCE_ID_STORAGE_KEY = 'oasis-presence-player-id'
export const PRESENCE_NAME_STORAGE_KEY = 'oasis-presence-player-name'

/** 48 vibrant game-studio adjectives (unique, concise, PG). */
export const VISITOR_NAME_ADJECTIVES = [
  'Neon', 'Solar', 'Cosmic', 'Velvet', 'Cobalt', 'Amber',
  'Pixel', 'Astral', 'Turbo', 'Silver', 'Crimson', 'Emerald',
  'Frost', 'Prism', 'Hyper', 'Lunar', 'Mystic', 'Electric',
  'Golden', 'Shadow', 'Coral', 'Nova', 'Glitch', 'Cinder',
  'Breezy', 'Radiant', 'Starlit', 'Bionic', 'Opal', 'Indigo',
  'Zephyr', 'Copper', 'Quasar', 'Bramble', 'Tidal', 'Aurora',
  'Spark', 'Saffron', 'Obsidian', 'Comet', 'Fabled', 'Mossy',
  'Ivory', 'Wild', 'Gilded', 'Vortex', 'Boreal', 'Plucky',
] as const

/** 48 memorable animals (unique, concise, pairs cleanly with every adjective). */
export const VISITOR_NAME_ANIMALS = [
  'Fox', 'Otter', 'Lynx', 'Owl', 'Wolf', 'Panda',
  'Falcon', 'Badger', 'Gecko', 'Raven', 'Tiger', 'Koala',
  'Ferret', 'Manta', 'Corgi', 'Puffin', 'Mantis', 'Viper',
  'Lemur', 'Crane', 'Bison', 'Shiba', 'Raccoon', 'Toucan',
  'Narwhal', 'Jaguar', 'Wombat', 'Heron', 'Ocelot', 'Moose',
  'Sphinx', 'Dolphin', 'Capybara', 'Kestrel', 'Hawk', 'Iguana',
  'Puma', 'Quokka', 'Tapir', 'Stag', 'Orca', 'Beetle',
  'Moth', 'Stoat', 'Jackal', 'Ibis', 'Toad', 'Hedgehog',
] as const

/**
 * Curated starter avatar pool for multiplayer/hosted visitors:
 * 16 distinct CC0 bodies shipped in the public package (all <= 2.05 MB so
 * first load stays fast on phones, including the owner's 10 Dec picks).
 */
export const VISITOR_STARTER_AVATARS = [
  '/avatars/gallery/UnicornPerson.vrm',
  '/avatars/gallery/Devil.vrm',
  '/avatars/gallery/Froggy.vrm',
  '/avatars/gallery/Wizzir.vrm',
  '/avatars/gallery/GoatGhost.vrm',
  '/avatars/gallery/Dracula.vrm',
  '/avatars/gallery/Witch.vrm',
  '/avatars/gallery/EYEWizard.vrm',
  '/avatars/gallery/The_Worm.vrm',
  '/avatars/gallery/CuteMoth.vrm',
  '/avatars/gallery/CoolCow.vrm',
  '/avatars/gallery/CoolGuitar.vrm',
  '/avatars/gallery/Mushy.vrm',
  '/avatars/gallery/HodlerKing.vrm',
  '/avatars/gallery/Franky.vrm',
  '/avatars/gallery/CoolAlien.vrm',
] as const

/** Exact mapping of gallery VRM filenames (lowercase) to their git-tracked portrait thumbnails. */
const GALLERY_THUMB_BY_FILE: Readonly<Record<string, string>> = {
  'alienteen.vrm': '/avatars/gallery/thumbs/alien_teen.jpg',
  'amazonas.vrm': '/avatars/gallery/thumbs/amazonas.jpg',
  'anna.vrm': '/avatars/gallery/thumbs/anna.jpg',
  'bruno.vrm': '/avatars/gallery/thumbs/bruno.jpg',
  'captainlobster.vrm': '/avatars/gallery/thumbs/captain_lobster.jpg',
  'cookieman.vrm': '/avatars/gallery/thumbs/cookieman.jpg',
  'coolalien.vrm': '/avatars/gallery/thumbs/cool_alien.jpg',
  'coolcow.vrm': '/avatars/gallery/thumbs/cool_cow.jpg',
  'coolcroissant.vrm': '/avatars/gallery/thumbs/cool_croissant.jpg',
  'coolcyclops.vrm': '/avatars/gallery/thumbs/cool_cyclops.jpg',
  'coolguitar.vrm': '/avatars/gallery/thumbs/cool_guitar.jpg',
  'coolradish.vrm': '/avatars/gallery/thumbs/cool_radish.jpg',
  'coolspaguetti.vrm': '/avatars/gallery/thumbs/cool_spaguetti.jpg',
  'cosmicbot.vrm': '/avatars/gallery/thumbs/cosmic_bot.jpg',
  'crustybutt_da_king.vrm': '/avatars/gallery/thumbs/crustybutt.jpg',
  'cutemoth.vrm': '/avatars/gallery/thumbs/cute_moth.jpg',
  'cyberpal.vrm': '/avatars/gallery/thumbs/cyberpal.jpg',
  'david.vrm': '/avatars/gallery/thumbs/david.jpg',
  'devil.vrm': '/avatars/gallery/thumbs/devil.jpg',
  'dracula.vrm': '/avatars/gallery/thumbs/dracula.jpg',
  'dreameater.vrm': '/avatars/gallery/thumbs/dream_eater.jpg',
  'dreamfighter.vrm': '/avatars/gallery/thumbs/dream_fighter.jpg',
  'esktix__magma.vrm': '/avatars/gallery/thumbs/esktix.jpg',
  'eugenia.vrm': '/avatars/gallery/thumbs/eugenia.jpg',
  'evilpendra.vrm': '/avatars/gallery/thumbs/evil_pendra.jpg',
  'eye_diviner.vrm': '/avatars/gallery/thumbs/eye_diviner.jpg',
  'eyecleric.vrm': '/avatars/gallery/thumbs/eye_cleric.jpg',
  'eyewizard.vrm': '/avatars/gallery/thumbs/eye_wizard.jpg',
  'franky.vrm': '/avatars/gallery/thumbs/franky.jpg',
  'froggy.vrm': '/avatars/gallery/thumbs/froggy.jpg',
  'gary_grifter_1_0.vrm': '/avatars/gallery/thumbs/gary.jpg',
  'goatghost.vrm': '/avatars/gallery/thumbs/goat_ghost.jpg',
  'goodknight.vrm': '/avatars/gallery/thumbs/good_knight.jpg',
  'grifter_squaddie__764.vrm': '/avatars/gallery/thumbs/grifter_squad.jpg',
  'hacker.vrm': '/avatars/gallery/thumbs/Hacker.jpg',
  'harvester__summer.vrm': '/avatars/gallery/thumbs/harvester.jpg',
  'hodlerking.vrm': '/avatars/gallery/thumbs/hodler_king.jpg',
  'juanita.vrm': '/avatars/gallery/thumbs/juanita.jpg',
  'king_mutatio.vrm': '/avatars/gallery/thumbs/king_mutatio.jpg',
  'ladyfawn.vrm': '/avatars/gallery/thumbs/lady_fawn.jpg',
  'leafboy.vrm': '/avatars/gallery/thumbs/leaf_boy.jpg',
  'lilshark.vrm': '/avatars/gallery/thumbs/lil_shark.jpg',
  'lilteddy.vrm': '/avatars/gallery/thumbs/lil_teddy.jpg',
  'lordpiggington.vrm': '/avatars/gallery/thumbs/lord_piggington.jpg',
  'mimic_slime__classic.vrm': '/avatars/gallery/thumbs/mimic_slime.jpg',
  'mocking_spit__sea_sick.vrm': '/avatars/gallery/thumbs/mocking_spit.jpg',
  'mr.vrm': '/avatars/gallery/thumbs/mr.jpg',
  'mushroomfairy.vrm': '/avatars/gallery/thumbs/mushroom_fairy.jpg',
  'mushy.vrm': '/avatars/gallery/thumbs/mushy.jpg',
  'orion.vrm': '/avatars/gallery/thumbs/orion.jpg',
  'pitcherdude.vrm': '/avatars/gallery/thumbs/pitcher_dude.jpg',
  'rippedjimbo.vrm': '/avatars/gallery/thumbs/ripped_jimbo.jpg',
  'sporttv.vrm': '/avatars/gallery/thumbs/sport_tv.jpg',
  'stingcake.vrm': '/avatars/gallery/thumbs/stingcake.jpg',
  'stitchwitch.vrm': '/avatars/gallery/thumbs/stitch_witch.jpg',
  'the_worm.vrm': '/avatars/gallery/thumbs/the_worm.jpg',
  'two-tails.vrm': '/avatars/gallery/thumbs/two_tails.jpg',
  'unicornperson.vrm': '/avatars/gallery/thumbs/unicorn_person.jpg',
  'vibedev.vrm': '/avatars/gallery/thumbs/vibedev.jpg',
  'vibedevhendrix.vrm': '/avatars/gallery/thumbs/vibedevhendrix.jpg',
  'vipe_hero__2723.vrm': '/avatars/gallery/thumbs/vipe_2723.jpg',
  'vipe_hero__2770.vrm': '/avatars/gallery/thumbs/vipe_2770.jpg',
  'vipe_hero__2784.vrm': '/avatars/gallery/thumbs/vipe_2784.jpg',
  'vipe_hero__2799.vrm': '/avatars/gallery/thumbs/vipe_2799.jpg',
  'vipe_hero__2902.vrm': '/avatars/gallery/thumbs/vipe_2902.jpg',
  'weirdcat.vrm': '/avatars/gallery/thumbs/weird_cat.jpg',
  'witch.vrm': '/avatars/gallery/thumbs/witch.jpg',
  'wizzir.vrm': '/avatars/gallery/thumbs/wizzir.jpg',
}

/**
 * Narrow set of literal placeholder strings actually emitted by Oasis legacy
 * defaults (profile-defaults "Player 1", CharacterMenu "Wanderer", SSR "Visitor",
 * and "Brave"). Deliberately excludes valid user-chosen names like "Wizard".
 */
const EXACT_PLACEHOLDER_NAMES = new Set([
  'player 1',
  'wanderer',
  'visitor',
  'brave',
])

/**
 * Legacy auto-generated default patterns actually emitted by Oasis code:
 *   - MultiplayerPresenceLayer: `Visitor ${playerId.slice(-4).toUpperCase()}`
 *   - party-server.mjs:         `Guest ${guestId.slice(0, 4).toUpperCase()}`
 *   - WorldRoom.ts:             `Player ${player.playerId.slice(0, 4)}`
 * Requires whitespace + exact 4-character UPPERCASE alphanumeric code so real
 * user-chosen names like "Guestbook", "Guest Star", or "PlayerOne" stay intact.
 */
const LEGACY_GENERATED_DEFAULT = /^(?:Visitor|Guest|Player)\s+[A-Z0-9]{4}$/

/** FNV-1a 32-bit hash with Murmur3 finalizer avalanche so similar ids disperse cleanly. */
export function hashIdentitySeed(value: string): number {
  let hash = 2166136261
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16777619) >>> 0
  }
  hash ^= hash >>> 16
  hash = Math.imul(hash, 0x85ebca6b) >>> 0
  hash ^= hash >>> 13
  hash = Math.imul(hash, 0xc2b2ae35) >>> 0
  hash ^= hash >>> 16
  return hash >>> 0
}

/** True only for empty strings and legacy default values emitted by Oasis itself. */
export function isPlaceholderDisplayName(name: string | null | undefined): boolean {
  if (typeof name !== 'string') return true
  const normalized = name.replace(/\s+/g, ' ').trim()
  if (!normalized) return true
  if (EXACT_PLACEHOLDER_NAMES.has(normalized.toLowerCase())) return true
  return LEGACY_GENERATED_DEFAULT.test(normalized)
}

/** Deterministic Adjective + Animal name (e.g. "Neon Fox", "Solar Otter") for any visitor seed. */
export function visitorDisplayNameForSeed(seed: string): string {
  const cleanSeed = (seed || 'oasis-visitor').trim() || 'oasis-visitor'
  const adj = VISITOR_NAME_ADJECTIVES[hashIdentitySeed(`${cleanSeed}:adj`) % VISITOR_NAME_ADJECTIVES.length]
  const animal = VISITOR_NAME_ANIMALS[hashIdentitySeed(`${cleanSeed}:animal`) % VISITOR_NAME_ANIMALS.length]
  return `${adj} ${animal}`
}

/** Pick the best non-placeholder display name: saved profile -> remembered custom -> Adjective + Animal. */
export function resolveVisitorDisplayName(
  seed: string,
  options?: { profileName?: string | null; storedName?: string | null },
): string {
  if (!isPlaceholderDisplayName(options?.profileName)) {
    return (options!.profileName as string).replace(/\s+/g, ' ').trim()
  }
  if (!isPlaceholderDisplayName(options?.storedName)) {
    return (options!.storedName as string).replace(/\s+/g, ' ').trim()
  }
  return visitorDisplayNameForSeed(seed)
}

/** Deterministic varied starter avatar from the curated small CC0 pool. */
export function visitorAvatarForSeed(seed: string): string {
  const cleanSeed = (seed || 'oasis-visitor').trim() || 'oasis-visitor'
  const index = hashIdentitySeed(`${cleanSeed}:avatar`) % VISITOR_STARTER_AVATARS.length
  return VISITOR_STARTER_AVATARS[index]
}

/**
 * Resolve which 3D avatar URL the client should wear from a profile read:
 * - Always preserves every saved profile avatar (including CoolAlien.vrm).
 * - Only when no profile avatar exists yet: uses a varied starter body on
 *   hosted, or defaultAvatarUrl on local. Never writes back to the server.
 */
export function resolveClientAvatarUrl(args: {
  hosted: boolean
  seed: string
  profileAvatarUrl?: string | null
  defaultAvatarUrl: string
}): string {
  const saved = typeof args.profileAvatarUrl === 'string' ? args.profileAvatarUrl.trim() : ''
  if (saved) return saved
  return args.hosted ? visitorAvatarForSeed(args.seed) : args.defaultAvatarUrl
}

/** Ensure remote peers with an empty avatarUrl still render as a varied CC0 avatar instead of a bare pill. */
export function resolveRemotePlayerAvatarUrl(player: {
  avatarUrl?: string | null
  playerId?: string
  sessionId?: string
}): string {
  const raw = typeof player.avatarUrl === 'string' ? player.avatarUrl.trim() : ''
  if (raw) return raw
  return visitorAvatarForSeed(player.playerId || player.sessionId || 'remote-visitor')
}

/** Resolve the 2D portrait thumbnail URL for a gallery VRM path (stripping query/hash). */
export function avatarPortraitUrlForAvatar(avatarUrl: string | null | undefined): string | null {
  if (typeof avatarUrl !== 'string') return null
  const clean = avatarUrl.trim().split(/[?#]/)[0]
  if (!clean) return null
  const filename = clean.split('/').pop()?.toLowerCase() || ''
  if (!filename) return null
  const thumb = GALLERY_THUMB_BY_FILE[filename]
  return thumb ? withAvatarThumbVersion(thumb) : null
}

/** Ordered deduplicated image URLs to try for a player's circular profile badge. */
export function badgeCandidatesForPlayer(args: {
  profileAvatarUrl?: string | null
  avatarUrl?: string | null
}): string[] {
  const out: string[] = []
  const custom = normalizeProfileAvatarUrl(args.profileAvatarUrl)
  if (custom) out.push(custom)
  const galleryThumb = avatarPortraitUrlForAvatar(args.avatarUrl)
  if (galleryThumb && !out.includes(galleryThumb)) out.push(galleryThumb)
  return out
}

/** Up to two uppercase initials for the fallback badge emblem (e.g. "Neon Fox" -> "NF"). */
export function badgeInitialsForName(displayName: string | null | undefined): string {
  const words = (displayName || '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
  if (words.length === 0) return '?'
  if (words.length === 1) return words[0].slice(0, 1).toUpperCase()
  return `${words[0].slice(0, 1)}${words[1].slice(0, 1)}`.toUpperCase()
}

// ─── Browser storage helpers (safe when storage getters throw SecurityError) ──

let memoryTabPresenceId: string | null = null

export function resetMemoryPresenceIdForTests(): void {
  memoryTabPresenceId = null
}

function safeSessionStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  if (typeof window === 'undefined') return null
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

function safeLocalStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function mintRandomId(): string {
  const randomId = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
    : Math.random().toString(36).slice(2, 14)
  return `player-${randomId}`
}

/**
 * Stable per-tab presence id shared by MultiplayerPresenceLayer, ProfileButton,
 * and CharacterMenu. Falls back to an in-memory per-tab id if sessionStorage
 * throws (e.g. sandboxed iframe or strict privacy mode) so all callers agree.
 */
export function getOrCreatePresencePlayerId(storage?: Pick<Storage, 'getItem' | 'setItem'> | null): string {
  const target = storage !== undefined ? storage : safeSessionStorage()
  if (target) {
    try {
      const existing = target.getItem(PRESENCE_ID_STORAGE_KEY)
      if (existing) {
        if (storage === undefined) memoryTabPresenceId = existing
        return existing
      }
    } catch {}
    const id = (storage === undefined && memoryTabPresenceId) || mintRandomId()
    if (storage === undefined) memoryTabPresenceId = id
    try { target.setItem(PRESENCE_ID_STORAGE_KEY, id) } catch {}
    return id
  }
  if (storage === undefined) {
    if (!memoryTabPresenceId) memoryTabPresenceId = mintRandomId()
    return memoryTabPresenceId
  }
  return mintRandomId()
}

export function readStoredPresenceName(storage?: Pick<Storage, 'getItem'> | null): string | null {
  const target = storage !== undefined ? storage : safeLocalStorage()
  if (!target) return null
  try {
    const existing = target.getItem(PRESENCE_NAME_STORAGE_KEY)
    return isPlaceholderDisplayName(existing) ? null : (existing ? existing.trim() : null)
  } catch {
    return null
  }
}

export function rememberPresenceDisplayName(
  name: string,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  if (isPlaceholderDisplayName(name)) return
  const target = storage !== undefined ? storage : safeLocalStorage()
  if (!target) return
  try { target.setItem(PRESENCE_NAME_STORAGE_KEY, name.replace(/\s+/g, ' ').trim()) } catch {}
}
