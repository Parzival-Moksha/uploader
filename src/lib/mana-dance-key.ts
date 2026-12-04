// ░▒▓ M: THE MANA DANCE OR THE MENU — with a combat spell armed, holding M refills mana (PlayerVitalsHud), and a key
// the HUD used is not the main menu's (GameMenu leaves a used key alone). It used to take M whenever a spell was armed,
// so with mana full, or a panel open, M did nothing at all (Debugger, 0.7.4 gate, 2 Dec; Anorak 13:03: fix the nit).
// Now M is the dance's only when a refill starts or is going; otherwise it reaches the menu as it does unarmed. ▓▒░

export interface ManaDanceKeyState {
  /** The vitals HUD is up (a combat spell armed). */
  armed: boolean
  /** A refill is already going (M held). */
  refilling: boolean
  /** A panel or menu is open (its own keys first). */
  uiLayerOpen: boolean
  mana: number
  maxMana: number
}

/** True when M starts (or keeps) the mana dance; false: M is the menu's. */
export function manaDanceTakesM(s: ManaDanceKeyState): boolean {
  if (!s.armed) return false
  if (s.refilling) return true
  if (s.uiLayerOpen) return false
  return s.mana < s.maxMana
}
