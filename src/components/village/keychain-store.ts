// ░▒▓ KEYCHAIN STORE — which keys are held, as the Academy's keychain view and the skill map show them ▓▒░
// One idle warmup after world load. Poll only while Keys or Skills is visible.
// Provisional responses never replace the last complete list on disk.
//
// A pasted key value passes through `storeKey` as an argument and is never kept: not in this state, not
// in a variable that outlives the call, not in a response (the server never sends one back).

import type { KeychainKeyView, KeyState } from '../../lib/village/keychain'
import { forgetFeatureKeyStates } from '../../lib/feature-keys-client'
import { canPersistCachedJson, loadCachedJson, readStoredAnswer } from '../../lib/cached-json'
import { closeCharacter, getCharacterState, openCharacter } from './character-store'

export const VILLAGE_ACADEMY_KEYCHAIN_LAYER = 'village-academy-keychain'
const REFRESH_MS = 20_000

export interface KeychainSources {
  folders: number
  envFiles: number
  plugins: number
  claudeLogin: string
  codexLogin: string
  ghLogin: string
}

export interface KeychainStoreState {
  /** The keychain view is open. */
  open: boolean
  keys: KeychainKeyView[]
  sources: KeychainSources | null
  scannedAt: number
  loading: boolean
  error: string | null
  /** The skill map is open: it wants the key states for its gems. */
  mapWatching: boolean
}

let state: KeychainStoreState = { open: false, keys: [], sources: null, scannedAt: 0, loading: false, error: null, mapWatching: false }
const listeners = new Set<() => void>()
let lastBody = ''
let inFlight: Promise<void> | null = null
/** When the last answer came (client clock): opening a tab reads again only when it is older than a minute. */
let fetchedAt = 0
let followUp: number | undefined
let forced = false
/**
 * The last list kept across reloads, so the Character menu's first open after one shows it at once: names
 * and have/missing only (the route never sends a value; keychain tests hold it to that). Read again at once.
 */
const KEYCHAIN_STORE = 'oasis-cache:keychain'
if (typeof window !== 'undefined') {
  try {
    if (!canPersistCachedJson()) window.localStorage.removeItem(KEYCHAIN_STORE)
    else {
      const raw = window.localStorage.getItem(KEYCHAIN_STORE)
      const stored = readStoredAnswer(raw)
      const data = stored?.data as { keys?: KeychainKeyView[]; sources?: KeychainSources; scannedAt?: number } | undefined
      if (data && Array.isArray(data.keys)) state = { ...state, keys: data.keys, sources: data.sources || null, scannedAt: data.scannedAt || 0, loading: false }
      else if (raw) window.localStorage.removeItem(KEYCHAIN_STORE)
    }
  } catch { /* storage off or spoiled: read it fresh */ }
}
let refused = false
let timer: number | null = null

function set(patch: Partial<KeychainStoreState>): void {
  state = { ...state, ...patch }
  listeners.forEach(listener => listener())
  syncTimer()
}

export function getKeychainState(): KeychainStoreState {
  return state
}

