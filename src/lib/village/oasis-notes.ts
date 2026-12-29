// The engine's notes that ride with a message (packages/oasis-agent-engine: [Oasis eyes: …], [Oasis voice: …],
// [Oasis you: …], [Oasis village: …], [Oasis schedule: …], [Oasis account: …], [Oasis process: …]). An agent driven
// over ACP (Codex, Hermes) gets each as a prompt block of its own, and when its session is loaded again (an engine
// restart, Continue a Codex session) every block comes back as a user message of its own: three notes under the
// owner's words (the owner, 30 Nov: "make them disappear from my thread"). The agent still has them; the thread
// does not show a user message that is only a note. "[Oasis from: …]" is part of a sent message and stays.
// [Oasis memory: …] too, since 3 Dec (Citizens: every runtime's memory folder).
// [Oasis move: …] too, since 6 Dec (runtime-note.js: the note an agent gets when it moves runtime).
// [Oasis restart: …] too, since 26 Dec (runtime-note.js: a Pi agent whose session could not be opened again).
// [Oasis inbox: …] too, since 24 Dec (inbox.js: it read the next message already, with me.mjs inbox).
const NOTE = /^\[Oasis (eyes|voice|you|village|schedule|account|process|memory|move|restart|inbox):/

/** A user message that is nothing but the engine's notes, each closed by its own bracket (brackets inside a note
 *  nest). Merge Goat, 7 Dec: a note followed by his words that end in ']' (a link, say) is his message. Pure: tested. */
export function isOasisNoteOnly(text: string | null | undefined): boolean {
  let t = (text || '').trim()
  if (!t) return false
  while (t) {
    if (!NOTE.test(t)) return false
    let depth = 0
    let end = -1
    for (let i = 0; i < t.length && end < 0; i++) {
      if (t[i] === '[') depth++
      else if (t[i] === ']' && --depth === 0) end = i
    }
    if (end < 0) return false
    t = t.slice(end + 1).trimStart()
  }
  return true
}
