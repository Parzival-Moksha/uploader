// ░▒▓ WELCOME ANORAK NPC — newcomer guide standing ahead of spawn with a gold "!" ▓▒░
// Natural proximity E (desktop) or Talk button (phone), just like the real village.
// Until Anorak's full dialogue script is agreed, he says one warm welcome line and that is the end.
// The gold exclamation mark disappears as soon as the player talks to him.

import { closeFirstQuests, completeBasicStep, completeQuest, getFirstQuests, subscribeFirstQuests, type FirstQuests } from './state'

const REQUIRED_NEWCOMER_BASICS = ['move', 'look', 'dash', 'jump'] as const

export function isNewcomerChecklistComplete(q: Pick<FirstQuests, 'choice' | 'done' | 'basics'> = getFirstQuests()): boolean {
  if (q.choice !== 'steps') return false
  return q.done.includes('talk-anorak') && REQUIRED_NEWCOMER_BASICS.every(step => q.basics.includes(step))
}

export const ANORAK_TALK_RADIUS_M = 4.2
/** Shipped CC0 wizard body (Polygonal Mind) reserved exclusively for Welcome Anorak — never dealt to newcomers. */
export const WELCOME_ANORAK_AVATAR = '/avatars/gallery/Wizzir.vrm'
export const ANORAK_WELCOME_LINE =
  "Welcome to the Oasis! You've got your legs — look around, build something, or make this world yours."

export interface WelcomeAnorakState {
  /** True while Anorak is standing in the world for the newcomer. */
  visible: boolean
  /** True while the player is within natural talk distance (ANORAK_TALK_RADIUS_M). */
  nearby: boolean
  /** True once the player has talked to Anorak (gold "!" is gone). */
  talked: boolean
  /** True while his one-line welcome card is showing. */
  greetingOpen: boolean
  /** World position [x, y, z] where Anorak stands, or null when not mounted. */
  position: [number, number, number] | null
}

let state: WelcomeAnorakState = {
  visible: false,
  nearby: false,
  talked: false,
  greetingOpen: false,
  position: null,
}

const listeners = new Set<() => void>()
function emit(): void {
  for (const fn of listeners) fn()
}

export function getWelcomeAnorakState(): WelcomeAnorakState {
  return state
}

export function subscribeWelcomeAnorak(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

export function setWelcomeAnorakWorldState(patch: Partial<Pick<WelcomeAnorakState, 'visible' | 'nearby' | 'position'>>): void {
  const nextVisible = patch.visible ?? state.visible
  const nextNearby = nextVisible ? (patch.nearby ?? state.nearby) : false
  const nextPos = patch.position !== undefined ? patch.position : state.position
  if (
    nextVisible === state.visible &&
    nextNearby === state.nearby &&
    nextPos?.[0] === state.position?.[0] &&
    nextPos?.[1] === state.position?.[1] &&
    nextPos?.[2] === state.position?.[2]
  ) {
    return
  }
  state = {
    ...state,
    visible: nextVisible,
    nearby: nextNearby,
    position: nextPos,
    greetingOpen: nextVisible ? state.greetingOpen : false,
  }
  emit()
}

/** Player walked close to Anorak and pressed E / tapped Talk / clicked him. */
export function talkToWelcomeAnorak(): boolean {
  if (!state.visible) return false
  state = { ...state, talked: true, greetingOpen: true }
  emit()
  completeQuest('talk-anorak')
  completeBasicStep('talk-anorak')
  return true
}

export function dismissWelcomeAnorakGreeting(): void {
  if (!state.greetingOpen) return
  state = { ...state, greetingOpen: false }
  emit()
  if (isNewcomerChecklistComplete()) closeFirstQuests()
}

export function resetWelcomeAnorakState(): void {
  state = {
    visible: false,
    nearby: false,
    talked: false,
    greetingOpen: false,
    position: null,
  }
  emit()
}

// Keep in-page replays in sync: when a fresh newcomer run starts with talk-anorak undone, restore the gold "!" and E talk.
subscribeFirstQuests(() => {
  const q = getFirstQuests()
  if (q.active && q.choice === 'steps' && !q.done.includes('talk-anorak') && !q.basics.includes('talk-anorak')) {
    if (state.talked || state.greetingOpen) {
      state = { ...state, talked: false, greetingOpen: false }
      emit()
    }
  }
})
