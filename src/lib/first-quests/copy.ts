// ░▒▓ FIRST QUESTS — the words (Hipster) ▓▒░
// What a first-timer reads in the quest tracker (components/forge/first-quests/QuestTracker.tsx). The chain and its
// state are Battlemage's (./state.ts); the spec is 7c_oasis docs/missions/onboarding.md, "First quests". Plain words for
// someone who has never played a game like this; keys are drawn as keys and come from Settings > Controls, so a
// rebound key shows right. Pure: no React.

import type { ControlId } from '@/lib/controls/keybindings'
import type { FirstQuests, QuestId } from './state'

/** A piece of a hint line: words, a key from Settings > Controls, or a mouse action drawn as a key. */
export type HintPart = string | { control: ControlId } | { mouse: 'click' | 'drag' | 'right' } | { code: string }

export interface QuestCopy {
  title: string
  hint: HintPart[]
  /** Shown under the hint, smaller (the one quest that is optional says so). */
  note?: string
}

const c = (control: ControlId): HintPart => ({ control })

/** `touch`: a phone or tablet (no keys, no mouse): the moving and casting quests say how by touch. */
/**
 * `agentsList`: the village's Agents list as the person sees it now (open or not, empty village or not), so quest 6 says
 * what is on screen (Anorak, 1 Dec: with the list already open, "press the Agents button" would close it).
 */
/** `freeMouse`: the free-mouse view (lib/camera-modes.ts, third-person-free): the mouse is always free, the right
 *  button held turns the view, a click casts where it points; the walking and casting quests say so. */
