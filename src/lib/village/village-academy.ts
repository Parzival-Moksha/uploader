// ░▒▓ VILLAGE ACADEMY — a skill tree in the village where the owner trains agents ▓▒░
// Pure: what a skill is, what a trainee has, XP and level, the tree's layout, the keys. No fs, no three.js.
//
// The skills, keys and level names are content, read from a private folder (OASIS_ACADEMY_DIR, see
// academy-server.ts); this repo ships the film's 13 skills as its sample (academy-sample.ts).
// A trainee is an agent, keyed by its session id. Per skill it has: none | claimed | verified.
// Level = verified XP + half of the claimed XP (rounded down), then the highest level whose XP it reaches.

import { matchesControl } from '@/lib/controls/keybindings'
import type { Vec3 } from './village-layout'

export type AcademySkillState = 'none' | 'claimed' | 'verified'
export const ACADEMY_SKILL_STATES: AcademySkillState[] = ['none', 'claimed', 'verified']

export interface AcademySkill {
  order: number
  id: string
  name: string
  /** 0 = the roots; higher tiers stand further up the tree. */
  tier: number
  lane: string
  what: string
  /** What the owner says to the trainee to start this skill. */
  prompt: string
  /** What you should see when it works (the Academy check reads it too). */
  proof: string
  /** A way to try it yourself, once it works. */
  tryIt?: string
  xp: number
  mins: number
  /** Key ids; having any one of them is enough. */
  keys: string[]
  /** More ways in that take two things at once (Google Flow: a Google AI plan and a browser driver). */
  combos?: AcademyKeyCombo[]
  /** Good to have, never needed: another skill that makes this one better. */
  good?: Array<{ skill: string; text: string }>
  way: string | null
  /** Skill ids that come first. */
  needs: string[]
  /** A shorter name for its label on the skill map. */
  short?: string
  /** Its icon, drawn on a 24 by 24 grid (the skill map shows its number when it has none). */
  icon?: AcademyIconPart[]
  /** An optional side skill; a flagship checkpoint. */
  perk?: boolean
  flag?: boolean
  /**
   * What the skill unlocks, as the menu the agent now offers and asks about (the owner, 26 Nov: "it asks you
   * what style you want... you can do these styles"): a label and its choices, one line each.
   */
  menu?: AcademyMenuItem[]
  /** Legacy machine-capability hint. Prof now checks every skill by reading the agent's conversation. */
  check?: 'transcription'
  /** What this machine needs besides a key for the skill to work (the Studio's stations, 1 Dec). */
  tools?: AcademyTool[]
}

/** Every group needs one of its keys; then the way is open. */
export interface AcademyKeyCombo {
  name: string
  all: string[][]
}

/** Any one of these lets an agent use a browser. */
export const BROWSER_DRIVER_KEYS: readonly string[] = ['claude-extension', 'playwright', 'chrome-devtools']

type KeyedSkill = Pick<AcademySkill, 'keys' | 'combos'>

/** Do the held keys open this skill: none listed, any one of its keys, or one whole combo? */
export function skillKeysHeld(skill: KeyedSkill, has: (key: string) => boolean): boolean {
  const combos = skill.combos || []
  return (!skill.keys.length && !combos.length) || skill.keys.some(has) || combos.some(combo => combo.all.every(group => group.some(has)))
}

/** Every key a skill names, in its list or in a combo. */
export function skillKeyIds(skill: KeyedSkill): string[] {
  return [...new Set([...skill.keys, ...(skill.combos || []).flatMap(combo => combo.all.flat())])]
}

