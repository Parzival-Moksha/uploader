import type { StudioRulesSummary } from './studio-rules-client'

export interface StudioRulesDraft {
  file: string
  text: string
  savedText: string
  unread: string[]
  recordingChanged: boolean
}
export const emptyStudioRulesDraft = (): StudioRulesDraft => ({ file: '', text: '', savedText: '', unread: [], recordingChanged: false })
export const studioRulesDirty = (draft: StudioRulesDraft): boolean => draft.text !== draft.savedText

/** A background read must not replace typing. Only the explicit reload action discards edits. */
export function loadStudioRulesDraft(draft: StudioRulesDraft, read: { file: string; text: string; rules: StudioRulesSummary }, discard = false): StudioRulesDraft {
  if (studioRulesDirty(draft) && !discard) return { ...draft, recordingChanged: true }
  return { file: read.file, text: read.text, savedText: read.text, unread: read.rules.unread, recordingChanged: false }
}

/** A save acknowledges the text sent, even if a late dictation edited the draft meanwhile. */
export function savedStudioRulesDraft(draft: StudioRulesDraft, sent: string, saved: { file: string; rules: StudioRulesSummary }): StudioRulesDraft {
  return { ...draft, file: saved.file, savedText: sent, unread: saved.rules.unread, recordingChanged: false }
}
