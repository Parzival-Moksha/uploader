// The welcome that asks which AI a newcomer already uses, before the first-world choices.
// Discovery only reads a report that already exists. It never builds a prompt. A reply check is a separate press.

export type HarnessId = 'claude' | 'codex' | 'grok' | 'gemini' | 'hermes' | 'pi'

export type Presence = 'checking' | 'installed' | 'missing' | 'sign-in'

export interface HarnessChoice {
  id: HarnessId
  label: string
  note: string
}

export const HARNESSES: readonly HarnessChoice[] = [
  { id: 'claude', label: 'Claude Code', note: 'The native CLI, on your Claude plan' },
  { id: 'codex', label: 'Codex', note: 'The native CLI, on your ChatGPT plan' },
  { id: 'grok', label: 'Grok Build', note: 'The native CLI, on your Grok plan' },
  { id: 'gemini', label: 'Antigravity', note: 'Google’s Antigravity CLI, on your Google plan' },
  { id: 'hermes', label: 'Hermes', note: 'The native Hermes CLI' },
  { id: 'pi', label: 'Any model', note: 'An endpoint you already have, including OpenRouter and local Ollama' },
]

/** A first verified connection. Academy kept 20 (8 Dec). The same harness again pays nothing. */
export const CONNECTION_XP = 20

export const VERIFY_PROMPT = 'Reply with only hallelujah'

export interface KindLike {
  ready: boolean | null
  line: string
  missing: string
}

export interface ConnectionTile {
  id: HarnessId
  label: string
  note: string
  presence: Presence
  /** Installed choices stay at full opacity. The others stay selectable, dimmer. */
  opacity: number
  selectable: boolean
  step: string
}

export interface KeyChoice {
  id: string
  label: string
}

export const LEAD_KEYS: readonly KeyChoice[] = [
  { id: 'elevenlabs', label: 'ElevenLabs' },
  { id: 'openrouter', label: 'OpenRouter' },
]

export const MORE_KEYS: readonly KeyChoice[] = [
  { id: 'anthropic', label: 'Anthropic' },
  { id: 'openai', label: 'OpenAI' },
  { id: 'google', label: 'Google' },
  { id: 'xai', label: 'xAI' },
  { id: 'groq', label: 'Groq' },
  { id: 'deepgram', label: 'Deepgram' },
  { id: 'mistral', label: 'Mistral' },
  { id: 'stability', label: 'Stability' },
]

export function presenceOf(kind: KindLike | undefined): Presence {
  if (!kind || kind.ready === null) return 'checking'
  if (kind.ready) return 'installed'
  // Install lines often say "then sign in". Only a line that leads with sign-in is that step.
  if (/^sign in\b/i.test(kind.line)) return 'sign-in'
  return 'missing'
}

/** Tiles from a runtime report. No prompt is built here. */
export function connectionTiles(kinds: Partial<Record<HarnessId, KindLike>>): ConnectionTile[] {
  return HARNESSES.map(choice => {
    const kind = kinds[choice.id]
    const presence = presenceOf(kind)
    return {
      ...choice,
      presence,
      opacity: presence === 'installed' ? 1 : 0.72,
      selectable: true,
      step: presence === 'installed' || presence === 'checking' ? '' : (kind?.missing || ''),
    }
  })
}

/** The one reply check. Nothing calls it during discovery. */
export function verifyRequest(id: HarnessId): { id: HarnessId; prompt: string; tools: false } {
  return { id, prompt: VERIFY_PROMPT, tools: false }
}

/** Use this sends only when a runner exists. Discovery and Skip never do. */
export function pressUseThis(hasRunner: boolean, prompts: number): { prompts: number; sent: boolean } {
  if (!hasRunner) return { prompts, sent: false }
  return { prompts: prompts + 1, sent: true }
}

export type VerifyOutcome = 'working' | 'missing-cli' | 'needs-sign-in' | 'unreachable' | 'timeout' | 'failed'

export function nextAction(outcome: VerifyOutcome): string {
  if (outcome === 'working') return 'This one can work. You can enter the world, or check another.'
  if (outcome === 'missing-cli') return 'Install that CLI, then press Use this again.'
  if (outcome === 'needs-sign-in') return 'Sign in with that CLI, then press Use this again.'
  if (outcome === 'unreachable') return 'That endpoint did not answer. Check the address, then press Use this again.'
  if (outcome === 'failed') return 'That reply was not the check. Press Use this again.'
  return 'That check timed out. Press Use this again when it can answer.'
}

/** First success pays. The same harness again pays nothing. */
export function xpForVerify(already: readonly string[], id: string): number {
  return already.includes(id) ? 0 : CONNECTION_XP
}

/**
 * The one award for a verified connection. It goes through the existing quest award (addQuestXp),
 * which pays an id once ever. There is no second Academy award for the same connection.
 */
export function connectionQuestAward(id: HarnessId): { id: string; title: string; xp: number } {
  const label = HARNESSES.find(choice => choice.id === id)?.label || id
  return { id: `welcome-connection:${id}`, title: `Connected ${label}`, xp: CONNECTION_XP }
}

/** Only a working reply is worth an award. The quest book pays that id once. */
export function replyXpBook(outcome: VerifyOutcome | null, id: HarnessId): { id: string; title: string; xp: number } | null {
  if (outcome !== 'working') return null
  return connectionQuestAward(id)
}

/** The line the screen shows. XP is named only when this success was the one that booked. */
export function replyAction(outcome: VerifyOutcome, xp: number): string {
  const line = nextAction(outcome)
  return xp > 0 ? `${line} ${xp} XP booked.` : line
}

/**
 * The keys step. It tells the player where to put a key.
 * The Keychain answers with presence only. A village agent's Read can still open an .env file,
 * so this note never says that agents cannot read a saved key.
 */
export function keysStepNote(): string {
  return 'Optional. Paste a key in the Keychain, or edit your own environment file and press Check there.'
}

/** Skip adds no prompt. The first-world choices come next. */
export function skipConnections(promptsSent: number): { prompts: number; next: 'first-world' } {
  return { prompts: promptsSent, next: 'first-world' }
}
