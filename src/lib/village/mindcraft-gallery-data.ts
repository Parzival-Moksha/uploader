import type { GalleryCarbonMission } from './mindcraft-gallery'
import type { Mission } from './village-missions'

export interface GalleryMissionLists {
  carbon: GalleryCarbonMission[]
  silicon: Mission[]
}

/** Watch the visible gallery's boards. A save supersedes a poll that may have read before the write. */
export function watchGalleryMissions(saveEvent: string, onMissions: (data: GalleryMissionLists) => void) {
  let request: AbortController | null = null
  let version = ''

  const refresh = async (afterSave = false) => {
    if ((!afterSave && request) || document.hidden) return
    request?.abort()
    const current = new AbortController()
    request = current
    try {
      const options = { cache: 'no-store' as const, signal: current.signal }
      const [carbon, silicon] = await Promise.all([
        fetch('/api/village/questions?covers=1', options), fetch('/api/village/missions', options),
      ])
      if (!carbon.ok || !silicon.ok) return
      const [q, m] = await Promise.all([carbon.json(), silicon.json()]) as [{ missions?: GalleryCarbonMission[] }, { missions?: Mission[] }]
      if (request !== current || !Array.isArray(q.missions) || !Array.isArray(m.missions)) return
      const next = JSON.stringify([q.missions, m.missions])
      if (next === version) return
      version = next
      onMissions({ carbon: q.missions, silicon: m.missions })
    } catch { /* retain the last complete pair while the local page reloads */ }
    finally { if (request === current) request = null }
  }
  const poll = () => { void refresh() }
  const refreshAfterSave = () => { void refresh(true) }
  poll()
  const timer = window.setInterval(poll, 30_000)
  window.addEventListener('focus', poll)
  window.addEventListener(saveEvent, refreshAfterSave)
  return {
    refreshAfterSave,
    dispose: () => {
      request?.abort()
      request = null
      window.clearInterval(timer)
      window.removeEventListener('focus', poll)
      window.removeEventListener(saveEvent, refreshAfterSave)
    },
  }
}
