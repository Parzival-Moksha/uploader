// The welcome a newcomer answers on first arrival (the owner, 7 Dec: "do you want to build, shoot, or do something random?").
// On a fresh install and on the deployed Oasis. It does not take the keyboard: W still walks. The chain after the
// answer is the path below. Shoot is the fire spell and the dummy. Build is making something, and on an install it
// goes on to an agent. Random is the whole chain on an install, and a short mix on the deployed Oasis (no local agent
// there). Words for the tracker; the chain state lives in state.ts.

import type { QuestId } from './state'

export type WelcomeChoice = 'steps' | 'build' | 'shoot' | 'random'

export const WELCOME = {
  header: 'A first question',
  title: 'What do you want to do?',
  line: 'Build, shoot, try something random, or just play.',
  choices: [
    { id: 'build' as const, label: 'Build', note: 'Make something and put it in the world.' },
    { id: 'shoot' as const, label: 'Shoot', note: 'A fire spell, and something to hit.' },
    { id: 'random' as const, label: 'Random', note: 'A little of each. Skip any you do not want.' },
  ],
  /** The fourth, as big as the others: no quests at all (free-play.ts). Not a WelcomeChoice: it has no path. */
  free: { label: 'Free Play', note: 'Just walk around. All spells are in the menu.' },
  /** The painted tile on each answer's button (the owner, 13 Dec: short textured buttons, no reading). */
  pictures: { build: '/ui/spellbook/tiles/catalog-place.gpt2.webp', shoot: '/ui/spellbook/tiles/firebolt.gpt2.webp', random: '/ui/spellbook/tiles/portal-create.gpt2.webp', free: '/ui/spellbook/tiles/free-play.webp' } as const,
}

const FULL: readonly QuestId[] = [
  'walk-to-light', 'place-thing', 'cast-dummy', 'change-body', 'see-keys',
  'summon-agent', 'talk-agent', 'agent-builds', 'pick-agent', 'bring-session',
]

/**
 * The quests that follow this answer, in order. `hosted`: the deployed Oasis, where a local agent is not there to summon.
 * `writable`: the visitor can place an object in this world. A read-only hosted world drops place-thing, or that quest
 * sits until they skip it (Merge Goat, on 5c08eb4e).
 */
export function pathFor(choice: WelcomeChoice, hosted: boolean, writable = false): readonly QuestId[] {
  if (choice === 'steps') return ['talk-anorak']
  const place = !hosted || writable
  if (choice === 'shoot') return ['cast-dummy']
  if (choice === 'build') {
    if (!hosted) return ['walk-to-light', 'place-thing', 'summon-agent', 'talk-agent', 'agent-builds', 'pick-agent', 'bring-session']
    return place ? ['walk-to-light', 'place-thing'] : ['walk-to-light']
  }
  if (!hosted) return FULL
  return place ? ['walk-to-light', 'place-thing', 'cast-dummy'] : ['walk-to-light', 'cast-dummy']
}

/** Whether this visitor can place an object. Same rule as the store's write check: view mode uses its own flag; a known world uses canWrite; before the list loads, only a local empty list may write. */
export function worldCanBeWritten(input: { viewMode: boolean; viewEditable: boolean; canWrite: boolean | null; hosted: boolean; registryEmpty: boolean }): boolean {
  if (input.viewMode) return input.viewEditable
  if (input.canWrite !== null) return input.canWrite
  return !input.hosted && input.registryEmpty
}

/** The install's random path is the original chain, in its original order. */
export function fullChain(): readonly QuestId[] { return FULL }

/** What a saved browser already answered. A chain that started before the question existed keeps the old order. */
export function choiceFromSave(raw: unknown, started: boolean): WelcomeChoice | null {
  if (raw === 'steps' || raw === 'build' || raw === 'shoot' || raw === 'random') return raw
  return started ? 'random' : null
}

/**
 * Whether the first-arrival chooser (Build / Shoot / Random) is on screen. It waits while any menu or panel is open:
 * it sits above them all, and on the demo it covered Character's Keys cards (Hacker's stage check, 15 Dec) and the main
 * menu's lower tiles (Innkeeper's, 25 Dec). It comes back, unanswered, when the menu closes.
 */
export function welcomeChooserShows(welcoming: boolean, menuOpen: boolean): boolean {
  return welcoming && !menuOpen
}
