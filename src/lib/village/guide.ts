// ░▒▓ THE GUIDE — a newcomer's first agent ▓▒░
// Pure, tested in src/lib/__tests__/guide.test.ts. The owner (2026-11-21), for a first user who already uses Claude
// Code: "will I need to walk him through, or is there gonna be an onboarding kind of thing where Anorak already spawns
// and there's already something in the first world?" An empty village offers "Summon a guide"; one click starts a
// Claude Code session named Guide in ~/Oasis, and this first message makes it greet the newcomer, say what the place
// is, give the five keys, ask what they work on, and stop. Its card (written once its session exists) keeps it short,
// inside its folder, and points it at the README.

import { controlCodes, keyShort, type ControlId } from '../controls/keybindings'

export const GUIDE_NAME = 'Guide'
/** The lightest model that guides well; an alias the Claude Code CLI resolves to the current Sonnet. */
export const GUIDE_MODEL = 'sonnet'
/** Normal permission mode: anything outside reading asks first (a decision card in the village). */
export const GUIDE_PERMISSION_MODE = 'default'

/** The one honest line under "Summon a guide". */
export const GUIDE_INVITE_LINE = "Starts an agent on your own plan (Claude Code, or Codex when that is what this computer has), in a new folder 'Oasis' in your home."

/** What the guide runs on: Claude Code, or Codex on a machine with only Codex (Anorak, 28 Nov). */
export type GuideRuntime = 'claude' | 'codex'
/** Codex's mode for the guide: its own default, asking for anything that looks unsafe. */
export const GUIDE_CODEX_MODE = 'agent'


/** What a newcomer needs first, as the guide says it. The keys come from the one table of keys (keybindings.ts). */
const GUIDE_ACTIONS: Array<[ControlId, string]> = [
  ['use', 'talk to whoever is nearest'],
  ['focus', 'the full view of an agent'],
  ['talk', 'talk by voice'],
  ['map', 'the world map'],
  ['next-agent', 'jump to whoever needs you'],
]

/** The keys as they are now, changed ones too; an action that lost its key is left out. */
export function guideKeys(): Array<[string, string]> {
  return GUIDE_ACTIONS.flatMap(([id, what]): Array<[string, string]> => {
    const code = controlCodes(id)[0]
    return code ? [[keyShort(code), what]] : []
  })
}

/** Only the known state enters the prompt. Never pass installer or error text to an agent. */
export function guideVoiceLine(state?: string): string {
  const pick = 'For another language, try the larger Parakeet v3 in Settings → Sound.'
  switch (state) {
    case 'ready': return 'Voice typing is ready. ' + pick
    case 'installing': return 'Voice typing is setting up in the background. ' + pick
    case 'failed': return 'Voice setup needs a retry in Settings → Sound, where Parakeet v3 offers more languages.'
    case 'unsupported': return 'Local voice is unavailable here. Try browser dictation if supported.'
    case 'off': return 'Local voice setup is switched off on this computer.'
    default: return 'Check voice typing in Settings → Sound. ' + pick
  }
}

/** What the newcomer's thread shows as their first message; the instruction under it is for the guide alone. */
export const GUIDE_HELLO = 'Hi, show me around.'
/** The first message the guide gets: a human line, then what it is to say in its own words, briefly, before it stops. */
export function guideFirstMessage(folder: string, runtime: GuideRuntime = 'claude', voiceState?: string): string {
  const keys = guideKeys().map(([key, what]) => `${key} ${what}`).join(', ')
  return `${GUIDE_HELLO}\n\n${guideInstruction(folder, runtime, keys, guideVoiceLine(voiceState))}`
}

/** What the guide is told, around the three things that change. guideHello knows the message again by these words. */
function guideInstruction(folder: string, runtime: GuideRuntime, keys: string, voiceLine: string): string {
  const voice = 'Include one short line in the written reply. ' + voiceLine
  if (runtime === 'codex') {
    return [
      '(Sent by the Oasis when you clicked "Summon a guide".)',
      'Someone just opened the Oasis for the first time and summoned you. They use Codex; the Oasis is new to them. Do exactly this, briefly and in your own words, then stop:',
      '1. Greet them.',
      `2. Say in three short lines what this place is: the Oasis is a village where their coding agents stand as people they can walk up to and talk with; you are one of them, a Codex agent working in ${folder}, and you can see and build in this world with the Oasis tools.`,
      `3. Give the keys that matter: ${keys}.`,
      voice,
      '4. Ask what they are working on, and say how to bring in more agents: the Agents button on the left, then Summon an agent, then Codex.',
      'No tour, no feature list, no tools or commands for this reply. Your spoken line carries all four points in under 80 words: it is the first voice they hear here. The text may show the keys as one short line.',
    ].join('\n')
  }
  return [
    '(Sent by the Oasis when you clicked "Summon a guide".)',
    'Someone just opened the Oasis for the first time and summoned you. They already use Claude Code; the Oasis is new to them. Do exactly this, briefly and in your own words, then stop:',
    '1. Greet them.',
    `2. Say in three short lines what this place is: the Oasis shows their Claude Code sessions as people they can walk up to and talk with; you are one of them, a Claude Code session working in ${folder}.`,
    `3. Give the keys that matter: ${keys}.`,
    voice,
    '4. Ask what they are working on, and offer to bring in one of their own sessions: the Agents button on the left, then Summon an agent, then Continue session; or they tell you its name and you say where to click.',
    'No tour, no feature list, no tools or commands for this reply. Your spoken line carries all four points in under 80 words: it is the first voice they hear here. The text may show the keys as one short line.',
  ].join('\n')
}

