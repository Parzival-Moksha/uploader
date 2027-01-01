// The book as the page sees it. One reader for every view of it (the window and the screen in the world show the same).
import { useEffect, useSyncExternalStore } from 'react'
import { localDay, type BookEntry, type ScreenSide } from '@/lib/books/books'
import { sampleEntries } from '@/lib/books/sample'

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || ''
const LOOK_EVERY_MS = 2500

export interface BooksState {
  status: 'loading' | 'ready' | 'failed'
  error: string
  entries: BookEntry[]
  currency: string
  screenAgentId: string | null
  screenSide: ScreenSide
  /** Written down while this page was open, oldest first: each one is printed once. */
  arrivals: BookEntry[]
  sample: boolean
  /** Where receipt.mjs is on this PC, for the line to an agent. */
  script: string
}

const START: BooksState = { status: 'loading', error: '', entries: [], currency: 'EUR', screenAgentId: null, screenSide: 'right', arrivals: [], sample: false, script: '' }
let state = START
let rev = ''
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | null = null
let looking: Promise<void> | null = null

function set(patch: Partial<BooksState>) { state = { ...state, ...patch }; listeners.forEach(fn => fn()) }

export function lookAtBooks(): Promise<void> {
  return looking ??= (async () => {
    try {
      const answer = await fetch(`${BASE}/api/books?rev=${encodeURIComponent(rev)}`, { cache: 'no-store' })
      const body = await answer.json().catch(() => null) as { error?: string; same?: boolean; rev: string; entries: BookEntry[]; currency: string; screenAgentId: string | null; screenSide: ScreenSide; script?: string } | null
      if (!answer.ok || !body) throw new Error(body?.error || `The book answered ${answer.status}.`)
      if (body.same) { if (state.status !== 'ready') set({ status: 'ready', error: '' }); return }
      const known = new Set(state.entries.map(e => e.id))
      const came = rev && !state.sample ? body.entries.filter(e => !known.has(e.id) && !removedHere.has(e.id)) : []
      rev = body.rev
      set({ status: 'ready', error: '', entries: body.entries, currency: body.currency, screenAgentId: body.screenAgentId, screenSide: body.screenSide, script: body.script ?? '', sample: state.sample && !body.entries.length, arrivals: [...state.arrivals, ...came].slice(-3) })
    } catch (error) {
      // What is on the screen stays; the next look may work.
      set({ status: state.status === 'ready' ? 'ready' : 'failed', error: error instanceof Error ? error.message : 'The book could not be read.' })
    } finally { looking = null }
  })()
}

let keen = 0
function subscribe(listener: () => void) {
  const off = listen(listener)
  if (!keen++) {
    void lookAtBooks()
    timer = setInterval(() => { if (document.visibilityState === 'visible') void lookAtBooks() }, LOOK_EVERY_MS)
  }
  return () => {
    off()
    if (!--keen && timer) { clearInterval(timer); timer = null }
  }
}

export const useBooks = () => useSyncExternalStore(subscribe, () => state, () => START)
const listen = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
/** Beside whom the screen stands. Looks once; only a screen that is there keeps looking (useBooks). */
export function useScreenWish(): { agentKey: string | null; side: ScreenSide } {
  useEffect(() => { void lookAtBooks() }, [])
  const agentKey = useSyncExternalStore(listen, () => state.screenAgentId, () => null), side = useSyncExternalStore(listen, () => state.screenSide, () => 'right' as const)
  return { agentKey, side }
}
export type { ScreenSide }
export function printed(id: string) { set({ arrivals: state.arrivals.filter(e => e.id !== id) }) }
export function showSample(on: boolean) { set({ sample: on }) }
let sampleDay = '', sample: BookEntry[] = []
export function sampleBook(): BookEntry[] {
  const today = localDay()
  if (sampleDay !== today) { sampleDay = today; sample = sampleEntries(today) }
  return sample
}

export const pictureUrl = (e: BookEntry) => (e.picture ? `${BASE}/api/books/${e.id}/picture` : null)

/** Taken out here, so bringing it back is not a new arrival. */
const removedHere = new Set<string>()
async function change(url: string, body: unknown): Promise<boolean> {
  const ok = await fetch(BASE + url, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.ok, () => false)
  await looking; await lookAtBooks()
  return ok
}
export function removeEntry(id: string) { removedHere.add(id); return change(`/api/books/${id}`, { removed: true }) }
export function bringBack(id: string) { return change(`/api/books/${id}`, { removed: false }) }
export function putScreen(wish: { screenAgentId?: string | null; screenSide?: ScreenSide }) { return change('/api/books', wish) }
