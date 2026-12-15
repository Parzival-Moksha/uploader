// The clips the avatar picker, inspector, and animation browser offer: what can actually play on this Oasis.

/**
 * Glitchy or non-fun clips pruned from user-facing animation pickers (owner phone playtest, 14 Dec 2026).
 * Kept loadable internally in ANIMATION_LIBRARY / UAL_PACKS if runtime code ever references them,
 * but excluded from deployed pickers (ObjectInspector, AvatarGallery, AnimationBrowser).
 */
export const PRUNED_PICKER_CLIP_IDS: ReadonlySet<string> = new Set([
  'ualpro-1-ClimbLedge',
  'ualpro-1-Crawl_Enter',
  'ualpro-1-Crawl_Idle_Loop',
  'ualpro-1-Crouch_Enter',
  'ual-hit-chest',
  'ualfree-1-Pistol_Aim_Down',
])

export const PRUNED_PICKER_GLB_NAMES: ReadonlySet<string> = new Set([
  'ClimbLedge',
  'Crawl_Enter',
  'Crawl_Idle_Loop',
  'Crouch_Enter',
  'Hit_Chest',
  'Pistol_Aim_Down',
])

/** True when a clip is allowed to appear in user-facing pickers on this Oasis. */
export function isClipOfferedInPicker(
  clip: { id: string; filename?: string; glbClipName?: string; clip?: string },
  mixamoHere: boolean,
): boolean {
  if (PRUNED_PICKER_CLIP_IDS.has(clip.id)) return false
  const glbName = clip.glbClipName ?? clip.clip
  if (glbName && PRUNED_PICKER_GLB_NAMES.has(glbName)) return false
  if (!mixamoHere && clip.filename && /\.fbx$/i.test(clip.filename)) return false
  return true
}

/**
 * The clips the picker offers in a category: only those that can play here and are not pruned (the owner, 4 Dec &
 * 14 Dec: "why do we display them if they don't work ... they should be not in the list"). A Mixamo clip (.fbx)
 * only where those files are; where they are not, Praying is the one made in code (authored-clips.ts), kneeling.
 */
export function offeredClips<T extends { id: string; filename: string; category: string; glbClipName?: string }>(
  library: readonly T[],
  category: string,
  mixamoHere: boolean,
): Array<T | { id: string; label: string; category: string; filename: string }> {
  const playable = library.filter(a => a.category === category && isClipOfferedInPicker(a, mixamoHere))
  if (category === 'emote' && !mixamoHere) {
    return [{ id: 'authored-pray', label: 'Praying', category: 'emote', filename: '' }, ...playable]
  }
  return playable
}

/**
 * Clips offered in the placed-object Animation Library inspector (`ObjectInspector`).
 * Placed rigged objects load clips through `loadAnimationClip()`, which requires an actual file on disk
 * (procedural VRM-only entries like `authored-pray` have `filename === ''` and return `null` there).
 */
export function offeredObjectClips<T extends { id: string; filename: string; category: string; glbClipName?: string }>(
  library: readonly T[],
  category: string,
  mixamoHere: boolean,
): T[] {
  return offeredClips(library, category, mixamoHere).filter((a): a is T => Boolean(a.filename))
}
