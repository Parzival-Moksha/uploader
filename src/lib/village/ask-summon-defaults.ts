// Asks this Oasis's page server what the summon menu starts from (GET /api/local/summon-defaults): which system it runs
// on, above all, since every install line depends on it. Asked again until it answers; a plain no (another device on the
// network: agent routes only answer the computer itself) is final, and only then the browser's own system is used.

import { browserSystem, systemOf, type KnownSystem, type System } from './install-guides'

const URL_OF_DEFAULTS = `${process.env.NEXT_PUBLIC_BASE_PATH || ''}/api/local/summon-defaults`

async function askOnce<T>(): Promise<{ data: T | null; refused: boolean }> {
  try {
    const response = await fetch(URL_OF_DEFAULTS, { cache: 'no-store' })
    if (response.ok) return { data: await response.json() as T, refused: false }
    return { data: null, refused: response.status === 403 || response.status === 404 }
  } catch {
    return { data: null, refused: false }
  }
}

/** Calls `got` once: with the answer and the Oasis's system, or after a plain no with null and the browser's ('unknown' on a
 * handheld). Returns the stop. */
export function askSummonDefaults<T extends { platform?: string }>(got: (data: T | null, system: KnownSystem) => void, every = 3000): () => void {
  let live = true
  let timer: ReturnType<typeof setTimeout> | undefined
  const ask = async () => {
    const { data, refused } = await askOnce<T>()
    if (!live) return
    if (data || refused) got(data, systemOf(data?.platform) ?? browserSystem() ?? 'unknown')
    else timer = setTimeout(() => { void ask() }, every)
  }
  void ask()
  return () => { live = false; clearTimeout(timer) }
}

/** The system the Oasis runs on, asked once; the browser's when its page server does not say; null for neither. */
export async function hostSystem(): Promise<System | null> {
  return systemOf((await askOnce<{ platform?: string }>()).data?.platform) ?? browserSystem()
}
