// ░▒▓ ACADEMY, SERVER SIDE — reads the skill content, keeps the trainees' progress ▓▒░
// Content: skills.json + keys.json (and further sets, skills-<id>.json + keys-<id>.json) in OASIS_ACADEMY_DIR (default: data/academy in the Oasis folder);
// When the folder is missing, use what the Oasis ships: the starter path and the full tree.
// Progress: data/academy.local.json (gitignored like every data/*.local.json), one writer at a time.

import { promises as fs } from 'node:fs'
import path from 'node:path'
import { isHostedOasis } from './oasis-profile'
import { awardAcademyXp, prepareFirstXpBook } from './work-vow-server'
import { writeFileCrashSafe } from './atomic-write'

import { academyDirSetting } from './oasis-settings'
import publicCatalog from './village/academy-public-catalog.json'
import { ACADEMY_SAMPLE_KEYS, ACADEMY_SAMPLE_SKILLS, TREE_SKILL, otherSkillId } from './village/academy-sample'
import {
  RETIRED_KEYS,
  RETIRED_SKILLS,
  applyAcademyUpdate,
  keyCombos,
  normalizeAcademyContent,
  parseAcademyFile,
  skillKeyIds,
  skillState,
  traineeView,
  type AcademyContent,
  type AcademyFile,
  type AcademyResponse,
  type AcademyTraineeRecord,
  type AcademyUpdate,
  type AcademyUpdateResult,
} from './village/village-academy'

export function academyDir(): string {
  return academyDirSetting()
}

export function academyStatePath(): string {
  return process.env.OASIS_ACADEMY_STATE || path.join(process.cwd(), 'data', 'academy.local.json')
}

const SAMPLE = normalizeAcademyContent(ACADEMY_SAMPLE_SKILLS, ACADEMY_SAMPLE_KEYS, 'sample') as AcademyContent
const TREE = normalizeAcademyContent(publicCatalog.skills, publicCatalog, 'sample') as AcademyContent

type Raw = Record<string, unknown>
const isRaw = (value: unknown): value is Raw => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
/** What the Oasis ships, by id: the starter path for the main set, the full tree for any other. */
const SHIPPED_STARTER = new Map<string, Raw>((ACADEMY_SAMPLE_SKILLS as unknown as Raw[]).map(skill => [String(skill.id), skill]))
const SHIPPED_TREE = new Map<string, Raw>((publicCatalog.skills as unknown as Raw[]).map(skill => [String(skill.id), skill]))

/**
 * A folder set is often an older copy of the tree the Oasis ships, and its old texts would hide every later one. So a
 * skill the Oasis knows shows the shipped skill; the folder keeps its XP, its time and its artwork, and every skill of
 * its own. `"own": true` on a skill in the folder keeps that whole skill as the folder wrote it.
 * A set that holds at least half of the shipped one is a copy of it: skills added since are added to it too.
 */
export function freshenFolderSet(rawSkills: unknown, rawKeys: unknown, main: boolean): { skills: unknown; keys: unknown; added: string[] } {
  if (!Array.isArray(rawSkills)) return { skills: rawSkills, keys: rawKeys, added: [] }
  const [first, second] = main ? [SHIPPED_STARTER, SHIPPED_TREE] : [SHIPPED_TREE, SHIPPED_STARTER]
  const ids = new Set<string>()
  const skills = rawSkills.map((raw: unknown): unknown => {
    if (!isRaw(raw) || typeof raw.id !== 'string') return raw
    const id = raw.id.trim()
    ids.add(id)
    const shipped = first.get(id) || second.get(id)
    if (!shipped || raw.own === true) return raw
    return { ...shipped, ...Object.fromEntries(['xp', 'mins', 'icon'].filter(field => raw[field] !== undefined).map(field => [field, raw[field]])) }
  })
  const shared = [...first.keys()].filter(id => ids.has(id)).length
  const added = shared * 2 >= first.size ? [...first.keys()].filter(id => !ids.has(id)) : []
  skills.push(...added.map(id => first.get(id)))
  // Each key a shipped skill names has its card. The folder's own card of a key stays, unless the Oasis dropped that
  // key and no skill names it any more.
  const file: Raw = isRaw(rawKeys) ? rawKeys : {}
  const named = new Set(skills.flatMap(skill => (isRaw(skill) ? skillKeyIds({ keys: list(skill.keys), combos: keyCombos(skill.combos) }) : [])))
  const have = (Array.isArray(file.keys) ? file.keys as unknown[] : []).filter(key => !isRaw(key) || !RETIRED_KEYS.has(String(key.id)) || named.has(String(key.id)))
  const known = new Set(have.map(key => (isRaw(key) ? key.id : null)))
  const missing = [...(main ? ACADEMY_SAMPLE_KEYS.keys : []), ...publicCatalog.keys].filter(key => named.has(key.id) && !known.has(key.id) && Boolean(known.add(key.id)))
  return { skills, keys: { ...file, keys: [...have, ...missing] }, added }
}

