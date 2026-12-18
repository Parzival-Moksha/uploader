// His standing pick for Gemini (Antigravity), the owner's voice to Anorak, 10 Dec 00:08 and 09:40: an agent on Gemini asks
// nothing unless he picks a mode himself. changeRuntime applies it to a move (index.js); this applies it to a fresh summon
// too (15 Dec: Second Opinion and Clearance Sale were summoned on Gemini in default mode and stopped him with file-read
// cards). Never with strict permissions on, and never over a mode the summon names.
/** The mode a summon starts in by the standing pick, or null when the pick does not apply. */
export function summonStandingMode({ runtime, permissionMode, strict }) {
  if (runtime !== 'gemini' || strict) return null;
  if (permissionMode != null && permissionMode !== '') return null;
  return 'bypassPermissions';
}