export function questCopy(id: QuestId, runtime?: 'claude' | 'codex' | null, touch = false, install?: string | null, agentsList?: { open: boolean; empty: boolean }, elsewhereHome?: string | null, freeMouse = false, holding?: string | null): QuestCopy {
  // On a phone the preview follows the centre of the view. Place confirms it there, regardless of finger position.
  if (id === 'place-thing' && holding) return {
    title: 'Put something in the world',
    hint: touch ? ['Tap Place to set it down where you see the preview.']
      : [{ mouse: 'click' }, ` the ground where the ${holding} should stand. Esc puts it away.`],
  }
  if (freeMouse && !touch && !elsewhereHome) {
    if (id === 'walk-to-light') return { title: 'Walk to the light', hint: [c('walk-forward'), c('walk-left'), c('walk-back'), c('walk-right'), ' to walk. Hold the ', { mouse: 'right' }, ' and move the mouse to turn the view.'] }
    if (id === 'cast-dummy') return { title: 'Hit the straw dummy three times', hint: ['You are holding a fire spell. Point at the dummy and ', { mouse: 'click' }, ' to cast.'] }
  }
  // The light and the dummy stand in the world the quests began in; from another world the box says where, and
  // points at nothing that is not here (Anorak 22:02, Hustler's 0.7.4 pre-gate: 'Walk to the light' in the Studio).
  if (elsewhereHome && (id === 'walk-to-light' || id === 'cast-dummy' || id === 'talk-anorak')) {
    const title = id === 'walk-to-light' ? 'Walk to the light' : id === 'talk-anorak' ? 'Talk to Anorak' : 'Hit the straw dummy three times'
    return { title, hint: [`This one is in ${elsewhereHome}. Go back there: the World menu takes you, or the portal you came through.`] }
  }
  if (touch) {
    if (id === 'talk-anorak') return { title: 'Talk to Anorak', hint: ['Walk close to Anorak and tap Talk.'] }
    if (id === 'walk-to-light') return { title: 'Walk to the light', hint: ['The joystick at the bottom left walks. Drag the world to look around.'] }
    if (id === 'cast-dummy') return { title: 'Hit the straw dummy three times', hint: ['You are holding a fire spell. Turn toward the dummy and tap Fire, bottom right.'] }
    if (id === 'place-thing') return { title: 'Put something in the world', hint: ['Tap Spells on the left. Under Build, open Object Gallery, pick a thing and tap Place in world.'] }
    if (id === 'summon-agent' && runtime) return { title: 'Summon your first agent', hint: agentsList?.open
      ? [agentsList.empty ? 'An agent is an AI that lives here and builds with you. Tap Summon a guide in the list on the left.' : 'An agent is an AI that lives here and builds with you. Tap Summon an agent at the end of the list on the left.']
      : ['An agent is an AI that lives here and builds with you. Tap the Agents button on the left and pick ', runtime === 'codex' ? 'Codex.' : 'Claude Code.'] }
    if (id === 'change-body') return { title: 'Change your body', hint: ['Open Character (the buttons on the left), tap Change body and pick one you like.'] }
    if (id === 'see-keys') return { title: 'See what you have', hint: ['Open Character (the buttons on the left), then Keys: the AI accounts and keys this computer has. They decide what your agents can do.'] }
    if (id === 'pick-agent') return { title: 'Pick the agent you want to build', hint: ['Open Character (the buttons on the left), then Skills: the Academy. Pick the agent you want to build and see the skills it needs.'] }
  }
  switch (id) {
    case 'talk-anorak': return {
      title: 'Talk to Anorak',
      hint: ['Walk close to Anorak and press ', c('use'), '.'],
    }
    case 'walk-to-light': return {
      title: 'Walk to the light',
      hint: [c('walk-forward'), c('walk-left'), c('walk-back'), c('walk-right'), ' to walk. ', { mouse: 'click' }, ' the world to look around with the mouse; Esc gives it back.'],
    }
    case 'cast-dummy': return {
      title: 'Hit the straw dummy three times',
      hint: ['You are holding a fire spell. Face the dummy and ', { mouse: 'click' }, ' to cast.'],
    }
    case 'place-thing': return {
      title: 'Put something in the world',
      hint: [c('spellbook'), ' opens your spell book. Open the Object Gallery, pick a thing, press Place in world, then ', { mouse: 'click' }, ' the ground.'],
    }
    case 'change-body': return {
      title: 'Change your body',
      hint: [c('character'), ' opens Character. Press Change body and pick one you like.'],
    }
    case 'see-keys': return {
      title: 'See what you have',
      hint: [c('character'), ' opens Character; its Keys tab shows the AI accounts and keys this computer has. They decide what your agents can do.'],
    }
    case 'pick-agent': return {
      title: 'Pick the agent you want to build',
      hint: [c('character'), ' then Skills opens the Academy. Pick the agent you want to build and see the skills it needs.'],
    }
    case 'summon-agent': return {
      title: 'Summon your first agent',
      hint: runtime === null
        ? (install
            ? [`An agent is an AI that lives here and builds with you. It needs Claude Code or Codex on ${touch ? 'your' : 'this'} computer. Paste this ${touch ? 'there, ' : ''}in a terminal (on Windows: PowerShell), sign in, then come back: `, { code: install }]
            : ['An agent is an AI that lives here and builds with you. It needs Claude Code or Codex on this computer: install one, sign in, then come back.'])
        // Two ways in (Anorak, 1 Dec; Battlemage's 0689b93b: E in the rune circle opens the same summon menu), worded
        // for what is on screen: the list open (an empty village opens it by itself) or closed.
        : agentsList?.open
          ? ['An agent is an AI that lives here and builds with you. Press ', agentsList.empty ? 'Summon a guide' : 'Summon an agent', ' in the list on the left. Inside a glowing circle you can also press ', c('use'), '.']
          : ['An agent is an AI that lives here and builds with you. Press the Agents button on the left, or press ', c('use'), ' inside a glowing circle. Pick ', runtime === 'codex' ? 'Codex.' : runtime === 'claude' ? 'Claude Code.' : 'Claude Code or Codex.'],
    }
    case 'talk-agent': return {
      title: 'Talk to your agent',
      hint: ['Walk up to it, press ', c('talk'), ' and say anything. Or press ', c('use'), ' and type. Wait for its answer.'],
    }
    case 'agent-builds': return {
      title: 'Ask it to build something',
      hint: ['Try: "build a campfire next to me". Watch it appear.'],
    }
    case 'bring-session': return {
      title: 'Bring in a session you already have',
      hint: ['Already working with Claude Code or Codex in a terminal? Agents, then Summon an agent, pick Claude Code or Codex, then Continue session: it gets a body here too.'],
      note: 'Optional. Skip it if you have none.',
    }
  }
}

/**
 * The closing card, after the last quest: a celebration and a real next thing to do (the owner's phone playtest,
 * 14 Dec: no Academy and no key bindings on a phone). Free play just closes it.
 */
export const CLOSING = {
  title: 'You did it!',
  body: 'The basics are yours. What next?',
  /** The deployed Oasis only: a one-minute game about what an agent is made of, the start of the road on. */
  agent: { label: 'Build your first agent', sub: 'four parts, one minute' },
  spell: { label: 'Choose a spell', sub: 'pick one and try it out' },
  body2: { label: 'Change your body', sub: 'pick who you are here' },
  close: 'Free play',
}

/** The tracker's small header and its buttons. */
export const TRACKER_WORDS = {
  activeTitle(id: QuestId, title: string, { choice, path, elsewhere }: Pick<FirstQuests, 'choice' | 'path' | 'elsewhere'>) {
    // A read-only Build visit ends at the light. Only promise the step that really follows.
    return id === 'walk-to-light' && choice === 'build' && !elsewhere && path[0] === id && path[1] === 'place-thing'
      ? `${title}, then build`
      : title
  },
  practice: 'Optional practice',
  header: (n: number, of: number) => `First quests · ${n} of ${of}`,
  skip: 'skip',
  skipAll: 'skip all',
  done: 'Done!',
  hits: (n: number, of: number) => `${n} of ${of} hits`,
  replay: 'Replay first quests',
  replayHint: 'The seven short quests that show a newcomer around.',
}
