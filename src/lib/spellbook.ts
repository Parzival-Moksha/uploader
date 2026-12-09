export { QUEST_ZERO_WORLD_ID } from './portal-gates'

export const SPELL_IDS = [
  'firebolt',
  'lightning-bolt',
  'ice-bolt',
  'machine-gun',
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
  // The Agents page in this order: what works first, then what is not in this build (VILLAGE_NOT_IN_BUILD).
  'summon-claude-code',
  'summon-codex',
  'summon-hermes',
  'summon-any-model',
  'browser',
  'summon-djinn',
  'summon-custom-npc',
  'summon-openclaw',
  'summon-fighter-npc',
] as const

export type SpellId = typeof SPELL_IDS[number]

export const HOSTED_USER_LOCKED_SPELL_IDS = [
  'text-to-video',
  'meshy-object',
  'pic-to-3d',
  'summon-fighter-npc',
  // Claude Code and Codex run on the owner's machine (the agent engine, the Codex CLI).
  'summon-claude-code',
  'summon-codex',
  'summon-any-model',
] as const satisfies readonly SpellId[]

/**
 * Agent spells that do not work in the village in this build, each with the one line the page shows instead of
 * its summary (greyed; a click says it, and nothing else happens). The owner, 2026-11-24: "I click Spells, Agents,
 * Custom NPC, and nada thing happens". More kinds of villagers (Gemini, Grok) come after the release: a new kind
 * gets a spell here, ready or with its reason, and nowhere else.
 */
export const VILLAGE_NOT_IN_BUILD: Partial<Record<SpellId, string>> = {
  'summon-djinn': 'Not in this build: Merlin, the voice guide from the Oasis before the village.',
  'summon-custom-npc': 'Not in this build: the NPC maker from the Oasis before the village.',
  'summon-openclaw': 'Not in this build: needs an OpenClaw gateway on this machine.',
  'summon-fighter-npc': 'Not yet: comes with combat AI.',
}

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
  'summon-any-model': NO_AGENTS_HERE,
  'summon-djinn': NO_AGENTS_HERE,
  'summon-custom-npc': NO_AGENTS_HERE,
  'summon-openclaw': NO_AGENTS_HERE,
  'summon-fighter-npc': NO_AGENTS_HERE,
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
  | 'open-agent-launcher'
  | 'place-merlin'
  | 'place-openclaw'
  | 'place-hermes'
  | 'place-browser'
  | 'open-village-picker'
  | 'place-codex'

