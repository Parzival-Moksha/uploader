// ░▒▓ RELIEF RESETS, COUNTED — each Reset Relief on this page, ours or another player's, starts a new count. A relief
// stamp made before the newest reset must never reach the room after it (Merge Kid on bd58381f: a rate-refused stamp
// and one held behind it landed after a peer's reset and raised the room while this page stayed flat). ▓▒░

let epoch = 0

/** The count of relief resets seen on this page. */
export function terrainResetEpoch(): number {
  return epoch
}

/** A relief reset happened here (ours, or another player's arriving). */
export function bumpTerrainResetEpoch(): void {
  epoch += 1
}
