// ░▒▓ ACADEMY STORE — the skill tree's content, every trainee's progress, whose tree shows, the open node ▓▒░
// One small external store (useSyncExternalStore), like the mission wall's. Progress comes from
// GET /api/academy and is re-read every few seconds, so a skill Anorak verifies from his own session
// (a POST from his terminal) lights up on the tree without anyone touching the page.

import { useContext, useSyncExternalStore } from 'react'
import type { Vec3 } from '../../lib/village/village-layout'
import { villageAgentKey } from '../../lib/village/village-layout'
import {
  OASIS_TRAINEE,
  oasisView,
  pickAcademyNode,
  type AcademyContent,
  type AcademyNeeds,
  type AcademyResponse,
  type AcademySetInfo,
  type AcademyTraineeView,
  type AcademyUpdate,
  nodeLook,
} from '../../lib/village/village-academy'
import { getCameraSnapshot } from '../../lib/camera-bridge'
import { requestPlayerAvatarTeleport } from '../../lib/player-avatar-runtime'
import { useOasisStore } from '../../store/oasisStore'
import { leaveVillageFocus } from './village-actions'
import { closeCharacter, getCharacterState, openCharacter } from './character-store'
import { SettingsContext } from '../scene-lib/contexts'
import { readProfile } from '../../lib/profile-client'
import { getCachedJson, getCachedStatus, loadCachedJson, refreshCachedJson, subscribeCachedJson } from '../../lib/cached-json'

export const ACADEMY_REFRESH_MS = 2500
export const VILLAGE_ACADEMY_LAYER = 'village-academy'
export const VILLAGE_ACADEMY_MAP_LAYER = 'village-academy-map'
const SELECTED_KEY = 'oasis-academy-trainee'
const AGENT_KEY = 'oasis-academy-agent'

export interface AcademyStoreState {
  /** Skills, keys, levels: the same object until the content itself changes. */
  content: AcademyContent | null
  trainees: AcademyTraineeView[]
  /** Whose progress the tree shows (a trainee key), as last picked. */
  selected: string | null
  /** The node the owner looks at or stands by (a skill id). */
  nearby: string | null
  /** The node open in the reader. */
  reader: string | null
  /** Dev: switched off from the console (an A/B measurement in one page). */
  devOff: boolean
  /** The sets of skills there are (the film's 13, the full tree). The first is the main one: the world shows it. */
  sets: AcademySetInfo[]
  /** The skill map (the overlay) is open. */
  mapOpen: boolean
  /** The set picked on the map since the page opened (null: the biggest one, every skill there is). */
  mapSet: string | null
  /** That set's content and progress, when it is not the main set. */
  mapContent: AcademyContent | null
  mapTrainees: AcademyTraineeView[]
  /** The open sheet was opened from the map: it reads the map's set. */
  readerMap: boolean
  /** The agent you want to build (a lane: tyler, creator...): its skills light up on the map. Tyler by default. */
  agent: string
}

function stored(key: string): string | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage.getItem(key)
  } catch {
    return null
  }
}

let state: AcademyStoreState = {
  content: null, trainees: [], selected: stored(SELECTED_KEY), nearby: null, reader: null, devOff: false,
  sets: [], mapOpen: false, mapSet: null, mapContent: null, mapTrainees: [], readerMap: false,
  agent: stored(AGENT_KEY) || 'tyler',
}
const listeners = new Set<() => void>()

function set(patch: Partial<AcademyStoreState>): void {
  state = { ...state, ...patch }
  listeners.forEach(listener => listener())
}

export function getAcademyState(): AcademyStoreState {
  return state
}

