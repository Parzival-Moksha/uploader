// ░▒▓ VILLAGE ACTIONS — focus, camera hand-off and keys for engine agents ▓▒░
//
// Focusing an agent = slice focus + InputManager `agent-focus` + the village camera rig framing
// that agent next to the 2D session panel. Leaving focus (Esc, a canvas click, the close button)
// restores the exact camera pose from before, so third-person / orbit / noclip resume seamlessly.

import { controlCode, keyLabel, keyShort, matchesControl, NEARBY_AGENT_CONTROLS } from '@/lib/controls/keybindings'
import * as THREE from 'three'
import { useOasisStore } from '../../store/oasisStore'
import { collabRoomInView } from '../../lib/collab/collab-session'
import { noTargetUseHint, readCarried } from '../../lib/forge/carried-object'
import { stationAimed } from '../../lib/studio/station-focus'
import { useInputManager, type InputState } from '../../lib/input-manager'
import { isDecisionInFlight, selectNextAgentForN, type EngineDecisionState } from '../../store/slices/agentEngineSlice'
import { getAgentEngineClient } from '../../lib/agent-engine-client'
import { isStageWorldName } from '../../lib/village/village-stage'
import { getViewerUserIdClient } from '../../lib/viewer-identity-client'
import { canListVoiceWindow } from '../../lib/village/voice-window-menu'
import { getSelectedVillageAgent } from '../../lib/village/agent-selection'
import { dismissVillageAgent } from './village-leave'
import { isVillageConfirmOpen } from './VillageConfirm'
import { getCameraSnapshot } from '../../lib/camera-bridge'
import { getPlayerAvatarPose, markThirdPersonCameraRestored, requestPlayerAvatarTeleport } from '../../lib/player-avatar-runtime'
import { facesSpot, isWatchFollowing } from '../../lib/village/watch-video'
import { buildIdOfFigure } from '../../lib/village/village-build-figures'
import { setAgentBuildPick, setAgentPanelTab } from './AgentPanelTabs'
import { showNotice } from '../forge/GlobalNotice'
import { findNearbyStationAtIndex, findNearestStation, stationAimDepth, stationLocalToWorld, type StationAim, type Vec3 } from '../../lib/village/village-layout'
import { villageBodyHeights } from './village-body-heights'
import { villageKeyAction, VILLAGE_VIEW_NONE, nextVillageView, villageViewKey, type VillageView, type VillageViewKey, villageViewTargetOf } from '../../lib/village/village-keys'
import { awayAgentWinsPrompt } from '../../lib/village/village-follow'
import { getTrackedOwnerStand, ownerWalks } from '../../lib/village/owner-stand'
import { runningDictations, stopAllDictations } from '../../lib/voice/village-dictation'
import { getVillageSoundDebug } from './village-sound'
import { isFilmMode } from '../../lib/film-mode'
import { inSummonCircle } from '@/lib/village/summon-reach'

export const VILLAGE_SESSION_LAYER = 'village-session'
export const VILLAGE_PICKER_LAYER = 'village-picker'
/** Walk this close (meters, ground plane) to an agent to get the "T talk" hint. */
export const VILLAGE_TALK_RADIUS = 3.4
/** ...and within this height (the avatar stands on the ground; a noclip camera may fly above). */
export const VILLAGE_TALK_HEIGHT = 2.5

// ─── station registry (VillageWorld writes, proximity + camera rig read) ─────

export interface VillageStationPlacement {
  position: Vec3
  rotationY: number
  /** Where the avatar stands, terrain height included. */
  anchor: Vec3
}

/**
 * Where everything stands (desks, agents away from them, helpers, the plaza, what else claims the keys), kept in
 * one record that outlives a hot reload. In development a reload of this file makes a new copy of the module
 * while timers and effects of the old copy can go on running (the proximity tick, a registration): with one
 * shared record both copies see the same places, so walking up to an agent still gives the T/E/F prompt after
 * a reload (the owner, 2026-11-17: "I go close to you and I don't have this little thing popping up").
 */
interface VillagePlaces {
  stations: Map<string, VillageStationPlacement>
  stationsVisitKey: string | null | undefined
  live: Map<string, VillageStationPlacement>
  avatars: Record<string, string>
  avatarListeners: Set<() => void>
  minis: Map<string, Array<VillageSubagentRef & { position: Vec3; local?: Vec3 }>>
  nearbyMini: VillageSubagentRef | null
  nearbyMiniListeners: Set<() => void>
  plaza: Vec3 | null
  inPlaza: boolean
  plazaListeners: Set<() => void>
  rival: ((actor: Vec3 | null, agentDistance: number | null) => boolean) | null
  rivals: Set<(actor: Vec3 | null, agentDistance: number | null) => boolean>
}

const places: VillagePlaces = (() => {
  const holder = globalThis as unknown as { __oasisVillagePlaces?: Partial<VillagePlaces> }
  const record = (holder.__oasisVillagePlaces ??= {})
  // Field by field: a record made by an older copy of this file may lack what a newer one added.
  record.stations ??= new Map()
  record.live ??= new Map()
  record.avatars ??= {}
  record.avatarListeners ??= new Set()
  record.minis ??= new Map()
  record.nearbyMini ??= null
  record.nearbyMiniListeners ??= new Set()
  record.plaza ??= null
  record.inPlaza ??= false
  record.plazaListeners ??= new Set()
  record.rival ??= null
  record.rivals ??= new Set()
  return record as VillagePlaces
})()

export function setVillageStations(next: Map<string, VillageStationPlacement>, visitKey?: string | null): void {
  places.stations = next
  places.stationsVisitKey = visitKey
}

/** Empties the desks, unless someone else registered theirs since `owner` (a remount registers before the old copy unmounts). */
export function clearVillageStations(owner: Map<string, VillageStationPlacement>): void {
  if (places.stations === owner) {
    places.stations = new Map()
    places.stationsVisitKey = undefined
  }
}

