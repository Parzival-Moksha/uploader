export { QUEST_ZERO_WORLD_ID } from './portal-gates'

/** The harnesses in the Summoning Circle and the Agents spell chapter, in display order. */
export const SUMMON_HARNESSES = [
  { kind: 'claude', spellId: 'summon-claude-code', name: 'Claude Code', icon: '✦', summary: 'Start or continue an agent on your Claude Code plan.' },
  { kind: 'codex', spellId: 'summon-codex', name: 'Codex', icon: '◈', summary: 'Start or continue an agent on your Codex sign-in.' },
  { kind: 'hermes', spellId: 'summon-hermes', name: 'Hermes', icon: '☿', summary: 'An agent with its own model, soul and memory.' },
  { kind: 'gemini', spellId: 'summon-gemini', name: 'Antigravity', icon: '✧', summary: 'Run a Gemini agent through Google\'s Antigravity.' },
  { kind: 'grok', spellId: 'summon-grok', name: 'Grok', icon: '𝕏', summary: 'Run an agent on your Grok Build sign-in.' },
  { kind: 'opencode', spellId: 'summon-opencode', name: 'OpenCode', icon: '⌬', summary: 'Run an agent on OpenCode, with the models and providers you set up there.' },
  { kind: 'pi', spellId: 'summon-any-model', name: 'Pi', icon: '◎', summary: 'Run an agent on any model through Pi, using a local or remote endpoint.' },
  { kind: 'mazed', spellId: 'summon-mazed', name: 'Mazed', icon: '◉', summary: 'A live voice character you walk up to and talk with, on Mazed Percept.' },
] as const

type SummonHarness = typeof SUMMON_HARNESSES[number]
export const REALTIME_SPELL_ID = 'summon-custom-npc'

export const SPELL_IDS = [
  'firebolt',
  'lightning-bolt',
  'ice-bolt',
  'machine-gun',
  'kick',
  'punch',
  'sky-leap',
  'brush-wand',
  'catalog-place',
  'text-to-3d',
  'text-to-pic',
  'text-to-music',
  'text-to-video',
  'meshy-object',
  'pic-to-3d',
  'portal-create',
  'sky-background',
  'ground-texture',
  'ground-elevation',
  'lights',
  'text-3d',
  'own-audio-upload',
  'own-video-upload',
  'own-image-upload',
  'browser',
  ...SUMMON_HARNESSES.map(harness => harness.spellId),
  REALTIME_SPELL_ID,
] as const

export type SpellId = typeof SPELL_IDS[number]

export const HOSTED_LOCKED_SPELL_LINE = 'This spell does not work on the public Oasis. It works in an Oasis on your own computer.'

/** Shown on combat spells & the gun when Fighting (PvP) is off in an Online World. */
export const ONLINE_COMBAT_OFF_LINE = 'Combat spells are off here.'

/** Attack spells and weapons gated by Fighting (PvP) in Online Worlds (movement/fun spells like Powerjump stay on). */
export const ONLINE_PVP_COMBAT_SPELLS = [
  'firebolt',
  'lightning-bolt',
  'ice-bolt',
  'machine-gun',
  'kick',
  'punch',
] as const satisfies readonly SpellId[]

export function isOnlinePvpCombatSpell(spellId: SpellId | null | undefined): boolean {
  return Boolean(spellId && (ONLINE_PVP_COMBAT_SPELLS as readonly string[]).includes(spellId))
}

export function onlineCombatRefusals(onlineCombatOff: boolean): Partial<Record<SpellId, string>> {
  if (!onlineCombatOff) return {}
  const refusals: Partial<Record<SpellId, string>> = {}
  for (const id of ONLINE_PVP_COMBAT_SPELLS) refusals[id] = ONLINE_COMBAT_OFF_LINE
  return refusals
}

export const HOSTED_USER_LOCKED_SPELL_IDS = [
  'text-to-video',
  'meshy-object',
  'pic-to-3d',
  // Claude Code and Codex run on the owner's machine (the agent engine, the Codex CLI).
  'summon-claude-code',
  'summon-codex',
  'summon-any-model',
] as const satisfies readonly SpellId[]