export function subscribeAcademy(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Config → Agents → Academy (on unless switched off). Off hides the tree and the stone look. */
export function useAcademyEnabled(): boolean {
  const { settings } = useContext(SettingsContext)
  const devOff = useSyncExternalStore(subscribeAcademy, () => state.devOff, () => false)
  return settings.villageAcademy !== false && !devOff
}

/** What the whole Oasis can do, with the picked agent's name on it (the Academy check reads one agent's conversation). */
export function selectedTrainee(current: AcademyStoreState = state): AcademyTraineeView | null {
  return oasisSkills(current.content, current.trainees, current.selected)
}

function pickTrainee(trainees: AcademyTraineeView[], selected: string | null): AcademyTraineeView | null {
  const agents = trainees.filter(trainee => trainee.key !== OASIS_TRAINEE.key)
  return agents.find(trainee => trainee.key === selected) || agents.find(trainee => trainee.training) || null
}

// One view per answer and pick: useSyncExternalStore wants the same object until something changed.
const views = new WeakMap<AcademyTraineeView[], { content: AcademyContent; selected: string | null; view: AcademyTraineeView }>()
function oasisSkills(content: AcademyContent | null, trainees: AcademyTraineeView[], selected: string | null): AcademyTraineeView | null {
  if (!content) return null
  const have = views.get(trainees)
  if (have && have.content === content && have.selected === selected) return have.view
  const view = oasisView(content, trainees, pickTrainee(trainees, selected))
  views.set(trainees, { content, selected, view })
  return view
}

/** The biggest set: every skill there is. The map opens on it; a smaller one is a lens you switch to. */
export function fullSetId(sets: readonly AcademySetInfo[]): string | null {
  return sets.reduce<AcademySetInfo | null>((best, item) => (best && best.count >= item.count ? best : item), null)?.id ?? null
}

/** Is the map on a set of its own (not the main one the world shows)? */
function mapHasOwnSet(current: AcademyStoreState = state): boolean {
  return mapSetId(current) !== (current.sets[0]?.id ?? null)
}

/** What the skill map shows: its set's skills and that set's view of every trainee. */
export function mapContent(current: AcademyStoreState = state): AcademyContent | null {
  return mapHasOwnSet(current) ? current.mapContent : current.content
}

export function mapTrainee(current: AcademyStoreState = state): AcademyTraineeView | null {
  return oasisSkills(mapContent(current), mapHasOwnSet(current) ? current.mapTrainees : current.trainees, current.selected)
}

/** The id of the set the map is on. */
export function mapSetId(current: AcademyStoreState = state): string | null {
  return current.sets.some(item => item.id === current.mapSet) ? current.mapSet : fullSetId(current.sets)
}

/** What the open sheet reads: the map's set when it was opened there, else the world's. */
export function readerContent(current: AcademyStoreState = state): AcademyContent | null {
  return current.readerMap ? mapContent(current) : current.content
}

export function readerTrainee(current: AcademyStoreState = state): AcademyTraineeView | null {
  return current.readerMap ? mapTrainee(current) : selectedTrainee(current)
}

export function traineeByKey(key: string | null | undefined, current: AcademyStoreState = state): AcademyTraineeView | null {
  return key ? current.trainees.find(trainee => trainee.key === key) || null : null
}

/** "What agent do you want to build?": its lane lights up on the map; remembered in this browser. */
export function setAcademyAgent(lane: string): void {
  if (lane === state.agent) return
  try { window.localStorage.setItem(AGENT_KEY, lane) } catch { /* storage off */ }
  set({ agent: lane })
}

/**
 * A skills board in a world (the Studio's, Wizard 1 Dec): an agent's skills as Have (verified), Wanted (it can
 * learn it now) or To get (it needs another skill first). Skills are the whole Oasis's. Main set.
 */
export interface AgentBoardRow { id: string; name: string; state: 'have' | 'wanted' | 'to-get'; xp: number }
export function agentBoardRows(lane = 'tyler'): AgentBoardRow[] {
  const content = state.content
  if (!content) return []
  const trainee = selectedTrainee()
  return content.skills.filter(skill => skill.lane === lane).map(skill => {
    const look = nodeLook(trainee, skill)
    return { id: skill.id, name: skill.name, xp: skill.xp, state: look === 'verified' ? 'have' as const : look === 'locked' ? 'to-get' as const : 'wanted' as const }
  })
}

/**
 * Has this machine got a skill? Yes when any of its agents has it verified (by Prof, a checker, or you). The Studio's
 * stations read this for solid or see-through (Anorak, 1 Dec). Main set. Subscribe with subscribeAcademy.
 */
export function hasAcademySkill(id: string): boolean {
  return state.trainees.some(trainee => trainee.skills[id]?.state === 'verified')
}

/**
 * Does this machine have what a skill needs (a key held, ffmpeg, a transcriber)? The Studio's stations read this for
 * solid and working, or see-through with 'learn' (Anorak, 1 Dec): never a Prof pass. Read once, refreshed every
 * minute while asked for; null until the first answer (stations stay as they are meanwhile).
 */
const NEEDS_URL = '/api/academy/needs'
export function skillNeeds(id: string): AcademyNeeds | null {
  // Refused (403: the hosted page, a guest's browser; the check is for this machine's own page) or not here (404): not
  // asked again from here; the 20 s re-read below still looks (Debugger, 3 Dec: every answer woke the stations' feed,
  // which asked again: about 370 requests a second on the demo).
  const status = getCachedStatus(NEEDS_URL)
  if (status !== 403 && status !== 404) void refreshCachedJson(NEEDS_URL, 60_000)
  return getCachedJson<{ skills?: Record<string, AcademyNeeds> }>(NEEDS_URL)?.skills?.[id] || null
}

// Character keeps visited tabs mounted. A hidden map should neither start
// a machine check on render nor keep the shared needs poll alive.
const noSubscription = () => () => {}
const deviceSets = new Map<string, ReadonlySet<string>>()
/** The skills this computer has by itself (village-academy DEVICE_SKILLS): the same set object until the answer changes. */
function deviceSkills(): ReadonlySet<string> {
  const ids = [skillNeeds('spirit')?.mind && 'spirit', skillNeeds('body')?.harnesses?.length && 'body', skillNeeds('voicein')?.localVoice && 'voicein'].filter((id): id is string => Boolean(id))
  const key = ids.join()
  let found = deviceSets.get(key)
  if (!found) deviceSets.set(key, found = new Set(ids))
  return found
}
const NO_SKILLS: ReadonlySet<string> = new Set()
export function useDeviceSkills(active: boolean): ReadonlySet<string> {
  return useSyncExternalStore(active ? subscribeSkillNeeds : noSubscription, () => (active ? deviceSkills() : NO_SKILLS), () => NO_SKILLS)
}

/** What this computer lacks for one skill, kept up to date while `id` is set. */
export function useSkillNeeds(id: string | null): AcademyNeeds | null {
  return useSyncExternalStore(id ? subscribeSkillNeeds : noSubscription, () => (id ? skillNeeds(id) : null), () => null)
}

/** The needs answer of these skills as one string, so a page draws again only when the tools found here change. */
export function useToolsFirst(active: boolean, skills: ReadonlyArray<{ id: string }>): string {
  return useSyncExternalStore(active ? subscribeSkillNeeds : noSubscription, () => (active ? skills.map(skill => skillNeeds(skill.id)?.first || '').join() : ''), () => '')
}

export function skillNeedsMet(id: string): boolean | null {
  const needs = skillNeeds(id)
  return needs ? needs.met : null
}
/**
 * Called when the answer changes. While anything listens, the answer is read again every 20 s and when the page is
 * looked at again, and at once on oasis:skill-needs-refresh (a setup or a Make Video job that ended): a plate never
 * stays on "needs setup" after the setup ran (Anorak, 2 Dec: the 0.7.4 gate's Thumbnail plate).
 */
let needsListeners = 0
let needsTimer: number | null = null
const lookAgain = () => { if (document.visibilityState === 'visible') void loadCachedJson(NEEDS_URL) }
export function subscribeSkillNeeds(listener: () => void): () => void {
  const off = subscribeCachedJson(NEEDS_URL, listener)
  needsListeners += 1
  if (needsListeners === 1 && typeof window !== 'undefined') {
    needsTimer = window.setInterval(lookAgain, 20_000)
    window.addEventListener('focus', lookAgain)
    document.addEventListener('visibilitychange', lookAgain)
  }
  return () => {
    off()
    needsListeners -= 1
    if (needsListeners === 0 && typeof window !== 'undefined') {
      if (needsTimer !== null) window.clearInterval(needsTimer)
      needsTimer = null
      window.removeEventListener('focus', lookAgain)
      document.removeEventListener('visibilitychange', lookAgain)
    }
  }
}
if (typeof window !== 'undefined') window.addEventListener('oasis:skill-needs-refresh', () => { void refreshSkillNeeds() })
/** Look again now, past the server's probe cache (after a key is added in Keys, a setup or a job ran). */
export async function refreshSkillNeeds(): Promise<void> {
  await fetch(`${NEEDS_URL}?fresh=1`, { cache: 'no-store' }).catch(() => null)
  return loadCachedJson(NEEDS_URL)
}

/** One skill's sheet as a pop-up over the world, with "I'm ready" (F at a Studio station): oasis:open-skill-sheet { skillId }. */
export function openSkillSheet(skillId: string): boolean {
  if (!state.content?.skills.some(skill => skill.id === skillId)) return false
  if (getCharacterState().open) closeCharacter()
  openAcademyReader(skillId, false)
  return true
}
if (typeof window !== 'undefined') {
  window.addEventListener('oasis:open-skill-sheet', event => {
    const id = (event as CustomEvent<{ skillId?: unknown } | null>).detail?.skillId
    if (typeof id === 'string' && /^[a-z0-9-]{1,60}$/.test(id)) openSkillSheet(id)
  })
}

/** Open the Character menu's Skills tab on an agent's lane (E at a skills board): oasis:open-skills { agent }. */
export function openSkillsOn(lane: string | null): void {
  if (lane) setAcademyAgent(lane)
  openCharacter('skills')
}
if (typeof window !== 'undefined') {
  window.addEventListener('oasis:open-skills', event => {
    const lane = (event as CustomEvent<{ agent?: unknown } | null>).detail?.agent
    openSkillsOn(typeof lane === 'string' && lane ? lane : null)
  })
}

export function selectAcademyTrainee(key: string | null): void {
  if (key === state.selected) return
  try {
    if (key) window.localStorage.setItem(SELECTED_KEY, key)
    else window.localStorage.removeItem(SELECTED_KEY)
  } catch { /* storage off */ }
  set({ selected: key })
}

// ─── the data ───────────────────────────────────────────────────────────────

/** Per set ('' = the main one): the last answer's text, and the content held with its revision. */
const held = new Map<string, { fetchedAt: number; body: string; rev: string; content: AcademyContent | null }>()
let inFlight: Promise<void> | null = null
/** The route refused (hosted, shared on the network): no point asking again. */
let refused = false

function take(setKey: string, body: string): void {
  const slot = held.get(setKey) || { fetchedAt: 0, body: '', rev: '', content: null }
  if (body === slot.body) {
    slot.fetchedAt = Date.now()
    return
  }
  const data = JSON.parse(body) as AcademyResponse
  if (!Array.isArray(data.trainees)) return
  // The server answers with another set when the one asked for is gone: that is not this set's content.
  if (setKey ? data.set !== setKey : Boolean(data.sets?.length && data.sets[0].id !== data.set)) return
  // The content travels only when its revision changed (`have`): otherwise keep the object we hold.
  const content: AcademyContent | null = Array.isArray(data.skills)
    ? { skills: data.skills, keys: data.keys || [], levels: data.levels || [], source: data.source || 'folder', lanes: data.lanes || [], title: data.title || '' }
    : slot.content
  if (!content) return
  // Checks can finish outside the reader (another tab or an agent's own session).
  const previous = setKey ? state.mapTrainees : state.trainees
  if (slot.body && data.trainees.some(trainee => {
    const before = previous.find(item => item.key === trainee.key)
    return Object.entries(trainee.skills).some(([id, mark]) => mark.state === 'verified' && before?.skills[id]?.state !== 'verified')
  })) void refreshAcademyProfile()
  held.set(setKey, { fetchedAt: Date.now(), body, rev: data.rev || '', content })
  const sets = Array.isArray(data.sets) && JSON.stringify(data.sets) !== JSON.stringify(state.sets) ? data.sets : state.sets
  if (setKey === '') {
    const keep = (current: AcademyContent | null) => Boolean(state.reader && current?.skills.some(skill => skill.id === state.reader))
    set({ content, trainees: data.trainees, sets, reader: state.readerMap || keep(content) ? state.reader : null })
  } else if (setKey === mapSetId()) {
    // A sheet open on a skill this set no longer has closes.
    const gone = Boolean(state.readerMap && state.reader && !content.skills.some(skill => skill.id === state.reader))
    set({ mapContent: content, mapTrainees: data.trainees, sets, ...(gone ? { reader: null, readerMap: false } : {}) })
  }
}

async function fetchSet(setKey: string): Promise<void> {
  const have = held.get(setKey)?.rev
  const query = [setKey ? `set=${encodeURIComponent(setKey)}` : '', have ? `have=${encodeURIComponent(have)}` : ''].filter(Boolean).join('&')
  const response = await fetch(`/api/academy${query ? `?${query}` : ''}`, { cache: 'no-store' })
  if (response.status === 403 || response.status === 404) refused = true
  if (!response.ok) return
  take(setKey, await response.text())
}

export function refreshAcademy(): Promise<void> {
  if (inFlight) return inFlight
  if (refused) return Promise.resolve()
  inFlight = (async () => {
    try {
      await fetchSet('')
      // The map's own set: only while the map is open.
      const own = mapHasOwnSet() ? mapSetId() : null
      if (state.mapOpen && own) await fetchSet(own)
      rekeyTrainees()
    } catch {
      // Offline or mid-reload: keep what we have, the next tick tries again.
    } finally {
      inFlight = null
    }
  })()
  return inFlight
}

/** Poll while mounted: every few seconds, and right away when the window is looked at again. */
export function startAcademyRefresh(): () => void {
  void refreshAcademy()
  const timer = window.setInterval(() => {
    if (document.visibilityState === 'visible') void refreshAcademy()
  }, ACADEMY_REFRESH_MS)
  const onBack = () => {
    if (document.visibilityState === 'visible') void refreshAcademy()
  }
  window.addEventListener('focus', onBack)
  document.addEventListener('visibilitychange', onBack)
  return () => {
    window.clearInterval(timer)
    window.removeEventListener('focus', onBack)
    document.removeEventListener('visibilitychange', onBack)
  }
}

// readProfile(true) waits out stale requests and shares the cache refresh with the HUD.
export async function refreshAcademyProfile(): Promise<void> {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('oasis:profile-updated'))
  await readProfile(true)
}

