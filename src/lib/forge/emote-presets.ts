// ░▒▓ QUICK EMOTE & DANCE PRESETS ▓▒░
// Every clip listed here MUST resolve to a shipped CC0 file in `public/animations/ual/`
// or a procedural authored clip (`src/lib/forge/authored-clips.ts`). Verified by
// `src/lib/forge/__tests__/shipped-animations-audit.test.ts`.

export interface EmotePreset {
  id: string
  label: string
  group: 'dance' | 'emote'
  /** Play procedural dance music while active. */
  music?: boolean
  /** Enable root-motion hip carry while playing. */
  rootMotion?: boolean
  /** Play once and return to idle when finished (e.g. Backflip, Roll). */
  oneShot?: boolean
}

export const EMOTE_PRESETS: readonly EmotePreset[] = [
  // Dances & acrobatics
  { id: 'ual-dance', label: 'Dance', group: 'dance', music: true, rootMotion: true },
  { id: 'ualpro-1-Celebration', label: 'Celebrate', group: 'dance', music: true, rootMotion: true },
  { id: 'ualpro-1-BackFlip', label: 'Backflip', group: 'dance', oneShot: true, rootMotion: true },
  { id: 'ual-roll', label: 'Roll', group: 'dance', oneShot: true },

  // Emotes & cool idles
  { id: 'ual-yes', label: 'Nod Yes', group: 'emote' },
  { id: 'ual-no', label: 'Shake No', group: 'emote' },
  { id: 'ual-fold-arms', label: 'Fold Arms', group: 'emote' },
  { id: 'authored-pray', label: 'Pray', group: 'emote' },
  { id: 'ual-idle-rail', label: 'Rail Lean', group: 'emote' },
  { id: 'ual-idle-lantern', label: 'Lantern', group: 'emote' },
  { id: 'ual-zombie-idle', label: 'Zombie', group: 'emote' },
  { id: 'ualpro-1-Drink', label: 'Drink', group: 'emote' },
  { id: 'ualpro-1-Crying', label: 'Cry', group: 'emote' },
  { id: 'ual-sit-idle', label: 'Sit', group: 'emote' },
]

export const EMOTE_CLIP_IDS: ReadonlySet<string> = new Set(EMOTE_PRESETS.map(p => p.id))

export function findEmotePreset(id: string | null | undefined): EmotePreset | undefined {
  if (!id) return undefined
  return EMOTE_PRESETS.find(p => p.id === id)
}

export interface DancePlaybackFlags {
  /** Procedural dance music should play while this clip runs (false for silent moves like Backflip). */
  music: boolean
  /** Hip root-motion travel should carry the character while this clip runs. */
  rootMotion: boolean
}

export const IDLE_DANCE_FLAGS: DancePlaybackFlags = { music: false, rootMotion: false }

/**
 * Per-frame reconciliation of dance music vs root-motion travel.
 * Keeps hip travel independent of music so silent acrobatic moves (e.g. tray Backflip) preserve
 * rootMotionEnabled across frames while sharing the same interruption guards.
 */
export function reconcileDancePlayback(
  flags: DancePlaybackFlags,
  input: {
    playingClip: string | null
    isDanceClip: boolean
    isOneShot: boolean
    manaRecharging: boolean
    spellCasting: boolean
  },
): { flags: DancePlaybackFlags; rootMotionEnabled: boolean; musicFor: string | null } {
  const allowed = Boolean(input.playingClip) && input.isDanceClip && !input.manaRecharging && !input.spellCasting
  if (!allowed) {
    return { flags: IDLE_DANCE_FLAGS, rootMotionEnabled: false, musicFor: null }
  }
  const musicFor = flags.music && !input.isOneShot ? input.playingClip : null
  return {
    flags,
    rootMotionEnabled: flags.rootMotion,
    musicFor,
  }
}
