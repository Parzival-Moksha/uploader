// Which Studio stations are see-through on this machine (Anorak, 1 Dec 13:41; the owner: "skills that any LLM can do
// pretty much without any API keys", music and sounds "available right out of the gate"). A station is SOLID and turns
// when this machine has what its skill needs, by a machine check alone (the key or account mark in Keys, ffmpeg, the
// transcriber): that answer is the Academy's (per skill: met, and a plain line why not). Prof's check is never a gate:
// a pass pays XP and marks the skill, nothing more. A station whose needs are not met is one to learn: see-through, its
// line says what is missing, and F opens that skill's sheet instead of turning it. Unknown (the Academy's answer not
// in yet): every station usable. This module imports nothing, so the world store can ask it; BrowserWindowFocus feeds it.

import { FEATURE_KEY_RULES } from '../feature-keys'
import { stationById } from './studio-ids'

/** One skill's needs on this machine: met, else a plain line why not, and a one-time setup to offer if there is one. */
export interface SkillNeeds { met: boolean; why?: string; setup?: string; /** Usable, but a part is missing: the line that says so. */ notice?: string }

/** One keyed station's key on this machine (GET /api/keys/status, Tyler's bb5b33b6): the feature id is the station's
 *  object id (studio-voice, studio-illustration). */
export interface StationKeyState { ready: boolean; keychainKey?: string; voiceConfigured?: boolean }

let needs: Readonly<Record<string, SkillNeeds>> | null = null
let keys: Readonly<Record<string, StationKeyState>> | null = null
const listeners = new Set<() => void>()

function sameNeeds(a: Readonly<Record<string, SkillNeeds>> | null, b: Readonly<Record<string, SkillNeeds>> | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  return keys.every(k => b[k] && a[k].met === b[k].met && a[k].why === b[k].why && a[k].setup === b[k].setup && a[k].notice === b[k].notice)
}

/** Each skill's needs on this machine, or null when unknown (then nothing is locked). */
export function setStudioSkillNeeds(next: Readonly<Record<string, SkillNeeds>> | null): void {
  if (sameNeeds(needs, next)) return
  needs = next
  listeners.forEach(fn => fn())
}

/** The keyed stations' keys (Architect, 6 Dec, on Anorak's call: a station whose key this person lacks says NEEDS A KEY
 *  with the key's name only, and F opens the keychain there). Fed by StationPanel3D from the page's copy of
 *  /api/keys/status; null when unknown (then no station is locked for a key). */
export function setStudioKeyStates(next: Readonly<Record<string, StationKeyState>> | null): void {
  const same = keys === next || (!!keys && !!next && Object.keys(FEATURE_KEY_RULES).every(id =>
    keys![id]?.ready === next[id]?.ready && keys![id]?.keychainKey === next[id]?.keychainKey && keys![id]?.voiceConfigured === next[id]?.voiceConfigured))
  if (same) return
  keys = next
  listeners.forEach(fn => fn())
}

function missingKey(objectId: string): StationKeyState | null {
  const state = keys?.[objectId]
  return state && !state.ready ? state : null
}

/** The keychain entry to open when this station's key is missing (F on it); else null. */
export function studioStationKeychain(objectId: string): string | null {
  return missingKey(objectId)?.keychainKey ?? null
}

/** The missing key's name for the plate, nothing more ('ElevenLabs key'; Hipster: never the route's whole sentence). */
export function studioStationKeyName(objectId: string): string {
  if (!missingKey(objectId)) return ''
  const service = FEATURE_KEY_RULES[objectId]?.service
  return service ? `${service} key` : 'a key'
}

export function subscribeStudioLocks(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

function needsOf(objectId: string): { skill: string; needs: SkillNeeds } | null {
  const station = stationById(objectId)
  if (!station?.skill || needs === null) return null
  const known = needs[station.skill]
  return known ? { skill: station.skill, needs: known } : null
}

/** The skill to learn first when this object is a Studio station whose needs this machine does not meet; else null. */
export function studioSkillToLearn(objectId: string): string | null {
  const found = needsOf(objectId)
  return found && !found.needs.met ? found.skill : null
}

export function studioVoiceReady(): boolean {
  return keys?.['studio-voice']?.voiceConfigured === true
}

export function studioStationLocked(objectId: string): boolean {
  return missingKey(objectId) !== null || studioSkillToLearn(objectId) !== null
}

/** What a locked station says it is missing, in plain words ('' when it is usable or nothing is known). A missing key
 *  is named first: it is the one thing the person can fix in a minute. */
export function studioStationWhy(objectId: string): string {
  const keyName = studioStationKeyName(objectId)
  if (keyName) return keyName
  const found = needsOf(objectId)
  return found && !found.needs.met ? (found.needs.why || 'Not set up on this computer yet.') : ''
}

/** What a usable station cannot do yet ('' when it is whole or nothing is known). */
export function studioStationNotice(objectId: string): string {
  const found = needsOf(objectId)
  return found?.needs.met ? found.needs.notice || '' : ''
}

/** The Academy skill a station stands for (its sheet: from the 'i' on a solid station, F on a locked one). */
export function studioStationSkill(objectId: string): string | null {
  return stationById(objectId)?.skill ?? null
}
