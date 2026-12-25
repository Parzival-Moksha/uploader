// ░▒▓ THREE SPELLS — the deployed Oasis's first minute: a cue, three cards, a timed spell, three new cards ▓▒░
// The owner, 1 Dec (docs/questions/2026-11-29_demo-first-minute.md, 'His answer'; plan: missions/demo-first-minute.md,
// 'Three spells'): two seconds after the world has really loaded for a visitor, "everything shakes... boom", and three
// spells to choose from ("three would be the best balance"), drawn from about twelve, always at least one combat and
// one non-combat. A timed spell ("machine gun, you get it for 10 seconds") ends and three new cards come ("we should
// force them"); opening the spell book or "free play" ends the guided round. Replaces the bolt-in-hand prototype.
// 'A new sky' (the pool id stays random-sky) shows a row of skies to pick from (the owner, 8 Dec: 'where I get to choose').
// 'Change the ground' shows a row of grounds the same way (the owner, 14 Dec: "players get offered ground-changing right away").
// Pure state here (no React, no three): the page side draws the cue and the cards and casts the chosen spell.

import { isReturningVisitor } from './first-visit'

export const THREE_SPELLS_POOL = [
  'firebolt',
  'lightning-bolt',
  'ice-bolt',
  'machine-gun',
  // Kick and Punch cost no mana, Sky Leap one; none needs a key (the owner's demo walk, 16 Dec: no Kick or Punch to be found): a fight and a jump.
  'kick',
  'punch',
  'sky-leap',
  'brush-wand',
  'random-object',
  'random-sky',
  'change-ground',
  'portal-create',
  'text-to-3d',
  'text-3d',
  // Your own picture, video or sound, record your mic: the owner, 1 Dec 23:30, strangers may upload. Drawn only while
  // this Oasis takes uploads (setMediaUploads, from GET /api/media/list's `uploads`, set by the doorman): closed until read.
  'own-media',
  'browser',
] as const
export type PoolSpellId = typeof THREE_SPELLS_POOL[number]

/** The grounds the 'Change the ground' card offers (GROUND_PRESETS ids), each with a small picture at
 *  public/ground/thumbs/<id>.webp, so a phone never fetches the 1k textures just to choose. */
export const GROUND_CHOICE_IDS = ['grass', 'beach', 'snow', 'lava', 'cobble', 'marble', 'dirt', 'gravel'] as const

export const COMBAT_POOL: ReadonlySet<PoolSpellId> = new Set(['firebolt', 'lightning-bolt', 'ice-bolt', 'machine-gun', 'kick', 'punch', 'sky-leap'])

/** How long a chosen spell is the visitor's before three new cards come; null: as long as it takes (typing, a file). */
export const SPELL_SECONDS: Record<PoolSpellId, number | null> = {
  'firebolt': 10,
  'lightning-bolt': 10,
  'ice-bolt': 10,
  'machine-gun': 10,
  'kick': 15,
  'punch': 15,
  'sky-leap': 20,
  'brush-wand': 60,
  'random-object': 20,
  'random-sky': null,
  'change-ground': null,
  'portal-create': null,
  'text-to-3d': null,
  'text-3d': null,
  'own-media': null,
  'browser': null,
}

/** Spells drawn only when this Oasis has said it can do them (own-media: uploads open). Closed until told. */
const gatedOff = new Set<PoolSpellId>(['own-media'])
/** Spells this page's spell book refuses (the deployed Oasis's 'not here' list): never drawn, a card must not lead to a refusal. */
const refusedHere = new Set<PoolSpellId>()
/** Merge Goat, 2 Dec: on the deployed Oasis the book refuses the browser and the upload spells; their cards only led there. */
export function setRefusedSpells(ids: readonly PoolSpellId[]): void {
  refusedHere.clear()
  for (const id of ids) refusedHere.add(id)
}
/** GET /api/media/list's `uploads` (the doorman's OASIS_MEDIA_UPLOADS): own-media joins the draws only when true. */
export function setMediaUploads(on: boolean): void {
  if (on) gatedOff.delete('own-media')
  else gatedOff.add('own-media')
}
/** The spells a draw may use now. */
export function drawablePool(): PoolSpellId[] {
  return THREE_SPELLS_POOL.filter(id => !gatedOff.has(id) && !refusedHere.has(id))
}

// ── the switch ──
const SESSION_KEY = 'oasis-three-spells'
/** Remembered in the browser so returning visitors do not get the newcomer chooser again on every visit. */
export const THREE_SPELLS_SEEN_KEY = 'oasis-three-spells-seen-v1'
const FIRST_QUESTS_KEY = 'oasis-first-quests-v1'

function browserLocalStorage(): Storage | null {
  try { return typeof window !== 'undefined' ? window.localStorage : null } catch { return null }
}