/**
 * Spells the deployed (hosted) Oasis does not offer, each with the one line its page shows instead (greyed; a click
 * says it and nothing else happens). No agent runs on that server and nothing of a stranger's is uploaded there
 * (the owner, 28 Nov: "they should all be greyed out. I should not be able to summon Hermes"). The server refuses
 * the calls behind them as well: their routes are cut from that build and the room refuses agent changes.
 */
const NO_AGENTS_HERE = 'Not on the public Oasis: agents run in your own Oasis (install it from 04515.xyz).'
export const HOSTED_NOT_IN_BUILD: Partial<Record<SpellId, string>> = {
  'summon-claude-code': NO_AGENTS_HERE,
  'summon-codex': NO_AGENTS_HERE,
  'summon-hermes': NO_AGENTS_HERE,
  'summon-gemini': NO_AGENTS_HERE,
  'summon-grok': NO_AGENTS_HERE,
  'summon-any-model': NO_AGENTS_HERE,
  'summon-opencode': NO_AGENTS_HERE,
  'summon-mazed': NO_AGENTS_HERE,
  [REALTIME_SPELL_ID]: NO_AGENTS_HERE,
  'browser': 'Not on the public Oasis yet: browser windows are in your own Oasis.',
  'own-audio-upload': 'Not on the public Oasis: uploads are in your own Oasis.',
  'own-video-upload': 'Not on the public Oasis: uploads are in your own Oasis.',
  'own-image-upload': 'Not on the public Oasis: uploads are in your own Oasis.',
}

/** The upload spells: on the public Oasis only while it takes uploads (the doorman's live switch, GET /api/media/list's
 *  `uploads`; lib/media-uploads-client.ts). The owner, 1 Dec 23:30: strangers may upload. */
export const HOSTED_UPLOAD_SPELLS: readonly SpellId[] = ['own-image-upload', 'own-video-upload', 'own-audio-upload']

/** What the public Oasis refuses now: the list above, less the upload spells while it takes uploads (Innkeeper's
 *  stranger walk, 3 Dec: the switch was on, yet the book refused Own image and the cards never offered it). */
export function hostedNotInBuild(uploadsOn: boolean): Partial<Record<SpellId, string>> {
  if (!uploadsOn) return HOSTED_NOT_IN_BUILD
  const open: Partial<Record<SpellId, string>> = { ...HOSTED_NOT_IN_BUILD }
  for (const id of HOSTED_UPLOAD_SPELLS) delete open[id]
  return open
}

export function isHostedUserLockedSpell(id: SpellId): boolean {
  return (HOSTED_USER_LOCKED_SPELL_IDS as readonly SpellId[]).includes(id)
}

export type SpellActionId =
  | 'cast-firebolt'
  | 'open-place-menu'
  | 'open-wizard'
  | 'open-sky-panel'
  | 'open-ground-texture'
  | 'open-ground-elevation'
  | 'open-lights-panel'
  | 'open-paint-wand'
  | 'open-text-3d'
  | 'place-browser'
  | 'open-village-picker'
  | 'place-realtime'

// The chapters in the owner's order (28 Nov: "Combat is gonna be number one... create number three... world number four,
// premium number five, and then media and agents"); the one he did not name, Creative, takes the free second place.
// 12 Dec (the owner): six chapters, so they all stand on one row: Premium is gone (its spells moved to Build and Media; the
// spell ids and their saved progress are untouched). The book opens on the first. On a phone they stand in two centred rows of three.
export const SPELLBOOK_PAGE_IDS = [
  'combat',
  'creative',
  'recipe-catalog',
  'world-root',
  'own-spells',
  'agent',
] as const

export type SpellbookPageId = typeof SPELLBOOK_PAGE_IDS[number]

export interface SpellbookPageDefinition {
  id: SpellbookPageId
  name: string
  shortName: string
}

