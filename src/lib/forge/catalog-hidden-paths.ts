// The catalog's hidden files: what a catalog entry taken out (data/asset-catalog-extras.json deletedIds: the library's
// delete, or the deployed Oasis's licence cut, where a body the licence refuses keeps its address with a stand-in's
// bytes so old worlds still load) names, and no entry still offered uses. A disk scan must not offer them under their
// file name: the owner's phone playtest, 14 Dec, picked "VIPE Hero 2723" and stayed Cool Alien (its stand-in).

export interface CatalogPathEntry { id: string; path: string }

export function hiddenCatalogPaths(
  base: readonly CatalogPathEntry[],
  deletedIds: ReadonlySet<string>,
  offered: readonly CatalogPathEntry[],
  /** data/asset-catalog-extras.json hiddenPaths: the deployed Oasis's tree lists every left-out address there. */
  hiddenPaths: readonly string[] = [],
): Set<string> {
  const live = new Set(offered.map(entry => entry.path))
  const hidden = new Set<string>(hiddenPaths)
  for (const entry of base) if (deletedIds.has(entry.id) && !live.has(entry.path)) hidden.add(entry.path)
  return hidden
}