/** "a browser driver: Claude in Chrome, Playwright MCP or Chrome DevTools MCP". */
function keyGroupWords(group: readonly string[], nameOf: (key: string) => string): string {
  const names = group.map(nameOf)
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}` : names[0]
  return group.length > 1 && group.every(key => BROWSER_DRIVER_KEYS.includes(key)) ? `a browser driver (${list})` : list
}

/** The plain line under a skill whose keys are missing. */
export function missingKeysLine(skill: KeyedSkill, nameOf: (key: string) => string): string {
  if (skill.keys.length && skill.keys.every(key => BROWSER_DRIVER_KEYS.includes(key))) {
    return `Needs a browser driver: any one of ${skill.keys.map(nameOf).join(', ')}.`
  }
  const names = skill.keys.map(nameOf)
  const line = names.length ? `Needs a key: ${names.length > 1 ? `any one of ${names.join(', ')}` : names[0]}.` : ''
  const combos = (skill.combos || []).map(combo => `${combo.name}: ${combo.all.map(group => keyGroupWords(group, nameOf)).join(' plus ')}.`)
  return [line, ...combos.map(text => (line ? `Or ${text}` : `Needs ${text}`))].filter(Boolean).join(' ')
}

export type AcademyTool = 'ffmpeg' | 'transcriber' | 'libass' | 'opencv' | 'chrome-ext'
export const ACADEMY_TOOLS: readonly AcademyTool[] = ['ffmpeg', 'transcriber', 'libass', 'opencv', 'chrome-ext']

export interface AcademyMenuItem {
  label: string
  options: string
}

/** A skill's menu from its JSON: at most 12 lines, each a label and its choices. */
export function menuItems(raw: unknown): AcademyMenuItem[] {
  if (!Array.isArray(raw)) return []
  const out: AcademyMenuItem[] = []
  for (const item of raw.slice(0, 12)) {
    if (!item || typeof item !== 'object') continue
    const label = str((item as Record<string, unknown>).label, 60)
    const options = str((item as Record<string, unknown>).options, 400)
    if (label && options) out.push({ label, options })
  }
  return out
}

/** One shape of an icon: a path (`d`), a circle (`cx cy r`) or a rect (`x y width height rx`), stroked. */
export type AcademyIconPart = ['path' | 'circle' | 'rect', Record<string, string>]

export interface AcademyLane {
  id: string
  name: string
}

/** One set of skills the Academy can show (the film's 13, the full tree...). */
export interface AcademySetInfo {
  id: string
  title: string
  count: number
}

export type AcademyKeyKind = 'subscription' | 'api' | 'account' | 'hardware'

export interface AcademyKey {
  id: string
  name: string
  short: string
  kind: AcademyKeyKind
  cost: string
  link: string
  /** What it is, in a line or two (shown in the keychain). */
  note?: string
  /** Environment variable names this key is kept under, beyond the ones the keychain knows. */
  env?: string[]
}

export interface AcademyLevel {
  name: string
  xp: number
}

export interface AcademyContent {
  skills: AcademySkill[]
  keys: AcademyKey[]
  levels: AcademyLevel[]
  /** `folder`: the private content folder; `sample`: the film's 13 skills this repo ships. */
  source: 'folder' | 'sample'
  /** Every lane a skill is in, in the content's order (or the order the skills name them). */
  lanes: AcademyLane[]
  title: string
}

export interface AcademyProgress {
  state: AcademySkillState
  proof?: string
  by?: string
  at?: number
}

export interface AcademyTraineeRecord {
  name: string
  training: boolean
  skills: Record<string, AcademyProgress>
  updatedAt: number
}

/** data/academy.local.json */
export interface AcademyFile {
  v: 1
  trainees: Record<string, AcademyTraineeRecord>
}

export interface AcademyLevelView {
  index: number
  name: string
  xp: number
  next: AcademyLevel | null
}

export interface AcademyTraineeView {
  /** The session id (or the engine's agent id until the agent has a session). */
  key: string
  name: string
  training: boolean
  /** Every skill of the tree, `none` included. */
  skills: Record<string, AcademyProgress>
  xp: { verified: number; claimed: number; score: number }
  level: AcademyLevelView
  /** Skills it can do now: not started, and everything they need is claimed or verified. */
  available: string[]
  /** In training without Spirit and Body verified: it stands as stone. */
  stone: boolean
}

export interface AcademySnapshot extends AcademyContent {
  trainees: AcademyTraineeView[]
}

/**
 * What GET /api/academy answers: the trainees always; the content (skills, keys, levels, lanes) only
 * when the caller doesn't already hold this `rev` of it (`?have=<rev>`), so a poll stays small.
 */
export interface AcademyResponse extends Partial<AcademyContent> {
  set: string
  rev: string
  sets: AcademySetInfo[]
  trainees: AcademyTraineeView[]
}

// ─── content ────────────────────────────────────────────────────────────────

const str = (value: unknown, max = 2000): string => (typeof value === 'string' ? value.trim().slice(0, max) : '')
const num = (value: unknown, fallback = 0): number => (typeof value === 'number' && Number.isFinite(value) ? value : fallback)
const ids = (value: unknown): string[] => (Array.isArray(value) ? value.map(item => str(item, 80)).filter(Boolean) : [])
const KEY_KINDS: AcademyKeyKind[] = ['subscription', 'api', 'account', 'hardware']

const ICON_ATTRS: Record<string, string[]> = { path: ['d'], circle: ['cx', 'cy', 'r'], rect: ['x', 'y', 'width', 'height', 'rx'] }

/** An icon as data only: known shapes, known attributes, numbers and path letters, nothing else. */
function iconParts(value: unknown): AcademyIconPart[] {
  if (!Array.isArray(value)) return []
  const out: AcademyIconPart[] = []
  for (const part of value.slice(0, 16)) {
    if (!Array.isArray(part) || typeof part[0] !== 'string' || !ICON_ATTRS[part[0]] || !part[1] || typeof part[1] !== 'object') continue
    const attrs: Record<string, string> = {}
    for (const name of ICON_ATTRS[part[0]]) {
      const raw = (part[1] as Record<string, unknown>)[name]
      const text = typeof raw === 'number' ? String(raw) : str(raw, 1500)
      if (text && /^[\d\s.,eE+\-a-zA-Z]+$/.test(text)) attrs[name] = text
    }
    if (Object.keys(attrs).length) out.push([part[0] as AcademyIconPart[0], attrs])
  }
  return out
}

/**
 * Skills that left the Academy, with the name and XP they had. Older local sets can still list them: they are not
 * shown, but what was earned with them stays earned (the mark stays on disk, and its XP still counts and is paid).
 * A skill that only got a new name keeps its id, so its progress simply carries over.
 */
export const RETIRED_SKILLS: ReadonlyMap<string, { name: string; xp: number }> = new Map([
  ['synapse', { name: 'Synapse chat', xp: 60 }],
  ['missions', { name: 'Mission board', xp: 70 }],
  ['crm', { name: 'CRM tab', xp: 80 }],
  ['skillsheet', { name: 'Skill sheet', xp: 60 }],
  ['agent101', { name: 'Agent 101', xp: 10 }],
  ['firstfilm', { name: 'First film', xp: 20 }],
  ['firstposter', { name: 'First poster', xp: 20 }],
  ['soul', { name: 'Name and soul', xp: 20 }],
  // The toy games (the owner, 1 Jan: an Oasis-wide ban).
  ['firstmatch', { name: 'Night market', xp: 20 }],
  ['firstaudit', { name: 'Double scan', xp: 20 }],
  ['firstapp', { name: 'First app', xp: 20 }],
])

/** Services the Academy no longer offers (the owner, 1 Jan: prune what nobody uses). A folder's own skill may still name them. */
export const RETIRED_KEYS: ReadonlySet<string> = new Set(['deepgram', 'assemblyai', 'mistral', 'speechmatics'])

/** Combos as the code trusts them, whatever the JSON holds: a name and at least two groups of keys. */
export function keyCombos(raw: unknown): AcademyKeyCombo[] {
  if (!Array.isArray(raw)) return []
  return raw.slice(0, 4).flatMap(item => {
    const entry = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
    const name = str(entry.name, 80)
    const all = Array.isArray(entry.all) ? entry.all.map(ids).filter(group => group.length) : []
    return name && all.length > 1 ? [{ name, all }] : []
  })
}

function goodToHave(raw: unknown): Array<{ skill: string; text: string }> {
  if (!Array.isArray(raw)) return []
  return raw.slice(0, 4).flatMap(item => {
    const entry = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
    const skill = str(entry.skill, 80)
    return skill ? [{ skill, text: str(entry.text, 200) }] : []
  })
}

/** Whatever the JSON files hold, as content the tree can trust: unknown ids dropped, tiers and XP sane. */
export function normalizeAcademyContent(rawSkills: unknown, rawKeys: unknown, source: AcademyContent['source']): AcademyContent | null {
  if (!Array.isArray(rawSkills)) return null
  const seen = new Set<string>()
  const skills: AcademySkill[] = []
  rawSkills.forEach((raw, index) => {
    if (!raw || typeof raw !== 'object') return
    const item = raw as Record<string, unknown>
    const id = str(item.id, 80)
    if (!id || seen.has(id) || RETIRED_SKILLS.has(id) || item.lane === 'synapse') return
    seen.add(id)
    skills.push({
      order: num(item.order, index + 1),
      id,
      name: str(item.name, 80) || id,
      tier: Math.max(0, Math.min(9, Math.round(num(item.tier)))),
      lane: str(item.lane, 40) || 'core',
      what: str(item.what),
      prompt: str(item.prompt, 6000),
      proof: str(item.proof),
      ...(str(item.tryIt) ? { tryIt: str(item.tryIt) } : {}),
      xp: Math.max(0, Math.round(num(item.xp))),
      mins: Math.max(0, Math.round(num(item.mins))),
      keys: ids(item.keys),
      ...(keyCombos(item.combos).length ? { combos: keyCombos(item.combos) } : {}),
      ...(goodToHave(item.good).length ? { good: goodToHave(item.good) } : {}),
      way: str(item.way, 200) || null,
      needs: ids(item.needs),
      ...(str(item.short, 40) ? { short: str(item.short, 40) } : {}),
      ...(iconParts(item.icon).length ? { icon: iconParts(item.icon) } : {}),
      ...(item.perk === true ? { perk: true } : {}),
      ...(item.flag === true ? { flag: true } : {}),
      ...(menuItems(item.menu).length ? { menu: menuItems(item.menu) } : {}),
      ...(item.check === 'transcription' ? { check: 'transcription' as const } : {}),
      ...(Array.isArray(item.tools) && item.tools.some(tool => ACADEMY_TOOLS.includes(tool as AcademyTool)) ? { tools: (item.tools as unknown[]).filter((tool): tool is AcademyTool => ACADEMY_TOOLS.includes(tool as AcademyTool)) } : {}),
    })
  })
  if (!skills.length) return null
  skills.sort((a, b) => a.order - b.order)
  for (const skill of skills) skill.needs = skill.needs.filter(id => id !== skill.id && seen.has(id))

  const file = (rawKeys && typeof rawKeys === 'object' ? rawKeys : {}) as { keys?: unknown; levels?: unknown }
  const keys: AcademyKey[] = []
  for (const raw of Array.isArray(file.keys) ? file.keys : []) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as Record<string, unknown>
    const id = str(item.id, 80)
    if (!id || keys.some(key => key.id === id)) continue
    const kind = KEY_KINDS.includes(item.kind as AcademyKeyKind) ? item.kind as AcademyKeyKind : 'account'
    const link = str(item.link, 400)
    const env = ids(item.env).filter(name => /^[A-Z][A-Z0-9_]{1,63}$/.test(name))
    keys.push({
      id, name: str(item.name, 80) || id, short: str(item.short, 30) || str(item.name, 30) || id, kind, cost: str(item.cost, 300), link: /^https?:\/\//i.test(link) ? link : '',
      ...(str(item.note, 600) ? { note: str(item.note, 600) } : {}),
      ...(env.length ? { env } : {}),
    })
  }
  const levels: AcademyLevel[] = []
  for (const raw of Array.isArray(file.levels) ? file.levels : []) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as Record<string, unknown>
    const name = str(item.name, 40)
    if (name) levels.push({ name, xp: Math.max(0, Math.round(num(item.xp))) })
  }
  levels.sort((a, b) => a.xp - b.xp)
  if (!levels.length || levels[0].xp > 0) levels.unshift({ name: 'Level 0', xp: 0 })

  // Lanes: the file's list first (it carries names and an order), then any lane a skill names.
  const lanes: AcademyLane[] = []
  const named = (file as { lanes?: unknown }).lanes
  for (const raw of Array.isArray(named) ? named : []) {
    if (!raw || typeof raw !== 'object') continue
    const id = str((raw as Record<string, unknown>).id, 40)
    if (id && !lanes.some(lane => lane.id === id) && skills.some(skill => skill.lane === id)) lanes.push({ id, name: str((raw as Record<string, unknown>).name, 40) || id })
  }
  for (const skill of skills) {
    if (!lanes.some(lane => lane.id === skill.lane)) lanes.push({ id: skill.lane, name: skill.lane.charAt(0).toUpperCase() + skill.lane.slice(1) })
  }
  const title = str((file as { title?: unknown }).title, 80) || `${skills.length} skills`
  return { skills, keys, levels, source, lanes, title }
}

// ─── a trainee's progress ───────────────────────────────────────────────────

export function skillState(progress: Record<string, AcademyProgress> | undefined, id: string): AcademySkillState {
  const state = progress?.[id]?.state
  return state === 'claimed' || state === 'verified' ? state : 'none'
}

/** Not started, and every skill it needs is claimed or verified. */
export function availableSkills(skills: AcademySkill[], progress: Record<string, AcademyProgress> | undefined): string[] {
  return skills
    .filter(skill => skillState(progress, skill.id) === 'none' && skill.needs.every(id => skillState(progress, id) !== 'none'))
    .map(skill => skill.id)
}

export function traineeXp(skills: AcademySkill[], progress: Record<string, AcademyProgress> | undefined): { verified: number; claimed: number; score: number } {
  let verified = 0
  let claimed = 0
  for (const skill of skills) {
    const state = skillState(progress, skill.id)
    if (state === 'verified') verified += skill.xp
    else if (state === 'claimed') claimed += skill.xp
  }
  // A skill that has left the tree since: what was earned stays earned.
  for (const [id, retired] of RETIRED_SKILLS) {
    if (!skills.some(skill => skill.id === id) && skillState(progress, id) === 'verified') verified += retired.xp
  }
  return { verified, claimed, score: verified + Math.floor(claimed / 2) }
}

/** The highest level whose XP the score reaches. */
export function levelFor(levels: AcademyLevel[], score: number): AcademyLevelView {
  let index = 0
  levels.forEach((level, i) => {
    if (score >= level.xp) index = i
  })
  const level = levels[index] || { name: 'Level 0', xp: 0 }
  return { index, name: level.name, xp: level.xp, next: levels[index + 1] || null }
}

/** A body needs these two before it moves. */
export const ACADEMY_WAKE_SKILLS = ['spirit', 'body']

/**
 * Nobody is stone any more (the owner, 30 Nov: "why would I turn you into stone? It makes no sense, so let's
 * delete that"). Kept as a function so the views and old progress files read the same; always false, so an
 * agent that was stone before stands up at once.
 */
export function isStone(_skills: AcademySkill[], _record: Pick<AcademyTraineeRecord, 'training' | 'skills'> | null | undefined): boolean {
  return false
}

export function traineeView(content: Pick<AcademyContent, 'skills' | 'levels'>, key: string, record: AcademyTraineeRecord | null | undefined): AcademyTraineeView {
  const progress = record?.skills || {}
  const skills: Record<string, AcademyProgress> = {}
  for (const skill of content.skills) {
    const entry = progress[skill.id]
    skills[skill.id] = entry && skillState(progress, skill.id) !== 'none' ? entry : { state: 'none' }
  }
  // Marks on skills that left the tree travel along: what they earned still counts.
  for (const id of RETIRED_SKILLS.keys()) if (!skills[id] && skillState(progress, id) === 'verified') skills[id] = progress[id]
  const xp = traineeXp(content.skills, progress)
  return {
    key,
    name: record?.name || key,
    training: Boolean(record?.training),
    skills,
    xp,
    level: levelFor(content.levels, xp.score),
    available: availableSkills(content.skills, progress),
    stone: isStone(content.skills, record),
  }
}

/** Marks the owner makes for the whole Oasis ("It works"), not for one agent. */
export const OASIS_TRAINEE = { key: 'oasis', name: 'Your Oasis' } as const

/**
 * Skills belong to the Oasis: one agent knows it, all of them know it. Every agent's marks in one view, the best
 * mark of each skill. It keeps the picked agent's key and name, for the Academy check, which reads one conversation.
 */
export function oasisView(content: Pick<AcademyContent, 'skills' | 'levels'>, trainees: readonly AcademyTraineeView[], picked: AcademyTraineeView | null): AcademyTraineeView {
  const skills: Record<string, AcademyProgress> = {}
  for (const trainee of picked ? [picked, ...trainees] : trainees) {
    for (const [id, mark] of Object.entries(trainee.skills)) {
      const have = skills[id]?.state
      if (mark.state === 'none' || have === 'verified' || (have === 'claimed' && mark.state === 'claimed')) continue
      skills[id] = mark
    }
  }
  return traineeView(content, picked?.key || OASIS_TRAINEE.key, { name: picked?.name || OASIS_TRAINEE.name, training: Boolean(picked?.training), skills, updatedAt: 0 })
}

/**
 * Skills this computer can have by itself: Spirit with a subscription or OpenRouter, Body with any harness installed
 * (the owner, 1 Jan: "simply having any CLI installed"), Voice in with the local transcriber. Shown as done, never a
 * paid mark.
 */
export const DEVICE_SKILLS: readonly string[] = ['spirit', 'body', 'voicein']

/** Where everybody starts (the owner, 1 Jan): a mind and hands, which the Oasis ticks by itself, then a real job. */
export const ACADEMY_FIRST_STEPS: readonly string[] = ['spirit', 'body', 'diskclean']

/** The view with the computer's own skills counted: they are not waiting, and what needs them is open. */
export function withDeviceSkills<T extends Pick<AcademyTraineeView, 'skills' | 'available'>>(view: T | null, skills: readonly AcademySkill[], onDevice: ReadonlySet<string>): T | null {
  if (!view || !onDevice.size) return view
  const has = (id: string) => onDevice.has(id) || skillState(view.skills, id) !== 'none'
  return { ...view, available: skills.filter(skill => !has(skill.id) && skill.needs.every(has)).map(skill => skill.id) }
}

/** The harnesses an agent can run in. `icon`: a plain mark in /ui/keys-open, or the Oasis's own summon picture. */
export const ACADEMY_HARNESSES: ReadonlyArray<{ id: string; name: string; icon: string; link: string }> = [
  { id: 'claude', name: 'Claude Code', icon: '/ui/keys-open/claudecode.svg', link: 'https://claude.com/product/claude-code' },
  { id: 'codex', name: 'Codex', icon: '/ui/spellbook/tiles/summon-codex.gpt2.webp', link: 'https://github.com/openai/codex' },
  { id: 'antigravity', name: 'Antigravity', icon: '/ui/keys-open/gemini.svg', link: 'https://antigravity.google' },
  { id: 'grok', name: 'Grok', icon: '/ui/keys-open/grok.svg', link: 'https://x.ai/cli' },
  { id: 'opencode', name: 'OpenCode', icon: '/ui/keys-open/opencode.svg', link: 'https://opencode.ai' },
  { id: 'pi', name: 'Pi', icon: '/ui/keys-open/pidev.svg', link: 'https://pi.dev' },
  { id: 'hermes', name: 'Hermes', icon: '/ui/spellbook/tiles/summon-hermes.gpt2.webp', link: 'https://github.com/NousResearch/hermes-agent' },
  { id: 'openclaw', name: 'OpenClaw', icon: '/ui/spellbook/tiles/summon-openclaw.gpt2.webp', link: 'https://openclaw.ai' },
]

/** How a node looks on the tree. */
export type AcademyNodeLook = 'locked' | 'available' | 'claimed' | 'verified'

export function nodeLook(trainee: Pick<AcademyTraineeView, 'skills' | 'available'> | null, skill: AcademySkill, onDevice = false): AcademyNodeLook {
  if (onDevice && DEVICE_SKILLS.includes(skill.id) && skillState(trainee?.skills, skill.id) === 'none') return 'verified'
  if (!trainee) return skill.needs.length ? 'locked' : 'available'
  const state = trainee.skills[skill.id]?.state
  if (state === 'verified' || state === 'claimed') return state
  return trainee.available.includes(skill.id) ? 'available' : 'locked'
}

// ─── writes (POST /api/academy) ─────────────────────────────────────────────

export interface AcademyUpdate {
  trainee?: unknown
  /** Server-only checker binding. Resolve the roster against the keys in this queued write. */
  checkEnrollment?: (enrolled: readonly string[]) => string | undefined
  name?: unknown
  skill?: unknown
  state?: unknown
  proof?: unknown
  by?: unknown
  training?: unknown
  /** The agent got its session id: move its record from its old key. */
  rekey?: unknown
  /** With `skill` and `state: 'none'`: the mark leaves every record in one write. Earned XP stays earned. */
  everyone?: unknown
  remove?: unknown
}

export type AcademyUpdateResult =
  | { ok: true; file: AcademyFile; key: string; warning?: string }
  | { ok: false; status: number; error: string }

/** A session id, or a trainee's name (when exactly one has it). */
export function resolveTraineeKey(file: AcademyFile, trainee: string): string {
  // The Oasis itself: never an agent that happens to be called Oasis.
  if (trainee === OASIS_TRAINEE.key || file.trainees[trainee]) return trainee
  const wanted = trainee.toLowerCase()
  const byName = Object.keys(file.trainees).filter(key => file.trainees[key].name.toLowerCase() === wanted)
  return byName.length === 1 ? byName[0] : trainee
}

/** One write, applied to the file's contents. Never mutates `file`. */
export function applyAcademyUpdate(file: AcademyFile, skills: AcademySkill[], update: AcademyUpdate, now: number): AcademyUpdateResult {
  if (update.everyone === true) {
    const skillId = str(update.skill, 80)
    if (!skills.some(skill => skill.id === skillId)) return { ok: false, status: 400, error: `unknown skill ${skillId || '(none)'}` }
    if (update.state !== 'none') return { ok: false, status: 400, error: 'everyone: true only takes a mark away (state: none)' }
    const trainees = Object.fromEntries(Object.entries(file.trainees).map(([key, record]) => {
      if (skillState(record.skills, skillId) === 'none') return [key, record]
      const { [skillId]: _gone, ...left } = record.skills
      return [key, { ...record, skills: left, updatedAt: now }]
    }))
    return { ok: true, file: { v: 1, trainees }, key: '' }
  }
  const asked = str(update.trainee, 200)
  if (!asked) return { ok: false, status: 400, error: 'trainee is required: the agent\'s session id (or its name)' }
  if (asked === '__proto__' || asked === 'constructor' || asked === 'prototype') return { ok: false, status: 400, error: 'not a trainee key' }
  // Interactive updates may use a unique name. An automatic verdict may
  // only change an existing record selected by its exact roster key.
  let key: string
  if (typeof update.checkEnrollment === 'function') {
    const enrolled = Object.keys(file.trainees)
    const match = update.checkEnrollment(enrolled)
    if (!match || !enrolled.includes(match)) {
      return { ok: false, status: 409, error: 'This agent is no longer enrolled in Academy. Nothing was marked.' }
    }
    key = match
  } else key = resolveTraineeKey(file, asked)
  const trainees = { ...file.trainees }
  const existing = trainees[key]
  const name = str(update.name, 80)

  if (update.remove === true) {
    delete trainees[key]
    return { ok: true, file: { v: 1, trainees }, key }
  }

  const rekey = str(update.rekey, 200)
  if (rekey) {
    if (!existing) return { ok: false, status: 404, error: `no trainee ${asked}` }
    if (rekey !== key) {
      // The session's own record wins if it already has one.
      if (!trainees[rekey]) trainees[rekey] = { ...existing, name: name || existing.name, updatedAt: now }
      delete trainees[key]
    }
    return { ok: true, file: { v: 1, trainees }, key: rekey }
  }

  // A skill mark for someone the Academy has never heard of is a typo or an old key, not a new trainee.
  if (!existing && update.skill !== undefined && typeof update.training !== 'boolean' && !name) {
    return { ok: false, status: 404, error: `no trainee ${asked}: use its session id or its name, or send training: true to enrol it` }
  }
  const record: AcademyTraineeRecord = existing
    ? { ...existing, skills: { ...existing.skills } }
    : { name: name || asked, training: false, skills: {}, updatedAt: now }
  if (name) record.name = name
  let touched = false
  let warning: string | undefined

  if (typeof update.training === 'boolean') {
    record.training = update.training
    touched = true
  }

  if (update.skill !== undefined || update.state !== undefined) {
    const skillId = str(update.skill, 80)
    const skill = skills.find(item => item.id === skillId)
    if (!skill) return { ok: false, status: 400, error: `unknown skill ${skillId || '(none)'}: one of ${skills.map(item => item.id).join(', ')}` }
    if (!ACADEMY_SKILL_STATES.includes(update.state as AcademySkillState)) {
      return { ok: false, status: 400, error: 'state must be none, claimed or verified' }
    }
    const state = update.state as AcademySkillState
    if (state === 'none') delete record.skills[skill.id]
    else {
      const missing = skill.needs.filter(id => skillState(record.skills, id) === 'none')
      if (missing.length) warning = `${skill.id} needs ${missing.join(', ')} first; marked anyway`
      const proof = str(update.proof, 600)
      const by = str(update.by, 60)
      record.skills[skill.id] = { state, ...(proof ? { proof } : {}), ...(by ? { by } : {}), at: now }
    }
    touched = true
  }

  if (!touched && !name) return { ok: false, status: 400, error: 'nothing to do: send skill + state, or training: true | false' }
  record.updatedAt = now
  trainees[key] = record
  return { ok: true, file: { v: 1, trainees }, key, ...(warning ? { warning } : {}) }
}

export function parseAcademyFile(text: string): AcademyFile {
  try {
    const raw = JSON.parse(text) as { trainees?: unknown }
    const trainees: Record<string, AcademyTraineeRecord> = {}
    if (raw && typeof raw.trainees === 'object' && raw.trainees) {
      for (const [key, value] of Object.entries(raw.trainees as Record<string, unknown>)) {
        if (!value || typeof value !== 'object') continue
        const item = value as Record<string, unknown>
        const skills: Record<string, AcademyProgress> = {}
        if (item.skills && typeof item.skills === 'object') {
          for (const [id, entry] of Object.entries(item.skills as Record<string, unknown>)) {
            const progress = entry as Record<string, unknown> | null
            if (!progress || (progress.state !== 'claimed' && progress.state !== 'verified')) continue
            const checked = progress.by === 'Prof'
            const proof = checked ? str(progress.proof, 600).replace(/^Prof:/, 'Academy:') : str(progress.proof, 600)
            const by = checked ? 'Academy' : str(progress.by, 60)
            skills[id] = { state: progress.state, ...(proof ? { proof } : {}), ...(by ? { by } : {}), ...(typeof progress.at === 'number' ? { at: progress.at } : {}) }
          }
        }
        trainees[key] = { name: str(item.name, 80) || key, training: item.training === true, skills, updatedAt: num(item.updatedAt) }
      }
    }
    return { v: 1, trainees }
  } catch {
    return { v: 1, trainees: {} }
  }
}

/** What "Ask Anorak to check" sends him (or whoever checks: `by`). */
export function academyCheckMessage(input: { name: string; key: string; cwd: string | null; skill: Pick<AcademySkill, 'id' | 'name' | 'proof'>; origin: string; by?: string }): string {
  const { name, key, cwd, skill, origin } = input
  const by = JSON.stringify(input.by || 'Anorak')
  const body = `{"trainee":"${key}","skill":"${skill.id}","state":"verified" or "claimed","proof":"<what you saw>","by":${by}}`
  return `Academy check: trainee ${name} (session ${key}, folder ${cwd || 'unknown'}) claims skill ${skill.id} '${skill.name}'. `
    + `Proof wanted: ${skill.proof} `
    + `Check it, then POST ${origin}/api/academy ${body}. Use "verified" if you saw the proof, "claimed" if you could not, and say why in "proof".`
}

/**
 * The clear path forward: what the player does next. No trainee: pick one. Else the first skill (by
 * order) it can do now; else the first one claimed and waiting for a check; else every skill is done.
 */
export type AcademyNextStep =
  | { kind: 'pick' }
  | { kind: 'do'; skill: AcademySkill; first: boolean }
  | { kind: 'check'; skill: AcademySkill }
  | { kind: 'done' }

export function academyNextStep(trainee: Pick<AcademyTraineeView, 'skills' | 'available'> | null, skills: readonly AcademySkill[]): AcademyNextStep {
  if (!trainee) return { kind: 'pick' }
  const early = (id: string) => (ACADEMY_FIRST_STEPS.indexOf(id) + 1) || ACADEMY_FIRST_STEPS.length + 1
  const ordered = [...skills].sort((a, b) => early(a.id) - early(b.id) || a.order - b.order)
  const first = !ordered.some(skill => trainee.skills[skill.id] && trainee.skills[skill.id].state !== 'none')
  const doable = ordered.find(skill => trainee.available.includes(skill.id))
  if (doable) return { kind: 'do', skill: doable, first }
  const waiting = ordered.find(skill => trainee.skills[skill.id]?.state === 'claimed')
  if (waiting) return { kind: 'check', skill: waiting }
  return { kind: 'done' }
}

// ─── the agents you can build ───────────────────────────────────────────────

/**
 * "What agent do you want to build?" (the owner, 30 Nov and 1 Jan): each agent is a lane of the tree.
 * Money, Ears and the rest are skill groups, not agents. Picking one lights its lane and the core.
 */
export const ACADEMY_AGENTS: ReadonlyArray<{ lane: string; name: string; what: string }> = [
  { lane: 'tyler', name: 'Tyler', what: 'makes your videos, from the raw recording to YouTube' },
  { lane: 'creator', name: 'Creator', what: 'music, posts and ads, out in the world' },
  { lane: 'sally', name: 'Sally', what: 'receipts, books, invoices, contracts and taxes' },
  { lane: 'builder', name: 'Builder', what: 'websites and apps, from a voice prompt to live' },
  { lane: 'sales', name: 'Sales', what: 'finds customers, talks to them, closes' },
  { lane: 'coach', name: 'Coach', what: 'asks how you are, holds you to your word, works next to you' },
  { lane: 'hacker', name: 'Hacker', what: 'a clean disk, strong passwords, hackers locked out' },
]

/** The lanes every agent needs, lit whatever agent is picked. */
export const ACADEMY_SHARED_LANES = ['core']

/** The agents this set of skills has (in the order above), with how many skills each lane holds. */
export function academyAgentsIn(skills: readonly Pick<AcademySkill, 'lane'>[]): Array<{ lane: string; name: string; what: string; count: number }> {
  return ACADEMY_AGENTS
    .map(agent => ({ ...agent, count: skills.filter(skill => skill.lane === agent.lane).length }))
    .filter(agent => agent.count > 0)
}

/** Is this skill part of the picked agent's path (its lane, or a lane every agent needs)? No pick: every skill. */
export function inAgentPath(skill: Pick<AcademySkill, 'lane'>, lane: string | null): boolean {
  return !lane || skill.lane === lane || ACADEMY_SHARED_LANES.includes(skill.lane)
}

/**
 * Does this machine have what a skill needs (the Studio's stations: solid and working, or see-through and 'learn')?
 * A key: any one of the skill's keys held (none listed: no key needed). Tools: each one found here. Never a Prof pass:
 * a pass pays XP, it is never a gate (Anorak, 1 Dec). `missing`: one plain sentence; `setup`: what to ask your agent.
 */
export interface AcademyNeeds {
  met: boolean
  missing: string | null
  setup: string | null
  /** Met, but a part is missing (telling voices apart): one plain line, with the same setup to try again. */
  notice?: string
  /** 'studio': Tyler's one-time setup (POST /api/studio/tyler, 15 to 20 minutes) fixes it; the sheet offers the button. */
  setupAction?: 'studio'
  /** The tool that comes first, in a word or two: "needs ffmpeg first" in place of "ready to learn". */
  first?: string
  /** What is missing is a key: the sheet checks it against the keychain as it is now. */
  keys?: boolean
  /** Voice input is ready on this device. This is a display default, never a paid mark. */
  localVoice?: boolean
  /** Spirit: a subscription or key of its list is held here. */
  mind?: boolean
  /** Body: the harnesses found on this computer (ACADEMY_HARNESSES ids). Names of programs, nothing was started. */
  harnesses?: string[]
}

export function academySkillNeeds(skill: Pick<AcademySkill, 'keys' | 'tools' | 'combos'> & { id?: string }, have: { keys: ReadonlySet<string>; tools: ReadonlySet<AcademyTool> }, keyNames: ReadonlyMap<string, string> = new Map()): AcademyNeeds {
  const tools = skill.tools || []
  // Voice notes can use either a local transcriber or a supported account. Other skills
  // (notably studio tools) still require every tool and any separately listed key.
  if (skill.id === 'voicein' && (have.tools.has('transcriber') || skill.keys.some(key => have.keys.has(key)))) {
    return { met: true, missing: null, setup: null }
  }
  if (tools.includes('ffmpeg') && !have.tools.has('ffmpeg')) {
    return { met: false, first: 'ffmpeg', missing: 'The video tool, ffmpeg, is not set up here yet.', setup: 'One-time setup, about 15 to 20 minutes: it finds the ffmpeg that came with the Oasis and fetches about 700 MB of tools. If it cannot, ask your agent: "Install ffmpeg on this computer and check it runs."', setupAction: 'studio' }
  }
  if (tools.includes('transcriber') && !have.tools.has('transcriber')) {
    return { met: false, first: 'its setup', missing: 'This computer cannot turn speech into text yet.', setup: "One-time setup, about 15 to 20 minutes: it installs a transcriber and fetches about 700 MB. Or add an ElevenLabs or OpenAI key in Keys.", setupAction: 'studio' }
  }
  if (tools.includes('libass') && !have.tools.has('libass')) {
    return { met: false, first: 'its setup', missing: "This computer's ffmpeg cannot draw captions yet (it has no libass).", setup: 'One-time setup, about 15 to 20 minutes: it finds an ffmpeg that draws captions and fetches about 700 MB of tools.', setupAction: 'studio' }
  }
  if (tools.includes('opencv') && !have.tools.has('opencv')) {
    return { met: false, first: 'its setup', missing: 'This computer has no OpenCV yet (it finds the best frame).', setup: 'One-time setup, about 15 to 20 minutes: it adds OpenCV and fetches about 700 MB of tools.', setupAction: 'studio' }
  }
  if (tools.includes('chrome-ext') && !have.tools.has('chrome-ext')) {
    return { met: false, first: 'Claude in Chrome', missing: 'Needs the Claude in Chrome extension, signed in to YouTube in that browser.', setup: 'Add Claude in Chrome to Chrome or Brave, and sign in to YouTube there.' }
  }
  if (!skillKeysHeld(skill, key => have.keys.has(key))) {
    return { met: false, missing: missingKeysLine(skill, key => keyNames.get(key) || key), setup: 'Add it in Keys (K, then Keys).', keys: true }
  }
  return { met: true, missing: null, setup: null }
}

/** A skill's state in words, never "ready to learn" while a tool it needs is missing on this computer. */
export function toolFirstWords(look: AcademyNodeLook, needs: AcademyNeeds | null | undefined): string | null {
  return look === 'available' && needs && !needs.met && needs.first ? `needs ${needs.first} first` : null
}

/** The free way to labelled speakers, said beside the missing key before the Studio is set up (Sol, order 2034). */
export const STUDIO_WITHOUT_KEY = 'Or without a key: the one-time Studio setup does it on this computer. About 15 to 20 minutes, and it fetches about 700 MB.'

/**
 * The Studio's own answer about telling voices apart (Diarization, Transcription): a set-up Studio does it here, so a missing
 * ElevenLabs key is no reason to hold it back (Academy, order 2034); without the speaker models it is ready, but not whole.
 */
export function studioVoicesNeeds(needs: AcademyNeeds, setUp: boolean, voicesMissing: string | null): AcademyNeeds {
  if (!needs.met && needs.keys && !setUp) return { ...needs, setup: [needs.setup, STUDIO_WITHOUT_KEY].filter(Boolean).join(' '), setupAction: 'studio' }
  const here: AcademyNeeds = !needs.met && needs.keys && setUp ? { met: true, missing: null, setup: null } : needs
  return here.met && voicesMissing ? { ...here, notice: voicesMissing, setupAction: 'studio' } : here
}

export interface AcademyCheckerCandidate {
  id: string
  name: string
  owned: boolean
  /** Alive and able to take a message. */
  reachable: boolean
  /** Its trainee key (session). */
  key: string
}

/**
 * Who checks a skill: Sensei if there is one, else an agent named Anorak, else another agent of yours
 * (any coding agent can look at the proof), never the trainee itself. Null: nobody to ask, so the
 * player looks at the proof themselves (a newcomer's village often holds one agent).
 */
export function pickAcademyChecker<T extends AcademyCheckerCandidate>(agents: readonly T[], traineeKey: string): T | null {
  const others = agents.filter(agent => agent.reachable && agent.key !== traineeKey)
  // Sensei, the Academy's own trainer, first (Anorak, 30 Nov); then Anorak; then any other agent of yours.
  const rank = (agent: T) => (/sensei/i.test(agent.name) ? 0 : /anorak/i.test(agent.name) ? 2 : 4) + (agent.owned ? 0 : 1)
  return [...others].sort((a, b) => rank(a) - rank(b))[0] || null
}

// ─── the tree in the world ──────────────────────────────────────────────────

/**
 * The tree stands behind the spawn point, across the plaza from the desks, facing the plaza. Tiers
 * rise and step back a little, like a steep stair. Meters.
 */
export const ACADEMY_TREE = {
  /** From the plaza centre to the first row. */
  plazaDistance: 10.5,
  /** Between neighbours in a row, centre to centre. */
  spacing: 2.6,
  /** Centre of a tier-0 medallion above the ground. */
  baseHeight: 1.6,
  tierRise: 2.15,
  /** Each tier stands this much further back: little, so a row is not hidden behind the step in front of it. */
  tierDepth: 0.55,
  medallionRadius: 0.5,
  /** Stand within this (ground distance) of a node and look at it. */
  reach: 8,
  /** ...within this angle of the crosshair, in radians. */
  lookAngle: (11 * Math.PI) / 180,
  /** Or just stand this close to its foot. */
  touch: 1.3,
}

export interface AcademyNodeLayout {
  id: string
  tier: number
  /** Medallion centre in the tree's own frame: +X right, +Y up, +Z toward the plaza. */
  local: Vec3
}

/**
 * One node per skill. A row per tier, centred; within a row a skill stands under the middle of the
 * skills it needs (those in lower rows), so the lines cross as little as a simple rule allows.
 */
export function layoutAcademyNodes(skills: AcademySkill[]): AcademyNodeLayout[] {
  const { spacing, baseHeight, tierRise, tierDepth } = ACADEMY_TREE
  const tiers = [...new Set(skills.map(skill => skill.tier))].sort((a, b) => a - b)
  const placedX = new Map<string, number>()
  const out: AcademyNodeLayout[] = []
  tiers.forEach((tier, row) => {
    const inTier = skills.filter(skill => skill.tier === tier)
    const slotX = (index: number) => (index - (inTier.length - 1) / 2) * spacing
    const wish = inTier.map((skill, index) => {
      const parents = skill.needs.map(id => placedX.get(id)).filter((x): x is number => typeof x === 'number')
      return { skill, index, x: parents.length ? parents.reduce((sum, x) => sum + x, 0) / parents.length : slotX(index) }
    })
    wish.sort((a, b) => a.x - b.x || a.index - b.index)
    wish.forEach((item, index) => {
      const x = slotX(index)
      out.push({ id: item.skill.id, tier, local: [x, baseHeight + row * tierRise, -row * tierDepth] })
    })
    // Only after the whole row: a skill that needs a neighbour in its own row is not pulled toward it.
    wish.forEach((item, index) => placedX.set(item.skill.id, slotX(index)))
  })
  return out
}

/** Where the tree stands: its foot on the ground (y = 0; callers add terrain height) and its yaw. */
export function academyTreeStation(plaza: { x: number; z: number }, yaw: number): { position: Vec3; rotationY: number } {
  const d = ACADEMY_TREE.plazaDistance
  return { position: [plaza.x - Math.sin(yaw) * d, 0, plaza.z - Math.cos(yaw) * d], rotationY: yaw }
}

export interface AcademyPickInput {
  /** Where the owner stands. */
  actor: Vec3 | null
  camera: { position: Vec3; forward: Vec3 } | null
  /** Medallion centres in the world. */
  nodes: Array<{ id: string; position: Vec3 }>
}

/**
 * The node the owner means: the one nearest to the crosshair among those within reach (`looked`), or
 * else the one whose foot they stand at. `distance` is on the ground, to compare with an agent within reach.
 */
export function pickAcademyNode(input: AcademyPickInput): { id: string; distance: number; looked: boolean } | null {
  const { actor, camera, nodes } = input
  if (!actor) return null
  const { reach, lookAngle, touch } = ACADEMY_TREE
  let looked: { id: string; distance: number; dot: number } | null = null
  let touched: { id: string; distance: number } | null = null
  const minDot = Math.cos(lookAngle)
  for (const node of nodes) {
    const distance = Math.hypot(node.position[0] - actor[0], node.position[2] - actor[2])
    if (distance > reach) continue
    if (distance <= touch && (!touched || distance < touched.distance)) touched = { id: node.id, distance }
    if (!camera) continue
    const dx = node.position[0] - camera.position[0]
    const dy = node.position[1] - camera.position[1]
    const dz = node.position[2] - camera.position[2]
    const length = Math.hypot(dx, dy, dz)
    if (length < 0.001) continue
    const dot = (dx * camera.forward[0] + dy * camera.forward[1] + dz * camera.forward[2]) / length
    if (dot >= minDot && (!looked || dot > looked.dot)) looked = { id: node.id, distance, dot }
  }
  if (looked) return { id: looked.id, distance: looked.distance, looked: true }
  return touched ? { ...touched, looked: false } : null
}

// ─── colours ────────────────────────────────────────────────────────────────

/** The film's colour rule: subscriptions gold, API keys blue. */
export const ACADEMY_KEY_COLOR: Record<AcademyKeyKind, string> = {
  subscription: '#fbbf24',
  api: '#3b82f6',
  account: '#cbd5e1',
  hardware: '#c2703d',
}

const LANE_COLOR: Record<string, string> = {
  core: '#a78bfa', ears: '#2dd4bf', voice: '#38bdf8', reach: '#60a5fa', initiative: '#fb923c', knows: '#f9a8d4',
  sales: '#facc15', builder: '#34d399', money: '#fbbf24', sally: '#fb7185', creator: '#e879f9', tyler: '#f87171', hands: '#a3e635', hacker: '#22d3ee', coach: '#fda4af',
}
const LANE_SPARE = ['#f472b6', '#38bdf8', '#a3e635', '#fb923c', '#e879f9', '#22d3ee']

/** A colour per lane; lanes this file doesn't know get a steady one from the spare list. */
export function academyLaneColor(lane: string): string {
  if (LANE_COLOR[lane]) return LANE_COLOR[lane]
  let hash = 0
  for (let i = 0; i < lane.length; i += 1) hash = (hash * 31 + lane.charCodeAt(i)) >>> 0
  return LANE_SPARE[hash % LANE_SPARE.length]
}

// ─── keys ───────────────────────────────────────────────────────────────────

export type AcademyKeyAction = 'open' | 'close'

export interface AcademyKeyContext {
  code: string
  ctrl: boolean
  meta: boolean
  alt: boolean
  repeat: boolean
  typing: boolean
  readerOpen: boolean
  /** A node is picked. */
  nearby: boolean
  /** An agent is open or within reach: it keeps its keys. */
  agent: boolean
  worldKeysFree: boolean
}

/** E at a node opens it; E or Esc closes it. */
export function academyKeyAction(c: AcademyKeyContext): AcademyKeyAction | null {
  if (c.ctrl || c.meta || c.alt || c.repeat) return null
  if (c.readerOpen) {
    if (c.code === 'Escape') return 'close'
    if (matchesControl(c.code, 'use') && !c.typing) return 'close'
    return null
  }
  if (c.typing || c.agent || !c.nearby || !c.worldKeysFree) return null
  return matchesControl(c.code, 'use') ? 'open' : null
}
