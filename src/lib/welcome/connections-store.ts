// Whether the newcomer has left the connection screen. Skip and Continue both hand off to the
// existing first-world welcome. Kept in this browser only.

const KEY = 'oasis-welcome-connections-v1'
let handed = false
let loaded = false
const listeners = new Set<() => void>()

function load(): void {
  if (loaded || typeof window === 'undefined') return
  loaded = true
  try { handed = window.localStorage.getItem(KEY) === '1' } catch { handed = false }
}

export function connectionsHandedOff(): boolean {
  load()
  return handed
}

export function handOffConnections(): void {
  load()
  if (handed) return
  handed = true
  try { window.localStorage.setItem(KEY, '1') } catch { /* this tab only */ }
  listeners.forEach(listener => listener())
}

export function subscribeConnections(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function resetConnectionsForTests(): void {
  handed = false
  loaded = true
  listeners.forEach(listener => listener())
}
