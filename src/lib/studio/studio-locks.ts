// Which Studio stations are see-through on this machine (Anorak, 1 Dec 13:41; the owner: "skills that any LLM can do
// pretty much without any API keys", music and sounds "available right out of the gate"). A station is SOLID and turns
// when this machine has what its skill needs, by a machine check alone (the key or account mark in Keys, ffmpeg, the
// transcriber): that answer is the Academy's (per skill: met, and a plain line why not). Prof's check is never a gate:
// a pass pays XP and marks the skill, nothing more. A station whose needs are not met is one to learn: see-through, its
// line says what is missing, and F opens that skill's sheet instead of turning it. Unknown (the Academy's answer not
// in yet): every station usable. This module imports nothing, so the world store can ask it; BrowserWindowFocus feeds it.

import { stationById } from './studio-ids'

/** One skill's needs on this machine: met, else a plain line why not, and a one-time setup to offer if there is one. */
export interface SkillNeeds { met: boolean; why?: string; setup?: string }

let needs: Readonly<Record<string, SkillNeeds>> | null = null
const listeners = new Set<() => void>()

function sameNeeds(a: Readonly<Record<string, SkillNeeds>> | null, b: Readonly<Record<string, SkillNeeds>> | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  return keys.every(k => b[k] && a[k].met === b[k].met && a[k].why === b[k].why && a[k].setup === b[k].setup)
}

/** Each skill's needs on this machine, or null when unknown (then nothing is locked). */
export function setStudioSkillNeeds(next: Readonly<Record<string, SkillNeeds>> | null): void {
  if (sameNeeds(needs, next)) return
  needs = next
  listeners.forEach(fn => fn())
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

export function studioStationLocked(objectId: string): boolean {
  return studioSkillToLearn(objectId) !== null
}

/** What a locked station says it is missing, in plain words ('' when it is usable or nothing is known). */
export function studioStationWhy(objectId: string): string {
  const found = needsOf(objectId)
  return found && !found.needs.met ? (found.needs.why || 'Not set up on this computer yet.') : ''
}

/** The Academy skill a station stands for (its sheet: from the 'i' on a solid station, F on a locked one). */
export function studioStationSkill(objectId: string): string | null {
  return stationById(objectId)?.skill ?? null
}