/** Which visit (`local`, `online:<worldId>:<epoch>`, `null`, or `undefined` in direct tests) owns the current station map. */
export function getVillageStationsVisitKey(): string | null | undefined {
  return places.stationsVisitKey
}

/**
 * Agents away from their desk (following the owner, village-follow.ts): where the avatar is right now,
 * as a station of its own (position and rotationY such that the station's avatar spot is the avatar).
 * VillageStation writes it every frame it moves, changing the same object in place.
 */
const liveStations = places.live

export function setVillageLiveStation(agentId: string, live: VillageStationPlacement | null): void {
  if (live) liveStations.set(agentId, live)
  else liveStations.delete(agentId)
}

/** Where the agent is: beside the owner when it follows, else its desk. Proximity, the camera and the eyes read this. */
export function getVillageStation(agentId: string): VillageStationPlacement | null {
  return liveStations.get(agentId) || places.stations.get(agentId) || null
}

/** Its desk, also while it walks with the owner: what stands beside a desk does not walk along. */
export function getVillageHome(agentId: string): VillageStationPlacement | null {
  return places.stations.get(agentId) ?? null
}

/** The body each agent wears (VillageWorld writes it; the presence report to the engine reads it). */

export function setVillageAvatars(next: Record<string, string>): void {
  places.avatars = next
  places.avatarListeners.forEach(listener => listener())
}

export function subscribeVillageAvatars(listener: () => void): () => void {
  places.avatarListeners.add(listener)
  return () => { places.avatarListeners.delete(listener) }
}

export function getVillageAvatar(agentId: string): string | null {
  return places.avatars[agentId] || null
}

/** The agent's desk, wherever the agent itself is. */
export function getVillageDesk(agentId: string): VillageStationPlacement | null {
  return places.stations.get(agentId) || null
}

/**
 * A called or following agent standing within AWAY_PROMPT_RADIUS keeps T / E / F whatever else is around (the rule
 * updateVillageProximity applies to the wall and the tree). A loudspeaker takes the media keys through the same rule.
 */
export function awayAgentHoldsKeys(agentId: string, actor: Vec3 | null): boolean {
  const at = getVillageAnchors()[agentId]
  const distance = actor && at ? Math.hypot(actor[0] - at[0], actor[2] - at[2]) : null
  return awayAgentWinsPrompt(liveStations.has(agentId), distance)
}

export function getVillageAnchors(): Record<string, Vec3> {
  const out: Record<string, Vec3> = {}
  for (const [id, station] of places.stations) out[id] = (liveStations.get(id) || station).anchor
  return out
}

// ─── helpers (subagent minis; VillageSubagentMinis writes, proximity + E + HUD read) ──

/** Stand this close to a helper (a parent's subagent mini) for E to open its work. */
export const VILLAGE_MINI_RADIUS = 1.3

export interface VillageSubagentRef {
  agentId: string
  key: string
  description: string
}

/** World positions of every mini on screen, per parent agent (`local`: its place in the parent's station). */
const minis = places.minis
const nearbyMiniListeners = places.nearbyMiniListeners

export function setVillageMinis(agentId: string, next: Array<VillageSubagentRef & { position: Vec3; local?: Vec3 }> | null): void {
  if (next && next.length) minis.set(agentId, next)
  else minis.delete(agentId)
}

/** Every mini on screen, with its world position (dev helpers, tests). */
export function getVillageMiniList(): Array<VillageSubagentRef & { position: Vec3 }> {
  return [...minis.values()].flat().map(mini => ({ ...mini, position: miniPosition(mini) }))
}

/** A helper stands behind its parent: next to the owner too, when the parent follows them. */
function miniPosition(mini: VillageSubagentRef & { position: Vec3; local?: Vec3 }): Vec3 {
  const live = mini.local ? liveStations.get(mini.agentId) : null
  return live && mini.local ? stationLocalToWorld(live, mini.local) : mini.position
}

/** The helper within E's reach, if any (it wins E over its parent). */
export function getNearbyVillageMini(): VillageSubagentRef | null {
  return places.nearbyMini
}

export function subscribeNearbyVillageMini(listener: () => void): () => void {
  nearbyMiniListeners.add(listener)
  return () => { nearbyMiniListeners.delete(listener) }
}

function updateNearbyMini(actor: Vec3 | null): void {
  let best: VillageSubagentRef | null = null
  if (actor) {
    const anchors: Record<string, Vec3> = {}
    const refs = new Map<string, VillageSubagentRef>()
    for (const list of minis.values()) {
      for (const mini of list) {
        const id = `${mini.agentId}\u0001${mini.key}`
        anchors[id] = miniPosition(mini)
        refs.set(id, mini)
      }
    }
    const id = findNearestStation(actor, anchors, VILLAGE_MINI_RADIUS, VILLAGE_TALK_HEIGHT)
    best = id ? refs.get(id) || null : null
  }
  const nearbyMini = places.nearbyMini
  if (best?.agentId === nearbyMini?.agentId && best?.key === nearbyMini?.key && best?.description === nearbyMini?.description) return
  places.nearbyMini = best
  nearbyMiniListeners.forEach(listener => listener())
}

/** Open the parent's panel on one helper's work (the panel offers "back" to the whole thread). */
export function focusVillageSubagent(agentId: string, key: string): boolean {
  // A build's small figure: no thread of its own; its owner's Build tab, on that build (village-build-figures.ts).
  const buildId = buildIdOfFigure(key)
  if (buildId !== null) {
    setAgentBuildPick(agentId, buildId)
    setAgentPanelTab('build')
    return focusVillageAgent(agentId)
  }
  if (!focusVillageAgent(agentId)) return false
  useOasisStore.getState().agentEngineDispatch({ type: 'subagent/focus', agentId, key })
  return true
}

