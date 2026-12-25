/**
 * The bare address of the collab site while visitors may come by link: the public worlds, and a field for a world's code
 * (Hacker's answer of 23 Dec). No code ever stands in an address: what was chosen goes over one reload in this tab's
 * sessionStorage and is taken out as it is read. The page then boots as if that link had been opened (collab-session.ts),
 * with its fence up before anything loads.
 */
import { parseVisitLink, type VisitLink } from './visitor-pass'

export interface VisitWorld { id: string; name: string; icon: string; hasPassword: boolean; live: number }
export interface VisitWorlds { worlds: VisitWorld[]; next: number | null }

const CHOICE = 'oasis-collab-start'
const ID = /^[A-Za-z0-9_-]{22}$/

/** 'off': visitors are switched off, there is no start page. Null: the list did not come this time. */
export async function readVisitWorlds(page = 0, get: typeof fetch = (i, o) => globalThis.fetch(i, o)): Promise<VisitWorlds | 'off' | null> {
  try {
    const res = await get(`${window.location.origin}/rooms/collab/visit-worlds?page=${page}`, { credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store' })
    if (res.status === 404) return 'off'
    const said = res.ok ? await res.json() as { worlds?: unknown; next?: unknown } : null
    if (!said || !Array.isArray(said.worlds)) return null
    const worlds = said.worlds.flatMap((raw): VisitWorld[] => {
      const w = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
      if (typeof w.id !== 'string' || !ID.test(w.id)) return []
      return [{
        id: w.id, name: typeof w.name === 'string' && w.name.trim() ? w.name : 'A world', icon: typeof w.icon === 'string' ? w.icon : '',
        hasPassword: w.hasPassword === true, live: typeof w.live === 'number' && w.live > 0 ? Math.floor(w.live) : 0,
      }]
    })
    return { worlds, next: typeof said.next === 'number' ? said.next : null }
  } catch { return null }
}

/** What somebody typed: a code with or without its gap, or the whole link they were sent. */
export function typedDoor(text: string): { link: VisitLink } | { hash: string } | null {
  const value = text.trim()
  const at = value.indexOf('#')
  if (at >= 0) {
    const link = parseVisitLink(value.slice(at))
    if (link) return { link }
    // The older invite, to a shared local world: opened the way it always was.
    return /^#join=[A-Za-z0-9_-]{22}$/.test(value.slice(at)) ? { hash: value.slice(at) } : null
  }
  const link = parseVisitLink(`#code=${value.replace(/[\s-]+/g, '')}`)
  return link && { link }
}

/** Off to that world. False when this browser keeps nothing for the tab: then there is no way over the reload. */
export function goThroughDoor(link: VisitLink): boolean {
  try { window.sessionStorage.setItem(CHOICE, JSON.stringify(link)) } catch { return false }
  window.location.reload()
  return true
}

/** The choice, once. */
export function takeStartChoice(): VisitLink | null {
  try {
    const raw = window.sessionStorage.getItem(CHOICE)
    if (!raw) return null
    window.sessionStorage.removeItem(CHOICE)
    const all = Object.entries(JSON.parse(raw) as Record<string, unknown>)
    return all.length === 1 && typeof all[0][1] === 'string' ? parseVisitLink(`#${all[0][0]}=${all[0][1]}`) : null
  } catch { return null }
}
