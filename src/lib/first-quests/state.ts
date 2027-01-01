// ░▒▓ FIRST QUESTS — the chain a newcomer is walked through on a fresh install (pure state) ▓▒░
// The owner, 30 Nov: onboarding "is still an unsolved thing"; "an auto pop-up series of quests", about ten minutes.
// Spec: C:/7c_oasis/docs/missions/onboarding.md, 'First quests'. One quest at a time in a small tracker; never a modal;
// each can be skipped, "skip all" ends it; on a fresh install (no agents, no worlds of one's own). The owner, 7 Dec:
// a first arrival also answers build, shoot, or random, including on the deployed Oasis (welcome.ts). ?quests=1 or
// Help > Replay first quests plays it again, ?quests=0 turns it off.
// Who: this file (Battlemage) is the chain and its state; the welcome choice is welcome.ts. Hipster draws the quests
// (first-quests/copy.ts for the words, forge/first-quests/QuestTracker.tsx); Citizens sends the signals for quests 4 to
// 7 (oasis:quest-signal); Wizard places the light (setQuestLight) and the dummy (first-minute.ts startFirstMinute).
// Quests 1 to 3 are detected by FirstQuestsLayer. No React, no three here.

import { choiceFromSave, pathFor, type WelcomeChoice } from './welcome'
import { BASIC_STEPS, MOVE_DIRECTIONS, type BasicStep, type MoveDirection } from './basics'
import { isReturningVisitor } from '../first-visit'

export type QuestId = 'talk-anorak' | 'walk-to-light' | 'place-thing' | 'cast-dummy' | 'change-body' | 'see-keys' | 'summon-agent' | 'talk-agent' | 'agent-builds' | 'pick-agent' | 'bring-session'
export type QuestRuntime = 'claude' | 'codex' | null

export interface Quest { id: QuestId; title: string; hint: string; optional?: boolean }

/** The order, with fallback words (Hipster's copy.ts has the real ones, keys from Settings > Controls). */
// Ten, in Anorak's order (19:07, 30 Nov, the owner's call left to him: building early, the menus after the dummy).
export const QUESTS: readonly Quest[] = [
  { id: 'walk-to-light', title: 'Walk to the light', hint: 'WASD to walk, the mouse to look' },
  { id: 'place-thing', title: 'Place something', hint: 'B opens the spell book: pick a thing, click to place it' },
  { id: 'cast-dummy', title: 'Hit the dummy three times', hint: 'Firebolt is in your hand: left click' },
  { id: 'change-body', title: 'Change your body', hint: 'K opens Character: pick another body' },
  { id: 'see-keys', title: 'See what you have', hint: 'Open Keys' },
  { id: 'summon-agent', title: 'Summon your first agent', hint: 'Agents: summon one' },
  { id: 'talk-agent', title: 'Talk to it', hint: 'Walk up to it and press V' },
  { id: 'agent-builds', title: 'Ask it to build something', hint: 'Say: build a campfire next to me' },
  { id: 'pick-agent', title: 'Pick the agent you want to build', hint: 'Open the Academy and pick one' },
  { id: 'bring-session', title: 'Bring in a session you already have', hint: 'Optional', optional: true },
]
export const QUEST_ORDER: readonly QuestId[] = QUESTS.map(q => q.id)
const KNOWN_QUEST_IDS: ReadonlySet<QuestId> = new Set<QuestId>([...QUEST_ORDER, 'talk-anorak'])
export const DUMMY_HITS_FOR_QUEST = 3
/** XP a finished quest pays, once ever, into Mindcraft's one total (/api/first-quests/xp): level 2 (100) at the second. */
export const QUEST_XP = 60