// The plaza remains the map and home anchor. The HUD's legacy inPlaza flag tracks usable circles only.

const plazaListeners = places.plazaListeners

export function setVillagePlaza(center: Vec3 | null): void {
  places.plaza = center
}

/** The plaza's centre in this world, when the village is mounted. */
export function getVillagePlaza(): Vec3 | null {
  return places.plaza
}

export function isInVillagePlaza(): boolean {
  return places.inPlaza
}

export function subscribeVillagePlaza(listener: () => void): () => void {
  plazaListeners.add(listener)
  return () => { plazaListeners.delete(listener) }
}

// ─── session panel geometry (shared by the panel CSS and the camera framing) ──

export interface SessionPanelGeometry {
  side: 'right' | 'bottom'
  /** Fraction of the viewport the panel covers (width for right, height for bottom). */
  fraction: number
  width: number
  height: number
  margin: number
}

// The owner drags the panel's left edge to make it wider; the width is remembered (this browser).
export const SESSION_PANEL_MIN_WIDTH = 360
const PANEL_WIDTH_KEY = 'oasis-village-panel-width'
let panelWidth: number | null | undefined
const panelWidthListeners = new Set<() => void>()

/** The widest the panel may get: the world keeps at least 300 px (and the left menus) beside it. */
export function sessionPanelMaxWidth(viewportWidth: number): number {
  return Math.max(SESSION_PANEL_MIN_WIDTH, Math.min(1400, viewportWidth - 300))
}

export function getSessionPanelWidth(): number | null {
  if (panelWidth === undefined) {
    let stored: number | null = null
    try {
      const raw = typeof window === 'undefined' ? null : window.localStorage.getItem(PANEL_WIDTH_KEY)
      stored = raw && Number.isFinite(Number(raw)) ? Number(raw) : null
    } catch { /* storage off */ }
    panelWidth = stored
  }
  return panelWidth
}

/** null: back to the automatic width. */
export function setSessionPanelWidth(width: number | null): void {
  const next = width === null ? null : Math.round(Math.max(SESSION_PANEL_MIN_WIDTH, width))
  if (next === getSessionPanelWidth()) return
  panelWidth = next
  try {
    if (next === null) window.localStorage.removeItem(PANEL_WIDTH_KEY)
    else window.localStorage.setItem(PANEL_WIDTH_KEY, String(next))
  } catch { /* storage off */ }
  panelWidthListeners.forEach(listener => listener())
}

export function subscribeSessionPanelWidth(listener: () => void): () => void {
  panelWidthListeners.add(listener)
  return () => { panelWidthListeners.delete(listener) }
}

export function getSessionPanelGeometry(
  viewportWidth: number,
  viewportHeight: number,
  /** The width the owner dragged it to (default: the remembered one); ignored on phones. */
  preferredWidth: number | null = getSessionPanelWidth(),
): SessionPanelGeometry {
  const margin = 12
  if (viewportWidth < 700) {
    const height = Math.round(Math.min(viewportHeight * 0.58, viewportHeight - 120))
    return { side: 'bottom', fraction: (height + margin) / Math.max(1, viewportHeight), width: viewportWidth - margin * 2, height, margin }
  }
  const auto = Math.min(520, Math.max(SESSION_PANEL_MIN_WIDTH, viewportWidth * 0.36))
  const width = Math.round(preferredWidth === null
    ? auto
    : Math.min(sessionPanelMaxWidth(viewportWidth), Math.max(SESSION_PANEL_MIN_WIDTH, preferredWidth)))
  return { side: 'right', fraction: (width + margin * 2) / Math.max(1, viewportWidth), width, height: viewportHeight - margin * 2, margin }
}

// ─── camera save / restore ──────────────────────────────────────────────────

// ─── what the keys and the panels share ─────────────────────────────────────
// On globalThis, like `places`: after a hot reload of this file the old copy (still held by a listener or a panel)
// and the new one would each keep their own, and the keys and the panels would disagree about which view is open
// (2026-11-20: F "did nothing", then closed everything; E and F looked swapped).
interface VillageShared {
  screen: string | null
  screenListeners: Set<() => void>
  voice: Set<() => void>
  send: Set<() => void>
  voiceStop: Set<() => boolean>
  voiceRequest: { agentId: string; at: number } | null
  viewer: { images: VillageViewerImage[]; index: number } | null
  viewerListeners: Set<() => void>
}
const shared: VillageShared = (() => {
  const holder = globalThis as unknown as { __oasisVillageShared?: Partial<VillageShared> }
  const record = (holder.__oasisVillageShared ??= {})
  record.screen ??= null
  record.screenListeners ??= new Set()
  record.voice ??= new Set()
  record.send ??= new Set()
  record.voiceStop ??= new Set()
  record.voiceRequest ??= null
  record.viewer ??= null
  record.viewerListeners ??= new Set()
  return record as VillageShared
})()

// ─── screen mode (F): the camera fills the view with the focused agent's desk window ─────

const screenListeners = shared.screenListeners

export function getVillageScreen(): string | null {
  return shared.screen
}

export function setVillageScreen(agentId: string | null): void {
  if (agentId === shared.screen) return
  shared.screen = agentId
  screenListeners.forEach(listener => listener())
}

export function subscribeVillageScreen(listener: () => void): () => void {
  screenListeners.add(listener)
  return () => { screenListeners.delete(listener) }
}

/** Which view is open: nothing, an agent's side panel (E), or its full screen (F). */
export function currentVillageView(): VillageView {
  const focused = useOasisStore.getState().agentEngine.focusedAgentId
  if (!focused) return VILLAGE_VIEW_NONE
  return { kind: shared.screen === focused ? 'screen' : 'panel', agentId: focused }
}

