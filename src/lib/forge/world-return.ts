import { getViewerUserIdClient } from '../viewer-identity-client'
import { ROOKIE_WIZARD_WORLD_ID, WELCOME_HUB_WORLD_ID } from '../portal-gates'
import type { WorldMeta } from './world-persistence'

// The first world shipped in the local Oasis (prisma/default-worlds/oasis-dusk.world.json).
// The owner can rename it. A hosted world with the same display name is not a home.
export const OASIS_DUSK_WORLD_ID = 'world-1794211873285-r54v'

type Visit = { id: string; preview?: boolean; editable?: boolean }
type Visits = { current: Visit; previous?: Visit }
let memory: { key: string; visits: Visits } | undefined

function visitKey() {
  return 'oasis:visits:' + (process.env.NEXT_PUBLIC_BASE_PATH || '') + ':' + getViewerUserIdClient()
}

// A tab keeps just the last two successful arrivals, even across a reload. Never use a
// stored id to bypass the viewer's registry or restore a preview as an owned world.
function readVisits(key: string): Visits | undefined {
  try {
    const raw = window.sessionStorage.getItem(key)
    if (!raw) return
    const saved = JSON.parse(raw)
    if (typeof saved?.current?.id === 'string') return saved
  } catch {
    return memory?.key === key ? memory.visits : undefined
  }
}

export function rememberWorldVisit(current: Visit) {
  if (typeof window === 'undefined' || !current.id || current.id === 'forge-default') return
  const key = visitKey()
  const last = readVisits(key)
  const previous = last?.current.id === current.id ? last.previous : last?.current
  const visits = { current, previous }
  memory = { key, visits }
  try { window.sessionStorage.setItem(key, JSON.stringify(visits)) } catch { /* Tab storage disabled. */ }
}

export function previousVisit(worldId: string): Visit | undefined {
  const last = readVisits(visitKey())
  return last?.current.id === worldId ? last.previous : undefined
}

/** Try the actual previous world, then the installation's normal landing choices. Every
 * candidate still needs a successful load. Even the latest registry can race a delete. */
export function returnWorlds(
  registry: readonly WorldMeta[], deleted: string, previous: Visit | undefined,
  hosted: boolean, landing?: string, fallback?: string,
) {
  const visible = new Set(registry.map(w => w.id))
  visible.delete(deleted)
  visible.delete('forge-default')
  const ids = [
    previous?.preview ? undefined : previous?.id,
    hosted ? undefined : OASIS_DUSK_WORLD_ID,
    fallback, landing, WELCOME_HUB_WORLD_ID, ROOKIE_WIZARD_WORLD_ID,
    // getRegistry orders by creation date. On a custom install with none of the
    // standard seeds the first real world is the normal fresh-install landing.
    // Do not download the entire library during a connection failure.
    visible.values().next().value,
  ]
  return [...new Set(ids.filter((id): id is string => !!id && visible.has(id)))]
}