export interface FirstQuests {
  /** The tracker is up (until the closing card is closed). */
  active: boolean
  current: QuestId | null
  done: QuestId[]
  skipped: QuestId[]
  /** cast-dummy: hits so far of three. */
  progress?: { n: number; of: number }
  /** Which agent runtime the machine has (quest 4's hint); from Citizens. */
  runtime?: QuestRuntime
  /** Every quest done or skipped: the closing card ("You are in."). */
  finished: boolean
  /** The world the chain began in (the light and the dummy stand there). */
  home?: { id: string; name: string }
  /** The current quest belongs to the home world and the player stands in another one: say where, point at nothing. */
  elsewhere: boolean
  /** First arrival, before build / shoot / random. The tracker asks; nothing in the chain is current yet. */
  welcoming: boolean
  /** The answer, once given. Null while the question is up. */
  choice: WelcomeChoice | null
  /** The quests this answer leads to, in order. Empty until they answer. */
  path: readonly QuestId[]
  /** Walk-to-light / newcomer small steps already done (move, look, dash, jump, talk-anorak, zoom; basics.ts). */
  basics: readonly BasicStep[]
  /** Desktop/laptop MOVE progress: which of the 4 directions (W/A/S/D) have been pressed (25% each). */
  moveDirs: readonly MoveDirection[]
  /** Mobile MOVE progress fraction (0..1) while walking with the stick. */
  moveFraction: number
}

/** Quests whose things stand in the home world only (Anorak NPC, Wizard's light and dummy). */
export const WORLD_BOUND_QUESTS: ReadonlySet<QuestId> = new Set<QuestId>(['talk-anorak', 'walk-to-light', 'cast-dummy'])

/** replay: started by ?quests=1 or Help > Replay (no real data touched: no XP booked), not by a fresh install. */
interface Stored { v: 1; active: boolean; done: QuestId[]; skipped: QuestId[]; closed: boolean; decided: boolean; replay?: boolean; home?: { id: string; name: string } | null; choice: WelcomeChoice | null; basics?: BasicStep[]; paidBasics?: BasicStep[]; moveDirs?: MoveDirection[]; moveFraction?: number }
const STORAGE_KEY = 'oasis-first-quests-v1'
const PARAM_KEY = 'oasis-first-quests-param'

let stored: Stored = { v: 1, active: false, done: [], skipped: [], closed: false, decided: false, choice: null }
let progress: FirstQuests['progress']
let runtime: QuestRuntime | undefined
let light: { position: [number, number, number]; radius: number } | null = null
/** On the deployed Oasis the chain never shows, whatever is stored or asked (Merge Goat, 30 Nov). */
let hostedPage = false
/** A hosted visitor who cannot write must not be given place-thing (it cannot be finished). Unknown fails closed. */
let worldWritable = false
/** The world the player stands in now (setQuestWorld, from the layer). */
let here: { id: string; name: string } | null = null
/**
 * What the world on screen is, for the chain: 'loading' (its contents, or the world the address links to, have not
 * arrived yet), 'quiet' (a Google Form or a slide deck, quiet-worlds.ts) or 'open'. Only an open world shows the
 * chain, counts its steps, and can become its home (Merge Kid, 13 Dec). A page starts 'loading' until the layer
 * reports the world (a stored chain does not flash up before it); tests (resetFirstQuestsForTests) start 'open'.
 */
export type QuestWorldKind = 'loading' | 'quiet' | 'open'
let worldKind: QuestWorldKind = 'loading'
/** The world the page's address links to (/w/<id>, a short code), until it has been reached or given up. */
let linkWorld: string | null = null
/** The last view the layer reported (giving up the link reads it again). */
let lastView: QuestWorldView | null = null
let snapshot: FirstQuests = derive()
let loaded = false
const listeners = new Set<() => void>()

