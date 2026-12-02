// The owner's Studio station turns since his last message to the Studio's villager (Anorak, 1 Dec 15:25: Tyler
// follows him; what he turned rides with his next message, so Tyler knows without being told). Only his own presses
// (the store's turn, not an agent's set_studio_station), only on messages he sends himself (the chat box, the voice
// widget), never on the Make Video job (Tyler's job starts with STUDIO JOB). Client-safe, no Node modules.

import { STUDIO_DEFAULT_AGENT } from './studio-ids'

/** key -> value, in the order last turned (a station turned twice counts once, at its last value). */
const turns = new Map<string, string>()
let boundAgent = STUDIO_DEFAULT_AGENT

/** He turned a station (its key, its new value). */
export function noteStationTurn(key: string, value: string): void {
  turns.delete(key)
  turns.set(key, value)
}

/** The villager the Studio is bound to, as the make route last answered (Tyler unless settings say otherwise). */
export function rememberStudioAgent(name: string): void {
  if (name.trim()) boundAgent = name.trim()
}

/** The note's one line, or '' with nothing turned. */
export function studioTurnsLine(): string {
  if (!turns.size) return ''
  return `(Studio: since my last message I turned ${[...turns].map(([key, value]) => `${key} to ${value}`).join(', ')}.)`
}

/**
 * The text to send to this villager: his words with the note under them when it is the Studio's villager and he
 * turned something. `sent()` clears the turns it carried (call it only once the message went out; a failed send keeps
 * them for the next one).
 */
export function withStudioTurns(agentName: string | undefined, text: string): { text: string; sent: () => void } {
  const line = studioTurnsLine()
  if (!line || !agentName || agentName.trim().toLowerCase() !== boundAgent.toLowerCase()) return { text, sent: () => {} }
  const carried = new Map(turns)
  return {
    text: text ? `${text}\n\n${line}` : line,
    sent: () => {
      for (const [key, value] of carried) if (turns.get(key) === value) turns.delete(key)
    },
  }
}

/** Make Video went out: the job names every station's value, so the turns so far are told. */
export function clearStudioTurns(): void {
  turns.clear()
}

/** Tests only. */
export function resetStudioNotes(): void {
  turns.clear()
  boundAgent = STUDIO_DEFAULT_AGENT
}
