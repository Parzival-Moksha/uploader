// The missions whose thread is open in Mindcraft right now (their voice key, mission:<lane>:<file>). Mindcraft's
// voice cards leave those out: the open thread shows its own mic and voice message. A count per key, so two views of
// one mission (a remount) never drop it early.

const open = new Map<string, number>()
const listeners = new Set<() => void>()
let version = 0

function changed(): void {
  version++
  for (const listener of listeners) listener()
}

/** Mark a mission's voice key open; the returned function closes it (call it once). */
export function openMissionVoice(key: string): () => void {
  open.set(key, (open.get(key) || 0) + 1)
  changed()
  let closed = false
  return () => {
    if (closed) return
    closed = true
    const n = (open.get(key) || 0) - 1
    if (n > 0) open.set(key, n)
    else open.delete(key)
    changed()
  }
}

export function isMissionVoiceOpen(key: string): boolean {
  return open.has(key)
}

export function subscribeOpenMissionVoice(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function openMissionVoiceVersion(): number {
  return version
}