const list = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [])

/** The set every caller gets unless it asks for another: `skills.json` + `keys.json`. */
export const ACADEMY_MAIN_SET = 'main'

interface LoadedSet {
  id: string
  /** Changes when one of its two files does. */
  rev: string
  content: AcademyContent
  /** Shipped skills the folder's own file does not have. */
  added?: string[]
}

/**
 * One skill, one amount, so the map shows what is paid: a skill in two sets, also under two ids,
 * pays what the first set says, and a shipped skill added to a set takes the XP another set of the folder gives it.
 */
function sameXp(sets: LoadedSet[]): LoadedSet[] {
  return sets.map((set, at) => {
    const own = new Map<string, number>()
    for (const skill of set.content.skills) {
      const xp = sets.slice(0, at).flatMap(other => other.content.skills.filter(item => !other.added?.includes(item.id)))
        .find(item => item.id === skill.id || item.id === otherSkillId(skill.id))?.xp
      if (xp !== undefined && xp !== skill.xp) own.set(skill.id, xp)
    }
    for (const other of sets) for (const skill of other.content.skills) {
      if (set.added?.includes(skill.id) && !other.added?.includes(skill.id) && !own.has(skill.id)) own.set(skill.id, skill.xp)
    }
    if (!own.size) return set
    const skills = set.content.skills.map(skill => (own.has(skill.id) ? { ...skill, xp: own.get(skill.id)! } : skill))
    return { ...set, rev: `${set.rev}.${[...own.values()].join('-')}`, content: { ...set.content, skills } }
  })
}

/** What a fresh install has. `sample` marks both as shipped: they never price a skill a folder set supplied. */
const SHIPPED_SETS: LoadedSet[] = sameXp([
  { id: ACADEMY_MAIN_SET, rev: 'sample', content: SAMPLE },
  { id: 'full', rev: 'sample', content: TREE },
]).map(set => ({ ...set, rev: 'sample' }))

const cached = new Map<string, LoadedSet>()
// The Academy and Profile routes may have separate module caches. Remember
// which folder set supplied a skill across both, never the displayed price.
const holder = globalThis as typeof globalThis & {
  __oasisAcademyQueue?: Promise<void>
  __oasisAcademySources?: Map<string, Map<string, string>>
}
function knownSources(dir: string) {
  const catalogs = holder.__oasisAcademySources ??= new Map<string, Map<string, string>>()
  let sources = catalogs.get(dir)
  if (!sources) {
    sources = new Map<string, string>()
    catalogs.set(dir, sources)
  }
  return sources
}

// Match the catalog order below. An incomplete listing cannot demote an
// already known main set to a duplicate in a later set.
function rememberSource(sources: Map<string, string>, skill: string, set: string) {
  const known = sources.get(skill)
  if (!known || set === ACADEMY_MAIN_SET || (known !== ACADEMY_MAIN_SET && set < known)) sources.set(skill, set)
}

/**
 * The folder's sets: `skills.json` + `keys.json` is the main one, `skills-<id>.json` + `keys-<id>.json`
 * another (the full tree next to the film's 13). Each is re-read only when one of its files changed.
 * No folder, or nothing usable in it: the starter path and the full tree the Oasis ships.
 */
