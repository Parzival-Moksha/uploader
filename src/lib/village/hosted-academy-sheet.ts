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

/** A lesson another part of the page wants open: the skill map opens it, as it comes up or at once if it is up. */
let askedSkill: string | null = null
const askListeners = new Set<() => void>()

export function askHostedSkill(skillId: string | null): void {
  askedSkill = skillId
  if (skillId) askListeners.forEach(listener => listener())
}

export function onHostedSkillAsked(listener: () => void): () => void {
  askListeners.add(listener)
  return () => { askListeners.delete(listener) }
}

export function askedHostedSkill(): string | null {
  return askedSkill
}