export const SPELLBOOK_PAGES: Record<SpellbookPageId, SpellbookPageDefinition> = {
  // The owner, 12 Dec: never liked "Create" as the chapter's name (Build, Craft or Conjure); the catalog spell inside is Object Gallery.
  'recipe-catalog': { id: 'recipe-catalog', name: 'Build', shortName: 'Build' },
  'world-root': { id: 'world-root', name: 'World Root', shortName: 'World' },
  creative: { id: 'creative', name: 'Creative', shortName: 'Creative' },
  // The owner, 27 Nov: the Own spells are Media (MP3, MP4, JPEG). The page id stays for saved progress.
  'own-spells': { id: 'own-spells', name: 'Media', shortName: 'Media' },
  combat: { id: 'combat', name: 'Combat', shortName: 'Combat' },
  agent: { id: 'agent', name: 'Agents', shortName: 'Agents' },
}

/** Each chapter's icon: the painted tile of one of its own spells (the owner, 28 Nov: "a little icon, something intuitive"). */
export const SPELLBOOK_PAGE_ICON: Record<SpellbookPageId, SpellId> = {
  combat: 'firebolt',
  creative: 'brush-wand',
  'recipe-catalog': 'catalog-place',
  'world-root': 'sky-background',
  'own-spells': 'own-image-upload',
  agent: 'summon-claude-code',
}

/** A chapter read in parts (12 Dec): Media shows his own files first, then what a spell makes for him. Chapters not listed show their spells in one list. */
export const SPELLBOOK_PAGE_SECTIONS: Partial<Record<SpellbookPageId, { title: string; spells: readonly SpellId[] }[]>> = {
  'own-spells': [
    { title: 'Your Media', spells: ['own-audio-upload', 'own-video-upload', 'own-image-upload', 'browser'] },
    { title: 'Generate', spells: ['text-to-pic', 'text-to-music', 'text-to-video'] },
  ],
}

export interface SpellDefinition {
  id: SpellId
  name: string
  tier: number
  category: SpellbookPageId
  achievementId: string
  summary: string
  stats: string[]
  defaultUnlocked?: boolean
  actionId?: SpellActionId
  lockedSummary?: string
}

export function spellTileSrc(id: SpellId): string {
  const tile = id === 'browser' ? 'browser-media'
    : id === 'summon-gemini' || id === 'summon-grok' || id === 'summon-opencode' || id === 'summon-mazed' ? REALTIME_SPELL_ID : id
  return `/ui/spellbook/tiles/${tile}.gpt2.webp`
}

function summonSpell(harness: SummonHarness): SpellDefinition {
  return {
    id: harness.spellId,
    name: harness.name,
    tier: 3,
    category: 'agent',
    achievementId: `learn-${harness.spellId}`,
    summary: harness.summary,
    stats: ['Agent', 'Harness'],
    actionId: 'open-village-picker',
  }
}