// The chapters in the owner's order (28 Nov: "Combat is gonna be number one... create number three... world number four,
// premium number five, and then media and agents"); the one he did not name, Creative, takes the free second place.
// The book opens on the first. On a phone they stand in two centred rows, four and three.
export const SPELLBOOK_PAGE_IDS = [
  'combat',
  'creative',
  'recipe-catalog',
  'world-root',
  'premium',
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
  'recipe-catalog': { id: 'recipe-catalog', name: 'Create', shortName: 'Create' },
  premium: { id: 'premium', name: 'Premium Craft', shortName: 'Premium' },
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
  premium: 'text-to-3d',
  'own-spells': 'own-image-upload',
  agent: 'summon-claude-code',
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
    summary: 'A direct shock spell for fast-hit combat encounters.',
    stats: ['1 mana', 'Burst damage', 'Left click or Fire button'],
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
    // The spell of creation (owner, 2026-11-19 at 18:14: 'I don't like place... it's gotta be create').
    name: 'Create',
    tier: 1,
    category: 'recipe-catalog',
    achievementId: 'learn-place',
    summary: 'Bring catalog objects into the world.',
    stats: ['Catalog', 'World allowlist', 'Object inspector'],
    actionId: 'open-place-menu',
  },
  'text-to-3d': {
    id: 'text-to-3d',
    name: 'Text to 3D',
    tier: 2,
    category: 'premium',
    achievementId: 'learn-text-to-3d',
    summary: 'Turn a prompt into a 3D asset or crafted scene.',
    stats: ['AI craft', 'Generated asset', 'Mana/credit gated'],
    actionId: 'open-wizard',
  },
  'text-to-pic': {
    id: 'text-to-pic',
    name: 'Text to Pic',
    tier: 2,
    category: 'premium',
    achievementId: 'learn-text-to-pic',
    summary: 'Generate pictures to hang in frames, stand up as 4-sided blocks or paint the ground with.',
    stats: ['Image craft', 'Frames', 'Prompt-first'],
    actionId: 'open-wizard',
  },
  'text-to-music': {
    id: 'text-to-music',
    name: 'Text to Music',
    tier: 3,
    category: 'premium',
    achievementId: 'learn-text-to-music',
    summary: 'Generate world music or a loopable ambience from a prompt.',
    stats: ['Audio craft', 'Loop', 'Premium'],
    actionId: 'open-wizard',
  },
  'text-to-video': {
    id: 'text-to-video',
    name: 'Text to Video',
    tier: 3,
    category: 'premium',
    achievementId: 'learn-text-to-video',
    summary: 'Generate video panels, rituals, and animated lore surfaces.',
    stats: ['Video craft', 'Panel', 'Premium'],
    actionId: 'open-wizard',
    lockedSummary: 'Local/admin only during the public demo.',
  },
  // The owner, 27 Nov: Text to 3D (crafting from shapes) is level 1; Level 2 is a real model from words (the id
  // meshy-object stays for saved progress); Pic to 3D from a picture; Text to Character became Level 2's Character choice.
  'meshy-object': {
    id: 'meshy-object',
    name: 'Text to 3D Level 2',
    tier: 3,
    category: 'premium',
    achievementId: 'learn-meshy-object',
    summary: 'A real textured 3D model from words (Meshy or Tripo): an object, or a character with a skeleton.',
    stats: ['Meshy/Tripo', 'Object or character', 'Textured'],
    actionId: 'open-wizard',
    lockedSummary: 'Local/admin only during the public demo.',
  },
  'pic-to-3d': {
    id: 'pic-to-3d',
    name: 'Pic to 3D',
    tier: 3,
    category: 'premium',
    achievementId: 'learn-pic-to-3d',
    summary: 'A picture becomes a textured 3D model (Meshy or Tripo): an object, or a character with a skeleton.',
    stats: ['Meshy/Tripo', 'From a picture', 'Textured'],
    actionId: 'open-wizard',
    lockedSummary: 'Local/admin only during the public demo.',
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
  'summon-claude-code': {
    id: 'summon-claude-code',
    name: 'Summon Claude Code',
    tier: 3,
    category: 'agent',
    achievementId: 'learn-summon-claude-code',
    summary: 'One of your Claude Code sessions, or a new one in a folder, as a villager in front of you. Runs on your own plan.',
    stats: ['Agent', 'Claude Code', 'Village desk'],
    actionId: 'open-village-picker',
    lockedSummary: 'Claude Code agents run on your own machine (local Oasis only).',
  },
  'summon-codex': {
    id: 'summon-codex',
    name: 'Summon Codex',
    tier: 3,
    category: 'agent',
    achievementId: 'learn-summon-codex',
    summary: 'A Codex agent in a folder, as a villager in front of you, with the world tools. Runs on your own Codex sign-in.',
    stats: ['Agent', 'Codex', 'Village desk'],
    actionId: 'place-codex',
    lockedSummary: 'Codex runs on your own machine (local Oasis only).',
  },
  // Any model (the owner, 6 Dec ~18:05; Hipster's name and words): the summon menu on its 'Any model' tile.
  'summon-any-model': {
    id: 'summon-any-model',
    name: 'Summon any model',
    tier: 3,
    category: 'agent',
    achievementId: 'learn-summon-any-model',
    summary: 'An agent on any model you point it at: Ollama or LM Studio on this computer, OpenRouter, or an address of your own. Runs on your machine or your key.',
    stats: ['Agent', 'Any model', 'Village desk'],
    actionId: 'open-village-picker',
    lockedSummary: 'Agents on your own models run on your own machine (local Oasis only).',
  },
  'summon-djinn': {
    id: 'summon-djinn',
    name: 'Summon Djinn',
    tier: 3,
    category: 'agent',
    achievementId: 'learn-summon-djinn',
    summary: 'Call an embodied guide, familiar, or NPC with scoped tools.',
    stats: ['NPC', 'Voice', 'Tool allowlist'],
    actionId: 'place-merlin',
  },
  'summon-custom-npc': {
    id: 'summon-custom-npc',
    name: 'Summon Custom NPC',
    tier: 3,
    category: 'agent',
    achievementId: 'learn-summon-custom-npc',
    summary: 'Open the NPC path for a custom personality, model, voice, and context.',
    stats: ['NPC', 'Personality', 'Context modules'],
    actionId: 'open-agent-launcher',
  },
  'summon-fighter-npc': {
    id: 'summon-fighter-npc',
    name: 'Summon Fighter NPC',
    tier: 3,
    category: 'agent',
    achievementId: 'learn-summon-fighter-npc',
    summary: 'Spawn a future combat-capable agent that will obey arena rules.',
    stats: ['NPC', 'Combat', 'Future physics'],
    actionId: 'open-agent-launcher',
    lockedSummary: 'Fighter NPCs are paused until combat AI is wired.',
  },
  'summon-openclaw': {
    id: 'summon-openclaw',
    name: 'Summon OpenClaw',
    tier: 3,
    category: 'agent',
    achievementId: 'learn-summon-openclaw',
    summary: 'Place the OpenClaw agent as an in-world 3D window.',
    stats: ['Agent', '3D window', 'Embodied tools'],
    actionId: 'place-openclaw',
  },
  'summon-hermes': {
    id: 'summon-hermes',
    name: 'Summon Hermes',
    tier: 3,
    category: 'agent',
    achievementId: 'learn-summon-hermes',
    summary: 'A Hermes agent with its own model, soul and memory. Needs Hermes installed on this machine.',
    stats: ['Agent', 'Voice', '3D window'],
    actionId: 'place-hermes',
  },
  browser: {
    id: 'browser',
    name: 'Browser',
    tier: 2,
    category: 'agent',
    achievementId: 'learn-browser',
    summary: 'A web page in the world, for docs or dashboards. In build mode, click it to show and use it.',
    stats: ['Agent spell', 'Live web pane', 'Baroque frame'],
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
