// The engine's notes that ride with a message (packages/oasis-agent-engine: [Oasis eyes: …], [Oasis voice: …],
// [Oasis you: …], [Oasis village: …], [Oasis schedule: …], [Oasis account: …], [Oasis process: …]). An agent driven
// over ACP (Codex, Hermes) gets each as a prompt block of its own, and when its session is loaded again (an engine
// restart, Continue a Codex session) every block comes back as a user message of its own: three notes under the
// owner's words (the owner, 30 Nov: "make them disappear from my thread"). The agent still has them; the thread
// does not show a user message that is only a note. "[Oasis from: …]" is part of a sent message and stays.
// [Oasis memory: …] too, since 3 Dec (Citizens: every runtime's memory folder).
const NOTE = /^\[Oasis (eyes|voice|you|village|schedule|account|process|memory):/

/** A user message that is nothing but one of the engine's notes. Pure: tested. */
export function isOasisNoteOnly(text: string | null | undefined): boolean {
  const t = (text || '').trim()
  return NOTE.test(t) && t.endsWith(']')
}
