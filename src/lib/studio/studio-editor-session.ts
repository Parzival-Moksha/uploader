/** Invalidate old file reads on cleanup and on a newer, accepted Rules mutation. */
export function createStudioReadSequence() {
  let generation = 0
  return {
    begin: () => ++generation,
    invalidate: () => { ++generation },
    isCurrent: (ticket: number) => ticket === generation,
  }
}

/** Tyler's Make Video retains the old shrine selection when RULES.md has no recording yet. */
export function studioRecordingOnLoad(recording: string | null, selected: string): string {
  return recording === null ? selected : recording
}

/** A Studio field never takes keyboard ownership from a newer modal above its retained layer. */
export function studioEditorOwnsInputState(id: string, session: number, current: { id: string | null; session: number; layers: readonly string[] }): boolean {
  return current.id === id && current.session === session && current.layers[current.layers.length - 1] === 'studio-station-panel'
}

export function focusStudioEditorVoice(active: () => boolean, focus: () => void): void {
  if (active()) focus()
}

/** A mic startup may finish after Close/unmount; stop it when its original session no longer exists. */
export async function toggleStudioEditorVoice(voice: { toggle: () => Promise<void>; stop: () => void }, active: () => boolean): Promise<void> {
  if (!active()) return
  try { await voice.toggle() } finally { if (!active()) voice.stop() }
}

/** Each recording owns this delivery closure; cancellation cannot redirect it into a later editor session. */
export function captureStudioTranscript(active: () => boolean, deliver: (transcript: string) => void): (transcript: string) => void {
  return transcript => { if (active()) deliver(transcript) }
}

/** Stop a microphone as soon as its editor session changes, even if React batches away-and-back. */
export function watchStudioVoiceSession(read: () => number | null, subscribe: (listener: () => void) => () => void, invalidated: () => void, restored?: () => void): () => void {
  let previous = read()
  let suspended: number | null = null
  return subscribe(() => {
    const next = read()
    if (next === previous) return
    const wasOpen = previous !== null
    if (wasOpen) suspended = next === null ? previous : null
    previous = next
    if (wasOpen) invalidated()
    if (next !== null) {
      const sameSession = suspended === next
      suspended = null
      if (sameSession) restored?.()
    }
  })
}