/** The agent E and F open from nothing open: the nearest (within talking range), else the selected one. */
export function villageViewTarget(): string | null {
  const engine = useOasisStore.getState().agentEngine
  const selected = getSelectedVillageAgent()
  return villageViewTargetOf(engine.nearbyAgentId, selected && engine.agents[selected] ? selected : null)
}

let lastNoTargetHint = 0

/** Go to `next` (nextVillageView decided it). False when nothing changed. */
export function applyVillageView(next: VillageView): boolean {
  const focused = useOasisStore.getState().agentEngine.focusedAgentId
  if (next.kind === 'none') {
    if (!focused && !shared.screen) return false
    leaveVillageFocus()
    return true
  }
  if (focused !== next.agentId) {
    requestVillageVoiceOnOpen(null) // E and F are the quiet ways in (T opens with the mic)
    if (!focusVillageAgent(next.agentId)) return true // placing or painting: it said why
  }
  setVillageScreen(next.kind === 'screen' ? next.agentId : null)
  return true
}

let restoringUntil = 0

/**
 * Open a view again after a reload (Debugger's reload-resume.ts): the same as E or F would (applyVillageView), and
 * quietly: an unheard spoken line is not said because of it (it waits for the next time he opens that agent).
 */
export function restoreVillageView(view: VillageView): boolean {
  restoringUntil = Date.now() + 5000
  return applyVillageView(view)
}

/** True for a few seconds after restoreVillageView (VillageVoice says nothing for that opening). */
export function isVillageViewRestoring(): boolean {
  return Date.now() < restoringUntil
}

/**
 * The permission card the open agent waits on (its first; not one seen through a hook, which is answered where the
 * session runs), or null. While it is there the keyboard is on it: Enter allows, Esc denies (the owner, 2026-11-24:
 * "three waiting agents are three key presses, not three walks", with N between them).
 */
export function pendingPermissionCard(agentId: string | null): EngineDecisionState | null {
  if (!agentId) return null
  const engine = useOasisStore.getState().agentEngine
  const agent = engine.agents[agentId]
  if (!agent?.owned) return null
  return agent.decisions.find(d => d.requestKind === 'permission' && !d.readOnly && !isDecisionInFlight(engine, d.requestId)) ?? null
}

function answerCard(agentId: string, card: EngineDecisionState, allow: boolean): void {
  getAgentEngineClient()
    .respondPermission(agentId, card.requestId, { allow })
    .catch(error => showNotice(`${allow ? 'Allow' : 'Deny'} failed: ${error instanceof Error ? error.message : String(error)}`, 'error'))
}

/** Esc in an open agent (its panel or its full screen): a waiting permission card is denied; else the view closes. */
export function villageEscape(): boolean {
  const focused = useOasisStore.getState().agentEngine.focusedAgentId
  const card = pendingPermissionCard(focused)
  if (focused && card) {
    answerCard(focused, card, false)
    return true
  }
  return pressVillageView('Esc')
}

/** E, F or Esc, from a key or a button (the panel's "F screen", the full screen's "E panel" and close). */
export function pressVillageView(key: VillageViewKey): boolean {
  return applyVillageView(nextVillageView(currentVillageView(), key, villageViewTarget()))
}

/** F in the side panel, E on the full screen: the other view of the same agent. */
export function toggleVillageScreen(): boolean {
  const view = currentVillageView()
  if (view.kind === 'none') return false
  return pressVillageView(view.kind === 'panel' ? 'F' : 'E')
}

// ─── voice (T / Ctrl+Space) and send (Enter on the screen): the mounted composer listens ─

const voiceListeners = shared.voice

export function subscribeVillageVoiceToggle(listener: () => void): () => void {
  voiceListeners.add(listener)
  return () => { voiceListeners.delete(listener) }
}

const sendListeners = shared.send

export function subscribeVillageSend(listener: () => void): () => void {
  sendListeners.add(listener)
  return () => { sendListeners.delete(listener) }
}

/** Send what is in the focused agent's text box. False when no box is mounted. */
export function triggerVillageSend(): boolean {
  if (!sendListeners.size) return false
  sendListeners.forEach(listener => listener())
  return true
}

/** Start or stop live dictation into the focused agent's text box. False when no box is mounted. */
export function toggleVillageVoice(): boolean {
  if (!voiceListeners.size) return false
  voiceListeners.forEach(listener => listener())
  return true
}

/** The mounted box answers true when it stopped a running dictation. */
const voiceStopListeners = shared.voiceStop

export function subscribeVillageVoiceStop(listener: () => boolean): () => void {
  voiceStopListeners.add(listener)
  return () => { voiceStopListeners.delete(listener) }
}

/** Stop the mic if it is on. True when it was. */
export function stopVillageVoice(): boolean {
  let stopped = false
  voiceStopListeners.forEach(listener => { if (listener()) stopped = true })
  return stopped
}

// T next to an agent: the talk window opens, and its box starts the mic as soon as it is mounted.
const VOICE_REQUEST_TTL_MS = 4000

export function requestVillageVoiceOnOpen(agentId: string | null): void {
  shared.voiceRequest = agentId ? { agentId, at: Date.now() } : null
}

/** T opened this agent with the microphone on (asked a moment ago, not yet taken by its box). */
export function isVillageVoiceRequested(agentId: string): boolean {
  const request = shared.voiceRequest
  return Boolean(request && request.agentId === agentId && Date.now() - request.at < VOICE_REQUEST_TTL_MS)
}

/** For the box that just mounted: should it start the mic? Answers true once. */
export function takeVillageVoiceRequest(agentId: string): boolean {
  const request = shared.voiceRequest
  if (!request || request.agentId !== agentId) return false
  shared.voiceRequest = null
  return Date.now() - request.at < VOICE_REQUEST_TTL_MS
}

