// ░▒▓ KEY HINTS DEFAULT — ON for brand-new installs, UNCHANGED for existing users ▓▒░
// Anorakdev 1846: "I toggles the key hints top right, on for a new install, unchanged for people who already have the Oasis."

/**
 * Decide initial `showKeyHints` value from raw `localStorage.getItem('oasis-settings')`.
 * - `null` (brand-new install / fresh browser with no saved settings): returns `true`.
 * - Existing saved JSON: preserves `parsed.showKeyHints === true` (`false` if explicitly false or absent in an older save).
 */
export function resolveInitialShowKeyHints(savedSettingsJson: string | null): boolean {
  if (savedSettingsJson === null) return true
  try {
    const parsed = JSON.parse(savedSettingsJson) as { showKeyHints?: unknown } | null
    if (parsed && typeof parsed === 'object') {
      return parsed.showKeyHints === true
    }
  } catch {
    // Corrupted saved settings fall back to fresh-install default.
    return true
  }
  return false
}