export async function postAcademy(update: AcademyUpdate): Promise<{ ok: boolean; error?: string; warning?: string }> {
  try {
    const response = await fetch('/api/academy', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(update) })
    const data = await response.json().catch(() => ({})) as { error?: string; warning?: string }
    if (response.ok && update.state === 'verified') await refreshAcademyProfile()
    // A poll already on its way may have been answered before this write: wait for it, then read again.
    if (inFlight) await inFlight
    await refreshAcademy()
    return response.ok ? { ok: true, warning: data.warning } : { ok: false, error: data.error || `HTTP ${response.status}` }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

/** A trainee put in training before it had a session is kept under its agent id: move it once the session is known. */
const rekeyed = new Set<string>()
function rekeyTrainees(): void {
  const engine = useOasisStore.getState().agentEngine
  for (const id of engine.order) {
    const agent = engine.agents[id]
    if (!agent?.sessionId || agent.sessionId === agent.id || rekeyed.has(agent.id)) continue
    if (!state.trainees.some(trainee => trainee.key === agent.id)) continue
    rekeyed.add(agent.id)
    if (state.selected === agent.id) selectAcademyTrainee(agent.sessionId)
    const from = agent.id
    void postAcademy({ trainee: from, rekey: agent.sessionId }).then(result => { if (!result.ok) rekeyed.delete(from) })
  }
}

/** The trainee key of a village agent: its session, or its id until it has one. */
export function academyKeyOf(agent: { id: string; sessionId?: string | null }): string {
  return villageAgentKey(agent)
}

/** Put an agent in or out of training; in training, the tree turns to it. */
export async function setAgentTraining(agent: { id: string; name: string; sessionId?: string | null }, training: boolean): Promise<{ ok: boolean; error?: string }> {
  const key = academyKeyOf(agent)
  const result = await postAcademy({ trainee: key, name: agent.name, training })
  if (result.ok && training) selectAcademyTrainee(key)
  return result
}

// ─── nodes in the world (VillageAcademyTree writes, proximity reads) ────────

let nodes: Array<{ id: string; position: Vec3 }> = []
let treeFoot: { position: Vec3; rotationY: number } | null = null

export function setAcademyNodes(next: Array<{ id: string; position: Vec3 }>, foot: { position: Vec3; rotationY: number } | null): void {
  nodes = next
  treeFoot = foot
  if (state.nearby && !next.some(node => node.id === state.nearby)) set({ nearby: null })
}

/**
 * Called by the village's proximity tick with where the owner stands and how far the nearest agent
 * within reach is (null: none). True when a node is picked: the node gets the E key and the prompt.
 * A node under the crosshair wins over an agent standing by (Anorak walks beside the owner); a node
 * the owner merely stands at wins only when it is nearer than that agent.
 */
export function updateAcademyProximity(actor: Vec3 | null, agentDistance: number | null): boolean {
  let nearby: string | null = null
  if (actor && nodes.length) {
    const picked = pickAcademyNode({ actor, camera: getCameraSnapshot(), nodes })
    if (picked && (picked.looked || agentDistance === null || picked.distance < agentDistance)) nearby = picked.id
  }
  if (nearby !== state.nearby) set({ nearby })
  return nearby !== null
}

// ─── the reader ─────────────────────────────────────────────────────────────

export function openAcademyReader(skillId: string, fromMap = false): boolean {
  const content = fromMap ? mapContent() : state.content
  if (!content?.skills.some(skill => skill.id === skillId)) return false
  set({ reader: skillId, readerMap: fromMap })
  return true
}

export function closeAcademyReader(): void {
  if (state.reader) set({ reader: null, readerMap: false })
}

// ─── the skill map (the overlay) ────────────────────────────────────────────

/** The skill map lives on the Character menu's Skills tab: K, the menu, the HUD button all open it there. */
export function openAcademyMap(): void {
  // An open agent panel would lie over the menu and keep the sheet from showing: leave it first.
  if (useOasisStore.getState().agentEngine.focusedAgentId) leaveVillageFocus()
  openCharacter('skills')
}

/** Close the menu if it shows the skill map. */
export function closeAcademyMap(): void {
  const character = getCharacterState()
  if (character.open && character.tab === 'skills') closeCharacter()
}

/** The Character menu says whether the Skills tab is on screen: the map's set is polled only then. */
export function setAcademyMapShown(on: boolean): void {
  if (on === state.mapOpen) return
  set({ mapOpen: on, ...(!on && state.readerMap ? { reader: null, readerMap: false } : {}) })
  if (on) {
    const old = (id: string) => {
      const slot = held.get(id)
      return !slot?.content || Date.now() - slot.fetchedAt >= ACADEMY_REFRESH_MS
    }
    if (old('') || (mapHasOwnSet() && old(mapSetId() || ''))) void refreshAcademy()
  }
}

/** Switch the map to another set of skills, until the page is loaded again: it always opens on every skill. */
export function setAcademyMapSet(id: string): void {
  if (id === mapSetId()) return
  const own = held.get(id)
  // The trainees keep the progress they show until this set's own view of them arrives (same keys, same skills by id).
  const trainees = state.mapTrainees.length ? state.mapTrainees : state.trainees
  set({ mapSet: id, mapContent: own?.content || null, mapTrainees: trainees, ...(state.readerMap ? { reader: null, readerMap: false } : {}) })
  if (own) held.set(id, { ...own, body: '' }) // the trainees of that set are read again
  // A poll already under way may be past this set: read once more after it.
  const running = inFlight
  if (running) void running.then(() => refreshAcademy())
  else void refreshAcademy()
}

// Dev-only console helpers (playtests): window.__oasisAcademy.
if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') {
  ;(window as unknown as Record<string, unknown>).__oasisAcademy = {
    state: () => state,
    nodes: () => Object.fromEntries(nodes.map(node => [node.id, node.position.map(v => Number(v.toFixed(2)))])),
    foot: () => treeFoot,
    refresh: () => refreshAcademy(),
    /** Off and on again without touching the setting: `__oasisAcademy.setEnabled(false)`. */
    setEnabled: (on: boolean) => set({ devOff: !on }),
    select: (key: string | null) => selectAcademyTrainee(key),
    open: (skillId: string, fromMap = false) => openAcademyReader(skillId, fromMap),
    openMap: () => openAcademyMap(),
    closeMap: () => closeAcademyMap(),
    setMapSet: (id: string) => setAcademyMapSet(id),
    close: () => closeAcademyReader(),
    /** Stand `meters` in front of the tree, facing it. */
    teleportToTree: (meters = 6, side = 0) => {
      if (!treeFoot) return false
      const { position, rotationY } = treeFoot
      const forward: Vec3 = [Math.sin(rotationY), 0, Math.cos(rotationY)]
      const right: Vec3 = [Math.cos(rotationY), 0, -Math.sin(rotationY)]
      const at: Vec3 = [position[0] + forward[0] * meters + right[0] * side, position[1], position[2] + forward[2] * meters + right[2] * side]
      const yaw = rotationY + Math.PI
      requestPlayerAvatarTeleport({ position: at, yaw, forward: [Math.sin(yaw), 0, Math.cos(yaw)] })
      return true
    },
  }
}
