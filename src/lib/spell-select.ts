import { SPELL_DEFS, type SpellId } from './spellbook'

/** A spell waiting on a check may act only while it is still the latest selection. */
export function createDeferredSpellSelection() {
  let revision = 0
  return {
    cancel() { revision += 1 },
    async run<T>(read: Promise<T>, apply: (answer: T) => void): Promise<void> {
      const request = ++revision
      const answer = await read
      if (request === revision) apply(answer)
    },
  }
}

/**
 * Runs a spellbook selection sound without letting WebAudio or asset errors
 * abort spell arming, RP1 activation, or placement cancellation.
 */
export function playSpellSelectSoundSafe(play: () => void): boolean {
  try {
    play()
    return true
  } catch {
    return false
  }
}

export interface CombatSpellSelectionOptions {
  spellId: SpellId
  playSound: () => void
  setSelectedSpellId: (spellId: SpellId) => void
  closeSpellbook: () => void
  readOnlyForcesRp1: boolean
  enableRp1: () => void
  cancelPlacement: () => void
}

/**
 * Combat-spell selection path shared by Scene's spellbook click and VR's
 * `oasis:cast-spell` dispatch. Selection audio errors are caught so RP1
 * mode is still enabled and pending placement is cancelled before the next trigger.
 */
export function armCombatSpellSelection(opts: CombatSpellSelectionOptions): { soundPlayed: boolean; armed: boolean } {
  const soundPlayed = playSpellSelectSoundSafe(opts.playSound)
  opts.setSelectedSpellId(opts.spellId)
  opts.closeSpellbook()
  if (SPELL_DEFS[opts.spellId]?.category !== 'combat') return { soundPlayed, armed: false }
  if (!opts.readOnlyForcesRp1) opts.enableRp1()
  opts.cancelPlacement()
  return { soundPlayed, armed: true }
}