/** T next to an agent: open its talk window with the mic on (E opens it without). */
export function talkToVillageAgent(agentId: string): boolean {
  requestVillageVoiceOnOpen(agentId)
  const focused = focusVillageAgent(agentId)
  if (!focused) requestVillageVoiceOnOpen(null)
  return focused
}

// ─── image viewer: pictures open full-screen in the Oasis (VillageImageViewer), not in a new tab ─────

export interface VillageViewerImage {
  url: string
  name: string
  /** A video plays in the same viewer (an agent sent it). */
  kind?: 'image' | 'video'
}

const viewerListeners = shared.viewerListeners

export function getVillageImageViewer(): { images: VillageViewerImage[]; index: number } | null {
  return shared.viewer
}

export function subscribeVillageImageViewer(listener: () => void): () => void {
  viewerListeners.add(listener)
  return () => { viewerListeners.delete(listener) }
}

export function openVillageImages(images: VillageViewerImage[], index = 0): void {
  if (!images.length) return
  shared.viewer = { images, index: Math.max(0, Math.min(images.length - 1, index)) }
  viewerListeners.forEach(listener => listener())
}

export function closeVillageImages(): void {
  if (!shared.viewer) return
  shared.viewer = null
  viewerListeners.forEach(listener => listener())
}

/** ← / → : the previous or next picture, wrapping around. */
export function stepVillageImages(delta: number): void {
  const viewer = shared.viewer
  if (!viewer || viewer.images.length < 2) return
  const n = viewer.images.length
  shared.viewer = { ...viewer, index: (viewer.index + delta + n) % n }
  viewerListeners.forEach(listener => listener())
}

let rigCamera: THREE.Camera | null = null
let savedPose: { position: THREE.Vector3; quaternion: THREE.Quaternion } | null = null

export function registerVillageCamera(camera: THREE.Camera | null): void {
  rigCamera = camera
  if (!camera) savedPose = null
}

// Dev-only console helpers for debugging focus / camera hand-off: window.__oasisVillage.
if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') {
  ;(window as unknown as Record<string, unknown>).__oasisVillage = {
    camera: () => (rigCamera ? rigCamera.position.toArray().map(v => Number(v.toFixed(2))) : null),
    savedPose: () => (savedPose ? savedPose.position.toArray().map(v => Number(v.toFixed(2))) : null),
    stations: () => Object.fromEntries([...places.stations].map(([id, s]) => [id, s.anchor.map(v => Number(v.toFixed(2)))])),
    /** Put the player avatar `meters` (default 2.4) in front of an agent's desk, facing it (the "walk up" shortcut). */
    teleportNear: (agentId: string, meters = 2.4) => {
      const station = places.stations.get(agentId)
      if (!station) return false
      const forward: Vec3 = [Math.sin(station.rotationY), 0, Math.cos(station.rotationY)]
      const position: Vec3 = [station.anchor[0] + forward[0] * meters, station.anchor[1], station.anchor[2] + forward[2] * meters]
      const yaw = station.rotationY + Math.PI
      requestPlayerAvatarTeleport({ position, yaw, forward: [Math.sin(yaw), 0, Math.cos(yaw)] })
      return true
    },
    /** Put the player avatar in the middle of the plaza. */
    teleportToPlaza: () => {
      const plaza = places.plaza
      if (!plaza) return false
      requestPlayerAvatarTeleport({ position: plaza, yaw: 0, forward: [0, 0, 1] })
      return true
    },
    inPlaza: () => places.inPlaza,
    sound: () => getVillageSoundDebug(),
    /** The agent whose screen fills the view (F), or null. */
    screen: () => shared.screen,
    toggleScreen: () => toggleVillageScreen(),
    /** E, F or Esc as the keys do it (the view table). */
    view: (key?: VillageViewKey) => (key ? pressVillageView(key) : currentVillageView()),
    /** Show one subagent's work alone in its parent's panel (key: its key in `subagents`); null agentId: the whole thread. */
    focusSubagent: (agentId: string | null, key?: string) => {
      useOasisStore.getState().agentEngineDispatch({ type: 'subagent/focus', agentId, key: key ?? null })
      if (agentId) focusVillageAgent(agentId)
    },
    /** The open picture viewer: index and count, or null. */
    viewer: () => (shared.viewer ? { index: shared.viewer.index, count: shared.viewer.images.length } : null),
  }
}

function saveCameraPoseOnce(): void {
  if (savedPose || !rigCamera) return
  savedPose = { position: rigCamera.position.clone(), quaternion: rigCamera.quaternion.clone() }
}

export function restoreVillageCameraPose(): void {
  if (!savedPose || !rigCamera) {
    savedPose = null
    return
  }
  rigCamera.position.copy(savedPose.position)
  rigCamera.quaternion.copy(savedPose.quaternion)
  rigCamera.updateMatrixWorld()
  savedPose = null
  // Exactly the pose third-person left behind: tell PlayerAvatar to keep its own azimuth instead
  // of re-deriving it from the camera offset (that adds ~8° of shoulder bias per visit).
  if (useInputManager.getState().inputState === 'third-person') markThirdPersonCameraRestored()
}

export function discardVillageCameraPose(): void {
  savedPose = null
}

// ─── focus ──────────────────────────────────────────────────────────────────

export function isFocusInputState(state: InputState): boolean {
  return state === 'agent-focus' || state === 'ui-focused'
}

/** Placing an object or painting owns the pointer and the camera's way back: don't take over. */
export function isVillageFocusBlocked(state: InputState = useInputManager.getState().inputState): boolean {
  return state === 'placement' || state === 'paint'
}

function canTakeVillageFocus(): boolean {
  const { inputState } = useInputManager.getState()
  if (!isVillageFocusBlocked(inputState)) return true
  // Taking focus would replace the stored camera mode with the active tool.
  showNotice(inputState === 'paint' ? 'Finish painting first.' : 'Finish placing first, or press Esc to cancel it.', 'warn', { hint: true })
  return false
}