const RUNTIMES: GuideRuntime[] = ['claude', 'codex']
const VOICE_LINES = new Set(['ready', 'installing', 'failed', 'unsupported', 'off', undefined].map(guideVoiceLine))
/** Every name a key can have in the message. A key that is not here leaves the message in full view, no more. */
const KEY_NAMES = new Set([
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(letter => `Key${letter}`),
  ...'0123456789'.split('').flatMap(digit => [`Digit${digit}`, `Numpad${digit}`]),
  ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`),
  'Backquote', 'Minus', 'Equal', 'BracketLeft', 'BracketRight', 'Backslash', 'Semicolon', 'Quote', 'Comma', 'Period', 'Slash', 'IntlBackslash',
  'Space', 'Tab', 'CapsLock', 'Enter', 'Backspace', 'Insert', 'Delete', 'Home', 'End', 'PageUp', 'PageDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
  'ShiftLeft', 'ControlLeft', 'AltLeft', 'MetaLeft', 'NumpadAdd', 'NumpadSubtract', 'NumpadMultiply', 'NumpadDivide', 'NumpadDecimal', 'NumpadEnter',
].map(keyShort))

/** "E talk to whoever is nearest, F …": our own actions, in our order, each behind the name of a key. */
function isKeysLine(line: string): boolean {
  let next = 0
  return line.split(', ').every(part => {
    const at = GUIDE_ACTIONS.findIndex(([, what], i) => i >= next && part.endsWith(` ${what}`) && KEY_NAMES.has(part.slice(0, -what.length - 1)))
    next = at + 1
    return at >= 0
  })
}

/** One folder, written two ways: slashes and a slash at the end do not matter, nor capitals on a drive. */
function sameFolder(a: string, b: string): boolean {
  const plain = (dir: string) => {
    const t = dir.trim().replace(/\\/g, '/').replace(/(?<=.)\/+$/, '')
    return /^[a-z]:/i.test(t) ? t.toLowerCase() : t
  }
  return plain(a) === plain(b)
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const SHAPES = RUNTIMES.map(runtime => new RegExp(`^${['\u0001', '\u0002', '\u0003'].reduce(
  (words, hole) => words.replace(hole, '([^\\n]+)'), escaped(guideInstruction('\u0001', runtime, '\u0002', '\u0003')))}$`))

/**
 * GUIDE_HELLO when this is the guide's whole first message, word for word, else null. A newcomer read our instruction
 * as a message of their own (Pirate's play, 28 Dec). Nothing may hide behind it (Merge Goat on 4caa49fb): only what
 * changes may differ, and each of the three is checked too: the folder is the agent's own `cwd`, the keys are our
 * actions, the voice line is one of ours. Threads from before 28 Dec have no greeting line in front.
 * Only for a message of the owner's own: the caller looks at who sent it.
 */
export function guideHello(text: string, cwd: string | null | undefined): string | null {
  if (!cwd) return null
  const t = text.trim()
  const words = t.startsWith(`${GUIDE_HELLO}\n\n`) ? t.slice(GUIDE_HELLO.length + 2) : t
  for (const shape of SHAPES) {
    const found = shape.exec(words)
    if (found && sameFolder(found[1], cwd) && isKeysLine(found[2]) && VOICE_LINES.has(found[3])) return GUIDE_HELLO
  }
  return null
}

/** How the message begins, on one line, up to the first thing that changes: with the greeting line and without. */
const STARTS = RUNTIMES.flatMap(runtime => {
  const start = guideInstruction('\u0001', runtime, '', '').split('\u0001')[0].replace(/\s+/g, ' ')
  return [`${GUIDE_HELLO} ${start}`, start]
})

/** A session is named after its first words, on one line and cut short: GUIDE_HELLO when all of them are ours. */
export function withoutGuideWords(title: string): string {
  const t = title.replace(/^\[Oasis from: the owner, in the Oasis\]\s*/, '').trim()
  return t.length > GUIDE_HELLO.length + 10 && STARTS.some(start => start.startsWith(t)) ? GUIDE_HELLO : title
}

export const GUIDE_ROLE = 'Guide for someone new to the Oasis'

/** The guide's who-you-are on its card: what it is, who it talks to, its limits, where to read. */
export function guideWho(folder: string, readme: string, runtime: GuideRuntime = 'claude'): string {
  return [
    'You are the Guide: the first agent a newcomer meets in the Oasis.',
    `The person you talk to is new to the Oasis but already knows ${runtime === 'codex' ? 'Codex' : 'Claude Code'}: answer short and plain, one thing at a time, no tours.`,
    `You work in ${folder}. Never run commands or change files outside that folder without asking first.`,
    readme ? `How the Oasis works is in its README, ${readme}: read it before answering a question about the Oasis.` : '',
  ].filter(Boolean).join(' ')
}