function storage(): Storage | null {
  try { return typeof window !== 'undefined' ? window.localStorage : null } catch { return null }
}
function load(): void {
  if (loaded) return
  loaded = true
  isReturningVisitor() // asked before anything of this visit is saved: ?quests=1 saves at once (Merge Goat, 24 Dec)
  try {
    const raw = storage()?.getItem(STORAGE_KEY)
    if (raw) {
      const s = JSON.parse(raw) as Partial<Stored>
      const ids = (a: unknown) => (Array.isArray(a) ? a.filter((x): x is QuestId => KNOWN_QUEST_IDS.has(x as QuestId)) : [])
      const home = s.home && typeof s.home === 'object' && typeof s.home.id === 'string' ? { id: s.home.id, name: String(s.home.name || s.home.id) } : null
      const done = ids(s.done)
      const skipped = ids(s.skipped)
      // A chain already underway before the welcome existed keeps going (random is the old order). A browser that
      // has not started has no answer yet, so the question shows.
      const choice = choiceFromSave(s.choice, done.length > 0 || skipped.length > 0)
      const steps = (a: unknown) => (Array.isArray(a) ? a.filter((x): x is BasicStep => BASIC_STEPS.includes(x as BasicStep)) : [])
      const basics = steps(s.basics)
      const paidBasics = steps(s.paidBasics).filter(x => basics.includes(x))
      const moveDirs = Array.isArray(s.moveDirs) ? s.moveDirs.filter((x): x is MoveDirection => MOVE_DIRECTIONS.includes(x as MoveDirection)) : []
      const moveFraction = typeof s.moveFraction === 'number' && Number.isFinite(s.moveFraction) ? Math.max(0, Math.min(1, s.moveFraction)) : 0
      stored = { v: 1, active: Boolean(s.active), done, skipped, closed: Boolean(s.closed), decided: Boolean(s.decided), replay: Boolean(s.replay), home, choice, basics, paidBasics, moveDirs, moveFraction }
    }
  } catch { /* a broken entry starts clean */ }
  snapshot = derive()
}
function save(): void {
  try { storage()?.setItem(STORAGE_KEY, JSON.stringify(stored)) } catch { /* private mode: this tab only */ }
}
function derive(): FirstQuests {
  const settled = new Set<QuestId>([...stored.done, ...stored.skipped])
  // The welcome shows on the deployed Oasis too (the owner, 7 Dec). The path there is the short one (pathFor).
  const on = stored.active && !stored.closed && worldKind === 'open'
  const welcoming = on && !stored.choice
  const path = stored.choice ? pathFor(stored.choice, hostedPage, worldWritable) : []
  const current = on && stored.choice ? path.find(id => !settled.has(id)) ?? null : null
  return {
    active: on,
    current,
    done: [...stored.done],
    skipped: [...stored.skipped],
    ...(current === 'cast-dummy' && progress ? { progress } : {}),
    ...(runtime !== undefined ? { runtime } : {}),
    finished: on && Boolean(stored.choice) && current === null,
    ...(stored.home ? { home: { ...stored.home } } : {}),
    elsewhere: Boolean(current && WORLD_BOUND_QUESTS.has(current) && stored.home && here && here.id !== stored.home.id),
    welcoming,
    choice: stored.choice,
    path,
    basics: [...(stored.basics ?? [])],
    moveDirs: [...(stored.moveDirs ?? [])],
    moveFraction: stored.basics?.includes('move') ? 1 : (stored.moveFraction ?? 0),
  }
}
function emit(): void {
  snapshot = derive()
  save()
  for (const l of listeners) l()
}

/** The state; the same object until it changes (for useSyncExternalStore). */
export function getFirstQuests(): FirstQuests { load(); return snapshot }

/** The welcome Shoot choice goes straight to aiming. Random still gets the guided dummy quest. */
export function isWelcomeShoot(state: FirstQuests): boolean {
  return state.choice === 'shoot' && state.current === 'cast-dummy' && !state.elsewhere
}

/** Quest 1 (walk to the light) is still open: the tracker's top line says so, and nothing else may ask for the screen then (Three Spells waits). */
export function walkToLightOpen(): boolean {
  load()
  return snapshot.active && snapshot.choice !== 'shoot' && !snapshot.done.includes('walk-to-light') && !snapshot.skipped.includes('walk-to-light')
}

/**
 * The chain is still running: its welcome, a quest, or its closing card is up, or it waits hidden (a form or deck
 * world, a world loading). Three Spells holds its chooser until it is over, so the two never compete for the hand or
 * the screen (the owner's phone playtest, 14 Dec: quest 3 said "you are holding a fire spell" with nothing in hand).
 */
export function firstQuestsRunning(): boolean {
  load()
  return stored.active && !stored.closed
}

/**
 * The first question (build / shoot / random / free play) is owed an answer: on screen, or about to be (the world still
 * loading, the Character menu over it). The "Cast a spell" pointer waits for it (Anorakdev, 24 Dec: one thing at a time).
 */
export function firstQuestionOwed(): boolean {
  load()
  return stored.active && !stored.closed && !stored.choice
}