export const SPELL_DEFS: Record<SpellId, SpellDefinition> = {
  firebolt: {
    id: 'firebolt',
    name: 'Firebolt',
    tier: 1,
    category: 'combat',
    achievementId: 'learn-firebolt',
    summary: 'A fast flame projectile. Left click or tap Fire to cast.',
    stats: ['1 mana', '24 m/s', 'Left click or Fire button'],
    actionId: 'cast-firebolt',
  },
  'lightning-bolt': {
    id: 'lightning-bolt',
    name: 'Lightning Bolt',
    tier: 2,
    category: 'combat',
    achievementId: 'learn-lightning-bolt',
    summary: 'Hold to channel lightning into the first thing in your path.',
    stats: ['8 mana per second', '40 damage per second', 'Hold left click or Shoot'],
  },
  'ice-bolt': {
    id: 'ice-bolt',
    name: 'Ice Bolt',
    tier: 2,
    category: 'combat',
    achievementId: 'learn-ice-bolt',
    summary: 'A slowing projectile for monster control and arena fights.',
    stats: ['1 mana', 'Slow', 'Left click or Fire button'],
  },
  'machine-gun': {
    id: 'machine-gun',
    name: 'Machine Gun',
    tier: 2,
    category: 'combat',
    achievementId: 'learn-machine-gun',
    summary: 'Hold left click: a hail of bullets, tracers and all. No mana, endless ammo.',
    stats: ['11 rounds/s', 'Hitscan', 'Hold left click or Fire'],
  },
  kick: {
    id: 'kick',
    name: 'Kick',
    tier: 1,
    category: 'combat',
    achievementId: 'learn-kick',
    summary: 'Face a nearby target and kick. Longer reach than a punch.',
    stats: ['No mana', 'Close range', 'One hit per kick'],
  },
  punch: {
    id: 'punch',
    name: 'Punch',
    tier: 1,
    category: 'combat',
    achievementId: 'learn-punch',
    summary: 'Face a nearby target and throw a quick jab.',
    stats: ['No mana', 'Close range', 'One hit per jab'],
  },
  'sky-leap': {
    id: 'sky-leap',
    name: 'Powerjump',
    tier: 1,
    category: 'combat',
    achievementId: 'learn-sky-leap',
    summary: 'Armed, press Space in the air to powerjump again. Fell off a terrace? Jump right back up.',
    stats: ['1 mana per jump', 'Space in mid-air', 'Ground jump unchanged'],
  },
  'brush-wand': {
    id: 'brush-wand',
    name: 'Brush Wand',
    tier: 1,
    category: 'creative',
    achievementId: 'learn-brush-wand',
    summary: 'Paint persistent world-bound curves and marks.',
    stats: ['Color', 'Thickness', 'World-bound'],
    actionId: 'open-paint-wand',
  },
  'catalog-place': {
    id: 'catalog-place',
    // 'Create' (owner, 2026-11-19) became Object Gallery on 12 Dec, so the chapter (Build) and its spell never share a name.
    name: 'Object Gallery',
    tier: 1,
    category: 'recipe-catalog',
    achievementId: 'learn-place',
    summary: 'Bring catalog objects into the world.',
    stats: ['Catalog', 'World allowlist', 'Object inspector'],
    actionId: 'open-place-menu',
  },
  'text-to-3d': {
    id: 'text-to-3d',
    name: 'Text to 3D LLM', // the owner, 12 Dec: the language model builds it from shapes
    tier: 2,
    category: 'recipe-catalog',
    achievementId: 'learn-text-to-3d',
    summary: 'Turn a prompt into a 3D asset or crafted scene.',
    stats: ['AI craft', 'Generated asset', 'Mana/credit gated'],
    actionId: 'open-wizard',
  },
  'text-to-pic': {
    id: 'text-to-pic',
    name: 'Text to Pic',
    tier: 2,
    category: 'own-spells',
    achievementId: 'learn-text-to-pic',
    summary: 'Generate pictures to hang in frames, stand up as 4-sided blocks or paint the ground with.',
    stats: ['Image craft', 'Frames', 'Prompt-first'],
    actionId: 'open-wizard',
  },
  'text-to-music': {
    id: 'text-to-music',
    name: 'Text to Music',
    tier: 3,
    category: 'own-spells',
    achievementId: 'learn-text-to-music',
    summary: 'Generate world music or a loopable ambience from a prompt.',
    stats: ['Audio craft', 'Loop', 'Premium'],
    actionId: 'open-wizard',
  },
  'text-to-video': {
    id: 'text-to-video',
    name: 'Text to Video',
    tier: 3,
    category: 'own-spells',
    achievementId: 'learn-text-to-video',
    summary: 'Generate video panels, rituals, and animated lore surfaces.',
    stats: ['Video craft', 'Panel', 'Premium'],
    actionId: 'open-wizard',
    lockedSummary: HOSTED_LOCKED_SPELL_LINE,
  },
  // The owner, 27 Nov: Text to 3D (crafting from shapes) is level 1; Level 2 is a real model from words (the id
  // meshy-object stays for saved progress); Pic to 3D from a picture; Text to Character became Level 2's Character choice.
  'meshy-object': {
    id: 'meshy-object',
    name: 'Text to 3D Diffusion', // the owner, 12 Dec (was Level 2)
    tier: 3,
    category: 'recipe-catalog',
    achievementId: 'learn-meshy-object',
    summary: 'A real textured 3D model from words (Meshy or Tripo): an object, or a character with a skeleton.',
    stats: ['Meshy/Tripo', 'Object or character', 'Textured'],
    actionId: 'open-wizard',
    lockedSummary: HOSTED_LOCKED_SPELL_LINE,
  },
  'pic-to-3d': {
    id: 'pic-to-3d',
    name: 'Pic to 3D',
    tier: 3,
    category: 'recipe-catalog',
    achievementId: 'learn-pic-to-3d',
    summary: 'A picture becomes a textured 3D model (Meshy or Tripo): an object, or a character with a skeleton.',
    stats: ['Meshy/Tripo', 'From a picture', 'Textured'],
    actionId: 'open-wizard',
    lockedSummary: HOSTED_LOCKED_SPELL_LINE,
  },
  'portal-create': {
    id: 'portal-create',
    name: 'Portal Craft',
    tier: 2,
    category: 'world-root',
    achievementId: 'learn-portal-create',
    summary: 'Create gates between worlds and publish spatial paths.',
    stats: ['World link', 'Arrival pose', 'Visibility rules'],
    actionId: 'open-wizard',
  },
  'sky-background': {
    id: 'sky-background',
    name: 'Background',
    tier: 1,
    category: 'world-root',
    achievementId: 'learn-background',
    summary: 'Change the world sky, panorama, or atmosphere backdrop.',
    stats: ['World root', 'Sky', 'Theme'],
    actionId: 'open-sky-panel',
  },
  'ground-texture': {
    id: 'ground-texture',
    name: 'Ground Texture',
    tier: 1,
    category: 'world-root',
    achievementId: 'learn-ground-texture',
    summary: 'Paint terrain material and biome surface detail.',
    stats: ['World root', 'Texture brush', 'Tile-safe'],
    actionId: 'open-ground-texture',
  },
  'ground-elevation': {
    id: 'ground-elevation',
    name: 'Ground Elevation',
    tier: 1,
    category: 'world-root',
    achievementId: 'learn-ground-elevation',
    summary: 'Sculpt hills, depressions, paths, and terrain flow.',
    stats: ['World root', 'Elevation brush', 'Persistent'],
    actionId: 'open-ground-elevation',
  },
  lights: {
    id: 'lights',
    name: 'Lights',
    tier: 1,
    category: 'world-root',
    achievementId: 'learn-lights',
    summary: 'Place and tune world lights for mood and readability.',
    stats: ['World root', 'Color', 'Intensity'],
    actionId: 'open-lights-panel',
  },
  'text-3d': {
    id: 'text-3d',
    name: '3D Text',
    tier: 1,
    category: 'creative',
    achievementId: 'learn-text-3d',
    summary: 'Place editable 3D text into the current world.',
    stats: ['Typography', 'Selectable', 'World-bound'],
    actionId: 'open-text-3d',
  },
  'own-audio-upload': {
    id: 'own-audio-upload',
    name: 'MP3',
    tier: 1,
    category: 'own-spells',
    achievementId: 'learn-own-audio-upload',
    summary: 'Your sounds and music: upload them, hear them on hover, place a loudspeaker.',
    stats: ['Upload', 'Library', 'Sound'],
    actionId: 'open-wizard',
  },
  'own-video-upload': {
    id: 'own-video-upload',
    name: 'MP4',
    tier: 1,
    category: 'own-spells',
    achievementId: 'learn-own-video-upload',
    summary: 'Your videos: upload them and place them as screens in the world.',
    stats: ['Upload', 'Library', 'Video'],
    actionId: 'open-wizard',
  },
  'own-image-upload': {
    id: 'own-image-upload',
    name: 'JPEG',
    tier: 1,
    category: 'own-spells',
    achievementId: 'learn-own-image-upload',
    summary: 'Every picture, uploaded or made by a spell: view full screen, frame it, paint the ground with it.',
    stats: ['Upload', 'Library', 'Picture'],
    actionId: 'open-wizard',
  },
  ...(Object.fromEntries(SUMMON_HARNESSES.map(harness => [harness.spellId, summonSpell(harness)])) as Record<SummonHarness['spellId'], SpellDefinition>),
  [REALTIME_SPELL_ID]: {
    id: REALTIME_SPELL_ID,
    name: 'Real-time',
    tier: 3,
    category: 'agent',
    achievementId: 'learn-summon-custom-npc',
    summary: 'Place a voice agent you can speak with live. Uses your OpenAI API key.',
    stats: ['Live voice', '3D window'],
    actionId: 'place-realtime',
  },
  browser: {
    id: 'browser',
    name: 'Browser',
    tier: 2,
    category: 'own-spells',
    achievementId: 'learn-browser',
    summary: 'A web page in the world, for docs or dashboards. Click it to show and use it.',
    stats: ['Live web pane', 'Baroque frame'],
    actionId: 'place-browser',
  },
}

