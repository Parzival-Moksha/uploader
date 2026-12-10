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

export type QuestId = 'walk-to-light' | 'place-thing' | 'cast-dummy' | 'change-body' | 'see-keys' | 'summon-agent' | 'talk-agent' | 'agent-builds' | 'pick-agent' | 'bring-session'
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
}

/** Quests whose things stand in the home world only (Wizard's light and dummy). */
export const WORLD_BOUND_QUESTS: ReadonlySet<QuestId> = new Set<QuestId>(['walk-to-light', 'cast-dummy'])

/** replay: started by ?quests=1 or Help > Replay (no real data touched: no XP booked), not by a fresh install. */
interface Stored { v: 1; active: boolean; done: QuestId[]; skipped: QuestId[]; closed: boolean; decided: boolean; replay?: boolean; home?: { id: string; name: string } | null; choice: WelcomeChoice | null }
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
let snapshot: FirstQuests = derive()
let loaded = false
const listeners = new Set<() => void>()

function storage(): Storage | null {
  try { return typeof window !== 'undefined' ? window.localStorage : null } catch { return null }
}
function load(): void {
  if (loaded) return
  loaded = true
  try {
    const raw = storage()?.getItem(STORAGE_KEY)
    if (raw) {
      const s = JSON.parse(raw) as Partial<Stored>
      const ids = (a: unknown) => (Array.isArray(a) ? a.filter((x): x is QuestId => QUEST_ORDER.includes(x as QuestId)) : [])
      const home = s.home && typeof s.home === 'object' && typeof s.home.id === 'string' ? { id: s.home.id, name: String(s.home.name || s.home.id) } : null
      const done = ids(s.done)
      const skipped = ids(s.skipped)
      // A chain already underway before the welcome existed keeps going (random is the old order). A browser that
      // has not started has no answer yet, so the question shows.
      const choice = choiceFromSave(s.choice, done.length > 0 || skipped.length > 0)
      stored = { v: 1, active: Boolean(s.active), done, skipped, closed: Boolean(s.closed), decided: Boolean(s.decided), replay: Boolean(s.replay), home, choice }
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
  const on = stored.active && !stored.closed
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
  }
}
function emit(): void {
  const before = snapshot
  snapshot = derive()
  save()
  for (const l of listeners) l()
  if (typeof window === 'undefined') return
  if (!before.finished && snapshot.finished && snapshot.active) window.dispatchEvent(new CustomEvent('oasis:quests-finished'))
}

/** The state; the same object until it changes (for useSyncExternalStore). */
export function getFirstQuests(): FirstQuests { load(); return snapshot }

/** The connection screen sits in front of the first-world choices on a fresh local install only. */
export function welcomeConnectionsApply(): boolean {
  load()
  return snapshot.welcoming && !stored.replay && !hostedPage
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
export function noteFirstQuestsParam(search: string | null): '1' | '0' | null {
  const value = search ? new URLSearchParams(search).get('quests') : null
  if (value !== '1' && value !== '0') return null
  try { window.sessionStorage?.setItem(PARAM_KEY, value) } catch {}
  return value
}

/** The layer, once it knows. ?quests=1 replays the welcome (including on the deployed Oasis); ?quests=0 turns it off. */
export function applyFirstQuestsParam(hosted: boolean): void {
  setFirstQuestsHosted(hosted)
  let value: string | null = null
  try { value = window.sessionStorage?.getItem(PARAM_KEY) ?? null; window.sessionStorage?.removeItem(PARAM_KEY) } catch {}
  if (value !== '1' && value !== '0') return
  if (value === '1') replayFirstQuests()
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
 * (a later empty state does not start it); ?quests=1 overrides.
 */
export function decideFirstQuests(input: { hosted: boolean; freshInstall: boolean }): boolean {
  load()
  if (input.hosted) hostedPage = true
  if (stored.decided) return stored.active && !stored.closed
  const start = input.hosted || input.freshInstall
  stored = { ...stored, decided: true, active: start, closed: false, replay: false, home: start ? here : null, choice: null }
  emit()
  return start
}

/** The first-arrival answer. Skip on the question is "something random". Keys are not taken: W still walks. */
export function chooseWelcome(choice: WelcomeChoice): void {
  load()
  if (!stored.active || stored.closed || stored.choice) return
  stored = { ...stored, choice }
  emit()
}

/** From the start: Help > Replay first quests, ?quests=1. Nothing else in the world is touched. */
export function replayFirstQuests(): void {
  load()
  stored = { v: 1, active: true, done: [], skipped: [], closed: false, decided: true, replay: true, home: here, choice: null }
  progress = undefined
  emit()
}

// ── moving along ──

/** A quest is done (any time: one done early is ticked off and skipped over when it comes up). */
export function completeQuest(id: QuestId): void {
  load()
  if (!stored.active || stored.closed || stored.done.includes(id)) return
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
  if (world && stored.active && !stored.closed && !stored.home) stored = { ...stored, home: world }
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
  here = null
  loaded = true
  try { storage()?.removeItem(STORAGE_KEY) } catch {}
  snapshot = derive()
}
