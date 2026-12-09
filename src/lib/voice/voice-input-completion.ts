/** The callbacks and eligibility owned by one recording, captured before microphone startup. */
export interface CapturedVoiceCompletion {
  active: () => boolean
  deliver: (transcript: string) => void
  focus: () => void
}

/** A completion must still belong to its recording when delivered, queued, and focused. */
export function completeCapturedVoiceInput(completion: CapturedVoiceCompletion, transcript: string, scheduleFocus: (focus: () => void) => void): void {
  if (!completion.active()) return
  completion.deliver(transcript)
  if (!completion.active()) return
  scheduleFocus(() => { if (completion.active()) completion.focus() })
}
