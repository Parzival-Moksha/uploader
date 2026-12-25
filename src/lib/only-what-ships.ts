// The browser's half of "only what ships" (the server's: src/lib/only-what-ships-server.ts). The page server
// already answers a left-out file with its stand-in or a 404; what it cannot see is code that picks a file by
// name before asking (the Mixamo gaits, the owner's spell-sound list, the music), so that code asks
// packagedView(): true in the package, and in the owner's Oasis while the switch is on.
//
// The switch lives on the server; this browser keeps a copy of the last answer (so the first sounds of a page
// already know), refreshed by syncOnlyWhatShips() when the page starts. A cookie 'oasis-only-what-ships' of 'on'
// or 'off' overrides both for this browser (an agent's test).

import { isHostedBuild } from './hosted-build'

const MIRROR_KEY = 'oasis-only-what-ships-view'
export const ONLY_WHAT_SHIPS_CHANGED = 'oasis:only-what-ships-changed'

/**
 * Shipped stand-ins for the left-out gallery avatars (mirrors scripts/slim/stand-ins.json, asserted by test).
 * Used synchronously before /api/oasis/shipped resolves so presence sends the exact body middleware serves.
 */
export const PACKAGED_AVATAR_STAND_INS: Readonly<Record<string, string>> = Object.freeze({
  '/avatars/gallery/VIPE_Hero__2902.vrm': '/avatars/gallery/UnicornPerson.vrm',
  '/avatars/gallery/VIPE_Hero__2723.vrm': '/avatars/gallery/CoolAlien.vrm',
  '/avatars/gallery/Hacker.vrm': '/avatars/gallery/CosmicBot.vrm',
  '/avatars/gallery/VIPE_Hero__2784.vrm': '/avatars/gallery/RippedJimbo.vrm',
  '/avatars/gallery/VIPE_Hero__2799.vrm': '/avatars/gallery/EYEWizard.vrm',
  '/avatars/gallery/VIPE_Hero__2770.vrm': '/avatars/gallery/Mr.vrm',
  '/avatars/gallery/Harvester__Summer.vrm': '/avatars/gallery/EYECleric.vrm',
  '/avatars/gallery/Mocking_Spit__Sea_Sick.vrm': '/avatars/gallery/CaptainLobster.vrm',
  '/avatars/gallery/Mimic_Slime__Classic.vrm': '/avatars/gallery/Mushy.vrm',
  '/avatars/gallery/Esktix__Magma.vrm': '/avatars/gallery/Crustybutt_da_king.vrm',
})

let liveStandIns: Readonly<Record<string, string>> | null = null

function avatarStandInsKey(packaged: boolean, table: Readonly<Record<string, string>> | null): string {
  if (!packaged) return ''
  const source = table ?? PACKAGED_AVATAR_STAND_INS
  const entries = Object.entries(source)
    .filter(([from]) => from.startsWith('/avatars/gallery/'))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return JSON.stringify(entries)
}

/**
 * Resolve an avatar URL to the body this Oasis actually serves under "Only what ships" (middleware.ts rewrites
 * left-out gallery bodies to their stand-in, so outbound presence must name the stand-in too instead of the hidden file).
 */
export function resolvePackagedAvatarUrl(
  url: string | null | undefined,
  packaged = packagedView(),
  standIns?: Readonly<Record<string, string>> | null,
): string {
  const trimmed = typeof url === 'string' ? url.trim() : ''
  if (!trimmed || !packaged) return trimmed
  const plain = trimmed.split(/[?#]/)[0]
  const table = standIns !== undefined ? standIns : liveStandIns
  return table ? (table[plain] ?? trimmed) : (PACKAGED_AVATAR_STAND_INS[plain] ?? trimmed)
}

export interface OnlyWhatShipsState {
  applies: boolean
  switchOn: boolean
  on: boolean
  leftOut: string[]
  standIns: Record<string, string>
  problems: string[]
}

function cookieChoice(): 'on' | 'off' | null {
  if (typeof document === 'undefined') return null
  const match = /(?:^|;\s*)oasis-only-what-ships=(on|off)(?:;|$)/.exec(document.cookie)
  return match ? (match[1] as 'on' | 'off') : null
}

/** Whether this Oasis offers and plays only what the package ships. */
export function packagedView(): boolean {
  if (process.env.NEXT_PUBLIC_OASIS_EDITION === 'slim') return true
  if (isHostedBuild()) return false
  if (typeof window === 'undefined') return false
  const choice = cookieChoice()
  if (choice) return choice === 'on'
  try { return window.localStorage.getItem(MIRROR_KEY) !== '0' } catch { return true }
}

function mirror(state: OnlyWhatShipsState): void {
  liveStandIns = state.applies && state.on && state.standIns ? state.standIns : null
  try { window.localStorage.setItem(MIRROR_KEY, state.applies && state.on ? '1' : '0') } catch { /* private mode */ }
}

let syncing: Promise<OnlyWhatShipsState | null> | null = null

/** Ask the server what this browser sees; keeps the copy packagedView() reads. Null where there is no switch. */
export function syncOnlyWhatShips(force = false): Promise<OnlyWhatShipsState | null> {
  if (typeof window === 'undefined') return Promise.resolve(null)
  if (process.env.NEXT_PUBLIC_OASIS_EDITION === 'slim' || isHostedBuild()) return Promise.resolve(null)
  if (syncing && !force) return syncing
  syncing = fetch('/api/oasis/shipped', { cache: 'no-store' })
    .then(r => (r.ok ? r.json() as Promise<OnlyWhatShipsState> : null))
    .then(state => {
      if (!state) return null
      const before = packagedView()
      const beforeStandIns = avatarStandInsKey(before, liveStandIns)
      mirror(state)
      const after = packagedView()
      const afterStandIns = avatarStandInsKey(after, liveStandIns)
      if (after !== before || afterStandIns !== beforeStandIns) {
        window.dispatchEvent(new CustomEvent(ONLY_WHAT_SHIPS_CHANGED))
      }
      return state
    })
    .catch(() => null)
  return syncing
}

/** Turn the switch on or off for the whole Oasis. The page reloads after it, so every list and sound follows. */
export async function setOnlyWhatShips(on: boolean): Promise<OnlyWhatShipsState> {
  const r = await fetch('/api/oasis/shipped', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on }) })
  const data = await r.json().catch(() => ({})) as OnlyWhatShipsState & { error?: string }
  if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`)
  mirror(data)
  return data
}