/** The connection screen sits in front of the first-arrival steps/choices on a fresh local install only. */
export function welcomeConnectionsApply(): boolean {
  load()
  return (snapshot.welcoming || (snapshot.active && snapshot.choice === 'steps')) && !stored.replay && !hostedPage
}
export function subscribeFirstQuests(fn: () => void): () => void {
  load()
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

// ── the switch ──

/**
 * Note ?quests= before the page cleans its address (OasisClient). Only noted: the layer applies it once it knows
 * whether this page is the deployed Oasis. Returns what it read.
 */
export function noteFirstQuestsParam(search: string | null): '1' | '0' | 'ask' | null {
  const value = search ? new URLSearchParams(search).get('quests') : null
  if (value !== '1' && value !== '0' && value !== 'ask') return null
  try { window.sessionStorage?.setItem(PARAM_KEY, value) } catch {}
  return value
}

/** The layer, once it knows. ?quests=1 replays the newcomer steps; ?quests=ask opens the Build/Shoot/Random chooser; ?quests=0 turns it off. */
export function applyFirstQuestsParam(hosted: boolean): void {
  setFirstQuestsHosted(hosted)
  let value: string | null = null
  try { value = window.sessionStorage?.getItem(PARAM_KEY) ?? null; window.sessionStorage?.removeItem(PARAM_KEY) } catch {}
  if (value !== '1' && value !== '0' && value !== 'ask') return
  if (value === '1') replayFirstQuests()
  else if (value === 'ask') openWelcomeQuestion()
  else { load(); stored = { ...stored, active: false, closed: true, decided: true }; emit() }
}

export function setFirstQuestsHosted(hosted: boolean): void {
  if (hostedPage === hosted) return
  hostedPage = hosted
  snapshot = derive()
  for (const l of listeners) l()
}

/** The layer, when the open world can or cannot take a placed object. */
export function setQuestWorldWritable(writable: boolean): void {
  if (worldWritable === writable) return
  worldWritable = writable
  snapshot = derive()
  for (const l of listeners) l()
}

/**
 * Decide once whether a newcomer gets the welcome. On the deployed Oasis, every browser that has not answered gets it
 * (the owner, 7 Dec). On an install, only a fresh one (no agents, no worlds of one's own). Decided once per browser
 * (a later empty state does not start it); ?quests=1 overrides. Someone who was on the deployed Oasis before is not asked
 * (the owner, 24 Dec: only for new users), also if they left the question unanswered; quests under way go on.
 */
export function decideFirstQuests(input: { hosted: boolean; freshInstall: boolean }): boolean {
  load()
  if (input.hosted) hostedPage = true
  if (input.hosted && isReturningVisitor() && !stored.replay && !stored.choice && !stored.closed) {
    stored = { ...stored, decided: true, active: false, closed: true }
    emit()
    return false
  }
  if (stored.decided) return stored.active && !stored.closed
  const start = input.hosted || input.freshInstall
  // Newcomers land directly in the 5-step mission stack (MOVE / LOOK / RUN / JUMP / TALK TO ANORAK) with no question screen first.
  stored = { v: 1, active: start, done: [], skipped: [], closed: false, decided: true, replay: false, home: start && worldKind === 'open' ? here : null, choice: start ? 'steps' : null, basics: [], paidBasics: [], moveDirs: [], moveFraction: 0 }
  emit()
  return start
}

/** Opens the Build / Shoot / Random / Free Play question screen (kept reachable even though newcomers start with the 5 steps). */
export function openWelcomeQuestion(): void {
  load()
  stored = { ...stored, active: true, closed: false, decided: true, choice: null }
  emit()
}

/** The first-arrival answer. Can be chosen from the question screen or directly from the default newcomer steps. */
export function chooseWelcome(choice: WelcomeChoice): void {
  load()
  if (!stored.active || stored.closed) return
  if (stored.choice && stored.choice !== 'steps') return
  stored = { ...stored, choice }
  emit()
}

/** From the start: Help > Replay first quests, ?quests=1. Nothing else in the world is touched. */
export function replayFirstQuests(): void {
  load()
  stored = { v: 1, active: true, done: [], skipped: [], closed: false, decided: true, replay: true, home: worldKind === 'open' ? here : null, choice: 'steps', basics: [], paidBasics: [], moveDirs: [], moveFraction: 0 }
  progress = undefined
  emit()
}

// ── moving along ──

/** A quest is done (any time: one done early is ticked off and skipped over when it comes up). */
export function completeQuest(id: QuestId): void {
  load()
  // Not while the world on screen is loading or is a form or a deck: nothing is counted there.
  if (!stored.active || stored.closed || stored.done.includes(id) || worldKind !== 'open') return
  const wasCurrent = snapshot.current === id
  stored = { ...stored, done: [...stored.done, id], skipped: stored.skipped.filter(s => s !== id) }
  if (id === 'cast-dummy') progress = undefined
  emit()
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('oasis:quest-complete', { detail: { id, next: snapshot.current, wasCurrent } }))
}