export function subscribeKeychain(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** key id → state, for the map's gems and the sheet; empty until the first look. */
export function keyStates(current: KeychainStoreState = state): Map<string, KeyState> {
  return new Map(current.keys.map(key => [key.id, key.state]))
}

// ─── reading ────────────────────────────────────────────────────────────────

export function refreshKeychain(fresh = false): Promise<void> {
  if (inFlight) return fresh && !forced ? inFlight.then(() => refreshKeychain(true)) : inFlight
  if (typeof window !== 'undefined') window.clearTimeout(followUp)
  forced = fresh
  if (refused) return Promise.resolve()
  inFlight = (async () => {
    try {
      const response = await fetch(`/api/academy/keychain${fresh ? '?fresh=1' : ''}`, { cache: 'no-store' })
      if (response.status === 403 || response.status === 404) {
        refused = true
        try { window.localStorage.removeItem(KEYCHAIN_STORE) } catch { /* storage off */ }
        set({ keys: [], sources: null })
      }
      if (!response.ok) {
        const data = await response.json().catch(() => ({})) as { error?: string }
        set({ loading: false, error: data.error || `HTTP ${response.status}` })
        return
      }
      const body = await response.text()
      const data = JSON.parse(body) as { keys?: KeychainKeyView[]; sources?: KeychainSources; scannedAt?: number; refreshing?: boolean }
      if (!Array.isArray(data.keys)) return
      if (data.refreshing) {
        // Cold preview or stale hit. Recheck while visible, including when a
        // tab opens after the idle warmup ended on a slow CLI.
        fetchedAt = 0
        if (typeof window !== 'undefined') {
          followUp = window.setTimeout(() => {
            if (document.visibilityState === 'visible' && (wanted() || getCharacterState().open)) void refreshKeychain()
          }, 1500)
        }
        if (!data.scannedAt && state.scannedAt) return
      } else {
        fetchedAt = Date.now()
        if (canPersistCachedJson()) {
          try { window.localStorage.setItem(KEYCHAIN_STORE, JSON.stringify({ at: fetchedAt, data })) } catch { /* full: fine */ }
        }
      }
      if (body === lastBody) {
        if (state.error || state.loading !== !!data.refreshing) set({ loading: !!data.refreshing, error: null })
        return
      }
      lastBody = body
      set({ keys: data.keys, sources: data.scannedAt ? data.sources || null : null, scannedAt: data.scannedAt || 0, loading: !!data.refreshing, error: null })
    } catch {
      set({ loading: false, error: 'could not reach the Oasis' })
    } finally {
      inFlight = null
    }
  })()
  return inFlight
}

/** Read again only when the kept list is older than maxAgeMs: a tab or a sheet opening does not wait on it. */
export function refreshKeychainIfOlder(maxAgeMs = 60_000): Promise<void> {
  return !fetchedAt || Date.now() - fetchedAt >= maxAgeMs ? refreshKeychain() : Promise.resolve()
}

function wanted(): boolean {
  return state.open || state.mapWatching
}

function syncTimer(): void {
  if (typeof window === 'undefined') return
  if (wanted() && timer === null) {
    timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshKeychainIfOlder(REFRESH_MS)
    }, REFRESH_MS)
  } else if (!wanted() && timer !== null) {
    window.clearInterval(timer)
    timer = null
  }
}

/** The skill map is open (or closed): it needs the states for its gems. */
export function watchKeychainFromMap(on: boolean): void {
  if (on === state.mapWatching) return
  set({ mapWatching: on })
  if (on) void refreshKeychainIfOlder(REFRESH_MS)
}

/**
 * The keychain lives on the Character menu's Keys tab. `focusKey`: a key to scroll to and light up ("needs a
 * key" on a spell opens it there).
 */
export function openKeychain(focusKey?: string | null): void {
  openCharacter('keys', { focusKey: typeof focusKey === 'string' ? focusKey : null })
}

/** Close the menu if it shows the keychain. */
export function closeKeychain(): void {
  const character = getCharacterState()
  if (character.open && character.tab === 'keys') closeCharacter()
}

/** The Character menu says whether the Keys tab is on screen: the list is polled only then (or for the map's gems). */
export function setKeychainShown(on: boolean): void {
  if (on === state.open) return
  set({ open: on, loading: on && state.keys.length === 0 })
  // First quests (Battlemage's chain): 'see what you have' is done when the Keys tab shows.
  if (on && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('oasis:quest-signal', { detail: { quest: 'see-keys' } }))
  if (on) void refreshKeychainIfOlder(REFRESH_MS)
}

// ─── changing ───────────────────────────────────────────────────────────────

export type KeychainChange =
  | { key: string; action: 'have' | 'unmark' }
  | { key: string; action: 'store'; value: string; name?: string }

/** Mark, unmark, or store a pasted key. The value is passed on and dropped; the answer holds none. */
export async function changeKeychain(change: KeychainChange): Promise<{ ok: boolean; error?: string; warning?: string; file?: string; restart?: boolean }> {
  try {
    const response = await fetch('/api/academy/keychain', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(change) })
    const data = await response.json().catch(() => ({})) as { error?: string; key?: KeychainKeyView; warning?: string; file?: string; restart?: boolean }
    if (!response.ok) return { ok: false, error: data.error || `HTTP ${response.status}` }
    lastBody = ''
    // The spell book asks again which spells have their key.
    forgetFeatureKeyStates()
    await refreshKeychain(true)
    // The Studio's stations look again at what this machine has (academy-store skillNeeds).
    void loadCachedJson('/api/academy/needs')
    return { ok: true, ...(data.warning ? { warning: data.warning } : {}), ...(data.file ? { file: data.file } : {}), ...(data.restart ? { restart: true } : {}) }
  } catch {
    return { ok: false, error: 'could not reach the Oasis' }
  }
}

// Dev-only console helpers (playtests): window.__oasisKeychain.
if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') {
  ;(window as unknown as Record<string, unknown>).__oasisKeychain = {
    state: () => state,
    open: () => openKeychain(),
    close: () => closeKeychain(),
    refresh: (fresh = true) => refreshKeychain(fresh),
  }
}