/** Explicit ?three-spells=1 / on forces the chooser even for a returning browser (QA / replay). */
export function threeSpellsForced(search: string | null = typeof window !== 'undefined' ? window.location.search : null): boolean {
  const param = search ? new URLSearchParams(search).get('three-spells') : null
  if (param === '1' || param === 'on') return true
  if (param === '0' || param === 'off') return false
  try {
    return typeof window !== 'undefined' && window.sessionStorage?.getItem(SESSION_KEY) === '1'
  } catch {
    return false
  }
}

/** True when this browser has already met Three Spells or finished/closed onboarding on a prior visit. */
export function hasSeenThreeSpells(storage: Pick<Storage, 'getItem'> | null = browserLocalStorage()): boolean {
  if (!storage) return false
  try {
    if (storage.getItem(THREE_SPELLS_SEEN_KEY) === '1') return true
    const rawQuests = storage.getItem(FIRST_QUESTS_KEY)
    if (rawQuests) {
      const parsed = JSON.parse(rawQuests) as { decided?: unknown; closed?: unknown } | null
      if (parsed && parsed.decided === true && parsed.closed === true) return true
    }
  } catch { /* ignore broken storage */ }
  return false
}

export function markThreeSpellsSeen(storage: Pick<Storage, 'setItem'> | null = browserLocalStorage()): void {
  if (!storage) return
  try { storage.setItem(THREE_SPELLS_SEEN_KEY, '1') } catch { /* private mode */ }
}

/**
 * Off unless NEXT_PUBLIC_OASIS_THREE_SPELLS=1 (the deployed Oasis's build) or ?three-spells=1 in the address (kept for
 * the tab; ?three-spells=0 turns it off). OasisClient reads it before the page cleans its address.
 */
export function threeSpellsEnabled(search: string | null = typeof window !== 'undefined' ? window.location.search : null): boolean {
  const session = (() => { try { return typeof window !== 'undefined' ? window.sessionStorage : null } catch { return null } })()
  const param = search ? new URLSearchParams(search).get('three-spells') : null
  if (param === '1' || param === 'on') { try { session?.setItem(SESSION_KEY, '1') } catch {} return true }
  if (param === '0' || param === 'off') { try { session?.setItem(SESSION_KEY, '0') } catch {} return false }
  try {
    const kept = session?.getItem(SESSION_KEY)
    if (kept === '1') return true
    if (kept === '0') return false
  } catch {}
  return process.env.NEXT_PUBLIC_OASIS_THREE_SPELLS === '1'
}

/** A fresh token for one random-object placement the spell issues. */
let placementTokens = 0
export function newPlacementToken(): string { placementTokens += 1; return `three-spells-${placementTokens}` }
/** A finished own placement is the spell's cast only when it carries the token of the pending the spell issued. */
export function placementIsTheSpells(issued: string | null, finished: string | null | undefined): boolean {
  return Boolean(issued) && issued === finished
}

/** After the world has really loaded: this long before the cue and the cards (the owner: "two seconds after"). */
export const CUE_DELAY_MS = 2000
/** The cue (shake and flash) before the cards show. */
export const CUE_MS = 450

export type ThreeSpellsPhase = 'off' | 'waiting' | 'cue' | 'choosing' | 'casting' | 'free'

export interface ThreeSpellsState {
  phase: ThreeSpellsPhase
  /** The cards shown (phase choosing), or last shown. */
  offer: PoolSpellId[]
  /** The chosen spell (phase casting). */
  chosen: PoolSpellId | null
  /** When the chosen spell ends (ms, Date.now); null: untimed (it ends when it is done, see spellDone). */
  endsAt: number | null
  /** Rounds offered so far. */
  rounds: number
}

let state: ThreeSpellsState = { phase: 'off', offer: [], chosen: null, endsAt: null, rounds: 0 }
const listeners = new Set<() => void>()
const emit = () => { for (const l of listeners) l() }
export function getThreeSpells(): ThreeSpellsState { return state }
export function subscribeThreeSpells(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

/**
 * Three distinct spells, at least one combat and one non-combat, none of `avoid` if the pool allows (so a new round
 * does not offer the same three again). `random` is injectable for tests.
 */
export function drawThree(avoid: readonly PoolSpellId[] = [], random: () => number = Math.random): PoolSpellId[] {
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(random() * list.length) % list.length]
  const pool = drawablePool()
  const fresh = pool.filter(id => !avoid.includes(id))
  const from = (combat: boolean) => {
    const own = fresh.filter(id => COMBAT_POOL.has(id) === combat)
    return own.length ? own : pool.filter(id => COMBAT_POOL.has(id) === combat)
  }
  const combat = pick(from(true))
  const calm = pick(from(false))
  const rest = (fresh.length > 2 ? fresh : pool).filter(id => id !== combat && id !== calm)
  const third = pick(rest)
  // Shown in a mixed order: the combat card is not always first.
  const three: PoolSpellId[] = [combat, calm, third]
  for (let i = three.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1)) % (i + 1)
    ;[three[i], three[j]] = [three[j], three[i]]
  }
  return three
}