/** Recheck the window on the click. It can disappear or become private while the list is open. */
export function focusVillageVoiceWindow(id: string): boolean {
  const store = useOasisStore.getState()
  const win = store.placedAgentWindows.find(w => w.id === id)
  if (!win || !canListVoiceWindow(win, getViewerUserIdClient(), store.behaviors[id]?.visible)) return false
  if (!canTakeVillageFocus()) return false
  store.focusAgentWindow(id)
  return true
}

export function focusVillageAgent(agentId: string): boolean {
  const store = useOasisStore.getState()
  if (!store.agentEngine.agents[agentId]) return false
  // Film mode: its panel would open unseen and take the keys (a key, a click on the agent, or its row).
  if (isFilmMode()) return false
  if (!canTakeVillageFocus()) return false
  // One camera owner at a time: drop any world agent-window / picture zoom first.
  if (store.focusedAgentWindowId) store.focusAgentWindow(null)
  if (store.focusedImageId) store.focusImage(null)
  saveCameraPoseOnce()
  store.agentEngineDispatch({ type: 'focus', agentId })
  const input = useInputManager.getState()
  if (input.inputState !== 'agent-focus') input.enterAgentFocus()
  return true
}

/**
 * Hand input and camera back after the village focus ended, whoever ended it (Esc, a dismissed
 * agent, an observer that vanished on reconnect). Idempotent.
 */
export function releaseVillageFocusInput(): void {
  const input = useInputManager.getState()
  input.popUILayer(VILLAGE_SESSION_LAYER)
  const store = useOasisStore.getState()
  if (store.focusedAgentWindowId || store.focusedImageId) return // a world window owns agent-focus now
  // A menu can still cover the composer. Its eventual blur must not revive this session.
  useInputManager.getState().endInteraction('agent-focus')
  const after = useInputManager.getState()
  if (isFocusInputState(after.inputState) && after._uiLayerStack.length === 0) after.returnToPrevious()
  // If another panel keeps the UI focused we still hand the camera back.
  restoreVillageCameraPose()
}

/** Back out of the session view: clears focus, returns the input state and restores the camera. */
export function leaveVillageFocus(): void {
  setVillageScreen(null)
  const store = useOasisStore.getState()
  if (store.agentEngine.focusedAgentId) store.agentEngineDispatch({ type: 'focus', agentId: null })
  releaseVillageFocusInput()
}

/** A session left open behind a travel command must not take the keys or
 * restore the departure camera in the destination. Ignore same-world reloads. */
export function watchVillageTravelFocus(): () => void {
  return useOasisStore.subscribe((now, before) => {
    const agent = before.agentEngine.focusedAgentId
    if (!agent || now.agentEngine.focusedAgentId !== agent) return
    const from = before.viewingWorldId || before.activeWorldId
    if (!from || from === (now.viewingWorldId || now.activeWorldId)) return
    discardVillageCameraPose()
    leaveVillageFocus()
  })
}

export function openVillagePicker(open = true): void {
  useOasisStore.getState().agentEngineDispatch({ type: 'picker', open })
}

// ─── proximity ──────────────────────────────────────────────────────────────

/** Avatar position in third-person / orbit, the camera in noclip. */
export function getVillageActorPosition(): Vec3 | null {
  const input = useInputManager.getState()
  const base = isFocusInputState(input.inputState) || input.inputState === 'placement' || input.inputState === 'paint'
    ? input._previousCameraState
    : input.inputState
  const camera = getCameraSnapshot()?.position || null
  if (base === 'noclip') return camera
  return getPlayerAvatarPose()?.position || camera
}

type VillageFacing = { way: [number, number]; aim?: StationAim }

/** Third person uses the actual shoulder camera. Panels keep body facing, flight and XR use distance alone. */
function villageActorFacing(): VillageFacing | null {
  const input = useInputManager.getState()
  if (getTrackedOwnerStand() || input.inputState === 'noclip' || (input.inputState !== 'third-person' && input._previousCameraState === 'noclip')) return null
  const camera = input.inputState === 'third-person' ? getCameraSnapshot() : null
  // A steep look can still hit a body. Only the ground-distance tie breaker needs a horizontal direction.
  const forward = camera && Math.hypot(camera.forward[0], camera.forward[2]) > 0.05
    ? camera.forward : getPlayerAvatarPose()?.forward ?? camera?.forward
  if (!forward) return null
  return { way: [forward[0], forward[2]], aim: camera ? { ...camera, heights: villageBodyHeights } : undefined }
}

/**
 * Something else the owner can walk up to (the mission wall). Asked on every proximity tick with where
 * the owner stands and how far the agent within reach is (null: none); true means it is nearer and
 * takes the keys and the prompt, so no agent counts as nearby.
 */

export function setVillageProximityRival(rival: VillagePlaces['rival']): void {
  places.rival = rival
}

/** More things to walk up to (the Academy's skill tree): asked the same way, after the mission wall. */
type ProximityRival = (actor: Vec3 | null, agentDistance: number | null) => boolean
const moreProximityRivals = places.rivals

export function addVillageProximityRival(rival: ProximityRival): () => void {
  moreProximityRivals.add(rival)
  return () => { moreProximityRivals.delete(rival) }
}

/**
 * Something else that takes a key before the village does (a Real-time agent standing nearer, or its open panel):
 * true leaves the key alone here, so the village opens nothing, shows no hint and lets the key through to it.
 * On globalThis, like the places, so a hot reload keeps one set.
 */
type KeyYield = (event: KeyboardEvent) => boolean
const keyYields: Set<KeyYield> = (() => {
  const holder = globalThis as unknown as { __oasisVillageKeyYields?: Set<KeyYield> }
  return (holder.__oasisVillageKeyYields ??= new Set())
})()

