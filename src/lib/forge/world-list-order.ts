// ░▒▓ The World Menu lists newest worlds first ▓▒░
// The owner, 16 Dec: the registry comes oldest-first (the SQLite test, the fast world, the video test at the top, the
// newest at the bottom), so the world he just made was the last thing in the list. Newest createdAt first. When any
// world has no usable createdAt the dates cannot be compared fairly, so the whole list is the registry reversed (the
// registry is oldest-first). Same-instant worlds keep the later registry entry first. Pure; the list is not changed.

export function newestWorldsFirst<T extends { createdAt?: string | null }>(worlds: readonly T[]): T[] {
  const stamped = worlds.map((world, index) => ({ world, index, at: world.createdAt ? Date.parse(world.createdAt) : Number.NaN }))
  if (stamped.some(entry => Number.isNaN(entry.at))) return [...worlds].reverse()
  return stamped.sort((a, b) => b.at - a.at || b.index - a.index).map(entry => entry.world)
}
