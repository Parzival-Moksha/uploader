// ░▒▓ A CRAFT ENDS ▓▒░
// The owner's playtest of the deployed Oasis (3 Dec, item 3): a DeepSeek crocodile "started well, then kept adding to
// the tail, then crashed", and the next prompt went in while it was still running. Nothing ended a runaway craft: no
// limit on pieces, length or time anywhere. Now a craft stops at CRAFT_MAX_PIECES pieces or CRAFT_MAX_MS, whichever
// comes first, keeping what it has (the server stops the model so it stops costing; the page stops reading too).
// 150 pieces is half again more than the richest craft measured on 1 Dec (96 pieces, a pirate ship with reasoning).

export const CRAFT_MAX_PIECES = 150
export const CRAFT_MAX_MS = 150_000
export const CRAFT_PREMIUM_CAP_CODE = 'premium_craft_budget_exhausted'

export type CraftStop = 'pieces' | 'time' | null

/** Why a running craft should stop now, or null to go on. */
export function craftShouldStop(pieces: number, elapsedMs: number): CraftStop {
  if (pieces > CRAFT_MAX_PIECES) return 'pieces'
  if (elapsedMs > CRAFT_MAX_MS) return 'time'
  return null
}

/** The line a stopped craft shows (empty while it runs or when it ended by itself). */
export function craftStopLine(stop: CraftStop): string {
  if (stop === 'pieces') return `Finished at ${CRAFT_MAX_PIECES} pieces: the model kept adding, so the craft keeps what it made.`
  if (stop === 'time') return 'Finished after 2.5 minutes: the craft keeps what it made so far.'
  return ''
}
