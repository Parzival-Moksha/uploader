// One owner for the test altar's tutor prompt ('oasis:gemini-live-prompt'). Every mounted Gemini Live panel hears the
// event: the closed panel Scene keeps mounted, and one per saved Gemini window in the world. Without an owner each of
// them started its own session (Merge Kid, 19 Dec). The owner is the closed panel, because it opens itself on screen
// with its Stop button before the session starts (Hacker, 19 Dec); with none mounted, the first saved window's panel.

export interface GeminiPromptPanel {
  /** Set for a panel drawn inside a saved Gemini window; null for the closed panel Scene keeps mounted. */
  windowId: string | null
}

const mounted: GeminiPromptPanel[] = []

export function registerGeminiPromptPanel(panel: GeminiPromptPanel): () => void {
  mounted.push(panel)
  return () => {
    const index = mounted.indexOf(panel)
    if (index >= 0) mounted.splice(index, 1)
  }
}

export function geminiPromptOwner(): GeminiPromptPanel | null {
  return mounted.find(panel => panel.windowId === null) ?? mounted[0] ?? null
}

export function isGeminiPromptOwner(panel: GeminiPromptPanel): boolean {
  return geminiPromptOwner() === panel
}