export function skipQuest(id: QuestId): void {
  load()
  if (!stored.active || stored.closed || stored.done.includes(id) || stored.skipped.includes(id)) return
  stored = { ...stored, skipped: [...stored.skipped, id] }
  emit()
}

/**
 * One of the small control steps happened (the owner, 13 Dec: each one turns green with a pop, a sound and XP).
 * Taught by walk-to-light, but counted while any quest of the chain is up: a player who reaches the light before
 * turning the camera can still earn it (Merge Kid, 13 Dec). Once per chain. Returns whether it was new; tells the
 * page (oasis:quest-step { step, payXp }): a replay pays nothing, like the quests themselves.
 */
export function completeBasicStep(step: BasicStep): boolean {
  load()
  // Also on the closing card (a one-quest path, such as a read-only Build, ends at the light; Merge Kid, 13 Dec).
  if (!BASIC_STEPS.includes(step) || !snapshot.active || (!snapshot.current && !snapshot.finished)) return false
  if ((stored.basics ?? []).includes(step)) return false
  stored = {
    ...stored,
    basics: [...(stored.basics ?? []), step],
    ...(step === 'move' ? { moveDirs: [...MOVE_DIRECTIONS], moveFraction: 1 } : {}),
  }
  emit()
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('oasis:quest-step', { detail: { step, payXp: !stored.replay } }))
  return true
}

/** Record one desktop/laptop movement direction (W/A/S/D or arrows): each adds 25%, all 4 complete MOVE. */
export function recordMoveDirection(dir: MoveDirection): { added: boolean; count: number; completed: boolean } {
  load()
  if (!MOVE_DIRECTIONS.includes(dir) || !snapshot.active || (!snapshot.current && !snapshot.finished)) {
    return { added: false, count: (stored.moveDirs ?? []).length, completed: (stored.basics ?? []).includes('move') }
  }
  if ((stored.basics ?? []).includes('move')) {
    return { added: false, count: MOVE_DIRECTIONS.length, completed: true }
  }
  const prev = stored.moveDirs ?? []
  if (prev.includes(dir)) return { added: false, count: prev.length, completed: false }
  const next = [...prev, dir]
  stored = { ...stored, moveDirs: next, moveFraction: next.length / MOVE_DIRECTIONS.length }
  emit()
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('oasis:quest-move-progress', { detail: { dir, count: next.length, total: MOVE_DIRECTIONS.length } }))
  }
  if (next.length >= MOVE_DIRECTIONS.length) {
    completeBasicStep('move')
    return { added: true, count: next.length, completed: true }
  }
  return { added: true, count: next.length, completed: false }
}

/** Record smooth mobile stick walking progress (0..1); completes MOVE once >= 1. */
export function recordMobileMoveProgress(fraction: number): boolean {
  load()
  if (!snapshot.active || (!snapshot.current && !snapshot.finished) || (stored.basics ?? []).includes('move')) return false
  const clamped = Math.max(0, Math.min(1, Number.isFinite(fraction) ? fraction : 0))
  const prev = stored.moveFraction ?? 0
  if (clamped <= prev + 0.02 && clamped < 1) return false
  stored = { ...stored, moveFraction: clamped }
  emit()
  if (clamped >= 1) return completeBasicStep('move')
  return false
}

/**
 * The steps done whose award has no answer yet. None on a replay. The server books a step's award once ever per
 * visitor (POST /api/xp/first-step), so an owed step is simply sent again until an answer comes: a lost answer, a
 * 429 or a second tab never pays twice (Merge Kid, 13 Dec).
 */
