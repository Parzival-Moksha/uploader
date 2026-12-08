// The clips the avatar picker offers: what can play on this Oasis.

/**
 * The clips the picker offers in a category: only those that can play here (the owner, 4 Dec, installing 0.7.4:
 * "why do we display them if they don't work ... they should be not in the list"; only the UAL dance played). A
 * Mixamo clip (.fbx) only where those files are; where they are not, Praying is the one made in code
 * (authored-clips.ts), kneeling.
 */
export function offeredClips<T extends { id: string; filename: string; category: string }>(library: readonly T[], category: string, mixamoHere: boolean): Array<T | { id: string; label: string; category: string; filename: string }> {
  const playable = library.filter(a => a.category === category && (mixamoHere || !/\.fbx$/i.test(a.filename)))
  if (category === 'emote' && !mixamoHere) return [{ id: 'authored-pray', label: 'Praying', category: 'emote', filename: '' }, ...playable]
  return playable
}