export async function loadAcademySets(forAward = false): Promise<LoadedSet[]> {
  const dir = academyDir()
  let names: string[]
  try {
    names = await fs.readdir(dir)
  } catch (error) {
    // Missing is the normal starter catalog only before a folder set was seen.
    if (forAward && (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    if (forAward && knownSources(dir).size) throw new Error('Academy is waiting for its skill catalog.')
    return SHIPPED_SETS
  }
  const found = names
    .map(name => /^skills(?:-([a-z0-9][a-z0-9_]{0,30}))?\.json$/i.exec(name))
    .filter((match): match is RegExpExecArray => Boolean(match))
    // `skills-main.json` would claim the main set's id.
    .filter(match => (match[1] || '').toLowerCase() !== ACADEMY_MAIN_SET)
    .map(match => ({ id: (match[1] || ACADEMY_MAIN_SET).toLowerCase(), suffix: match[1] ? `-${match[1]}` : '' }))
    .sort((a, b) => (a.suffix ? 1 : 0) - (b.suffix ? 1 : 0) || (a.id < b.id ? -1 : 1))
  const sets: LoadedSet[] = []
  const strip = (text: string) => text.replace(/^\uFEFF/, '')
  for (const { id, suffix } of found) {
    const skillsPath = path.join(dir, `skills${suffix}.json`)
    const keysPath = path.join(dir, `keys${suffix}.json`)
    try {
      const skillsStat = await fs.stat(skillsPath)
      const keysStat = await fs.stat(keysPath).catch(() => null)
      const rev = `${Math.round(skillsStat.mtimeMs).toString(36)}.${skillsStat.size.toString(36)}.${Math.round(keysStat?.mtimeMs ?? 0).toString(36)}`
      const key = `${dir}|${id}`
      const have = cached.get(key)
      // The display cache may be stale even with the same size and timestamp.
      if (!forAward && have?.rev === rev) {
        sets.push(have)
        continue
      }
      const skills = JSON.parse(strip(await fs.readFile(skillsPath, 'utf8')))
      const keys = keysStat ? JSON.parse(strip(await fs.readFile(keysPath, 'utf8'))) : {}
      const fresh = freshenFolderSet(skills, keys, id === ACADEMY_MAIN_SET)
      const content = normalizeAcademyContent(fresh.skills, fresh.keys, 'folder')
      if (!content) {
        if (forAward) throw new Error('Academy could not read the skill catalog for XP.')
        continue
      }
      const loaded = { id, rev, content, added: fresh.added }
      const sources = knownSources(dir)
      // An added row is the Oasis's own, not this file's: it never stands in for the file that prices the skill.
      for (const skill of content.skills) if (!fresh.added.includes(skill.id)) rememberSource(sources, skill.id, id)
      cached.set(key, loaded)
      sets.push(loaded)
    } catch (error) {
      // A last good copy keeps the UI usable, but can never price an award.
      if (forAward) throw error
      const last = cached.get(`${dir}|${id}`)
      if (last) sets.push(last)
    }
  }
  if (!sets.length && forAward && knownSources(dir).size) throw new Error('Academy is waiting for its skill catalog.')
  return sets.length ? sameXp(sets) : SHIPPED_SETS
}

/** Every skill of every set, the main set's wording first: what a mark may name. */
function allSkills(sets: LoadedSet[]): AcademyContent['skills'] {
  const seen = new Set<string>()
  return sets.flatMap(set => set.content.skills.filter(skill => !seen.has(skill.id) && Boolean(seen.add(skill.id))))
}

// The first local verification fixes one amount per skill. Save that receipt
// atomically with the mark, independently of editable trainee records.
type Award = Pick<AcademyContent['skills'][number], 'id' | 'name' | 'xp'>
type StoredAcademy = AcademyFile & {
  awards?: Award[]
  pendingAwardIds?: string[]
  pendingAwardSources?: Record<string, string>
}

/**
 * No file yet is an empty Academy. A file that cannot be read or is not JSON is an error: answering
 * "nobody" would let the next write replace everyone's progress with one record.
 */
async function readDocument(): Promise<{ file: StoredAcademy; original: AcademyFile }> {
  let text: string
  try {
    text = await fs.readFile(academyStatePath(), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      const empty: AcademyFile = { v: 1, trainees: {} }
      return { file: empty, original: empty }
    }
    throw error
  }
  text = text.replace(/^\uFEFF/, '')
  let raw: StoredAcademy
  try {
    raw = JSON.parse(text) ?? {}
  } catch {
    throw new Error('data/academy.local.json is not valid JSON: fix it or move it away (nothing was written)')
  }
  const { awards = [], pendingAwardIds = [], pendingAwardSources = {} } = raw
  const validId = (id: unknown) => typeof id === 'string' && id.length > 0 && id.length <= 80
  if (!Array.isArray(awards) || awards.some(item => !item || !validId(item.id) || typeof item.name !== 'string'
    || !Number.isSafeInteger(item.xp) || item.xp < 0)
    || !Array.isArray(pendingAwardIds) || !pendingAwardIds.every(validId)
    || !pendingAwardSources || typeof pendingAwardSources !== 'object' || Array.isArray(pendingAwardSources)
    || Object.entries(pendingAwardSources).some(([id, set]) => !validId(id) || !validId(set))) {
    throw new Error('Academy could not read its XP records. Nothing was written.')
  }
  return { file: { ...parseAcademyFile(text), awards, pendingAwardIds, pendingAwardSources: raw.pendingAwardSources }, original: raw }
}

async function readState() {
  return (await readDocument()).file
}

async function writeState(file: StoredAcademy): Promise<void> {
  await writeFileCrashSafe(academyStatePath(), `${JSON.stringify(file, null, 2)}\n`)
}

/** Six skills have another id on the starter path than in the full tree (imagegen is draw there). */
const OTHER_NAMES = Object.entries(TREE_SKILL).filter(([own, tree]) => own !== tree)

/** What was earned under a skill's other id counts in a set that has it under this one. Only for showing: nothing is written. */
function withOtherNames(skills: AcademyContent['skills'], record: AcademyTraineeRecord): AcademyTraineeRecord {
  const here = new Set(skills.map(skill => skill.id))
  const marks = { ...record.skills }
  const rank = { none: 0, claimed: 1, verified: 2 }
  for (const [own, tree] of OTHER_NAMES) for (const [from, to] of [[own, tree], [tree, own]]) {
    if (here.has(to) && !here.has(from) && rank[skillState(record.skills, from)] > rank[skillState(record.skills, to)]) marks[to] = record.skills[from]
  }
  return { ...record, skills: marks }
}

/**
 * One set with every trainee's progress in it. `have`: the content revision the caller already holds;
 * when it still is the current one, the content is left out and only the trainees travel.
 */
export async function academySnapshot(setId?: string | null, have?: string | null): Promise<AcademyResponse> {
  // This may be the only read before shutdown. Bind unpriced legacy marks
  // to their catalog inside the writer queue, without fixing a display price
  // or rewriting the trainee records that came from disk.
  const { sets, file } = await serial(async () => {
    const [sets, { file, original }] = await Promise.all([loadAcademySets(), readDocument()])
    if (usesLocalAwards()) {
      const pending = pendingSkills(file)
      if (pending.size) {
        const sources = Object.fromEntries(pendingSources(file, pending))
        if (hasNewSource(file, sources)) await writeState({ ...original, pendingAwardSources: sources })
      }
    }
    return { sets, file }
  })
  const set = sets.find(item => item.id === (setId || ACADEMY_MAIN_SET).toLowerCase()) || sets[0]
  const trainees = Object.entries(file.trainees)
    .sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0))
    .map(([key, record]) => traineeView(set.content, key, withOtherNames(set.content.skills, record)))
  return {
    set: set.id,
    rev: set.rev,
    sets: sets.map(item => ({ id: item.id, title: item.content.title, count: item.content.skills.length })),
    trainees,
    ...(have && have === set.rev ? {} : set.content),
  }
}