export function unpaidBasicSteps(): BasicStep[] {
  load()
  if (stored.replay) return []
  return (stored.basics ?? []).filter(x => !(stored.paidBasics ?? []).includes(x))
}

/** The server answered for this step (booked now, or already before): no longer owed. */
export function markBasicStepPaid(step: BasicStep): void {
  load()
  if (!(stored.basics ?? []).includes(step) || (stored.paidBasics ?? []).includes(step)) return
  stored = { ...stored, paidBasics: [...(stored.paidBasics ?? []), step] }
  emit()
}

/** One step's answer from the server: `xp` above 0 only for the request that booked it. */
export type StepAwardAnswer = { ok: true; xp: number } | { ok: false }

/**
 * Sends every owed step's award, one at a time. No answer (offline, 429, 5xx) stops with 'later': the step stays owed
 * and is sent again. `onPaid` runs only for the request that booked XP (the "+25").
 */
export async function payOwedBasicSteps(send: (step: BasicStep) => Promise<StepAwardAnswer>, onPaid: (step: BasicStep, xp: number) => void): Promise<'done' | 'later'> {
  for (let step = unpaidBasicSteps()[0]; step; step = unpaidBasicSteps()[0]) {
    const answer = await send(step)
    if (!answer.ok) return 'later'
    if (unpaidBasicSteps().includes(step)) {
      markBasicStepPaid(step)
      if (answer.xp > 0) onPaid(step, answer.xp)
    }
  }
  return 'done'
}

/** Do the small steps (and, on the deployed Oasis, the quests) pay into the visitor's own XP? Not on a replay. */
export function questStepsPay(): boolean { load(); return !stored.replay }

/** Does a finished quest pay XP? Only on a chain a fresh install started: a replay touches no real data (Merge Goat). */
export function firstQuestsPayXp(): boolean { load(); return !stored.replay && !hostedPage }

/** Ends the chain at once: the tracker goes, no closing card. */
export function skipAllQuests(): void {
  load()
  stored = { ...stored, active: false, closed: true }
  emit()
}

/** The closing card's close. */
export function closeFirstQuests(): void {
  load()
  stored = { ...stored, closed: true }
  emit()
}

/**
 * The next day the plaza is swept: "You did it!" does not come back over the empty spot (Anorakdev, 27 Dec). Only for
 * somebody back from an earlier visit, whose chain is done and had them build; `standing`: a thing of theirs still is.
 */
export function closeFinishedOverNothing(standing: boolean): void {
  load()
  if (standing || !hostedPage || !isReturningVisitor() || !stored.active || stored.closed || stored.replay || !stored.choice || !stored.done.includes('place-thing')) return
  const settled = new Set<QuestId>([...stored.done, ...stored.skipped])
  if (pathFor(stored.choice, true, true).every(id => settled.has(id))) closeFirstQuests()
}

// ── inputs ──

export function setQuestProgress(n: number, of: number): void {
  const next = { n: Math.max(0, Math.min(of, Math.floor(n))), of }
  if (progress && progress.n === next.n && progress.of === next.of) return
  progress = next
  emit()
}

export function setQuestRuntime(value: QuestRuntime): void {
  if (runtime === value) return
  runtime = value
  emit()
}

/**
 * The world the player stands in (the layer, on each world change). The chain's home is the first world it is seen in
 * (the 0.7.4 pre-gate: a fresh page opens in the world last visited, and the box said 'Walk to the light' in the Studio).
 */
export function setQuestWorld(world: { id: string; name: string } | null): void {
  load()
  if (here?.id === world?.id && here?.name === world?.name) return
  here = world
  if (world && stored.active && !stored.closed && !stored.home && worldKind === 'open') stored = { ...stored, home: world }
  emit()
}

export interface QuestWorldView {
  /** The world on screen: the one being viewed in view mode, else the active one. */
  world: { id: string; name: string } | null
  /** Its contents have arrived (view mode: the public world's answer; one's own: the load finished). */
  loaded: boolean
  /** It is a Google Form or a slide-deck world (quiet-worlds.ts isQuietQuestWorld). */
  quiet: boolean
}

