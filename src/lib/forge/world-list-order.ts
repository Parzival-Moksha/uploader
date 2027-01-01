// ░▒▓ The World Menu lists newest worlds first ▓▒░
// The owner, 16 Dec: the registry comes oldest-first, so the world he just made was the last thing in the list.
// Newest createdAt first. A row with no usable date cannot take part in that comparison: it follows the dated rows,
// later registry entries first among those. When NONE of the rows have a date, the registry (oldest-first) is reversed,
// which puts the world just made first. Same-instant worlds keep the later registry entry first. Pure; the list is not changed.

export function newestWorldsFirst<T extends { createdAt?: string | null }>(worlds: readonly T[]): T[] {
  const stamped = worlds.map((world, index) => ({ world, index, at: world.createdAt ? Date.parse(world.createdAt) : Number.NaN }))
  const dated = stamped.filter(entry => !Number.isNaN(entry.at))
  if (dated.length === 0) return [...worlds].reverse()
  const undated = stamped.filter(entry => Number.isNaN(entry.at))
  dated.sort((a, b) => b.at - a.at || b.index - a.index)
  undated.sort((a, b) => b.index - a.index)
  return dated.concat(undated).map(entry => entry.world)
}
