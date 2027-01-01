// The welcome that asks which AI a newcomer already uses, before the first-world choices.
// Discovery only reads a report that already exists. It never builds a prompt. A reply check is a separate press.

import { LOOK_THERE } from '../village/install-guides'

export type HarnessId = 'claude' | 'codex' | 'grok' | 'gemini' | 'hermes' | 'pi'

export type Presence = 'checking' | 'installed' | 'missing' | 'sign-in'

export interface HarnessChoice {
  id: HarnessId
  label: string
  /** Which plan it runs on, in a few words. */
  note: string
}

export const HARNESSES: readonly HarnessChoice[] = [
  { id: 'claude', label: 'Claude Code', note: 'For a Claude plan' },
  { id: 'codex', label: 'Codex', note: 'For a ChatGPT plan' },
  { id: 'grok', label: 'Grok Build', note: 'For a Grok plan' },
  { id: 'gemini', label: 'Antigravity', note: 'Gemini, on a Google plan' },
  { id: 'hermes', label: 'Hermes', note: 'For any AI you pick in it' },
  { id: 'pi', label: 'Any model', note: 'For an API key or a local model' },
]

/** A first verified connection. Academy kept 20 (8 Dec). The same harness again pays nothing. */
export const CONNECTION_XP = 20

export const VERIFY_PROMPT = 'Reply with only hallelujah'

export interface KindLike {
  ready: boolean | null
  line: string
  missing: string
  /** The exact line to paste, when there is one. */
  copy?: string
  /** Detected desktop app label (e.g. 'Claude desktop app') when its standalone CLI is missing. */
  desktopApp?: string
}

export interface ConnectionTile {
  id: HarnessId
  label: string
  note: string
  presence: Presence
  /** One short sentence: what to do, or that it is there. */
  step: string
  /** The exact line to paste, '' when there is nothing to paste. */
  line: string
  /** Detected desktop app label, when present without the CLI. */
  desktopApp?: string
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

/**
 * Tiles from a runtime report. No prompt is built here. `nobodyAnswers`: the page server said no and no engine is
 * connected, as on every other device on the network (its own 127.0.0.1 has none). A tile nobody has looked for then
 * sends the reader to the Oasis's computer instead of looking forever (Merge Kid, 25 Dec).
 */
export function connectionTiles(kinds: Partial<Record<HarnessId, KindLike>>, nobodyAnswers = false): ConnectionTile[] {
  return HARNESSES.map(choice => {
    const kind = kinds[choice.id]
    const presence = presenceOf(kind)
    return {
      ...choice,
      presence,
      step: presence === 'checking' ? (nobodyAnswers ? (choice.id === 'pi' ? 'Nothing to install. Pick it on the computer the Oasis runs on.' : LOOK_THERE) : 'Looking for it on this computer…')
        : presence !== 'installed' ? (kind?.missing || '')
          : choice.id === 'pi' ? 'Nothing to install. Pick it when you summon your first agent.'
            : choice.id === 'claude' ? 'Installed. A test asks it for one word.'
              : choice.id === 'gemini' ? 'Installed, sign-in not checked. Summon it under Agents once you are in.'
                : 'Installed. Summon it under Agents once you are in.',
      line: presence === 'missing' || presence === 'sign-in' ? (kind?.copy || '') : '',
      ...(presence === 'missing' && kind?.desktopApp ? { desktopApp: kind.desktopApp } : {}),
    }
  })
}

/** Something a newcomer had to bring is here: the way out then says Continue, not Skip. */
export function anyConnected(tiles: readonly ConnectionTile[]): boolean {
  return tiles.some(tile => tile.id !== 'pi' && tile.presence === 'installed')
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
  if (outcome === 'working') return 'It answered. You are ready to go in.'
  if (outcome === 'missing-cli') return 'It is not on this computer yet. Install it, then test it again.'
  if (outcome === 'needs-sign-in') return 'It is not signed in yet. Paste this line in a terminal, sign in, then test it again.'
  if (outcome === 'unreachable') return 'It could not reach its server. Check your internet, then test it again.'
  if (outcome === 'failed') return 'It answered something else. Test it again.'
  return 'It took too long to answer. Test it again.'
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
  return xp > 0 ? `${line} You earned ${xp} XP.` : line
}

/**
 * The keys step. It tells the player where to put a key.
 * The Keychain answers with presence only. A village agent's Read can still open an .env file,
 * so this note never says that agents cannot read a saved key.
 */
export function keysStepNote(): string {
  return 'You can leave this for later. A key goes into the Keychain: press its name, then paste the key there.'
}

/** Skip adds no prompt. The first-world choices come next. */
export function skipConnections(promptsSent: number): { prompts: number; next: 'first-world' } {
  return { prompts: promptsSent, next: 'first-world' }
}