// ── the round ──

/** The switch is on and the world is loading: newcomers wait for the cue; returning browsers start in free play. */
export function armThreeSpells(options?: { force?: boolean; storage?: Pick<Storage, 'getItem'> | null }): void {
  if (state.phase !== 'off') return
  const force = options?.force ?? threeSpellsForced()
  if (!force && (hasSeenThreeSpells(options?.storage) || (!options?.storage && isReturningVisitor()))) {
    state = { ...state, phase: 'free' }
    emit()
    return
  }
  state = { ...state, phase: 'waiting' }
  emit()
}

/**
 * "Choose a spell" may start: the visitor's body has been drawn and steady CUE_DELAY_MS (loadedAt), the world on screen
 * has been open that long (openAt: arrived, the linked world if any, and not a Google Form or slide-deck world; Anorakdev,
 * 14 Dec: who opens one came to fill in the form or watch the deck), and the first quests are over. null: not yet.
 */
export function cueMayStart(loadedAt: number | null, openAt: number | null, now: number, questsRunning: boolean): boolean {
  return loadedAt !== null && openAt !== null && now - loadedAt >= CUE_DELAY_MS && now - openAt >= CUE_DELAY_MS && !questsRunning
}

/** Since when the world on screen has been open (first-quests questWorldKindNow): kept while open, null otherwise. */
export function openSince(previous: number | null, kind: 'loading' | 'quiet' | 'open', now: number): number | null {
  return kind === 'open' ? previous ?? now : null
}

/** The world has really loaded (first frames steady, the visitor's own body drawn) and CUE_DELAY_MS has passed. */
export function startCue(): void {
  if (state.phase !== 'waiting') return
  state = { ...state, phase: 'cue' }
  emit()
}

/** The cue is over: three cards. */
export function offerCards(random: () => number = Math.random): PoolSpellId[] {
  if (state.phase !== 'cue' && state.phase !== 'casting') return state.offer
  markThreeSpellsSeen()
  const offer = drawThree(state.offer, random)
  state = { ...state, phase: 'choosing', offer, chosen: null, endsAt: null, rounds: state.rounds + 1 }
  emit()
  return offer
}

/** A card tapped. Returns false if it was not one of the cards shown. */
export function chooseSpell(id: PoolSpellId, now = Date.now()): boolean {
  if (state.phase !== 'choosing' || !state.offer.includes(id)) return false
  markThreeSpellsSeen()
  const seconds = SPELL_SECONDS[id]
  state = { ...state, phase: 'casting', chosen: id, endsAt: seconds === null ? null : now + seconds * 1000 }
  emit()
  return true
}

/** The timed spell's time is up (the page calls this when now >= endsAt): true when a new round should be offered. */
export function spellTimeUp(now = Date.now()): boolean {
  return state.phase === 'casting' && state.endsAt !== null && now >= state.endsAt
}

/** An untimed spell is done (the picture placed, the text set, the window put down): the next round. */
export function spellDone(): boolean {
  return state.phase === 'casting' && state.endsAt === null
}

/** Back to three spells on purpose (the owner, 3 Dec: 'how do I get back to the three-spells mode?'): the cue and new cards. */
export function restartThreeSpells(): void {
  if (state.phase !== 'free') return
  state = { ...state, phase: 'cue', chosen: null, endsAt: null }
  emit()
}

/** Free play (the cards' own button, or the spell book opened): the guided round ends and is remembered in the browser. */
export function freePlay(): void {
  markThreeSpellsSeen()
  if (state.phase === 'off' || state.phase === 'free') return
  state = { ...state, phase: 'free', chosen: null, endsAt: null }
  emit()
}

/** Tests only. */
export function resetThreeSpellsForTests(): void {
  state = { phase: 'off', offer: [], chosen: null, endsAt: null, rounds: 0 }
  gatedOff.clear(); gatedOff.add('own-media'); refusedHere.clear()
  try { browserLocalStorage()?.removeItem(THREE_SPELLS_SEEN_KEY) } catch {}
  try { if (typeof window !== 'undefined') window.sessionStorage?.removeItem(SESSION_KEY) } catch {}
  emit()
}

/** The analytics events the Innkeeper's allow-list takes (names fixed, values from THREE_SPELLS_POOL only). */
export const THREE_SPELLS_EVENTS = {
  offer: 'first_minute_offer',
  choose: 'first_minute_choose',
  cast: 'first_minute_cast',
  leave: 'first_minute_leave',
  /** Free play: the cards' own button, or the spell book opened during the round. */
  free: 'first_minute_free',
} as const
