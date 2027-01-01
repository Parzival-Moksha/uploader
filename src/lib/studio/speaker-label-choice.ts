let selectedWorld: string | null = null
const listeners = new Set<() => void>()

export function subscribeSpeakerLabelChoice(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function wantsCloudSpeakerLabels(worldId: string | null | undefined): boolean {
  return Boolean(worldId && worldId === selectedWorld)
}

export function chooseSpeakerLabels(worldId: string | null | undefined, cloud: boolean): void {
  if (!worldId) return
  const next = cloud ? worldId : null
  if (next === selectedWorld) return
  selectedWorld = next
  for (const listener of listeners) listener()
}

/** The next Make Video press in that world consumes the explicit selection. */
export function takeSpeakerLabelChoice(worldId: string | null | undefined): 'local' | 'elevenlabs' {
  if (!wantsCloudSpeakerLabels(worldId)) return 'local'
  chooseSpeakerLabels(worldId, false)
  return 'elevenlabs'
}
