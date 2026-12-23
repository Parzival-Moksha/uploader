const KEY = 'oasis:room-voice-volume:v1'
let value: number | undefined
const listeners = new Set<() => void>()

export function roomVolume() {
  if (value !== undefined) return value
  if (typeof window === 'undefined') return 100
  try {
    const saved = window.localStorage.getItem(KEY)
    if (saved && /^(?:100|[1-9]?[0-9])$/.test(saved)) return value = Number(saved)
  } catch { /* private browsing */ }
  return value = 100
}

export function changeRoomVolume(next: number) {
  if (!Number.isFinite(next)) return
  value = Math.max(0, Math.min(100, Math.round(next)))
  try { window.localStorage.setItem(KEY, String(value)) } catch { /* keep it in this tab */ }
  for (const update of listeners) update()
}

export function subscribeRoomVolume(update: () => void) {
  listeners.add(update)
  return () => { listeners.delete(update) }
}

export function followRoomVolume(element: Pick<HTMLAudioElement, 'volume'>) {
  const update = () => {
    try { element.volume = roomVolume() / 100 } catch { /* hardware volume only */ }
  }
  update()
  return subscribeRoomVolume(update)
}