export function addVillageKeyYield(yieldTo: KeyYield): () => void {
  keyYields.add(yieldTo)
  return () => { keyYields.delete(yieldTo) }
}

/**
 * A follower with a video to watch walks behind him and never takes his keys (no focus, no F prompt) unless he turns
 * to face it (Anorak, 2 Dec 08:44), or stands and looks at it. The anchors without the followers he does not face.
 */
function watchFollowersFaced(anchors: Record<string, Vec3>, actor: Vec3 | null, store: ReturnType<typeof useOasisStore.getState>, facing: VillageFacing | null): Record<string, Vec3> {
  const followers = Object.keys(anchors).filter(id => isWatchFollowing(store.agentEngine.agents[id]))
  if (!followers.length) return anchors
  const pose = getPlayerAvatarPose()
  // While he walks, only his body's way counts: with S the camera looks at what walks behind him.
  const look = ownerWalks() ? null : facing
  const kept = { ...anchors }
  for (const id of followers) {
    const at = anchors[id]
    const faces = (way: [number, number] | null) => Boolean(actor && way && at && facesSpot([actor[0], actor[2]], way, [at[0], at[2]]))
    const aimed = look?.aim && Number.isFinite(stationAimDepth(look.aim, id, at))
    if (!aimed && !faces(pose ? [pose.forward[0], pose.forward[2]] : null) && !faces(look?.way ?? null)) delete kept[id]
  }
  return kept
}

export function updateVillageProximity(): void {
  const store = useOasisStore.getState()
  const actor = getVillageActorPosition()
  const facing = villageActorFacing()
  const anchors = watchFollowersFaced(getVillageAnchors(), actor, store, facing)
  let nearby = findNearestStation(actor, anchors, VILLAGE_TALK_RADIUS, VILLAGE_TALK_HEIGHT, facing?.way, facing?.aim)
  // An agent that walked up to the owner and stands close keeps the keys: the wall and the tree stay quiet
  // (as they do while an agent is open). Further off, whatever is nearer gets them, as before.
  const reached = nearby ? anchors[nearby] : null
  const reachedDistance = actor && reached ? Math.hypot(actor[0] - reached[0], actor[2] - reached[2]) : null
  const quiet = Boolean(store.agentEngine.focusedAgentId) || awayAgentWinsPrompt(Boolean(nearby && liveStations.has(nearby)), reachedDistance)
  const proximityRival = places.rival
  if (proximityRival) {
    const at = nearby ? anchors[nearby] : null
    const agentDistance = actor && at ? Math.hypot(actor[0] - at[0], actor[2] - at[2]) : null
    // While an agent is open the wall stays quiet.
    if (proximityRival(quiet ? null : actor, agentDistance)) nearby = null
  }
  if (moreProximityRivals.size) {
    const at = nearby ? anchors[nearby] : null
    const agentDistance = actor && at ? Math.hypot(actor[0] - at[0], actor[2] - at[2]) : null
    for (const rival of moreProximityRivals) {
      if (rival(quiet ? null : actor, agentDistance)) nearby = null
    }
  }
  if (nearby !== store.agentEngine.nearbyAgentId) store.agentEngineDispatch({ type: 'nearby', agentId: nearby })
  updateNearbyMini(actor)
  // An agent within reach wins the E key; otherwise standing in the circle makes E summon.
  const nextInPlaza = !nearby && inSummonCircle(actor, VILLAGE_TALK_HEIGHT)
  if (nextInPlaza !== places.inPlaza) {
    places.inPlaza = nextInPlaza
    plazaListeners.forEach(listener => listener())
  }
}

// ─── keys ───────────────────────────────────────────────────────────────────

const NON_TEXT_INPUTS = new Set(['range', 'color', 'checkbox', 'radio', 'file', 'button', 'image', 'reset', 'submit'])

export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el || typeof el.tagName !== 'string') return false
  if (el.tagName === 'INPUT') return !NON_TEXT_INPUTS.has((el as HTMLInputElement).type)
  return el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || Boolean(el.isContentEditable)
}

/**
 * Village keys, run in the window capture phase so they win over the generic world bindings
 * (N cycles world agent windows, E is noclip "down", T the rotate gizmo). Returns true when the
 * key was consumed. What each key means lives in village-keys.ts.
 */
function worldNameNow(): string | null {
  const state = useOasisStore.getState()
  const id = state.viewingWorldId || state.activeWorldId
  return state.worldRegistry.find(world => world.id === id)?.name ?? null
}