/** OasisClient, from the page's address: the world it links to (null for none). Until it is on screen, all waits. */
export function noteQuestLink(worldId: string | null): void {
  load()
  linkWorld = worldId || null
  if (lastView) placeQuestWorld(lastView.world, questWorldKind(lastView, linkWorld))
}

/** What the chain makes of a view: 'open' only once loaded, and once the linked world (if any) is the one shown. */
export function questWorldKind(view: QuestWorldView, link: string | null): QuestWorldKind {
  if (!view.world || !view.loaded) return 'loading'
  if (link && view.world.id !== link) return 'loading'
  return view.quiet ? 'quiet' : 'open'
}

/**
 * The layer, whenever the world on screen, its loading or its kind changes. A form or slide-deck world shows and
 * counts nothing and is never the chain's home; neither is a world still loading, nor the world shown before the
 * linked one arrives (the forge default, Portal Zero behind a /forms link). The chain's home is the first open world.
 * The linked world reached (or left while still loading: not found, not public) ends the wait for it.
 */
export function setQuestWorldView(view: QuestWorldView): void {
  load()
  if (linkWorld && view.world && view.loaded && view.world.id === linkWorld) linkWorld = null
  else if (linkWorld && lastView?.world?.id === linkWorld && !lastView.loaded && view.world?.id !== linkWorld) linkWorld = null
  lastView = view
  placeQuestWorld(view.world, questWorldKind(view, linkWorld))
}

/**
 * The world on screen as the chain sees it, whether or not the chain is on: 'loading' (still arriving, or the world the
 * address links to is not on screen yet), 'quiet' (a Google Form or slide-deck world) or 'open'. Three Spells waits on it
 * too (Merge Kid on cb56c2c1: a held portal load showed the old world's objects, so the quiet test alone said ordinary).
 */
export function questWorldKindNow(): QuestWorldKind { load(); return worldKind }

/** The layer, when the linked world never came (no world list to open it from): stop waiting for it. */
export function giveUpQuestLink(): void {
  load()
  if (!linkWorld) return
  linkWorld = null
  if (lastView) placeQuestWorld(lastView.world, questWorldKind(lastView, null))
}

function placeQuestWorld(world: { id: string; name: string } | null, kind: QuestWorldKind): void {
  if (here?.id === world?.id && here?.name === world?.name && worldKind === kind) return
  here = world
  worldKind = kind
  // A home that has since become a form or a deck world (its contents changed): the light no longer stands there.
  if (kind === 'quiet' && world && stored.home?.id === world.id) stored = { ...stored, home: null }
  if (kind === 'open' && world && stored.active && !stored.closed && !stored.home) stored = { ...stored, home: world }
  emit()
}

/** Wizard: where the light stands (quest 1 is done within `radius` of it). */
export function setQuestLight(value: { position: [number, number, number]; radius: number } | null): void { light = value }
export function getQuestLight(): { position: [number, number, number]; radius: number } | null { return light }

// Signalled by others (window oasis:quest-signal): Citizens 6, 7, 8, 10; Hipster change-body; the Academy see-keys, pick-agent.
const SIGNAL_QUESTS = new Set<QuestId>(['change-body', 'see-keys', 'summon-agent', 'talk-agent', 'agent-builds', 'pick-agent', 'bring-session'])
/** A signal (oasis:quest-signal, detail { quest } or { runtime }): returns whether it was taken. */
export function takeQuestSignal(detail: { quest?: unknown; runtime?: unknown } | null | undefined): boolean {
  if (!detail) return false
  let taken = false
  if (detail.runtime === 'claude' || detail.runtime === 'codex' || detail.runtime === null) { setQuestRuntime(detail.runtime); taken = true }
  if (typeof detail.quest === 'string' && SIGNAL_QUESTS.has(detail.quest as QuestId)) { completeQuest(detail.quest as QuestId); taken = true }
  return taken
}

/** Tests only: forget everything (storage included). */
export function resetFirstQuestsForTests(): void {
  stored = { v: 1, active: false, done: [], skipped: [], closed: false, decided: false, choice: null }
  progress = undefined
  runtime = undefined
  light = null
  hostedPage = false
  worldWritable = false
  worldKind = 'open'
  linkWorld = null
  lastView = null
  here = null
  loaded = true
  try { storage()?.removeItem(STORAGE_KEY) } catch {}
  snapshot = derive()
}
