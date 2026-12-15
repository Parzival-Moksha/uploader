// The MP3 hook's upload lands on whatever the object's interaction is WHEN the file arrives, not on a copy from when it was picked
// (Merge Kid, 14 Dec: label and radius edited, MP3 removed, VFX added while the upload waited, then the old label, radius and MP3 came back and the VFX went).
// Only the audio action's address changes; if the audio action is gone by then, the late file is dropped.
import type { ObjectInteractionConfig } from '../conjure/types'

/** The interaction with the audio action's address set to `url`, everything else untouched; null when there is no audio action now (drop it). */
export function withAudioHookUrl(interaction: ObjectInteractionConfig | undefined, url: string): ObjectInteractionConfig | null {
  if (!interaction || !interaction.actions.some(action => action.type === 'audio_toggle')) return null
  return {
    ...interaction,
    actions: interaction.actions.map(action => (action.type === 'audio_toggle' ? { ...action, audioUrl: url } : action)),
  }
}

/**
 * Which upload may still land (Merge Kid, 14 Dec: upload A, hook off and on, upload B, B lands, then A landed over it). One fence belongs to one
 * mounted attach control: begin() hands out a pick number, a pick lands only while the control is mounted and no newer pick has begun, and
 * unmount() (the hook turned off, the panel closed) makes every pick of this control stale for good. A recreated control has a new fence.
 */
export interface UploadFence {
  begin(): number
  lands(pick: number): boolean
  mount(): void
  unmount(): void
}

export function createUploadFence(): UploadFence {
  let latest = 0
  let mounted = true
  return {
    begin: () => ++latest,
    lands: pick => mounted && pick === latest,
    mount: () => { mounted = true },
    unmount: () => { mounted = false },
  }
}
