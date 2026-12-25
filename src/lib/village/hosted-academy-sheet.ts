// ░▒▓ HOSTED ACADEMY SHEET CLOSER — zero-import Escape coordination for hosted skill sheets ▓▒░
// Kept separate from hosted-academy.ts so CharacterMenuHost stays lightweight and never pulls
// the public skill catalog JSON into the closed-menu boot chunk.

let activeCloser: (() => void) | null = null

export function registerHostedSkillSheetCloser(close: (() => void) | null): void {
  activeCloser = close
}

export function isHostedSkillSheetOpen(): boolean {
  return activeCloser !== null
}

export function closeHostedSkillSheet(): boolean {
  const close = activeCloser
  if (!close) return false
  close()
  return true
}