export function handleVillageKeyDown(event: KeyboardEvent): boolean {
  // Film mode: E is the world's own (a station, a slide); what the village's keys open would not be seen.
  if (isFilmMode()) return false
  // The image viewer has the keyboard (Esc, arrows) while it is open.
  if (shared.viewer) return false
  for (const yieldTo of keyYields) if (yieldTo(event)) return false
  const village = useOasisStore.getState().agentEngine
  const input = useInputManager.getState()
  // Same gate as the world's own N key, plus the village session view itself (ui-focused while its panel is open).
  const inSessionView = input.inputState === 'ui-focused' && Boolean(village.focusedAgentId)
  // A dialog is open (the kit's): its keys are its own (Enter presses its button, Esc closes it).
  if (isVillageConfirmOpen()) return false
  // Enter on a fold reached by the keyboard ("details" in a thread) opens it: it neither sends nor answers a card.
  // After a click on it Enter still sends, as after a click anywhere else in the panel.
  if (event.code === 'Enter' && (event.target as Element | null)?.matches?.('summary:focus-visible')) return false
  // Delete: dismiss the agent whose panel is open, else the one selected (a click on it), through the same dialog
  // and leaving effect as the panel's Dismiss button.
  if (matchesControl(event.code, 'delete') && !event.repeat && !event.ctrlKey && !event.altKey && !event.metaKey && !isTypingTarget(event.target)) {
    const target = village.focusedAgentId || getSelectedVillageAgent()
    if (target && village.agents[target]) {
      const wasFocused = village.focusedAgentId === target
      void dismissVillageAgent(target, () => { if (wasFocused) leaveVillageFocus() })
      return true
    }
  }
  // Enter with a permission card waiting (and the text box not being typed in): allow it.
  if ((event.code === 'Enter' || event.code === 'NumpadEnter') && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey
    && !event.repeat && !isTypingTarget(event.target) && village.focusedAgentId) {
    const card = pendingPermissionCard(village.focusedAgentId)
    if (card) {
      answerCard(village.focusedAgentId, card, true)
      return true
    }
  }
  const target = villageViewTarget()
  const selectedNow = getSelectedVillageAgent()
  const action = villageKeyAction({
    code: event.code,
    ctrl: event.ctrlKey,
    meta: event.metaKey,
    alt: event.altKey,
    shift: event.shiftKey,
    repeat: event.repeat,
    typing: isTypingTarget(event.target),
    focusedAgentId: village.focusedAgentId,
    nearbyAgentId: village.nearbyAgentId,
    targetAgentId: selectedNow && village.agents[selectedNow] ? selectedNow : null,
    worldKeysFree: input.can().enterFocuses || input.inputState === 'agent-focus' || inSessionView,
    // A move, a delete or a world switch can happen between the HUD's 150 ms ticks.
    inPlaza: matchesControl(event.code, 'use') && inSummonCircle(getVillageActorPosition(), VILLAGE_TALK_HEIGHT),
    agentCount: village.order.length,
    stationAimed: stationAimed() !== null,
    dictating: runningDictations().some(d => d.phase === 'starting' || d.phase === 'listening'),
  })
  // E next to a helper (a subagent mini) opens its work in the parent's panel; it wins over the parent.
  const mini = places.nearbyMini
  if (mini && matchesControl(event.code, 'use') && !village.focusedAgentId && stationAimed() === null && (action === 'view' || action === 'no-target' || (action === null && !event.ctrlKey && !event.metaKey && !event.altKey
    && !event.repeat && !isTypingTarget(event.target) && (input.can().enterFocuses || input.inputState === 'agent-focus' || inSessionView)))) {
    focusVillageSubagent(mini.agentId, mini.key)
    return true
  }
  switch (action) {
    case 'toggle-voice': return toggleVillageVoice()
    // E, F, Esc: VILLAGE_VIEW_TABLE decides (village-keys.ts). Esc never stops the mic: voice typing goes on with
    // the owner (the widget at the bottom left shows it, with Send and Stop).
    case 'view': {
      const key = villageViewKey(event.code)
      // Esc with a permission card waiting denies it (villageEscape); E and F still change the view.
      if (key === 'Esc' && village.focusedAgentId && pendingPermissionCard(village.focusedAgentId)) return villageEscape()
      return key ? applyVillageView(nextVillageView(currentVillageView(), key, target)) : false
    }
    // The box doesn't hold the keyboard until you click it: Enter sends what you dictated.
    case 'send': return triggerVillageSend()
    case 'talk':
      if (village.nearbyAgentId) talkToVillageAgent(village.nearbyAgentId)
      return true
    case 'stop-voice':
      stopAllDictations()
      return true
    case 'picker':
      openVillagePicker(true)
      return true
    case 'no-target':
      // The world may still use the key. Check after its listeners have run so a world interaction gets no extra hint.
      if (input.inputState !== 'noclip' && Date.now() - lastNoTargetHint > 8000) {
        const isUse = matchesControl(event.code, 'use')
        window.setTimeout(() => {
          if (event.defaultPrevented || Date.now() - lastNoTargetHint <= 8000) return
          if (isUse) {
            const state = useOasisStore.getState()
            let storage: Storage | null = null
            try { storage = window.localStorage } catch { storage = null }
            const hint = noTargetUseHint({
              craftedScenes: state.craftedScenes,
              transforms: state.transforms,
              spatialWebObjects: state.spatialWebObjects,
              position: getPlayerAvatarPose()?.position ?? null,
              inCollabRoom: collabRoomInView(),
              canWriteWorld: state.canWriteCurrentWorld(),
              alreadyCarrying: readCarried(storage).occupied,
              carryKeyLabel: keyShort(controlCode('carry')),
            })
            if (!hint) return
            lastNoTargetHint = Date.now()
            showNotice(hint, 'info', { hint: true })
            return
          }
          if (useOasisStore.getState().agentEngine.order.length === 0) return
          lastNoTargetHint = Date.now()
          showNotice('No agent is near you. Walk up to one first.', 'info', { hint: true })
        }, 0)
      }
      return false
    case 'nearby-agent-1':
    case 'nearby-agent-2':
    case 'nearby-agent-3': {
      const actor = getVillageActorPosition()
      const facing = villageActorFacing()
      const anchors = watchFollowersFaced(getVillageAnchors(), actor, useOasisStore.getState(), facing)
      const agentId = findNearbyStationAtIndex(actor, anchors, VILLAGE_TALK_RADIUS, VILLAGE_TALK_HEIGHT, NEARBY_AGENT_CONTROLS.indexOf(action), facing?.way, facing?.aim)
      return agentId !== null && applyVillageView({ kind: 'panel', agentId })
    }
    case 'next': {
      // On a stage (the Council's world) only the agents who are there have a place: N goes round them alone.
      const stage = isStageWorldName(worldNameNow())
      const next = selectNextAgentForN(stage ? { ...village, order: village.order.filter(id => places.stations.has(id)) } : village)
      if (next) focusVillageAgent(next)
      return true
    }
    default:
      return false
  }
}
