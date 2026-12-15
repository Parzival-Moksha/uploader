// ░▒▓ MISSION VOICE — talking into a mission, with Mindcraft open or not (Mindcraft item 7; the owner, 7 Dec) ▓▒░
// "The always-on recording box shows the mission's title instead of an agent's name while he talks to a mission,
// with the same timer; long titles wrap at a maximum width; an XP counter beside the timer."
// A mission's answer box uses the same mic and draft store as an agent's box (village-dictation.ts), under the key
// mission:<file>. So closing Mindcraft keeps the mic on and the words in the box, the voice widget shows the mission,
// and a page reload keeps the draft. The widget reads the mission's title, priority and valor from here.

import { xpForMinutes } from './mission-xp'

export const MISSION_VOICE_PREFIX = 'mission:'
/** Where the kept sound of a mission's voice typing says it was said (as before, with the hook's keepAs). */
export const MISSION_KEEP_AS = 'Carbon missions'

/** The dictation key of a mission's answer box. */
export const missionVoiceKey = (file: string): string => `${MISSION_VOICE_PREFIX}${file}`

/** The mission file of a dictation key, or null for an agent's (or any other) key. */
export function missionFileOf(key: string): string | null {
  return missionTargetOf(key)?.replace(/^(carbon|silicon):/, '') || null
}
/** Draft/title identity can include the lane; file-focused legacy consumers still receive the basename. */
export function missionTargetOf(key: string): string | null {
  return typeof key === 'string' && key.startsWith(MISSION_VOICE_PREFIX) ? key.slice(MISSION_VOICE_PREFIX.length) || null : null
}

/** Where a draft's kept sound is filed: an agent's id, or the mission boxes' label. */
export const keepLabelOf = (key: string): string => (missionFileOf(key) ? MISSION_KEEP_AS : key)

export interface MissionTalk {
  title: string
  /** The mission's priority (0..1), or null when unscored: its XP multiplier. */
  priority: number | null
  /** His valor on it (0..3, default 1). */
  valor: number
}

const G = globalThis as typeof globalThis & { __oasisMissionTalks?: Map<string, MissionTalk> }
// On globalThis like the drafts, so a hot reload of this module keeps what the open boxes told it.
const talks: Map<string, MissionTalk> = (G.__oasisMissionTalks ||= new Map())

/** The answer box says which mission it is (title, priority, valor) for the widget. */
export function rememberMissionTalk(file: string, talk: MissionTalk): void {
  if (!file) return
  const title = String(talk.title || '').replace(/\s+/g, ' ').trim() || file
  const valor = typeof talk.valor === 'number' && Number.isFinite(talk.valor) ? talk.valor : 1
  const priority = typeof talk.priority === 'number' && Number.isFinite(talk.priority) ? talk.priority : null
  talks.set(file, { title, priority, valor })
}

export function missionTalkOf(file: string): MissionTalk | null {
  return talks.get(file) || null
}

/** XP for this long talking into the mission: minutes × its multiplier × valor (mission-xp.ts), to one decimal. */
export function missionTalkXp(ms: number, talk: MissionTalk | null): number {
  const minutes = Math.max(0, Number.isFinite(ms) ? ms : 0) / 60_000
  return Math.round(xpForMinutes(minutes, talk?.priority ?? null, talk?.valor ?? 1) * 10) / 10
}

/** The list a mission voice key belongs to (a target with no prefix is one for him). */
export function missionLaneOf(key: string): 'carbon' | 'silicon' {
  return missionTargetOf(key)?.startsWith('silicon:') ? 'silicon' : 'carbon'
}

export interface VoiceFocus { file: string; lane: 'carbon' | 'silicon' }
/** One step of the voice box's hold on his focus: it takes the card he talks into when nothing else holds the focus,
 *  and lets go only of what it took, the same file in the same list. `set`: undefined leaves it, null lets it go. */
export function voiceFocusStep(held: { agent: unknown; mission: string | null; lane?: string }, took: VoiceFocus | null, talking: VoiceFocus | null): { set: VoiceFocus | null | undefined; took: VoiceFocus | null } {
  let set: VoiceFocus | null | undefined
  let free = !held.agent && !held.mission
  if (took && (talking?.file !== took.file || talking.lane !== took.lane)) {
    if (!held.agent && held.mission === took.file && held.lane === took.lane) { set = null; free = true }
    took = null
  }
  if (talking && free) { set = talking; took = talking }
  return { set, took }
}