// A file can contain both receipts and older verifications still waiting for a
// catalog. Preserve the union before a rename, reset, rekey or removal.
function pendingSkills(file: StoredAcademy, updated?: AcademyFile) {
  const ids = new Set(file.pendingAwardIds)
  for (const source of updated ? [file, updated] : [file]) {
    for (const record of Object.values(source.trainees)) {
      for (const [id, mark] of Object.entries(record.skills)) {
        if (mark.state === 'verified' && id && id.length <= 80) ids.add(id)
      }
    }
  }
  // One skill pays once, whichever of its two ids it was checked under. Receipts already written stay as they are.
  for (const { id } of file.awards || []) for (const paid of [id, otherSkillId(id)]) if (paid) ids.delete(paid)
  return ids
}

function usesLocalAwards() {
  return !isHostedOasis() && process.env.OASIS_PROFILE_XP !== 'database'
}

function pendingSources(file: StoredAcademy, pending: Set<string>) {
  const sources = new Map(Object.entries(file.pendingAwardSources || {}))
  const known = knownSources(academyDir())
  for (const id of pending) {
    const source = known.get(id)
    if (source) rememberSource(sources, id, source)
  }
  return sources
}

function hasNewSource(file: StoredAcademy, sources: StoredAcademy['pendingAwardSources']) {
  return Object.entries(sources || {}).some(([id, set]) => file.pendingAwardSources?.[id] !== set)
}

