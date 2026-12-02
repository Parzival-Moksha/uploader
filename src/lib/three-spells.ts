// ░▒▓ THREE SPELLS — the deployed Oasis's first minute: a cue, three cards, a timed spell, three new cards ▓▒░
// The owner, 1 Dec (docs/questions/2026-11-29_demo-first-minute.md, 'His answer'; plan: missions/demo-first-minute.md,
// 'Three spells'): two seconds after the world has really loaded for a visitor, "everything shakes... boom", and three
// spells to choose from ("three would be the best balance"), drawn from about twelve, always at least one combat and
// one non-combat. A timed spell ("machine gun, you get it for 10 seconds") ends and three new cards come ("we should
// force them"); opening the spell book or "free play" ends the guided round. Replaces the bolt-in-hand prototype.
// Pure state here (no React, no three): the page side draws the cue and the cards and casts the chosen spell.

export const THREE_SPELLS_POOL = [
  'firebolt',
  'lightning-bolt',
  'ice-bolt',
  'machine-gun',
  'brush-wand',
  'random-object',
  'random-sky',
  'portal-create',
  'text-to-3d',
  'text-3d',
  // Your own picture, video or sound, record your mic: the owner, 1 Dec 23:30, strangers may upload. Drawn only while
  // this Oasis takes uploads (setMediaUploads, from GET /api/media/list's `uploads`, set by the doorman): closed until read.
  'own-media',
  'browser',
] as const
export type PoolSpellId = typeof THREE_SPELLS_POOL[number]

export const COMBAT_POOL: ReadonlySet<PoolSpellId> = new Set(['firebolt', 'lightning-bolt', 'ice-bolt', 'machine-gun'])

/** How long a chosen spell is the visitor's before three new cards come; null: as long as it takes (typing, a file). */
export const SPELL_SECONDS: Record<PoolSpellId, number | null> = {
  'firebolt': 10,
  'lightning-bolt': 10,
  'ice-bolt': 10,
  'machine-gun': 10,
  'brush-wand': 60,
  'random-object': 20,
  'random-sky': 8,
  'portal-create': null,
  'text-to-3d': null,
  'text-3d': null,
  'own-media': null,
  'browser': null,
}

/** Spells drawn only when this Oasis has said it can do them (own-media: uploads open). Closed until told. */
const gatedOff = new Set<PoolSpellId>(['own-media'])
/** GET /api/media/list's `uploads` (the doorman's OASIS_MEDIA_UPLOADS): own-media joins the draws only when true. */
export function setMediaUploads(on: boolean): void {
  if (on) gatedOff.delete('own-media')
  else gatedOff.add('own-media')
}
/** The spells a draw may use now. */
export function drawablePool(): PoolSpellId[] {
  return THREE_SPELLS_POOL.filter(id => !gatedOff.has(id))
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

/** The switch is on and the world is loading: wait for it. */
export function armThreeSpells(): void {
  if (state.phase !== 'off') return
  state = { ...state, phase: 'waiting' }
  emit()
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
  const offer = drawThree(state.offer, random)
  state = { ...state, phase: 'choosing', offer, chosen: null, endsAt: null, rounds: state.rounds + 1 }
  emit()
  return offer
}

/** A card tapped. Returns false if it was not one of the cards shown. */
export function chooseSpell(id: PoolSpellId, now = Date.now()): boolean {
  if (state.phase !== 'choosing' || !state.offer.includes(id)) return false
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

/** Free play (the cards' own button, or the spell book opened): the guided round ends for good this visit. */
export function freePlay(): void {
  if (state.phase === 'off' || state.phase === 'free') return
  state = { ...state, phase: 'free', chosen: null, endsAt: null }
  emit()
}

/** Tests only. */
export function resetThreeSpellsForTests(): void {
  state = { phase: 'off', offer: [], chosen: null, endsAt: null, rounds: 0 }
  gatedOff.clear(); gatedOff.add('own-media')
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