export function isSpellDefaultUnlocked(spellId: SpellId): boolean {
  return SPELL_DEFS[spellId].defaultUnlocked !== false
}

export const QUEST_ZERO_ID = 'quest-zero'

export const QUEST_ZERO_STEPS = [
  'meet-merlin',
  'enter-quest-zero',
  'answer-fire-guardian',
  'hit-firebolt-target-1',
  'hit-firebolt-target-2',
  'hit-firebolt-target-3',
  'unlock-firebolt',
  'complete',
] as const

export type QuestZeroStepId = typeof QUEST_ZERO_STEPS[number]

export const QUEST_ZERO_TARGET_STEP_IDS: QuestZeroStepId[] = [
  'hit-firebolt-target-1',
  'hit-firebolt-target-2',
  'hit-firebolt-target-3',
]

export interface QuestStepDefinition {
  id: QuestZeroStepId
  name: string
  unlocksSpellId?: SpellId
}

export const QUEST_ZERO_STEP_DEFS: Record<QuestZeroStepId, QuestStepDefinition> = {
  'meet-merlin': {
    id: 'meet-merlin',
    name: 'Meet Merlin',
  },
  'enter-quest-zero': {
    id: 'enter-quest-zero',
    name: 'Enter Quest Zero',
  },
  'answer-fire-guardian': {
    id: 'answer-fire-guardian',
    name: 'Answer the Fire Guardian',
  },
  'unlock-firebolt': {
    id: 'unlock-firebolt',
    name: 'Learn Firebolt',
    unlocksSpellId: 'firebolt',
  },
  'hit-firebolt-target-1': {
    id: 'hit-firebolt-target-1',
    name: 'Hit Fire Target I',
  },
  'hit-firebolt-target-2': {
    id: 'hit-firebolt-target-2',
    name: 'Hit Fire Target II',
  },
  'hit-firebolt-target-3': {
    id: 'hit-firebolt-target-3',
    name: 'Hit Fire Target III',
  },
  complete: {
    id: 'complete',
    name: 'Complete Quest Zero',
  },
}

export const ACHIEVEMENT_DEFS = {
  'learn-first-spell': {
    id: 'learn-first-spell',
    name: 'First Glimmer',
    xp: 25,
  },
  'learn-firebolt': {
    id: 'learn-firebolt',
    name: 'Keeper of the First Flame',
    xp: 25,
  },
  'first-firebolt-hit': {
    id: 'first-firebolt-hit',
    name: 'First Impact',
    xp: 25,
  },
  'quest-zero-complete': {
    id: 'quest-zero-complete',
    name: 'Rookie Wizard',
    xp: 50,
  },
} as const

export type AchievementId = keyof typeof ACHIEVEMENT_DEFS

export function isSpellId(value: unknown): value is SpellId {
  return typeof value === 'string' && (SPELL_IDS as readonly string[]).includes(value)
}

export function isQuestZeroStepId(value: unknown): value is QuestZeroStepId {
  return typeof value === 'string' && (QUEST_ZERO_STEPS as readonly string[]).includes(value)
}

export function isAchievementId(value: unknown): value is AchievementId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(ACHIEVEMENT_DEFS, value)
}