function priceSkills(file: StoredAcademy, pending: Set<string>, sets: LoadedSet[]) {
  const awards = [...(file.awards || [])]
  // Only a fresh read of the saved set (or a newly available earlier set) can pay it.
  const sources = pendingSources(file, pending)
  for (const set of sets) {
    for (const { id, name, xp } of set.content.skills) {
      if (sources.has(id) && (set.rev === 'sample' || sources.get(id) !== set.id)) continue
      if (!pending.delete(id)) continue
      awards.push({ id, name, xp })
      const other = otherSkillId(id)
      if (other) pending.delete(other)
    }
  }
  // A skill that left the Academy has no catalog to wait for: it pays the XP it had.
  if (sets.length) for (const [id, { name, xp }] of RETIRED_SKILLS) if (pending.delete(id)) awards.push({ id, name, xp })
  const waiting = [...sources].filter(([id]) => pending.has(id))
  return {
    awards,
    pendingAwardIds: pending.size ? Array.from(pending) : undefined,
    pendingAwardSources: waiting.length ? Object.fromEntries(waiting) : undefined,
  }
}

// Snapshot migration, Profile recovery and Academy edits share a single
// queue across route bundles so a read cannot overwrite a newer mark.
function serial<T>(work: () => Promise<T>): Promise<T> {
  const run = (holder.__oasisAcademyQueue || Promise.resolve()).then(work)
  holder.__oasisAcademyQueue = run.then(() => {}, () => {})
  return run
}

export function verifiedAcademySkills(): Promise<Award[]> {
  return serial(async () => {
    const { file, original } = await readDocument()
    const earned = file.awards || []
    const pending = pendingSkills(file)
    if (!pending.size) return earned
    try {
      const priced = priceSkills(file, pending, await loadAcademySets(true).catch(() => []))
      if (priced.awards.length === earned.length && !hasNewSource(file, priced.pendingAwardSources)) return earned
      // Fix the first recovered amount before the separate work book write.
      // Profile recovery must leave trainee data and legacy fields alone.
      await writeState({ ...original, ...priced })
      return priced.awards
    } catch {
      // A failed migration must not hold up already accepted awards.
      return earned
    }
  })
}

export function updateAcademy(update: AcademyUpdate): Promise<AcademyUpdateResult> {
  return serial(async () => {
    const local = usesLocalAwards()
    const file = await readState()
    const pays = local && update.state === 'verified'
    const sets = await loadAcademySets(pays)
    const skills = allSkills(sets)
    const result = applyAcademyUpdate(file, skills, update, Date.now())
    if (!result.ok) return result
    // A mark taken away goes under the skill's other id too: it would show again otherwise.
    const other = update.state === 'none' ? otherSkillId(String(update.skill).trim()) : undefined
    if (other) for (const key of update.everyone === true ? Object.keys(result.file.trainees) : [result.key]) {
      const record = result.file.trainees[key]
      if (!record?.skills[other]) continue
      const { [other]: _gone, ...left } = record.skills
      result.file.trainees[key] = { ...record, skills: left }
    }
    // An ordinary edit can use cached display data. Carry unresolved IDs
    // forward without inventing their XP from the display or the request.
    const receipts = local
      ? priceSkills(file, pendingSkills(file, result.file), pays ? sets : [])
      : { awards: file.awards, pendingAwardIds: file.pendingAwardIds, pendingAwardSources: file.pendingAwardSources }
    if (pays && receipts.pendingAwardIds?.includes(String(update.skill).trim())) {
      throw new Error('Academy is waiting for this skill’s original catalog. Try again when it is back.')
    }
    if (pays) await prepareFirstXpBook()
    await writeState({ ...result.file, ...receipts })
    if (pays && receipts.awards) {
      try {
        await awardAcademyXp(receipts.awards)
      } catch {
        // The mark is durable. A profile read retries it with the same per-skill ID.
        result.warning = 'Skill verified. XP will sync when your work book is writable.'
      }
    }
    return result
  })
}
