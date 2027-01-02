// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// 04515 — Zustand State Store
// The memory of the Oasis
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import { isSlideDeckWorld, slideDeckSlides } from '../lib/presentation-mode'
import { remapSlideTransforms, slideIdMapOf, undoDelete, type DeckBefore } from '../lib/slide-manage'
import { adoptAuthoredSlides, applyAlignment, authoredForSave, captureAuthored, deckLookForSave, DECK_LOOK_DEFAULT, legacyEffect, readAuthored, readDeckLook, remapAuthored, restoreAuthored, standScaleForSave, type AlignmentId, type AuthoredDeck, type SkyMoodId, type TransitionId, type WorldPresetId } from '../lib/powerpoint-presets'
import { readSlideEffect, readSlidePlaces, readSlideTransitionSeconds, readStandScale, slideDeckForSave, SLIDE_EFFECT_DEFAULT, SLIDE_TRANSITION_DEFAULT, STAND_SCALE_DEFAULT, type SlideEffect, type SlidePlace } from '../lib/slide-place'
import { formExitPortalPosition } from '../lib/google-form-hall'
import { collabGuestHoldsWorld, collabOnlineWorldCanEdit, isCollabGuest, isCollabOnlineWorld, isCollabWorldFenced, useCollabSession } from '../lib/collab/collab-session'
import { spellSoundFor } from '../lib/spell-sounds'
import { create } from 'zustand'
import type { ConjuredAsset, CraftedScene, CatalogPlacement, SlideCompanion, ObjectBehavior, ObjectInteractionAction, WorldLight, WorldLightType, GeneratedImage } from '../lib/conjure/types'
import { DEFAULT_WORLD_LIGHTS } from '../lib/conjure/types'
import type { TerrainParams } from '../lib/forge/terrain-generator'
import { countWorldContent, putNewerOnTop } from '../lib/forge/world-content'
import {
  applyTerrainBrush,
  createFlatTerrainHeights,
  normalizeTerrainHeights,
  type TerrainBrushDirection,
  type TerrainBrushMode,
} from '../lib/forge/terrain-brush'
import { parseGroundCellValue } from '../lib/forge/painted-ground'
import {
  loadWorld, debouncedSaveWorld, flushPendingSaveWorld, saveWorld, saveWorldInOrder,
  getWorldRegistry, getActiveWorldId, setActiveWorldId,
  getServerActiveWorld,
  createWorld, deleteWorld, exportWorld, importWorld,
  cancelPendingSave,
  hasInFlightWorldSave, hasPendingWorldSave,
  saveWasRefused,
  loadPublicWorld,
  type SaveWorldResponse,
  type WorldMeta,
  type WorldState,
} from '../lib/forge/world-persistence'
import { cancelDelayedWorldSave, hasDelayedWorldSave, scheduleDelayedWorldSave } from '../lib/forge/delayed-world-save'
import { clearRetryingRejectedForWorld, getLegacyFallbackSaveWorldId, hasRetryingRejectedWorldCommand } from '../lib/world-commands/room-command-sender'
import { OASIS_DUSK_WORLD_ID, previousVisit, rememberWorldVisit, returnWorlds } from '../lib/forge/world-return'
import { worldMutationBus } from '../lib/world-mutation-bus'
import { applyStoreWorldCommand } from '../lib/world-commands/store-adapter'
import { addedIds, isSweptWorld, noteBuilt, WORLD_SAVED_EVENT, type WorldSavedDetail } from '../lib/keep/keep-it'
import type { WorldCommandKind, WorldCommandPayloadByKind } from '../lib/world-commands/types'
import type { SpellId } from '../lib/spellbook'
import { normalizeCraftChoice } from '../lib/craft-models'
import {
  canFocusAgentWindowForViewer,
  isRetiredAgentWindow,
  defaultAgentAvatarLabel,
  PRIVATE_AGENT_WINDOW_TYPES,
  type AgentAvatar,
  type AgentAvatarAudioState,
  type AgentAvatarType,
  type AgentWindow,
} from '../lib/agent-window-types'
import {
  normalizePlacementVfx,
  type PlacementPending,
  type PlacementVfxType,
} from '../lib/forge/placement-types'
import { createPlacementSlice, type PlacementSlice } from './slices/placementSlice'
import { createPanelZSlice } from './slices/panelZSlice'
import { createAgentEngineSlice, type AgentEngineSlice } from './slices/agentEngineSlice'

export type {
  AgentAvatar,
  AgentAvatarAudioState,
  AgentAvatarType,
  AgentWindow,
  AgentWindowType,
  BrowserSurfaceMode,
} from '../lib/agent-window-types'

export type {
  PlacementPending,
  PlacementVfxType,
} from '../lib/forge/placement-types'

/** Places from a world blob. Missing or broken data is a gallery: no places, and the step length at its default. */
function slideDeckFields(source: { slidePlaces?: unknown; slideTransitionSeconds?: unknown; slideEffect?: unknown; slidePreset?: unknown; slideAlignment?: unknown; slideTransition?: unknown; slideSky?: unknown; slideStandScale?: unknown; slideAuthored?: unknown } | null | undefined): { slidePlaces: SlidePlace[]; slideTransitionSeconds: number; slideEffect: SlideEffect; slidePreset: WorldPresetId; slideAlignment: AlignmentId; slideTransition: TransitionId; slideSky: SkyMoodId; slideStandScale: number; slideAuthored: AuthoredDeck | null } {
  const look = readDeckLook(source)
  return {
    slidePlaces: readSlidePlaces(source?.slidePlaces),
    slideTransitionSeconds: readSlideTransitionSeconds(source?.slideTransitionSeconds),
    slideEffect: legacyEffect(look.transition),
    slidePreset: look.preset,
    slideAlignment: look.alignment,
    slideTransition: look.transition,
    slideSky: look.sky,
    slideStandScale: readStandScale(source?.slideStandScale),
    // A Places deck is its own record. A line-up keeps the authored copy beside it.
    slideAuthored: look.alignment === 'places' ? null : readAuthored(source?.slideAuthored),
  }
}

// Per-client throttle for terrain-brush broadcasts. Module-level (one per
// browser tab) is correct here — we want this user's brush rate-limited
// independently of any other globals. Every frame goes out at its own place, at the room's pace
// (lib/forge/terrain-brush-broadcast.ts); stamps of a world no longer on screen are dropped.
const terrainBroadcaster = createTerrainBrushBroadcaster(stamp => {
  worldMutationBus.broadcast({ kind: 'terrain_brushed', payload: stamp })
}, {
  currentScope: () => {
    const state = useOasisStore.getState()
    return state.viewingWorldId || state.activeWorldId
  },
})
/** Gates a world may hold before a new world from the menu stops opening one there (createNewWorld). */
export const NEW_WORLD_GATE_CAP = 24
import { derivePlayerCastSpawn } from '../lib/player-avatar-runtime'
import { createTerrainBrushBroadcaster } from '../lib/forge/terrain-brush-broadcast'
import { bumpTerrainResetEpoch } from '../lib/forge/terrain-reset-epoch'
import {
  WELCOME_HUB_WORLD_ID,
  gatePoseAhead,
  isWelcomeHubWorld,
  layoutPortalAreaGates,
  portalRotationTowardCenter,
  resolveWelcomeHubPortalGates,
  type PortalAction,
  type PortalGate,
  type PortalGateVariant,
} from '../lib/portal-gates'
import { useInputManager } from '../lib/input-manager'
import { copyText } from '../lib/copy-text'
import { addToSceneLibrary, getSceneLibrary, removeFromSceneLibrary } from '../lib/forge/scene-library'
import { newLightIntensity } from '../lib/forge/light-scale'
import { awardXp } from '../hooks/useXp'
import { runWithoutQuestTracking } from '../lib/quests'
import { getCameraSnapshot } from '../lib/camera-bridge'
import {
  deriveAvatarAnchoredWindowPlacement,
  deriveHermesAvatarSpawn,
  deriveStandaloneAgentAvatarSpawn,
  deriveWindowAvatarAnchor,
  deriveWindowAvatarScale,
  type LinkedWindowAnchorMode,
} from '../lib/agent-avatar-utils'
import { DEFAULT_AGENT_AVATAR_URL, getDefaultAgentAvatarUrl, resolveAgentAvatarUrl, sanitizeAgentAvatarList } from '../lib/agent-avatar-catalog'
import { DEFAULT_PROFILE_AVATAR_3D_URL } from '../lib/profile-defaults'
import { rememberOwnBody, rememberedOwnBody } from '../lib/own-body-memory'
import {
  foldTransformIntoAgentAvatar,
  isSharedAgentAvatarType as isSharedAgentAvatarWorldType,
  normalizeAgentAvatarTransforms,
  type AgentAvatarTransformMap,
} from '../lib/agent-avatar-world-state'
import { DEFAULT_AGENT_WINDOW_RENDER_MODE } from '../lib/agent-window-renderers'
import { useAudioManager, type SoundEvent } from '../lib/audio-manager'
import { formAnswerFormatHint, formReceiptRowsFromFields, missingRequiredLabels, normalizeFormAnswer } from '../lib/form-answer'
import { formatFormReceiptHeader } from '../lib/form-field-panel'
import { isShowcaseResponseUrl } from '../lib/forms-showcase'
import {
  buildSpatialWebSubmission,
  safeSpatialSubmitEndpoint,
  getNextSpatialWebValue,
  isGoogleFormWorldObjects,
  isFormsFrontDoorAltar,
  FORMS_DOOR_OPEN_EVENT,
  resolveSpatialWebObjectPosition,
  spatialObjectBelongsToGoogleFormSubmit,
  getActiveSpatialTypingId,
  setActiveSpatialTypingId,
  summarizeSpatialWebSubmission,
  type SpatialWebEventName,
  type SpatialWebObject,
  type SpatialWebValue,
} from '../lib/spatial-web'
import { clipCopying, makeStudioVideo } from '../lib/studio/studio-client'
import { openStudioRecording } from '../lib/studio/studio-rules-client'
import { isRetiredSpeakerStation } from '../lib/studio/station-decor'
import { MAKE_VIDEO_SOUND, STATION_CUES, STUDIO_IDS, STUDIO_NO_CLIP_LINE, STUDIO_ONE_JOB_REST, studioCopyingLine, STUDIO_STATIONS, oneJobStationsToReset, stationById, stationStatus, stationStatusLine, stationValue } from '../lib/studio/studio-ids'
import { studioSkillToLearn, studioStationKeychain } from '../lib/studio/studio-locks'
import { noteStationTurn } from '../lib/studio/studio-notes'
import { applyShow, noteShowStation } from '../lib/studio/shows-client'
import { readWorldSpawn, readZoneStarts, sameWorldSpawn, suppressSpawnTeleportForWorld, type WorldSpawn, type ZoneStart } from '../lib/world-spawn'
import { SHOW_SWITCH_ID } from '../lib/studio/shows'
import { fixedBoardId } from '../lib/studio/fixed-board'
import { giveGift } from '../lib/forge/gift-bridge'
import { RUN_STATUS_ID, followStudioJob, setStudioJobPhase, studioJobBusy } from '../lib/studio/studio-job-follow'
import { BROWSER_ADDRESS_FOCUS_EVENT, BROWSER_FOCUS_DELAY_MS, markPlacedBrowserWindow } from '../lib/browser-window-arrival'
import {
  PORTAL_ZERO_SPELLBOOK_PICKUP_ID,
  createPortalZeroGoogleFormsAltar,
  createPortalZeroGoogleTestAltar,
  createPortalZeroSpellbookPickup,
} from '../lib/spatial-web-presets'
import { getViewerUserIdClient } from '../lib/viewer-identity-client'
import type { PaintStroke } from '../lib/forge/paint-stroke'
import { clampText3DInput, type Text3DObject } from '../lib/forge/text-3d-object'
import { resolveSkyBackgroundToolPreset } from '../lib/sky-backgrounds'

export interface ObjectHtmlOverlay {
  objectId: string
  title: string
  url?: string
  html?: string
  opacity: number
}

const SPATIAL_WEB_WORLD_TOOL_ALLOWLIST = new Set([
  'set_sky',
  'set_ground_preset',
  'paint_ground_tiles',
  'add_light',
  'modify_light',
  'modify_object',
  'set_behavior',
  'place_object',
  'place_agent_window',
  'place_browser_window',
  'create_spatial_web_object',
  'create_world_from_google_form',
  'create_test_world_from_google_form',
  'create_portal_gate',
  'self_craft_scene',
])
const OASIS_BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || ''
// Where a sent form's exit portal leads: the main Oasis play route, so a form-taker walks into the real Oasis.
const OASIS_PLAY_PATH = `${OASIS_BASE_PATH}/`.replace(/\/{2,}/g, '/')

type SpatialSubmitResponse = {
  ok?: boolean
  message?: string
  error?: string
  data?: {
    geminiPrompt?: string
    grade?: {
      correctCount?: number
      totalCount?: number
      percent?: number
      details?: Array<{ label?: string; correct?: boolean; value?: unknown; expected?: unknown }>
    }
  }
}

function spatialValueKey(value: SpatialWebValue | undefined): string {
  if (Array.isArray(value)) return value.join(',')
  return String(value)
}

function normalizeTestAnswerValue(value: unknown): string | string[] | null {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed ? trimmed : null
  }
  if (Array.isArray(value) && value.every(item => typeof item === 'string')) {
    const values = value.map(item => item.trim()).filter(Boolean)
    return values.length > 0 ? values : null
  }
  return null
}

function parseTestAnswerKey(value: string): Record<string, string | string[]> | undefined {
  const jsonMatch = value.match(/\{[\s\S]*\}/)
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>
      const entries = Object.entries(parsed)
        .map(([key, answer]) => [key.trim(), normalizeTestAnswerValue(answer)] as const)
        .filter((entry): entry is readonly [string, string | string[]] => Boolean(entry[0] && entry[1]))
      if (entries.length > 0) return Object.fromEntries(entries)
    } catch {
      // Fall through to line parsing.
    }
  }

  const entries = value
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line && !/^https?:\/\//i.test(line) && !/^answers?:?$/i.test(line))
    .map(line => {
      const separator = line.includes('=>') ? '=>' : line.includes('=') ? '=' : ':'
      const index = line.indexOf(separator)
      if (index < 0) return null
      const key = line.slice(0, index).trim()
      const rawAnswer = line.slice(index + separator.length).trim()
      const answer = rawAnswer.includes('|')
        ? rawAnswer.split('|').map(part => part.trim()).filter(Boolean)
        : rawAnswer
      const normalized = normalizeTestAnswerValue(answer)
      return key && normalized ? [key, normalized] as const : null
    })
    .filter((entry): entry is readonly [string, string | string[]] => Boolean(entry))

  return entries.length > 0 ? Object.fromEntries(entries) : undefined
}

function extractFirstUrl(value: string): string {
  const match = value.match(/https?:\/\/[^\s<>"']+/i)
  return (match?.[0] || value).replace(/[),.;]+$/, '').trim()
}

function isGoogleFormsInput(value: string): boolean {
  const url = extractFirstUrl(value)
  try {
    const parsed = new URL(url)
    return parsed.hostname === 'forms.gle'
      || (parsed.hostname.endsWith('google.com') && parsed.pathname.includes('/forms/'))
  } catch {
    return false
  }
}

function resolveSpatialWorldToolArgs(
  action: NonNullable<SpatialWebObject['action']>,
  value: SpatialWebValue | undefined,
  worldId: string | null | undefined,
): Record<string, unknown> {
  const mappedArgs = value !== undefined ? action.argsByValue?.[spatialValueKey(value)] : undefined
  return {
    ...(action.args || {}),
    ...(mappedArgs || {}),
    ...(worldId ? { worldId } : {}),
  }
}

const MAX_ACTIVE_MARCH_ORDER_VFX = 8

// ─═̷─═̷─🏗️ SSR-SAFE LOCALSTORAGE ─═̷─═̷─🏗️
// Next.js pre-renders on the server where `window` doesn't exist.
// These two helpers mean we write `typeof window` exactly once — here — instead
// of scattering the guard across every localStorage read/write in the store.
const isBrowser = typeof window !== 'undefined'
const stored  = (key: string): string | null => isBrowser ? localStorage.getItem(key) : null
function storedCraftModel(): string {
  // v2 (2026-11-16): the picker starts on Claude Code · Opus 5.5 once, whatever the old list had saved. Since 21 Dec the
  // default is Opus 5.6; a saved 5.5 choice stays what it was.
  return normalizeCraftChoice(stored('oasis-craft-model.v2'))
}
function playSpatialWebSound(event: SoundEvent): void {
  if (!isBrowser) return
  try {
    useAudioManager.getState().play(event)
  } catch {}
}

function playFormsPortalRevealSound(): void {
  if (!isBrowser) return
  try {
    // The owner's Mixkit swoosh, or the shipped pick for a portal opening in a packaged Oasis.
    const sound = spellSoundFor('portal', 'mixkit-spellcaster-fairy-swoosh')
    if (sound) useAudioManager.getState().playUrl(sound.url, 0.9 * sound.volume)
  } catch {}
}

function upsertWorldRegistryMeta(registry: WorldMeta[], meta: WorldMeta): WorldMeta[] {
  const index = registry.findIndex(world => world.id === meta.id)
  if (index < 0) return [...registry, meta]
  return registry.map(world => world.id === meta.id ? { ...world, ...meta } : world)
}

function resolveObjectPosition(state: OasisState, objectId: string): [number, number, number] {
  const transformPosition = state.transforms[objectId]?.position
  if (transformPosition) return transformPosition
  const catalog = state.placedCatalogAssets.find(object => object.id === objectId)
  if (catalog) return catalog.position
  const crafted = state.craftedScenes.find(object => object.id === objectId)
  if (crafted) return crafted.position
  const conjured = state.conjuredAssets.find(object => object.id === objectId)
  if (conjured?.position) return conjured.position
  const portal = state.portalGates.find(object => object.id === objectId)
  if (portal) return portal.position
  const spatial = state.spatialWebObjects.find(object => object.id === objectId)
  if (spatial) return spatial.position
  const text = state.text3dObjects.find(object => object.id === objectId)
  if (text) return text.position
  const agentWindow = state.placedAgentWindows.find(object => object.id === objectId)
  if (agentWindow) return agentWindow.position
  const agentAvatar = state.placedAgentAvatars.find(object => object.id === objectId)
  if (agentAvatar) return agentAvatar.position
  const light = state.worldLights.find(object => object.id === objectId)
  if (light) return light.position
  return [0, 0, 0]
}

function resolveObjectLabel(state: OasisState, objectId: string): string {
  const behavior = state.behaviors[objectId]
  if (behavior?.interaction?.label) return behavior.interaction.label
  if (behavior?.label) return behavior.label
  return state.placedCatalogAssets.find(object => object.id === objectId)?.name
    || state.craftedScenes.find(object => object.id === objectId)?.name
    || state.portalGates.find(object => object.id === objectId)?.label
    || state.spatialWebObjects.find(object => object.id === objectId)?.label
    || state.text3dObjects.find(object => object.id === objectId)?.text
    || state.placedAgentWindows.find(object => object.id === objectId)?.label
    || state.placedAgentAvatars.find(object => object.id === objectId)?.label
    || objectId
}

function encodeGroundTileValue(presetId: string, stretch: number): string {
  const normalizedStretch = Math.max(1, Math.floor(stretch || 1))
  return normalizedStretch === 1 ? presetId : `${presetId}@${normalizedStretch}`
}

function decodeGroundTileValue(raw: string): { presetId: string; stretch: number } {
  const at = raw.lastIndexOf('@')
  if (at <= 0) return { presetId: raw, stretch: 1 }
  const presetId = raw.slice(0, at)
  const parsedStretch = Number(raw.slice(at + 1))
  if (!Number.isFinite(parsedStretch) || parsedStretch < 1) {
    return { presetId, stretch: 1 }
  }
  return { presetId, stretch: Math.max(1, Math.floor(parsedStretch)) }
}

function parseGroundTileKey(key: string): [number, number] | null {
  const [xRaw, zRaw] = key.split(',')
  const x = Number(xRaw)
  const z = Number(zRaw)
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null
  return [Math.floor(x), Math.floor(z)]
}

function rangesOverlap(aMin: number, aMax: number, bMin: number, bMax: number): boolean {
  return aMin < bMax && bMin < aMax
}

function removeGroundTilesOverlapping(
  groundTiles: Record<string, string>,
  x: number,
  z: number,
  stretch: number,
): void {
  const nextMaxX = x + stretch
  const nextMaxZ = z + stretch
  for (const [key, value] of Object.entries(groundTiles)) {
    const parsed = parseGroundTileKey(key)
    if (!parsed) continue
    const [existingX, existingZ] = parsed
    const existing = decodeGroundTileValue(value)
    const existingMaxX = existingX + existing.stretch
    const existingMaxZ = existingZ + existing.stretch
    if (
      rangesOverlap(x, nextMaxX, existingX, existingMaxX)
      && rangesOverlap(z, nextMaxZ, existingZ, existingMaxZ)
    ) {
      delete groundTiles[key]
    }
  }
}

function removeGroundTileContaining(
  groundTiles: Record<string, string>,
  x: number,
  z: number,
): boolean {
  const cellX = Math.floor(x)
  const cellZ = Math.floor(z)
  let removed = false
  for (const [key, value] of Object.entries(groundTiles)) {
    const parsed = parseGroundTileKey(key)
    if (!parsed) continue
    const [tileX, tileZ] = parsed
    const { stretch } = decodeGroundTileValue(value)
    if (cellX >= tileX && cellX < tileX + stretch && cellZ >= tileZ && cellZ < tileZ + stretch) {
      delete groundTiles[key]
      removed = true
    }
  }
  return removed
}

function paintGroundTiles(
  groundTiles: Record<string, string>,
  cx: number,
  cz: number,
  presetId: string,
  size: number,
  stretch: number,
): Record<string, string> {
  const normalizedStretch = Math.max(1, Math.floor(stretch || 1))
  const half = Math.floor(Math.max(1, Math.min(5, Math.floor(size || 1))) / 2)
  const nextTiles = { ...groundTiles }
  const baseX = Math.floor(cx / normalizedStretch) * normalizedStretch
  const baseZ = Math.floor(cz / normalizedStretch) * normalizedStretch
  const cellValue = encodeGroundTileValue(presetId, normalizedStretch)
  for (let dx = -half; dx <= half; dx++) {
    for (let dz = -half; dz <= half; dz++) {
      const tx = baseX + dx * normalizedStretch
      const tz = baseZ + dz * normalizedStretch
      if (tx < -50 || tx + normalizedStretch > 50 || tz < -50 || tz + normalizedStretch > 50) continue
      removeGroundTilesOverlapping(nextTiles, tx, tz, normalizedStretch)
      nextTiles[`${tx},${tz}`] = cellValue
    }
  }
  return nextTiles
}

type RemoteSubscription = { unsubscribe: () => void }
type ViewingWorldMeta = Partial<WorldMeta> & { name: string; icon: string }
const persist = (key: string, value: string): void => { if (isBrowser) localStorage.setItem(key, value) }

// ═══════════════════════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════════════════════

// ─═̷─═̷─🪄 VFX TYPES — the language of materialization ─═̷─═̷─🪄
// The owner, 4 Dec, judged them in Settings: Text Swirl and Particle Vortex go; of the ones built to show a percentage
// he kept Primordial Cauldron and Quantum Assembly, and Stellar Nursery (not judged) goes too (Hipster's call: two of
// that kind are enough).
export type ConjureVfxType =
  | 'arcane'
  | 'quantumassembly' | 'primordialcauldron' | 'chronoforge' | 'abyssalemergence'
  | 'realitystorm' | 'riftstorm' | 'cataclysm'
  | 'random'

export const CONJURE_VFX_LIST: Exclude<ConjureVfxType, 'random'>[] = ['realitystorm', 'riftstorm', 'cataclysm', 'quantumassembly', 'chronoforge', 'abyssalemergence']

/** Deleted conjuration effects and what plays instead when one is still somebody's saved choice. */
export const RETIRED_CONJURE_VFX: Record<string, Exclude<ConjureVfxType, 'random'>> = {
  textswirl: 'realitystorm',
  vortex: 'realitystorm',
  stellarnursery: 'primordialcauldron',
}

const CONJURE_VFX_KNOWN: string[] = ['random', 'arcane', 'primordialcauldron', ...CONJURE_VFX_LIST]

/** A stored conjuration effect as one that exists: itself, its stand-in, or undefined. */
export function normalizeConjureVfx(raw: unknown): ConjureVfxType | undefined {
  if (typeof raw !== 'string') return undefined
  return CONJURE_VFX_KNOWN.includes(raw) ? raw as ConjureVfxType : RETIRED_CONJURE_VFX[raw]
}

export interface ActivePlacementVfx {
  id: string
  position: [number, number, number]
  type: PlacementVfxType
  startedAt: number
  duration: number
}

export interface ActiveMarchOrderVfx {
  id: string
  position: [number, number, number]
  startedAt: number
  duration: number
}

export interface AgentMaterialization {
  objectId: string
  phase: 'pending' | 'revealing'
  minScale: number
  startedAt: number
  revealStartedAt: number | null
  revealDurationMs: number
}

export type AgentActivityStateName = 'idle' | 'working' | 'tooling' | 'error'

export interface AgentActivity {
  agentKey: string
  state: AgentActivityStateName
  runId: string
  sessionId?: string
  activeTool?: string
  startedAt: number
  updatedAt: number
  confidence: 'explicit'
}

// ─═̷─═̷─💻 AGENT WINDOW — placeable interactive panels in 3D ─═̷─═̷─💻
function isSharedAgentAvatarType(agentType: string): agentType is AgentAvatarType {
  return isSharedAgentAvatarWorldType(agentType)
}

function agentOwnerKey(ownerId?: string): string {
  return ownerId || '__legacy__'
}

function sameAgentOwner(a?: string, b?: string): boolean {
  return agentOwnerKey(a) === agentOwnerKey(b)
}

function sharedAgentAvatarGroupKey(agentType: AgentAvatarType, ownerId?: string): string {
  return `${agentType}::${agentOwnerKey(ownerId)}`
}

function safeAgentOwnerIdSegment(ownerId?: string): string {
  const cleaned = (ownerId || 'legacy')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48)
  return cleaned || 'legacy'
}

function shouldAutoAssignAgentAvatar(agentType: string): boolean {
  return agentType !== 'browser' && agentType !== 'mission'
}

function scoreSharedAgentAvatarCandidate(avatar: AgentAvatar, transforms: AgentAvatarTransformMap): number {
  let score = 0
  if (!avatar.linkedWindowId) score += 100
  if (transforms[avatar.id]) score += 20
  if (avatar.avatar3dUrl && avatar.avatar3dUrl !== DEFAULT_AGENT_AVATAR_URL) score += 10
  if (avatar.label) score += 5
  return score
}

function normalizeSharedAgentAvatarWorldState(args: {
  windows: AgentWindow[]
  avatars: AgentAvatar[]
  transforms: AgentAvatarTransformMap
}): {
  windows: AgentWindow[]
  avatars: AgentAvatar[]
  transforms: AgentAvatarTransformMap
  changed: boolean
} {
  const { windows, avatars, transforms } = args
  const sharedGroups = new Map<string, { agentType: AgentAvatarType; ownerId?: string; avatars: AgentAvatar[] }>()

  for (const avatar of avatars) {
    if (!isSharedAgentAvatarType(avatar.agentType)) continue
    const key = sharedAgentAvatarGroupKey(avatar.agentType, avatar.ownerId)
    const group = sharedGroups.get(key) || { agentType: avatar.agentType, ownerId: avatar.ownerId, avatars: [] }
    group.avatars.push(avatar)
    sharedGroups.set(key, group)
  }

  const winnerByKey = new Map<string, AgentAvatar>()
  const remappedAvatarIds = new Map<string, string>()

  for (const [key, group] of sharedGroups.entries()) {
    if (group.avatars.length === 0) continue
    const winner = group.avatars.reduce((best, candidate) =>
      scoreSharedAgentAvatarCandidate(candidate, transforms) > scoreSharedAgentAvatarCandidate(best, transforms)
        ? candidate
        : best,
    )
    const normalizedWinner: AgentAvatar = {
      ...winner,
      linkedWindowId: undefined,
      ownerId: winner.ownerId || group.ownerId,
      label: winner.label || defaultAgentAvatarLabel(group.agentType),
    }
    winnerByKey.set(key, normalizedWinner)
    for (const avatar of group.avatars) remappedAvatarIds.set(avatar.id, normalizedWinner.id)
  }

  let changed = false
  const emittedSharedKeys = new Set<string>()
  const nextAvatars: AgentAvatar[] = []
  const nextTransforms: AgentAvatarTransformMap = { ...transforms }

  for (const avatar of avatars) {
    if (!isSharedAgentAvatarType(avatar.agentType)) {
      nextAvatars.push(avatar)
      continue
    }

    const key = sharedAgentAvatarGroupKey(avatar.agentType, avatar.ownerId)
    if (emittedSharedKeys.has(key)) {
      changed = true
      continue
    }

    emittedSharedKeys.add(key)
    const winner = winnerByKey.get(key)
    if (!winner) continue
    if (winner.id !== avatar.id || avatar.linkedWindowId || winner.label !== avatar.label) changed = true
    const folded = foldTransformIntoAgentAvatar(winner, nextTransforms[winner.id])
    if (folded.changed) changed = true
    if (Object.prototype.hasOwnProperty.call(nextTransforms, winner.id)) {
      delete nextTransforms[winner.id]
      changed = true
    }
    nextAvatars.push(folded.avatar)
  }

  const nextWindows = windows.map(window => {
    if (!isSharedAgentAvatarType(window.agentType)) {
      const remappedLinkedAvatarId = window.linkedAvatarId ? remappedAvatarIds.get(window.linkedAvatarId) : undefined
      if (remappedLinkedAvatarId && remappedLinkedAvatarId !== window.linkedAvatarId) {
        changed = true
        return { ...window, linkedAvatarId: remappedLinkedAvatarId }
      }
      return window
    }

    const winner = winnerByKey.get(sharedAgentAvatarGroupKey(window.agentType, window.ownerId))
    if (!winner) {
      if (window.linkedAvatarId && remappedAvatarIds.has(window.linkedAvatarId)) {
        changed = true
        return { ...window, linkedAvatarId: undefined }
      }
      return window
    }

    const remappedLinkedAvatarId = window.linkedAvatarId ? (remappedAvatarIds.get(window.linkedAvatarId) || window.linkedAvatarId) : winner.id
    if (remappedLinkedAvatarId !== window.linkedAvatarId) {
      changed = true
      return { ...window, linkedAvatarId: remappedLinkedAvatarId }
    }
    return window
  })

  for (const [avatarId, winnerId] of remappedAvatarIds.entries()) {
    if (avatarId === winnerId) continue
    if (Object.prototype.hasOwnProperty.call(nextTransforms, avatarId)) {
      delete nextTransforms[avatarId]
      changed = true
    }
  }

  const normalizedAvatarTransforms = normalizeAgentAvatarTransforms(nextAvatars, nextTransforms)
  if (normalizedAvatarTransforms.changed) changed = true

  return {
    windows: nextWindows,
    avatars: normalizedAvatarTransforms.avatars,
    transforms: changed ? normalizedAvatarTransforms.transforms : transforms,
    changed,
  }
}

// ─═̷─═̷─⏪ UNDO/REDO — Time travel for world edits ─═̷─═̷─⏪
// Full-snapshot approach: each command stores complete world state before + after.
// Simple, correct, no stale closures. ~50KB per snapshot × 20 max = ~2MB. Fine.
export interface WorldSnapshot {
  placedCatalogAssets: CatalogPlacement[]
  worldConjuredAssetIds: string[]
  craftedScenes: CraftedScene[]
  portalGates: PortalGate[]
  spatialWebObjects: SpatialWebObject[]
  paintStrokes: PaintStroke[]
  text3dObjects: Text3DObject[]
  transforms: Record<string, { position?: [number, number, number]; rotation?: [number, number, number]; scale?: [number, number, number] | number }>
  behaviors: Record<string, ObjectBehavior>
  groundPresetId: string
  groundTiles: Record<string, string>
  worldLights: WorldLight[]
  terrainParams: TerrainParams | null
  terrainHeights: number[]
}

export interface UndoCommand {
  label: string
  icon: string
  timestamp: number
  before: WorldSnapshot
  after: WorldSnapshot
}

const MAX_UNDO_STACK = 20
const DEFAULT_TERRAIN_BRUSH_INTENSITY = 1.5
const DEFAULT_TERRAIN_BRUSH_RADIUS = 3

function captureWorldSnapshot(state: { placedCatalogAssets: CatalogPlacement[]; worldConjuredAssetIds: string[]; craftedScenes: CraftedScene[]; portalGates: PortalGate[]; spatialWebObjects: SpatialWebObject[]; paintStrokes: PaintStroke[]; text3dObjects: Text3DObject[]; transforms: Record<string, any>; behaviors: Record<string, ObjectBehavior>; groundPresetId: string; groundTiles: Record<string, string>; worldLights: WorldLight[]; terrainParams: TerrainParams | null; terrainHeights: number[] }): WorldSnapshot {
  // Deep-clone the small structures (transforms, behaviors, etc.) but treat
  // paintStrokes + text3dObjects as immutable arrays — we never mutate
  // individual strokes after addPaintStroke; subsequent operations replace
  // the array. structuredClone'ing 20K-point strokes (240KB each) on every
  // unrelated withUndo call would freeze the UI.
  const cloned = structuredClone({
    placedCatalogAssets: state.placedCatalogAssets,
    worldConjuredAssetIds: state.worldConjuredAssetIds,
    craftedScenes: state.craftedScenes,
    portalGates: state.portalGates,
    spatialWebObjects: state.spatialWebObjects,
    transforms: state.transforms,
    behaviors: state.behaviors,
    groundPresetId: state.groundPresetId,
    groundTiles: state.groundTiles,
    worldLights: state.worldLights,
    terrainParams: state.terrainParams,
    terrainHeights: state.terrainHeights,
  })
  return {
    ...cloned,
    paintStrokes: state.paintStrokes.slice(),
    text3dObjects: state.text3dObjects.slice(),
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// STORE
// ═══════════════════════════════════════════════════════════════════════════════

interface WorldCommandAuthority {
  worldId: string
  sessionId: string
  canWrite: boolean
  connectedAt: number
}

interface RoomCommandSaveGuard {
  pending: Record<string, number>
  suppressFullSaveUntil: number
  legacyFallbackUntil: number
  /** Durable command ids rejected by the room (needing recovery) until a clean server snapshot reconciles this world. */
  unreconciledRejectedIds?: Record<string, true>
}

interface OasisState {

  // ─═̷─═̷─🧠 AI MODEL SETTINGS ─═̷─═̷─🧠
  craftModel: string                        // OpenRouter model ID for craft + terrain

  // ─═̷─═̷─🔥 REALM STATE ─═̷─═̷─🔥
  conjuredAssets: ConjuredAsset[]           // global asset registry (server-side)
  worldConjuredAssetIds: string[]           // which conjured assets are in THIS world
  craftedScenes: CraftedScene[]
  conjureVfxType: ConjureVfxType
  placedCatalogAssets: CatalogPlacement[]  // pre-made assets placed in THIS world
  portalGates: PortalGate[]                // persistent teleport gates placed in THIS world
  localPortalGates: PortalGate[]           // personal, client-only gates never saved to the world
  spatialWebObjects: SpatialWebObject[]    // spatial website primitives placed in THIS world
  paintStrokes: PaintStroke[]              // wizardry tubes/ribbons drawn in 3-space
  text3dObjects: Text3DObject[]            // extruded 3D text objects placed in 3-space
  /** Per-stroke playback state — { progress: 0..1, durationSec, startedAt } */
  paintStrokePlayback: Record<string, { progress: number; durationSec: number; startedAt: number; loop?: boolean }>

  // ─═̷─═̷─📖 SPELLBOOK / ARMED SPELL ─═̷─═̷─📖
  /** Spell selected from the spellbook. Drives PlayerVitalsHud display + combat cast routing. */
  selectedSpellId: SpellId | null

  // ─═̷─═̷─🎨 PAINT TOOL UI STATE ─═̷─═̷─🎨
  paintBrushPanelOpen: boolean
  /** Texture stretch for ground paint. 1 = each cell is 1m. 2/4/8 stretches the
   *  texture and pre-paints a larger footprint (every Nth cell, each rendered
   *  at NxN meters). Lets manual paint match the agent's set_ground_preset
   *  zoomed-out look. */
  paintBrushStretch: number
  text3dPanelOpen: boolean
  /** When true, a held-button is forcing paint mode (mobile or keyboard). */
  paintHeldActive: boolean
  paintBrushSettings: {
    color: string
    thickness: number
    shininess: number
    distance: number
    mode: '2d' | '3d'
    varyByVelocity: boolean
  }
  text3dSettings: {
    text: string
    fontId: string
    size: number
    depth: number
    color: string
    shininess: number
    toneBias: number
  }

  // ─═̷─═̷─🪄 PLACEMENT MODE + VFX ─═̷─═̷─🪄
  placementPending: PlacementPending | null   // what we're about to place (null = not in placement mode)
  placementVfxType: PlacementVfxType
  placementVfxDuration: number                // seconds, 0.5-4.5
  activePlacementVfx: ActivePlacementVfx[]    // currently playing VFX instances
  activeMarchOrderVfx: ActiveMarchOrderVfx[]  // right-click move-order markers
  agentMaterializations: Record<string, AgentMaterialization>
  activeObjectOverlay: ObjectHtmlOverlay | null

  // ─═̷─═̷─🌍 TERRAIN + WORLD STATE ─═̷─═̷─🌍
  terrainParams: TerrainParams | null
  terrainHeights: number[]
  terrainBrushPanelOpen: boolean
  terrainBrushMode: TerrainBrushMode
  /** Ground texture spell: paint here (paintbrush) or fill the whole ground from a click (fullpaint, the bucket). */
  groundTool: 'paintbrush' | 'fullpaint'
  /** Ground texture spell: the paintbrush erases instead of painting (phones have no right click). */
  groundErase: boolean
  setGroundTool: (tool: 'paintbrush' | 'fullpaint') => void
  setGroundErase: (erase: boolean) => void
  terrainBrushIntensity: number
  terrainBrushRadius: number
  terrainBrushDirection: TerrainBrushDirection
  groundPresetId: string                    // 'none', 'grass', 'sand', etc. (base/default ground)
  groundTiles: Record<string, string>       // sparse: "x,z" → presetId (painted tiles)
  paintMode: boolean
  paintBrushPresetId: string | null
  paintBrushSize: number                    // 1, 3, or 5
  selectedObjectId: string | null      // id of selected crafted scene or asset
  inspectedObjectId: string | null     // id of object with inspector open (double-click)
  transformMode: 'translate' | 'rotate' | 'scale'
  /** Settings > Controls: ring, arrows and double click for the fields, as before 1 Jan 2027 (lib/forge/old-handles.ts). */
  oldHandles: boolean
  transforms: Record<string, {        // object id → transform overrides (all fields optional for partial overrides)
    position?: [number, number, number]
    rotation?: [number, number, number]
    scale?: [number, number, number] | number
  }>
  behaviors: Record<string, ObjectBehavior>  // object id → movement/animation/label
  audioPlaybackScopes: Record<string, 'shared' | 'local'>
  localAudioBehaviors: Record<string, Partial<ObjectBehavior>>
  objectMeshStats: Record<string, import('../lib/conjure/types').ModelStats>  // ░▒▓ per-object mesh anatomy — extracted once when GLB loads ▓▒░
  worldLights: WorldLight[]            // per-world placeable light sources
  worldSkyBackground: string           // per-world sky preset ID; empty while a world is still loading
  worldAmbience: string                // the world's own ambience (src/lib/ambience.ts); '' = none set
  worldZoneStarts?: ZoneStart[]
  worldSpawn: WorldSpawn | null        // where a newcomer lands when nothing else places him (lib/world-spawn.ts)
  worldSpawnPending: boolean           // true while a room `spawn.set` command is waiting for server ack
  /** A place for every slide. Empty: this deck is the gallery, including every deck saved before places existed. */
  slidePlaces: SlidePlace[]
  /** Step length in seconds, 0 to 4. Kept with the deck when it has places. */
  slideTransitionSeconds: number
  /** Fly through, crossfade, or cut. Kept with the deck when it has places. */
  slideEffect: SlideEffect
  /** Which of the five worlds this deck is walked in. */
  slidePreset: WorldPresetId
  /** How the slides are lined up. `places` keeps each slide's own place. */
  slideAlignment: AlignmentId
  /** The five steps. Older saves still carry slideEffect as fly, fade, or cut. */
  slideTransition: TransitionId
  /** auto uses the preset's sky. A mood covers every slide. */
  slideSky: SkyMoodId
  /** How far every stand sits from its board. 1 is the line-up's own distance. */
  slideStandScale: number
  /** Places and board edits from before a line-up. Choosing Places puts them back. Null while the deck is on Places. */
  slideAuthored: AuthoredDeck | null
  setSlideTransitionSeconds: (seconds: number) => void
  setSlideStandScale: (scale: number) => void
  setSlideEffect: (effect: SlideEffect) => void
  setSlidePreset: (preset: WorldPresetId) => void
  setSlideAlignment: (alignment: AlignmentId) => void
  setSlideTransition: (transition: TransitionId) => void
  setSlideSky: (sky: SkyMoodId) => void
  setSlideCompanion: (slideKey: string, companion?: SlideCompanion) => boolean
  replaceSlideDeck: (placements: CatalogPlacement[], places: SlidePlace[], ids?: Record<string, string>) => void
  /** The deck from just before a delete, back again. False when it was edited since. */
  undoSlideDelete: (before: DeckBefore<CatalogPlacement>, after: readonly string[]) => boolean
  activeWorldId: string
  worldRegistry: WorldMeta[]
  /** The objects in this store came from a room (an Online World, or the host's world on a guest page). Set in the same step
   *  as the objects, so it holds from one online world to the next and through Go Local until local content replaces them.
   *  activeWorldId stays the local world's id all that time: whatever the page builds for one certain local world (Portal
   *  Zero's export button, a personal portal, the Mindcraft gallery) asks here too. */
  _worldFromRoom: boolean
  _worldReady: boolean               // ░▒▓ GUARD: true after first successful world load ▓▒░
  _loadedObjectCount: number         // ░▒▓ SANITY CHECK: object count at load time — blocks catastrophic overwrites ▓▒░
  _realtimeChannel: RemoteSubscription | null  // ░▒▓ remote event subscription handle for cleanup ▓▒░
  _isReceivingRemoteUpdate: boolean  // ░▒▓ true while applying remote payload — prevents save loop ▓▒░
  _worldLoadedAt: string | null       // savedAt from the last snapshot load/save; sent as full-save precondition
  _worldCommandAuthority: WorldCommandAuthority | null
  _lastRoomSnapshotRevision: number
  _roomCommandSaveGuards: Record<string, RoomCommandSaveGuard>
  setWorldCommandAuthority: (authority: WorldCommandAuthority | null) => void
  markWorldCommandSubmitted: (worldId: string, commandId: string, kind?: WorldCommandKind) => void
  markWorldCommandSettled: (worldId: string, commandId: string, outcome: 'accepted' | 'rejected' | 'superseded' | 'legacy', kind?: WorldCommandKind) => void
  applyRoomWorldSnapshot: (worldId: string, state: WorldState, options?: { revision?: number; reason?: string }) => void

  // ─═̷─═̷─📋 MINDCRAFT 3D — mission map selected mission ─═̷─═̷─📋

  // ─═̷─═̷─🧑 AVATAR — RPM 3D avatar ─═̷─═̷─🧑
  avatar3dUrl: string | null

  // ─═̷─═̷─🖼️ IMAGINE — text-to-image gallery ─═̷─═̷─🖼️
  generatedImages: GeneratedImage[]
  customGroundPresets: import('../lib/forge/ground-textures').GroundPreset[]
  addGeneratedImage: (image: GeneratedImage) => void
  removeGeneratedImage: (id: string) => void
  addCustomGroundPreset: (preset: import('../lib/forge/ground-textures').GroundPreset) => void

  // ─═̷─═̷─👁️ VIEW MODE — read-only access to other users' worlds ─═̷─═̷─👁️
  isViewMode: boolean
  viewingWorldMeta: ViewingWorldMeta | null
  /** True when viewing an open-build world - editing tools stay enabled */
  isViewModeEditable: boolean
  /** The world ID being viewed (needed for saving open-build worlds) */
  viewingWorldId: string | null

  // ─═̷─═̷─🪟 PANEL Z-ORDERING — last clicked = highest z-index ─═̷─═̷─🪟
  _panelZLayers: number
  _panelZCounter: number
  _panelZMap: Record<string, number>
  bringPanelToFront: (panelName: string) => void
  getPanelZIndex: (panelName: string, defaultZ: number) => number

  // ─═̷─═̷─🏘 AGENT ENGINE — Claude Code agents for the village (slices/agentEngineSlice.ts) ─═̷─═̷─🏘
  agentEngine: AgentEngineSlice['agentEngine']
  agentEngineDispatch: AgentEngineSlice['agentEngineDispatch']

  // ─═̷─═̷─⚙️ SETTINGS ACTIONS ─═̷─═̷─⚙️
  setCraftModel: (model: string) => void

  // ─═̷─═̷─🔥 REALM ACTIONS ─═̷─═̷─🔥
  setConjuredAssets: (assets: ConjuredAsset[]) => void
  addConjuredAsset: (asset: ConjuredAsset) => void
  updateConjuredAsset: (id: string, updates: Partial<ConjuredAsset>) => void
  removeConjuredAsset: (id: string) => void
  placeConjuredAssetInWorld: (assetId: string) => void
  removeConjuredAssetFromWorld: (assetId: string) => void
  /** `library: false` keeps a copy of a scene that is already in the library, or ships with the Oasis, out of it. */
  addCraftedScene: (scene: CraftedScene, options?: { library?: boolean; restore?: boolean; effect?: boolean }) => void
  removeCraftedScene: (id: string) => void
  /** May this page change the world it shows (a Collab Room guest never; a hosted world without metadata fails closed). */
  canWriteCurrentWorld: () => boolean
  updateCraftedScene: (id: string, updates: Partial<CraftedScene>) => void
  applyRemoteCraftedScene: (scene: CraftedScene) => void
  applyRemoteCraftedSceneUpdate: (id: string, updates: Partial<CraftedScene>) => void
  setConjureVfxType: (type: ConjureVfxType) => void
  removeCatalogAsset: (id: string) => void
  applyRemoteCatalogPlacement: (placement: CatalogPlacement) => void
  applyRemoteCatalogUpdate: (id: string, updates: Partial<CatalogPlacement>) => void
  applyRemoteCatalogRemoval: (id: string) => void
  applyRemoteSpatialWebObject: (object: SpatialWebObject) => void
  applyRemoteSpatialWebUpdate: (id: string, updates: Partial<SpatialWebObject>) => void
  applyRemoteSpatialWebValue: (payload: { id: string; value: SpatialWebValue; event?: SpatialWebEventName; lastInteractionAt?: string; interactionCount?: number; statusMessage?: string; errorMessage?: string }) => void
  placePortalGateAt: (args: {
    variant: PortalGateVariant
    label?: string
    action?: PortalAction
    targetWorldId?: string
    targetWorldName?: string
    direction?: 'one-way' | 'two-way'
    position: [number, number, number]
    rotationY?: number
  }) => string
  removePortalGate: (id: string) => void
  updatePortalGate: (id: string, updates: Partial<PortalGate>) => void
  addLocalPortalGate: (gate: PortalGate) => void
  removeLocalPortalGate: (id: string) => void

  // ─═̷─═̷─🪄 PLACEMENT + VFX ACTIONS ─═̷─═̷─🪄
  enterPlacementMode: (pending: PlacementPending) => void
  cancelPlacement: () => void
  placeCatalogAssetAt: PlacementSlice['placeCatalogAssetAt']
  placeImageAt: PlacementSlice['placeImageAt']
  placeVideoAt: PlacementSlice['placeVideoAt']
  updateCatalogPlacement: (id: string, updates: Partial<import('../lib/conjure/types').CatalogPlacement>) => void
  placeLibrarySceneAt: (sceneId: string, position: [number, number, number]) => void
  setPlacementVfxType: (type: PlacementVfxType) => void
  setPlacementVfxDuration: (duration: number) => void
  spawnPlacementVfx: (position: [number, number, number], typeOverride?: PlacementVfxType, options?: { duration?: number; silent?: boolean }) => void
  removePlacementVfx: (id: string) => void
  openObjectOverlay: (overlay: ObjectHtmlOverlay) => void
  closeObjectOverlay: () => void
  interactObject: (id: string) => Promise<void>
  startAgentMaterialization: (objectId: string) => void
  revealAgentMaterialization: (objectId: string) => void
  clearAgentMaterialization: (objectId: string) => void
  spawnMarchOrderVfx: (position: [number, number, number]) => void
  removeMarchOrderVfx: (id: string) => void
  previewPlacementSpell: (type: PlacementVfxType) => void
  conjurePreview: { type: ConjureVfxType; startedAt: number } | null
  startConjurePreview: (type: ConjureVfxType) => void
  clearConjurePreview: () => void

  // ─═̷─═̷─🔮 CRAFTING VFX — LLM generation in progress ─═̷─═̷─🔮
  craftingInProgress: boolean
  craftingPrompt: string | null
  /** Where the craft being made stands (its scene's position), so the conjuring effect surrounds it. */
  craftingPosition: [number, number, number] | null
  setCraftingState: (inProgress: boolean, prompt?: string | null, position?: [number, number, number] | null) => void

  // ─═̷─═̷─📚 SCENE LIBRARY ─═̷─═̷─📚
  sceneLibrary: CraftedScene[]
  deleteFromLibrary: (sceneId: string) => void

  // ─═̷─═̷─🌍 TERRAIN + WORLD ACTIONS ─═̷─═̷─🌍
  setTerrainParams: (params: TerrainParams | null) => void
  setTerrainBrushPanelOpen: (open: boolean) => void
  setTerrainBrushMode: (mode: TerrainBrushMode) => void
  setTerrainBrushIntensity: (intensity: number) => void
  setTerrainBrushRadius: (radius: number) => void
  setTerrainBrushDirection: (direction: TerrainBrushDirection) => void
  sculptTerrainAt: (x: number, z: number, deltaSeconds: number) => void
  /** Sends the brush time not sent yet (a stroke ended). */
  flushTerrainBrushBroadcast: () => void
  applyRemoteTerrainBrush: (x: number, z: number, radius: number, intensity: number, direction: TerrainBrushDirection, deltaSeconds: number) => void
  resetTerrainHeights: () => void
  applyRemoteTerrainReset: () => void
  setGroundPreset: (presetId: string) => void
  applyRemoteGroundChange: (presetId: string) => void
  enterPaintMode: (presetId: string) => void
  exitPaintMode: () => void
  setPaintBrushSize: (size: number) => void
  paintGroundArea: (cx: number, cz: number) => void
  eraseGroundTile: (x: number, z: number) => void
  clearAllGroundTiles: () => void
  applyRemoteGroundPaint: (cx: number, cz: number, presetId: string, size: number, stretch: number) => void
  applyRemoteGroundTileErase: (x: number, z: number) => void
  applyRemoteGroundTilesClear: () => void
  selectObject: (id: string | null) => void
  setInspectedObject: (id: string | null) => void
  setTransformMode: (mode: 'translate' | 'rotate' | 'scale') => void
  setObjectTransform: (id: string, transform: { position: [number, number, number]; rotation?: [number, number, number]; scale?: [number, number, number] | number }) => void
  applyRemoteObjectTransform: (id: string, transform: { position: [number, number, number]; rotation?: [number, number, number]; scale?: [number, number, number] | number }) => void
  setAgentAvatarTransform: (id: string, transform: { position: [number, number, number]; rotation?: [number, number, number]; scale?: [number, number, number] | number }) => void
  setObjectBehavior: (id: string, behavior: Partial<ObjectBehavior>) => void
  applyRemoteObjectBehavior: (id: string, updates: Partial<ObjectBehavior>) => void
  setAudioPlaybackScope: (id: string, scope: 'shared' | 'local') => void
  setAudioPlaybackBehavior: (id: string, behavior: Partial<Pick<ObjectBehavior, 'audioState' | 'audioMuted' | 'audioLoop' | 'audioVolume' | 'audioMaxDistance' | 'audioPlaybackId' | 'audioStartedAt' | 'audioUpdatedAt'>>) => void
  placeSpatialWebObjectAt: (object: SpatialWebObject, position: [number, number, number]) => void
  updateSpatialWebObject: (id: string, updates: Partial<SpatialWebObject>) => void
  setSpatialWebObjectValue: (id: string, value: SpatialWebValue) => void
  /** `value`: a select set straight to one of its own options (a click on a Studio drum's neighbour); else it turns on. */
  interactSpatialWebObject: (id: string, event?: SpatialWebEventName, value?: SpatialWebValue) => Promise<void>
  removeSpatialWebObject: (id: string) => void
  // ─═̷─═̷─🎨 PAINT STROKE ACTIONS ─═̷─═̷─🎨
  addPaintStroke: (stroke: PaintStroke) => void
  updatePaintStroke: (id: string, updates: Partial<Pick<PaintStroke, 'color' | 'thickness' | 'shininess' | 'mode' | 'varyByVelocity' | 'playbackLoop'>>) => void
  removePaintStroke: (id: string) => void
  applyRemotePaintStroke: (stroke: PaintStroke) => void
  applyRemotePaintStrokeUpdated: (id: string, updates: Partial<Pick<PaintStroke, 'color' | 'thickness' | 'shininess' | 'mode' | 'varyByVelocity' | 'playbackLoop'>>) => void
  applyRemotePaintStrokeRemoval: (id: string) => void
  /** Start a playback animation for a stroke; previous state for that id is replaced. */
  playPaintStroke: (id: string, durationSec: number, loop?: boolean) => void
  /** Update animated progress for a stroke (called from a useFrame loop). */
  setPaintStrokePlaybackProgress: (id: string, progress: number) => void
  /** Stop/clear a paint stroke playback state. */
  stopPaintStrokePlayback: (id: string) => void
  // ─═̷─═̷─📜 TEXT 3D ACTIONS ─═̷─═̷─📜
  addText3dObject: (object: Text3DObject) => void
  updateText3dObject: (id: string, updates: Partial<Text3DObject>) => void
  removeText3dObject: (id: string) => void
  applyRemoteText3dAdded: (object: Text3DObject) => void
  applyRemoteText3dUpdated: (id: string, updates: Partial<Text3DObject>) => void
  applyRemoteText3dRemoved: (id: string) => void
  // ─═̷─═̷─📖 SPELLBOOK ACTIONS ─═̷─═̷─📖
  setSelectedSpellId: (id: SpellId | null) => void

  // ─═̷─═̷─🎨 PAINT TOOL UI ACTIONS ─═̷─═̷─🎨
  setPaintBrushPanelOpen: (open: boolean) => void
  setPaintBrushStretch: (stretch: number) => void
  setText3dPanelOpen: (open: boolean) => void
  setPaintHeldActive: (active: boolean) => void
  updatePaintBrushSettings: (updates: Partial<OasisState['paintBrushSettings']>) => void
  updateText3dSettings: (updates: Partial<OasisState['text3dSettings']>) => void
  setObjectMeshStats: (id: string, stats: import('../lib/conjure/types').ModelStats) => void
  /** RTS-style: send selected object to a target position */
  setMoveTarget: (id: string, target: [number, number, number]) => void
  /** Clear moveTarget when object arrives */
  clearMoveTarget: (id: string) => void
  // ─═̷─═̷─🌅 SKY ACTION ─═̷─═̷─🌅
  setWorldSkyBackground: (id: string) => void
  /** The world's own ambience ('off' | 'wind' | 'birds' | 'drone'); saved with the world like its sky. */
  setWorldAmbience: (id: string) => void
  /** Set or clear where visitors arrive in this world (lib/world-spawn.ts). Returns false if refused or invalid. */
  setWorldSpawn: (spawn: WorldSpawn | null, options?: { notify?: boolean }) => boolean
  applyRemoteSpawnChange: (spawn: WorldSpawn | null) => void
  applyRemoteSkyChange: (skyBackgroundId: string) => void
  // ─═̷─═̷─💡 LIGHT ACTIONS ─═̷─═̷─💡
  addWorldLight: (type: WorldLightType) => void
  applyRemoteLightAdded: (light: WorldLight) => void
  applyRemoteLightRemoved: (id: string) => void
  applyRemoteLightUpdated: (id: string, updates: Partial<WorldLight>) => void
  /** Place a point or spot light at a specific world position (called from PlacementOverlay click). */
  placeLightAt: (type: 'point' | 'spot', position: [number, number, number]) => void
  removeWorldLight: (id: string) => void
  updateWorldLight: (id: string, updates: Partial<WorldLight>) => void
  setWorldLightTransform: (id: string, position: [number, number, number]) => void

  loadWorldState: (options?: { silent?: boolean; remote?: boolean; restoreFromOnline?: boolean }) => void
  saveWorldState: () => void
  /** saveWorldState sent at once: answers with the server's answer for the world on screen (null: refused here, or no answer). */
  saveWorldNow: () => Promise<SaveWorldResponse | null>
  switchWorld: (worldId: string) => void
  createNewWorld: (name: string, icon?: string) => string   // returns new world id
  /** `onRefused` hears why, in words a person can use, when the server gave them. */
  deleteWorldById: (worldId: string, onRefused?: (why: string) => void) => Promise<boolean>
  /** The room says that the world this page stands in was deleted by its maker: say so and go to the first world. */
  leaveDeletedWorld: (worldId: string) => void
  refreshWorldRegistry: () => Promise<void>
  exportCurrentWorld: () => Promise<string | null>
  importWorldFromJson: (json: string) => Promise<string | null>  // returns new world id or null
  initWorlds: () => Promise<void>                                // hydrate registry + scene library on mount
  setAvatar3dUrl: (url: string | null) => void
  enterViewMode: (worldId: string, allowEdit?: boolean) => void   // load a public world (allowEdit=false for anonymous)
  exitViewMode: () => void                                       // return to user's own world

  // ─═̷─═̷─💻 3D AGENT WINDOWS — placeable Claude Code / Merlin / DevCraft in-world ─═̷─═̷─💻
  placedAgentWindows: AgentWindow[]
  placedAgentAvatars: AgentAvatar[]
  liveAgentAvatarAudio: Record<string, AgentAvatarAudioState>
  agentActivity: Record<string, AgentActivity>
  focusedAgentWindowId: string | null       // when set, camera locks to fill viewport with this window
  focusedImageId: string | null             // when set, camera locks to fill viewport with this image
  _preFocusCameraState: { position: [number, number, number]; target: [number, number, number] } | null
  addAgentWindow: (window: AgentWindow) => void
  removeAgentWindow: (id: string) => void
  removeAgentAvatar: (id: string) => void
  updateAgentWindow: (id: string, partial: Partial<AgentWindow>) => void
  setAgentWindowAnchorMode: (id: string, anchorMode: LinkedWindowAnchorMode) => void
  assignAvatarToAgentWindow: (windowId: string, avatarUrl: string | null) => string | null
  assignSharedAgentAvatar: (agentType: AgentAvatarType, avatarUrl: string | null, options?: { preferredWindowId?: string | null }) => string | null
  assignHermesAvatar: (avatarUrl: string | null) => string | null
  assignMerlinAvatar: (avatarUrl: string | null) => string | null
  setAgentAvatarAudio: (avatarId: string, audio: AgentAvatarAudioState | null) => void
  startAgentWork: (agentKey: string, runId: string, sessionId?: string) => void
  setAgentWorkTool: (agentKey: string, runId: string, activeTool: string | null) => void
  finishAgentWork: (agentKey: string, runId: string) => void
  failAgentWork: (agentKey: string, runId: string) => void
  focusAgentWindow: (id: string | null) => void
  focusImage: (id: string | null) => void
  navigateAgentWindow: (direction: 1 | -1) => void
  navigateSlide: (direction: 1 | -1) => void

  // ─═̷─═̷─⏪ UNDO/REDO ─═̷─═̷─⏪
  undoStack: UndoCommand[]
  redoStack: UndoCommand[]
  _undoBatch: { label: string; icon: string; before: WorldSnapshot } | null
  _isUndoRedoing: boolean
  undo: () => void
  redo: () => void
  beginUndoBatch: (label: string, icon: string) => void
  commitUndoBatch: () => void
  /** Clears undoStack, redoStack, and any open drag/paint batch (called across Online World / Collab guest borders). */
  clearUndoHistory: () => void
}

/** Forms whose Send is in flight (see interactSpatialWebObject). */
const sendingFormIds = new Set<string>()

/** A form's answers are frozen while its Send is in flight and once it was sent (Merge Kid, 14 Dec): nothing writes a field then. */
function formAnswersFrozen(objects: ReadonlyArray<SpatialWebObject>, formId: string | undefined): boolean {
  if (!formId) return false
  if (sendingFormIds.has(formId)) return true
  return objects.some(entry => entry.formId === formId && entry.action?.type === 'submit_form' && Boolean(entry.submittedAt))
}

// Identity of the latest enterViewMode request: two reads of the same world id must not be told apart by the id alone.
let viewModeRequestSeq = 0

function mergeUndoItems<T extends { id: string }>(current: T[], from: T[], to: T[]): T[] {
  if (from === to) return current
  if (current === from) return to
  const fromById = new Map(from.map(item => [item.id, item]))
  const restoredIds = new Set(to.map(item => item.id))
  const currentById = new Map(current.map(item => [item.id, item]))
  const next: T[] = []
  // Restore snapshot order, retaining peer removals and edits outside the command.
  for (const target of to) {
    const prev = fromById.get(target.id)
    const cur = currentById.get(target.id)
    if (!prev) {
      next.push(cur ?? target)
      continue
    }
    if (!cur) continue
    if (prev === target || JSON.stringify(prev) === JSON.stringify(target)) {
      next.push(cur)
      continue
    }
    const merged = { ...cur } as Record<string, unknown>
    for (const key of new Set([...Object.keys(prev), ...Object.keys(target)])) {
      const pv = (prev as Record<string, unknown>)[key]
      const tv = (target as Record<string, unknown>)[key]
      if (JSON.stringify(pv ?? null) !== JSON.stringify(tv ?? null)) {
        if (tv === undefined) delete merged[key]
        else merged[key] = tv
      }
    }
    next.push(merged as T)
  }
  for (const cur of current) {
    if (!fromById.has(cur.id) && !restoredIds.has(cur.id)) next.push(cur)
  }
  return next
}

export const useOasisStore = create<OasisState>((set, get, api) => {
  // Expose store to CDP MCP for player tests
  if (typeof window !== 'undefined') {
    (window as unknown as Record<string, unknown>).__OASIS_STORE__ = { getState: () => get(), setState: set }
  }

  // ░▒▓ withUndo — wraps any world-mutating action with undo snapshot capture ▓▒░
  const withUndo = (label: string, icon: string, fn: () => void, options?: { restore?: boolean }) => {
    if (get()._isUndoRedoing) { fn(); return }
    const before = captureWorldSnapshot(get())
    fn()
    const after = captureWorldSnapshot(get())
    // What this visitor builds in the plaza that is swept every night, for "Keep it" (lib/keep/keep-it.ts).
    const worldId = get().viewingWorldId || get().activeWorldId
    // Restoring an object after a refused pick-up does not make the visitor its author.
    if (!options?.restore && isSweptWorld(worldId)) noteBuilt(addedIds(before, after), worldId, after)
    // The batch owns history. Keep per-action attribution above for shared builds.
    if (get()._undoBatch) return
    set(state => ({
      undoStack: [...state.undoStack, { label, icon, timestamp: Date.now(), before, after }].slice(-MAX_UNDO_STACK),
      redoStack: [],  // new action clears redo stack
    }))
  }

  const canWriteCurrentWorld = () => {
    // A Collab Room guest only watches the host's world (and whatever world its page stood in before): no local edit.
    if (isCollabGuest()) return false
    // Online Oasis v1: editing inside an Online World follows the server's canEdit flag (local oasis.db saves stay fenced).
    if (isCollabOnlineWorld()) return collabOnlineWorldCanEdit()
    const state = get()
    if (state.isViewMode) return state.isViewModeEditable
    const meta = state.worldRegistry.find(world => world.id === state.activeWorldId)
    if (meta) return meta.canWrite === true
    // Before registry metadata exists, local dev/tests stay permissive. Hosted
    // sessions fail closed because the server-side world allowlist is the owner
    // of write permission.
    const mode = typeof window !== 'undefined'
      ? window.__oasisModeFallback
      : (typeof process !== 'undefined' ? process.env.NEXT_PUBLIC_OASIS_MODE : undefined)
    return mode !== 'hosted' && state.worldRegistry.length === 0
  }

  const currentLoadedWorldId = () => {
    const state = get()
    return state.viewingWorldId || state.activeWorldId
  }

  const derivePersonalPortalPosition = (
    object: SpatialWebObject,
    fallbackPosition: [number, number, number],
  ): [number, number, number] => {
    const transform = get().transforms[object.id]
    const rotation = transform?.rotation || object.rotation
    const yaw = Array.isArray(rotation) && Number.isFinite(rotation[1]) ? rotation[1] : 0
    const distance = object.visualStyle === 'google-form-altar' ? 4.25 : 3.25
    return [
      fallbackPosition[0] - Math.sin(yaw) * distance,
      0,
      fallbackPosition[2] - Math.cos(yaw) * distance,
    ]
  }

  const spatialObjectBelongsToGoogleForm = (object?: SpatialWebObject | null) => {
    return spatialObjectBelongsToGoogleFormSubmit(object, get().spatialWebObjects)
  }

  const hasUnreconciledRejectedCommand = (worldId = currentLoadedWorldId()) => {
    if (!worldId) return false
    if (hasRetryingRejectedWorldCommand(worldId)) return true
    const ids = get()._roomCommandSaveGuards[worldId]?.unreconciledRejectedIds
    return Boolean(ids && Object.keys(ids).length > 0)
  }

  const clearUnreconciledRejectionInGuards = (
    guards: Record<string, RoomCommandSaveGuard>,
    worldId: string | null | undefined,
  ): Record<string, RoomCommandSaveGuard> => {
    if (!worldId) return guards
    clearRetryingRejectedForWorld(worldId)
    const existing = guards[worldId]
    if (!existing?.unreconciledRejectedIds || Object.keys(existing.unreconciledRejectedIds).length === 0) return guards
    return {
      ...guards,
      [worldId]: {
        ...existing,
        unreconciledRejectedIds: undefined,
      },
    }
  }

  const shouldSkipFullSaveForRoomCommandAuthority = () => {
    const state = get()
    const worldId = currentLoadedWorldId()
    const authority = state._worldCommandAuthority
    if (!authority || authority.worldId !== worldId || !authority.canWrite) return false
    const guard = state._roomCommandSaveGuards[worldId]
    if (!guard) return false
    const now = Date.now()
    if (guard.legacyFallbackUntil > now) return false
    const hasPending = Object.values(guard.pending).some(expiresAt => expiresAt > now)
    return hasPending || guard.suppressFullSaveUntil > now
  }

  // A refused save that no tool event caught up with: the world loaded again after this long (see handleWorldSaveResult).
  const CONFLICT_RELOAD_MS = 2500
  // ░▒▓ Which load a save belongs to ▓▒░ (Merge Kid's hold on 1acc5352, Merge Goat's rule, 19 Dec). Every load that puts
  // a world's content on screen (his world, a visit, a room snapshot, a new world, leaving a visit) starts a new line. A
  // save's answer moves the loaded time, and a visit's acknowledged copy, only for the line that sent it: a late answer
  // from the world he left, or from his own world while a visit is open, used to stamp its time on what is on screen.
  let contentLine = 0
  // What the saves of one load still need after it has left the screen. Its pending callbacks hold it and nothing else
  // does, so its copies of the world are let go once they have run or their save was dropped (Hacker 1920, Kid 5321).
  type LoadSaves = {
    conflictReloadTimer?: ReturnType<typeof setTimeout>
    // What a merge put on top of its read (readUnderRefusedScreen) and no save has stored yet: that read as the screen
    // shows it, and how often its save has been refused since. Each load keeps its own until a save of it is stored: a
    // recovery in the next world must not take the word owed for the one he left (Merge Kid 5318, Hacker 1916).
    unsaved?: { base: NonNullable<SentWorld>; conflicts: number }
    // What the server is known to hold of a load merged that way: the read it went over, then each save of it the server
    // stored. After he leaves, a refused save of that load is lost work only if it carried something else (Hacker 1918).
    heldByServer?: NonNullable<SentWorld>
    // Merged again where it stood: what it still had on its way is carried by the load after it, so its refusal is not a
    // world he left.
    mergedAgain?: boolean
    // One notice for each load he left, however many of its saves are refused.
    toldLeft?: boolean
    // Its save on leaving failed while it was still on screen (the next world was loading): told once it has left.
    lostOnLeaving?: boolean
    // Its changes that did not reach the Oasis, from the first failed save on, and once `shown` the card "not saved yet"
    // that stands for them, with a key of its own and the world's name: whatever becomes of those changes takes this
    // card's place and no other's (Merge Kid 5973: a late answer for home replaced the visit's card).
    card?: { key: string; worldId: string; world: string; shown?: boolean }
    // What the server will hold in the end, against what he last made (Merge Kid 5979, 5980, 5984). `edited`: a change no
    // save holds yet. `last`: the newest save made, or his last world once the load has ended. `out`: the newest save on
    // its way that nothing drops any more. `stored`: what the server holds for certain: its last answer, until a save of
    // another world fails, which it may have taken with only the answer lost (Merge Goat 5985). While one is on its way,
    // nothing is settled: it can still land over what is stored.
    edited?: boolean
    last?: NonNullable<SentWorld>
    out?: NonNullable<SentWorld>
    stored?: NonNullable<SentWorld>
  }
  let load: LoadSaves = {}
  let cardsShown = 0
  let capturingSpawnCommand: { worldId: string; commandId: string | null } | null = null
  let pendingSpawnCommand: {
    id: string
    worldId: string
    prevSpawn: WorldSpawn | null
    nextSpawn: WorldSpawn | null
    notice: string | null
  } | null = null
  const clearPendingSpawnCommand = () => {
    pendingSpawnCommand = null
    if (get().worldSpawnPending) set({ worldSpawnPending: false })
  }
  const newLine = <T,>(loadedAt: T): T => { cancelDelayedWorldSave(); clearPendingSpawnCommand(); if (load.lostOnLeaving && !load.out) tellLeftUnreached(load); else settleCardAtEnd(load); contentLine += 1; load = {}; return loadedAt }
  // A hand on this page emptied the world, in which load. Only that load's saves may say "cleared"; an empty state from
  // anywhere else (a bad load, a stale page) goes without, and the server keeps the world it has. The mark ends as soon
  // as the world holds something again, however that came, and once the server has taken the clear.
  let clearedByHand: { line: number } | null = null
  const countOnScreen = () => {
    const s = get()
    return countWorldContent({
      terrain: s.terrainParams, terrainHeights: s.terrainHeights, groundTiles: s.groundTiles, craftedScenes: s.craftedScenes,
      conjuredAssetIds: s.worldConjuredAssetIds, catalogPlacements: s.placedCatalogAssets, portalGates: s.portalGates,
      spatialWebObjects: s.spatialWebObjects, paintStrokes: s.paintStrokes, text3dObjects: s.text3dObjects,
      lights: s.worldLights, agentWindows: s.placedAgentWindows, agentAvatars: s.placedAgentAvatars, zoneStarts: s.worldZoneStarts,
    })
  }
  api.subscribe(() => { if (clearedByHand && countOnScreen() > 0) clearedByHand = null })
  /** Every change a person makes that can take something out of the world goes through here. */
  const byHand = <T,>(change: () => T): T => {
    const held = countOnScreen()
    const result = change()
    const holds = countOnScreen()
    if (holds > 0) clearedByHand = null
    else if (held > 0) clearedByHand = { line: contentLine }
    return result
  }
  /** The mark a save of `saved` carries: only for the emptiness a hand made in this load. */
  const clearMarkFor = (saved: Parameters<typeof countWorldContent>[0]) =>
    clearedByHand?.line === contentLine && countWorldContent(saved) === 0 ? clearedByHand : null
  /** The server stored a save with this mark: that clear is done. A later clear has its own mark and keeps it. */
  const noteClearTaken = (mark: { line: number } | null, result: SaveWorldResponse | null) => {
    if (result?.saved && mark && clearedByHand === mark) clearedByHand = null
  }
  const scheduleSave = () => {
    if ((get().isViewMode && !get().isViewModeEditable) || !canWriteCurrentWorld() || isCollabWorldFenced() || !get()._worldReady || shouldSkipFullSaveForRoomCommandAuthority() || hasUnreconciledRejectedCommand()) return
    const line = contentLine
    load.edited = true
    const fire = () => {
      if (contentLine !== line) return
      if (get()._isReceivingRemoteUpdate) {
        // Remote event or silent refresh is still active on this same load line: wait another 100 ms instead of dropping the edit (Kid 4621 / Goat 4622 / Hacker 1563).
        scheduleDelayedWorldSave(fire, 100)
        return
      }
      get().saveWorldState()
    }
    scheduleDelayedWorldSave(fire, 100)
  }
  type SentWorld = Parameters<typeof putNewerOnTop>[2] | undefined
  const tellWorld = (message: string, tone: 'info' | 'warn', more: { sticky?: boolean; about?: string; replaces?: string } = {}) => {
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('oasis:notice', { detail: { message, tone, ...more } }))
  }
  /** What is known now about a load's unsaved changes, in place of its card. The card is settled with it. */
  const inPlaceOfCard = (saves: LoadSaves) => {
    const replaces = saves.card?.key
    saves.card = undefined
    return replaces ? { replaces } : {}
  }
  const tellCardSaved = (saves: LoadSaves) => {
    if (!saves.card?.shown) { saves.card = undefined; return }
    const where = saves === load ? '' : ` in ${saves.card.world || 'the world you just left'}`
    tellWorld(`The Oasis is back, and your changes${where} are saved.`, 'info', inPlaceOfCard(saves))
  }
  const tellCardLost = (saves: LoadSaves) => {
    if (saves.card) tellWorld(`Your last changes${saves.card.world ? ` in ${saves.card.world}` : ''} were not saved.`, 'warn', inPlaceOfCard(saves))
  }
  const sameWorld = (a: SentWorld, b: SentWorld) => !!a && !!b && (a === b || asText(a) === asText(b))
  const noteUnanswered = (saves: LoadSaves, sent: SentWorld) => { if (!sameWorld(saves.stored, sent)) saves.stored = undefined }
  // The load on screen ends with a change that never reached the Oasis. A save on its way answers for it, if it holds that
  // change or can still land over it; else it is known now: stored, or lost (a reload that drops a change still waiting, a
  // world that could not be saved on leaving). Told also after one failed save, before any card (Merge Goat 5975).
  const settleCardAtEnd = (saves: LoadSaves) => {
    if (!saves.card) return
    if (saves.edited) saves.last = worldSnapshotOf(get())
    saves.edited = false
    const isStored = sameWorld(saves.stored, saves.last)
    if (saves.out && (isStored || sameWorld(saves.out, saves.last))) return
    if (isStored) tellCardSaved(saves)
    else tellCardLost(saves)
  }
  const newCard = (): NonNullable<LoadSaves['card']> => {
    const { isViewMode, viewingWorldMeta, worldRegistry } = get()
    const worldId = currentLoadedWorldId() ?? ''
    const name = isViewMode ? viewingWorldMeta?.name : worldRegistry.find(world => world.id === worldId)?.name
    return { key: `world-save-${++cardsShown}`, worldId, world: name ? `"${name}"` : '' }
  }
  const noteStored = (saves: LoadSaves, result: SaveWorldResponse | null, sent?: SentWorld) => {
    const wasOut = !!sent && saves.out === sent
    if (wasOut) saves.out = undefined
    if (!result?.saved) return
    saves.stored = sent
    // On screen the newest save answers for itself; after it, his last world is held against what was stored last.
    if (saves === load) { if (!saves.edited && sent === saves.last) tellCardSaved(saves) }
    else if (wasOut && saves.card) { if (sameWorld(sent, saves.last)) tellCardSaved(saves); else tellCardLost(saves) }
    saves.unsaved = undefined
    if (sent && saves.heldByServer) saves.heldByServer = sent
  }
  // One text for one world, whatever order its keys came in; a craft still starting is not part of it.
  const asText = (world: NonNullable<SentWorld>) => JSON.stringify(
    { ...world, craftedScenes: ((world.craftedScenes ?? []) as { objects: unknown[] }[]).filter(scene => scene.objects.length > 0) },
    (_key, value) => value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value,
  )
  /** Whether that save carried what the server does not hold; undefined for a load never merged again. */
  const carriedMore = (saves: LoadSaves, sent?: SentWorld) => (saves.heldByServer && sent ? asText(sent) !== asText(saves.heldByServer) : undefined)
  // Called while `line` is the load on screen: the callback keeps that load's record for an answer that comes later.
  const resultOfLine = (line: number, mark: { line: number } | null = null, sent?: SentWorld) => {
    const saves = load
    return (result: SaveWorldResponse | null) => {
      noteClearTaken(mark, result)
      noteStored(saves, result, sent)
      if (line === contentLine) handleWorldSaveResult(result, sent)
      else if (saves.mergedAgain) return
      // Refused after he left: the saves waiting behind it were dropped with it (world-persistence.ts).
      else if (result?.refusedEmpty) tellLeftNotSaved(saves)
      else if (result?.conflict) settleLeftConflict(saves, !sameWorld(saves.stored, saves.card ? saves.last : sent) && (carriedMore(saves, sent) ?? !!saves.card))
    }
  }
  const tellLeft = (saves: LoadSaves, message: string) => {
    if (saves.toldLeft) return
    saves.toldLeft = true
    const world = saves.card?.world
    tellWorld(world ? message.replace('the world you just left', () => world) : message, 'warn', inPlaceOfCard(saves))
  }
  /** Refused after he left: lost, or the server already holds all of it. */
  const settleLeftConflict = (saves: LoadSaves, lostWork: boolean) => { if (lostWork) tellLeftChanged(saves); else tellCardSaved(saves) }
  const tellLeftNotSaved = (saves: LoadSaves) => tellLeft(saves, 'Saving would have emptied the world you just left, so your last change there was not saved.')
  const tellLeftChanged = (saves: LoadSaves) => tellLeft(saves, 'Someone else changed the world you just left at the same moment, so your last change there was not saved.')
  const tellLeftUnreached = (saves: LoadSaves) => tellLeft(saves, 'The Oasis could not be reached, so your last changes in the world you just left were not saved.')
  // ░▒▓ A save that never arrived is sent again ▓▒░ (Debugger, 26 Dec). With the Oasis restarting, or the connection gone,
  // a save failed without a word and nothing sent it again until the next change: a reload before that lost it. The world
  // on screen is saved again, later each time, by the ordinary save with all its guards. One that fails twice is told
  // (a restart is often over by the second try), and so is the save that then gets through.
  const SAVE_AGAIN_FIRST_MS = 2000
  const SAVE_AGAIN_MAX_MS = 60_000
  let lost: { line: number; wait: number; tries: number } | null = null
  let saveAgainTimer: ReturnType<typeof setTimeout> | null = null
  const saveAgainIn = (ms: number) => {
    if (saveAgainTimer) clearTimeout(saveAgainTimer)
    saveAgainTimer = setTimeout(() => {
      saveAgainTimer = null
      if (lost?.line !== contentLine || isCollabWorldFenced()) return
      if (get()._isReceivingRemoteUpdate) { saveAgainIn(500); return }
      get().saveWorldState()
    }, ms)
  }
  // Called for a save that was sent and failed, never for one dropped on purpose (world-persistence.ts onFailed).
  const noteSaveLost = (line: number, saves: LoadSaves, sent: SentWorld) => {
    noteUnanswered(saves, sent)
    if (line !== contentLine) {
      // Its newest save, on its way when he left: nothing of it is sent again.
      if (!saves.card || saves.out !== sent) return
      if (sameWorld(saves.stored, saves.last)) tellCardSaved(saves)
      else tellLeftUnreached(saves)
      return
    }
    // The save before it held the same world and was stored: nothing is lost, and nothing needs sending again.
    if (sameWorld(saves.stored, sent)) {
      if (!saves.edited && sent === saves.last) tellCardSaved(saves)
      return
    }
    if (lost?.line !== contentLine) lost = { line: contentLine, wait: SAVE_AGAIN_FIRST_MS, tries: 0 }
    lost.tries += 1
    // Made at the first failure, while its world is on screen to be named; shown at the second.
    load.card ??= newCard()
    if (lost.tries === 2 && !load.card.shown) {
      load.card.shown = true
      tellWorld(`Your last changes${load.card.world ? ` in ${load.card.world}` : ''} are not saved yet: the Oasis cannot be reached. Keep this page open, it keeps trying. This card tells you when they are saved.`, 'warn', { sticky: true, about: load.card.key })
    }
    saveAgainIn(lost.wait)
    lost.wait = Math.min(SAVE_AGAIN_MAX_MS, lost.wait * 2)
  }
  const noteSaveArrived = () => {
    if (saveAgainTimer) { clearTimeout(saveAgainTimer); saveAgainTimer = null }
    lost = null
    load.lostOnLeaving = false
  }
  const handleWorldSaveResult = (result: SaveWorldResponse | null, sent?: SentWorld) => {
    if (!result) return
    if (result.saved) noteSaveArrived()
    if (result.refusedEmpty) {
      // The screen is empty and the stored world is not: the next save of this screen would hold one thing only.
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('oasis:notice', { detail: { message: 'Saving now would have emptied this world, so nothing was saved. Loading it again.', tone: 'warn' } }))
      }
      readUnderRefusedScreen(sent)
      return
    }
    if (result.conflict) {
      console.warn('[World] Full snapshot save rejected by server version guard:', result.serverUpdatedAt || 'newer server state')
      // Someone wrote between a merge's read and its save: merged again over a fresh read, never reloaded over.
      const held = load.unsaved
      if (held) { readUnderRefusedScreen(held.base, held.conflicts + 1); return }
      // Never stuck refused (Debugger, 6 Dec: the Studio's run of 97, and every hand edit after an agent's tool change
      // lost until a reload): a tool's own save is caught up by its event (hooks/useWorldEvents.ts); anything else that
      // saved meanwhile, the page loads the world again once, so its next change saves.
      const loadedAt = get()._worldLoadedAt
      const worldId = currentLoadedWorldId()
      const refusedLoad = load
      if (!refusedLoad.conflictReloadTimer) {
        refusedLoad.conflictReloadTimer = setTimeout(() => {
          refusedLoad.conflictReloadTimer = undefined
          if (load !== refusedLoad || !worldId) return
          const now = get()
          if (now._worldLoadedAt !== loadedAt || currentLoadedWorldId() !== worldId || !saveWasRefused(worldId) || now._isReceivingRemoteUpdate) return
          console.warn('[World] The server holds a newer world: loading it again (the change that was refused is not saved)')
          // Never silent (Merge Goat on 82168318): the person sees that his last change did not stay (GlobalNotice's event).
          // In place of "not saved yet, it keeps trying": this change is not tried again.
          tellWorld('Someone else changed this world at the same moment, so your last change was not saved. Do it again.', 'warn', inPlaceOfCard(load))
          lost = null
          // loadWorldState deliberately ignores visits. Read the editable world on screen,
          // keeping changes made after the refused request over its fresh public copy.
          if (now.isViewMode) readUnderRefusedScreen(sent)
          else now.loadWorldState({ silent: true, remote: true })
        }, CONFLICT_RELOAD_MS)
      }
      return
    }
    if (result.saved && result.savedAt) {
      // Only the world it saved takes its time: the one on screen (a viewed world too), or the one saves go to (a
      // template's first save forks it, and saves then go to the fork while the screen still names the template). A
      // save of the world he left that answers after the switch matches neither and must not give the next world its
      // time (Merge Goat on 6c3022e1: that world's next save could pass over someone else's change, or be refused).
      const savedFor = result.forkedFromWorldId || result.worldId
      if (savedFor && savedFor !== currentLoadedWorldId() && result.worldId !== getActiveWorldId()) return
      set({ _worldLoadedAt: result.savedAt })
      // What the server has now, for whoever wants to say so (KeepIt's "Saved"): the world as sent, not as it is since.
      const worldId = currentLoadedWorldId()
      if (sent && worldId && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent<WorldSavedDetail>(WORLD_SAVED_EVENT, { detail: { worldId, sent: sent as WorldSavedDetail['sent'] } }))
    }
  }

  // ░▒▓ After an empty save was refused ▓▒░ (Merge Goat 5313, Hacker 1911). Something placed while that save was on its
  // way must be neither lost by a reload nor saved alone over what the server kept: nothing of this load still waiting goes
  // out (world-persistence.ts), the stored world is read again, and what was added, changed or removed on screen since
  // goes on top of it. Until it is read, this screen is not the whole world and is never saved. Until a save has stored
  // what went on top, a newer stored world (a refused save, a reload for someone else's change) is merged the same way.
  let readingLine: number | null = null
  // The screen as it was refused (a load's repair hands none in: the screen at its refusal).
  let readingBase: Parameters<typeof putNewerOnTop>[2] = {}
  let changedElsewhere = false
  const isReading = () => readingLine === contentLine
  // With the crafts still starting, which a snapshot of a world being left drops.
  const screenNow = () => ({ ...worldSnapshotOf(get()), craftedScenes: get().craftedScenes })
  const changedSince = (sent: Parameters<typeof putNewerOnTop>[2]) => {
    const screen = screenNow()
    return (Object.keys({ ...screen, ...sent }) as (keyof typeof sent)[]).some(key => JSON.stringify(screen[key]) !== JSON.stringify(sent[key]))
  }
  const readUnderRefusedScreen = (sent: SentWorld, conflicts = 0) => {
    load.unsaved = undefined
    readingBase = sent ?? screenNow()
    changedElsewhere = false
    const visit = get().isViewMode
    const worldId = visit ? get().viewingWorldId : get().activeWorldId
    if (!worldId) return
    load.mergedAgain = true
    // What the card is about goes on in the next load, and so does the card.
    const card = load.card
    load.card = undefined
    newLine(null)
    load.card = card
    const line = contentLine
    readingLine = line
    let wait = 5000
    const attempt = () => {
      if (line !== contentLine || isCollabWorldFenced()) return
      const read = visit ? loadPublicWorld(worldId).then(result => result?.state ?? null) : loadWorld(worldId, { failures: 'throw' })
      read.then(world => {
        if (line !== contentLine || isCollabWorldFenced()) return
        if (!world) throw new Error(`World ${worldId} did not load`)
        putOnScreenOver(worldId, world, readingBase, conflicts)
      }).catch(error => {
        console.error('[World] Reading the world again failed:', error)
        setTimeout(attempt, wait)
        wait = Math.min(60_000, wait * 2)
      })
    }
    // Refused over and over (someone keeps writing): longer between the tries.
    if (conflicts > 1) setTimeout(attempt, Math.min(60_000, 2500 * 2 ** (conflicts - 2)))
    else attempt()
  }
  const putOnScreenOver = (worldId: string, world: NonNullable<Awaited<ReturnType<typeof loadWorld>>>, sent: Parameters<typeof putNewerOnTop>[2], conflicts: number) => {
    const screen = screenNow()
    const stored = {
      ...world,
      lights: world.lights ?? DEFAULT_WORLD_LIGHTS.map((l, i) => ({ ...l, id: `light-${l.type}-default-${i}`, visible: true } as WorldLight)),
      portalGates: resolveDefaultPortalGates(worldId, world.portalGates, world.transforms),
      spatialWebObjects: resolveDefaultSpatialWebObjects(worldId, world.spatialWebObjects),
      agentAvatars: sanitizeAgentAvatarList(world.agentAvatars || []).entries,
      skyBackgroundId: world.skyBackgroundId || 'night007',
      groundPresetId: world.groundPresetId || 'none',
      ambience: world.ambience || undefined,
      spawn: readWorldSpawn(world.spawn) ?? undefined,
    }
    const merged = putNewerOnTop(stored, screen, sent)
    const isNew = changedSince(sent)
    const customGroundPresets = withGroundPresetsOf(world)
    const shownAs = (content: typeof merged) => {
      const agents = normalizeSharedAgentAvatarWorldState({ windows: content.agentWindows || [], avatars: content.agentAvatars || [], transforms: content.transforms || {} })
      return {
        terrainParams: content.terrain || null,
        terrainHeights: normalizeTerrainHeights(content.terrainHeights),
        groundPresetId: content.groundPresetId || 'none',
        groundTiles: content.groundTiles || {},
        craftedScenes: content.craftedScenes || [],
        worldConjuredAssetIds: content.conjuredAssetIds || [],
        placedCatalogAssets: content.catalogPlacements || [],
        portalGates: content.portalGates || [],
        spatialWebObjects: content.spatialWebObjects || [],
        paintStrokes: content.paintStrokes || [],
        text3dObjects: content.text3dObjects || [],
        transforms: agents.transforms,
        behaviors: content.behaviors || {},
        worldLights: content.lights || [],
        worldSkyBackground: content.skyBackgroundId || 'night007',
        worldAmbience: content.ambience || '',
        worldZoneStarts: readZoneStarts(content.zoneStarts),
        worldSpawn: readWorldSpawn(content.spawn),
        ...slideDeckFields(content),
        customGroundPresets,
        placedAgentWindows: agents.windows,
        placedAgentAvatars: agents.avatars,
      }
    }
    const asRead = shownAs(stored)
    readingLine = null
    const base = { ...worldSnapshotOf({ ...get(), ...asRead }), craftedScenes: asRead.craftedScenes }
    load.heldByServer = base
    if (isNew) load.unsaved = { base, conflicts }
    set({
      _loadedObjectCount: (merged.conjuredAssetIds?.length || 0) + (merged.catalogPlacements?.length || 0) + (merged.craftedScenes?.length || 0) + (merged.portalGates?.length || 0) + (merged.spatialWebObjects?.length || 0) + (merged.paintStrokes?.length || 0) + (merged.text3dObjects?.length || 0),
      _worldLoadedAt: world.savedAt || null,
      ...shownAs(merged),
      // Steps taken on the screen that lacked these things would take them out again.
      undoStack: [],
      redoStack: [],
      _undoBatch: null,
    })
    if (!isNew) tellCardLost(load)
    if (isNew) get().saveWorldState()
    else if (get().isViewMode) noteVisitAcknowledged()
    // Someone else wrote while this world was being read: with nothing of its own to save, the screen takes theirs.
    else if (changedElsewhere) get().loadWorldState({ silent: true, remote: true })
  }

  // A loaded world's own ground presets, added to the collection its tiles are looked up in (Merge Kid and Merge Goat,
  // 19 Dec): a save sends only the presets the tiles use that the collection holds, so a load that skipped this dropped
  // the world's presets from its next save.
  const withGroundPresetsOf = (world: { customGroundPresets?: unknown }) => {
    const existing = get().customGroundPresets
    const ids = new Set(existing.map(p => p.id))
    const incoming = Array.isArray(world.customGroundPresets) ? world.customGroundPresets as OasisState['customGroundPresets'] : []
    const added = incoming.filter(p => p && typeof p.id === 'string' && !ids.has(p.id))
    if (added.length === 0) return existing
    const merged = [...existing, ...added]
    persist('oasis-custom-ground', JSON.stringify(merged))
    return merged
  }
  // After a failed load, the next try waits this long, doubling to a minute; a load that arrives sets it back.
  let worldLoadRetryMs = 5000
  // ░▒▓ The world he is leaving, saved once more: where to, picked from the same state that says whether ▓▒░
  // Merge Goat and Hacker (19 Dec): switchWorld decided to save while an open-build visit was on screen, left view mode,
  // and sent the VISITED world's objects under activeWorldId (his own world, which a visit never touches) with the
  // visit's loaded time: visit an open-build world, click one of his worlds, and his own world was overwritten. A visit
  // is saved only to the visited world, only when it is open-build, with the visit's own loaded time; his own world only
  // when no visit is on screen. Taken before anything is cleared, so the snapshot is the world the target names.
  const worldSnapshotOf = (state: OasisState) => {
    const { terrainParams, terrainHeights, groundPresetId, groundTiles, craftedScenes, worldConjuredAssetIds, placedCatalogAssets, portalGates, spatialWebObjects, paintStrokes, text3dObjects, transforms, behaviors, worldLights, worldSkyBackground, worldAmbience, worldSpawn, worldZoneStarts, customGroundPresets, placedAgentAvatars, placedAgentWindows, slidePlaces, slideTransitionSeconds, slideEffect, slidePreset, slideAlignment, slideTransition, slideSky, slideStandScale, slideAuthored } = state
    const normalizedAgentWorldState = normalizeSharedAgentAvatarWorldState({
      windows: placedAgentWindows,
      avatars: placedAgentAvatars,
      transforms,
    })
    // ░▒▓ Filter out in-progress craft placeholders — objects.length === 0 means
    // the LLM hasn't materialized anything yet. Using objects.length (not name)
    // because the scene name gets updated mid-stream before objects arrive.
    const completedScenes = craftedScenes.filter(s => s.objects.length > 0)
    const usedCustomIds = new Set<string>()
    if (groundPresetId) {
      const baseId = parseGroundCellValue(groundPresetId).presetId
      if (baseId.startsWith('custom_')) usedCustomIds.add(baseId)
    }
    for (const raw of Object.values(groundTiles)) {
      const { presetId } = parseGroundCellValue(raw)
      if (presetId.startsWith('custom_')) usedCustomIds.add(presetId)
    }
    const relevantCustom = customGroundPresets.filter(p => usedCustomIds.has(p.id))
    return {
      terrain: terrainParams, terrainHeights, groundPresetId, groundTiles, craftedScenes: completedScenes,
      conjuredAssetIds: worldConjuredAssetIds, catalogPlacements: placedCatalogAssets, portalGates, spatialWebObjects,
      paintStrokes, text3dObjects, transforms: normalizedAgentWorldState.transforms, behaviors, lights: worldLights,
      skyBackgroundId: worldSkyBackground,
      // As saveWorldState sends them: a leaving save never drops the world's ambience, its spawn or its own ground presets.
      ambience: worldAmbience || undefined,
      ...(worldZoneStarts ? { zoneStarts: worldZoneStarts } : {}),
      ...(worldSpawn ? { spawn: worldSpawn } : {}),
      ...(relevantCustom.length > 0 && { customGroundPresets: relevantCustom }),
      ...slideDeckForSave(slidePlaces, slideTransitionSeconds, slideEffect),
      ...deckLookForSave(slidePlaces.length, { slidePreset, slideAlignment, slideTransition, slideSky }),
      ...standScaleForSave(slidePlaces.length, slideStandScale),
      ...authoredForSave(slidePlaces.length, slideAlignment, slideAuthored),
      agentWindows: normalizedAgentWorldState.windows, agentAvatars: normalizedAgentWorldState.avatars,
    }
  }
  // The visit as the server last acknowledged it (Merge Kid and Merge Goat on 840a3d4e): taken when the visit loads and
  // on every save of it the server takes. Leaving saves a visit only when it differs (a change of this visit still
  // waiting), never on a bare visit, so a visit never writes anything of his own into the visited world.
  // Kept for the visit's own line only: a late answer of another visit (or of the same world visited before) never
  // replaces it, so leaving an untouched visit still writes nothing.
  let visitAcknowledged: { line: number; snapshot: string } | null = null
  const noteVisitAcknowledged = () => {
    visitAcknowledged = { line: contentLine, snapshot: JSON.stringify(worldSnapshotOf(get())) }
  }
  // What a save of a visit (or of the world he left) answers. Only the line that sent it takes its time and copy. A
  // refusal for a world he has since left (or left and loaded again) is never the screen's: no reload, and for a visit
  // he changed, a notice naming the world he left.
  // `saves` is taken with `line`, when the save is made: a visit's own save builds this when its answer arrives, which can
  // be after that load has left the screen.
  const answerOfNamedSave = (worldId: string, sent: string | null, visit: boolean, line: number, saves: LoadSaves, mark: { line: number } | null, saved: Parameters<typeof putNewerOnTop>[2]) => (result: SaveWorldResponse | null) => {
    noteClearTaken(mark, result)
    noteStored(saves, result, saved)
    if (line === contentLine) {
      if (result?.saved && sent !== null) visitAcknowledged = { line, snapshot: sent }
      handleWorldSaveResult(result, saved)
      return
    }
    if (saves.mergedAgain) return
    if (result?.conflict) {
      console.warn(`[World] Save of the world just left (${worldId}) refused by the server's version guard`)
      // A visit sends its leaving save only when something waited; his own world sends one always.
      settleLeftConflict(saves, !sameWorld(saves.stored, saves.card ? saves.last : saved) && (carriedMore(saves, saved) ?? (visit || !!saves.card)))
    } else if (result?.refusedEmpty) {
      console.warn(`[World] Save of the world just left (${worldId}) refused: it would have emptied the world`)
      tellLeftNotSaved(saves)
    }
  }
  const leavingWorldSave = (): (() => void) | null => {
    // A Collab Room guest or Online World visit holds remote state: never capture or enqueue it under a local world id.
    if (isCollabWorldFenced()) return null
    const state = get()
    if (!state._worldReady || !canWriteCurrentWorld() || hasUnreconciledRejectedCommand()) return null
    if (isReading()) {
      // This screen is not the whole world (readUnderRefusedScreen): saved, it would write over what the server kept.
      if (countOnScreen() > 0 || changedSince(readingBase)) tellLeftNotSaved(load)
      return null
    }
    const visit = state.isViewMode
    const worldId = visit
      ? (state.isViewModeEditable ? state.viewingWorldId : null)
      : state.activeWorldId
    if (!worldId) return null
    const snapshot = worldSnapshotOf(state)
    const sent = visit ? JSON.stringify(snapshot) : null
    if (visit && visitAcknowledged?.line === contentLine && visitAcknowledged.snapshot === sent) { tellCardSaved(load); return null }
    const loadedAt = state._worldLoadedAt
    const line = contentLine
    const saves = load
    const mark = clearMarkFor(snapshot)
    // In that world's order: after its save on the way, with that save's time only if it is of this same load
    // (world-persistence.ts saveWorldInOrder).
    // Failed, it is told at its first failure, for nothing of it is sent again once he has left. His own world is saved on
    // leaving whether or not anything changed: then only if a change was still waiting, on its way or lost.
    const waiting = visit || hasPendingWorldSave() || hasInFlightWorldSave(worldId) || lost?.line === line || !!saves.card
    const failed = () => {
      noteUnanswered(saves, snapshot)
      if (sameWorld(saves.stored, snapshot)) { tellCardSaved(saves); return }
      if (line !== contentLine) { if (waiting) tellLeftUnreached(saves); return }
      saves.lostOnLeaving = waiting
      noteSaveLost(line, saves, snapshot)
    }
    return () => {
      saves.last = saves.out = snapshot
      saves.edited = false
      const answered = answerOfNamedSave(worldId, sent, visit, line, saves, mark, snapshot)
      void saveWorldInOrder(snapshot, worldId, loadedAt, line, !!mark, failed).then(result => {
        const newest = saves.out === snapshot
        answered(result)
        // Dropped before it was sent: no answer comes for it any more.
        if (!result && line !== contentLine && newest) tellCardLost(saves)
      })
    }
  }

  // The world on screen saved (saveWorldState). `now`: sent at once rather than after his own world's 1 s wait, and the
  // promise answers with the server's answer (Merge Goat on PR 12: a carry finishes only on its world's acknowledgement).
  const saveCurrentWorld = (now: boolean): Promise<SaveWorldResponse | null> => {
    // A legacy fallback save belongs strictly to the world its command was sent on — never write a newly loaded destination world.
    const legacyWorldId = getLegacyFallbackSaveWorldId()
    if (legacyWorldId && legacyWorldId !== currentLoadedWorldId()) return Promise.resolve(null)
    // Don't save read-only viewed worlds, but do save open-build worlds.
    if (get().isViewMode && !get().isViewModeEditable) return Promise.resolve(null)
    if (!canWriteCurrentWorld()) return Promise.resolve(null)
    // A guest or Online World visit shows remote state; it never writes it to local oasis.db (lib/collab/collab-session.ts).
    if (isCollabWorldFenced()) return Promise.resolve(null)
    // Skip saves while applying a remote update — prevents echo loop
    if (get()._isReceivingRemoteUpdate) return Promise.resolve(null)
    // ░▒▓ CRITICAL GUARD: never save until world has loaded from server ▓▒░
    if (!get()._worldReady) {
      console.warn('[World] ⚠️ Save blocked — world not loaded yet (preventing empty-state overwrite)')
      return Promise.resolve(null)
    }
    if (isReading()) return Promise.resolve(null)
    if (shouldSkipFullSaveForRoomCommandAuthority() || hasUnreconciledRejectedCommand()) {
      console.info('[World] Snapshot save skipped — room command authority owns or is reconciling the pending mutation')
      return Promise.resolve(null)
    }
    // This save captures the latest state right now, so any pending 100 ms delayed trigger is subsumed.
    cancelDelayedWorldSave()
    const { terrainParams, terrainHeights, groundPresetId, groundTiles, craftedScenes, worldConjuredAssetIds, placedCatalogAssets, portalGates, spatialWebObjects, paintStrokes, text3dObjects, transforms, behaviors, worldLights, worldSkyBackground, worldAmbience, viewingWorldId, customGroundPresets, placedAgentWindows, placedAgentAvatars, _loadedObjectCount, _worldLoadedAt, worldSpawn, worldZoneStarts, slidePlaces, slideTransitionSeconds, slideEffect, slidePreset, slideAlignment, slideTransition, slideSky, slideStandScale, slideAuthored } = get()
    const normalizedAgentWorldState = normalizeSharedAgentAvatarWorldState({
      windows: placedAgentWindows,
      avatars: placedAgentAvatars,
      transforms,
    })
    if (normalizedAgentWorldState.changed) {
      set({
        transforms: normalizedAgentWorldState.transforms,
        placedAgentWindows: normalizedAgentWorldState.windows,
        placedAgentAvatars: normalizedAgentWorldState.avatars,
      })
    }

    // ░▒▓ SANITY CHECK: block saves that would catastrophically reduce object count ▓▒░
    // If we loaded 5+ objects and now have 0, something is wrong (stale tab, empty init, etc.)
    const currentObjCount = (worldConjuredAssetIds?.length || 0) + (placedCatalogAssets?.length || 0) + (craftedScenes?.length || 0) + (portalGates?.length || 0) + (spatialWebObjects?.length || 0) + (paintStrokes?.length || 0) + (text3dObjects?.length || 0)
    const latestUndo = get().undoStack[get().undoStack.length - 1]
    const zeroSaveIsExplicitEdit = Boolean(latestUndo && /delete|remove|clear/i.test(latestUndo.label))
    if (_loadedObjectCount >= 5 && currentObjCount === 0 && !zeroSaveIsExplicitEdit) {
      console.error(`[World] 🚨 NUKE BLOCKED — loaded ${_loadedObjectCount} objects but trying to save 0. This is the anorak2 protection.`)
      return Promise.resolve(null)
    }

    // Only include customGroundPresets in save if the base ground or any painted tiles reference them
    // (decode `@stretch` suffixes first so stretched custom tiles like `custom_foo@2` keep their preset).
    const usedCustomIds = new Set<string>()
    if (groundPresetId) {
      const baseId = parseGroundCellValue(groundPresetId).presetId
      if (baseId.startsWith('custom_')) usedCustomIds.add(baseId)
    }
    for (const raw of Object.values(groundTiles)) {
      const { presetId } = parseGroundCellValue(raw)
      if (presetId.startsWith('custom_')) usedCustomIds.add(presetId)
    }
    const relevantCustom = customGroundPresets.filter(p => usedCustomIds.has(p.id))
    const worldState = {
      terrain: terrainParams,
      terrainHeights,
      groundPresetId,
      groundTiles,
      craftedScenes,
      conjuredAssetIds: worldConjuredAssetIds,
      catalogPlacements: placedCatalogAssets,
      portalGates,
      spatialWebObjects,
      paintStrokes,
      text3dObjects,
      transforms: normalizedAgentWorldState.transforms,
      behaviors,
      lights: worldLights,
      skyBackgroundId: worldSkyBackground,
      ambience: worldAmbience || undefined,
      // Kept as loaded (no tool edits it yet; Wizard sets it in the seeds): a save never drops it.
      ...(worldZoneStarts ? { zoneStarts: worldZoneStarts } : {}),
      ...(worldSpawn ? { spawn: worldSpawn } : {}),
      ...(relevantCustom.length > 0 && { customGroundPresets: relevantCustom }),
      ...slideDeckForSave(slidePlaces, slideTransitionSeconds, slideEffect),
      ...deckLookForSave(slidePlaces.length, { slidePreset, slideAlignment, slideTransition, slideSky }),
      ...standScaleForSave(slidePlaces.length, slideStandScale),
      ...authoredForSave(slidePlaces.length, slideAlignment, slideAuthored),
      agentWindows: normalizedAgentWorldState.windows,
      agentAvatars: normalizedAgentWorldState.avatars,
    }
    const mark = clearMarkFor(worldState)
    const clearsWorld = !!mark
    // If editing an open-build world, save to THAT world (not user's own).
    if (get().isViewModeEditable && viewingWorldId) {
      // Direct to the viewed world, in that world's order (world-persistence.ts saveWorldInOrder): a save sent while the
      // one before is still answering goes after it, with the time its answer gave.
      const sent = JSON.stringify(worldSnapshotOf(get()))
      const line = contentLine
      const saves = load
      saves.last = saves.out = worldState
      saves.edited = false
      return saveWorldInOrder(worldState, viewingWorldId, _worldLoadedAt, line, clearsWorld, () => noteSaveLost(line, saves, worldState)).then(result => {
        answerOfNamedSave(viewingWorldId, sent, true, line, saves, mark, worldState)(result)
        return result
      })
    } else {
      // The loaded time is read when the save goes out, after the save before it has answered (world-persistence.ts,
      // one save at a time): read now, a change made while a save was on its way was refused as a conflict and lost.
      // Read then only within this load: a save that waited across a reload goes with its own load's time.
      const line = contentLine
      const saves = load
      saves.last = worldState
      saves.edited = false
      debouncedSaveWorld(worldState, 1000, {
        line, clearsWorld, onFailed: () => noteSaveLost(line, saves, worldState), onResult: resultOfLine(line, mark, worldState),
        // Asked for when it is sent, never for one dropped while it waits.
        getClientLoadedAt: () => { saves.out = worldState; return contentLine === line ? get()._worldLoadedAt : _worldLoadedAt },
      })
      // Now: sent at once, after the save on its way (world-persistence.ts sendInOrder), and its answer handed back.
      return now ? flushPendingSaveWorld() : Promise.resolve(null)
    }
  }

  const broadcastAgentWindowAndLinkedAvatar = (windowId: string) => {
    const state = get()
    const window = state.placedAgentWindows.find(entry => entry.id === windowId)
    if (!window) return
    worldMutationBus.broadcast({ kind: 'agent_window_added', payload: window })
    const avatar = window.linkedAvatarId
      ? state.placedAgentAvatars.find(entry => entry.id === window.linkedAvatarId)
      : state.placedAgentAvatars.find(entry => entry.linkedWindowId === window.id)
    if (avatar) worldMutationBus.broadcast({ kind: 'agent_avatar_added', payload: avatar })
  }

  const broadcastAgentTypeWindows = (agentType: AgentAvatarType) => {
    get().placedAgentWindows
      .filter(entry => entry.agentType === agentType)
      .forEach(entry => broadcastAgentWindowAndLinkedAvatar(entry.id))
  }

  const sanitizePaintStrokeUpdates = (
    updates: Partial<Pick<PaintStroke, 'color' | 'thickness' | 'shininess' | 'mode' | 'varyByVelocity' | 'playbackLoop'>>,
  ): Partial<Pick<PaintStroke, 'color' | 'thickness' | 'shininess' | 'mode' | 'varyByVelocity' | 'playbackLoop'>> => {
    const clean: Partial<Pick<PaintStroke, 'color' | 'thickness' | 'shininess' | 'mode' | 'varyByVelocity' | 'playbackLoop'>> = {}
    if (typeof updates.color === 'string') clean.color = updates.color
    if (typeof updates.thickness === 'number' && Number.isFinite(updates.thickness)) clean.thickness = Math.max(0.005, Math.min(0.5, updates.thickness))
    if (typeof updates.shininess === 'number' && Number.isFinite(updates.shininess)) clean.shininess = Math.max(0, Math.min(1, updates.shininess))
    if (updates.mode === '2d' || updates.mode === '3d') clean.mode = updates.mode
    if (typeof updates.varyByVelocity === 'boolean') clean.varyByVelocity = updates.varyByVelocity
    if (typeof updates.playbackLoop === 'boolean') clean.playbackLoop = updates.playbackLoop
    return clean
  }

  const broadcastSnapshotMutationDelta = (from: WorldSnapshot, to: WorldSnapshot) => {
    // Send only the command's membership changes, never another builder's later work.
    const before = new Set(from.placedCatalogAssets.map(asset => asset.id))
    const after = new Set(to.placedCatalogAssets.map(asset => asset.id))
    for (const id of before) {
      if (!after.has(id)) worldMutationBus.broadcast({ kind: 'object_removed', payload: { id } })
    }
    for (const asset of to.placedCatalogAssets) {
      if (!before.has(asset.id)) worldMutationBus.broadcast({ kind: 'object_added', payload: asset })
    }
    const fromStrokes = new Map(from.paintStrokes.map(stroke => [stroke.id, stroke]))
    const toStrokes = new Map(to.paintStrokes.map(stroke => [stroke.id, stroke]))
    for (const stroke of to.paintStrokes) {
      const prev = fromStrokes.get(stroke.id)
      if (!prev) {
        worldMutationBus.broadcast({ kind: 'stroke_ended', payload: { strokeId: stroke.id, finalStroke: stroke } })
        continue
      }
      const updates = sanitizePaintStrokeUpdates({
        color: prev.color !== stroke.color ? stroke.color : undefined,
        thickness: prev.thickness !== stroke.thickness ? stroke.thickness : undefined,
        shininess: prev.shininess !== stroke.shininess ? stroke.shininess : undefined,
        mode: prev.mode !== stroke.mode ? stroke.mode : undefined,
        varyByVelocity: prev.varyByVelocity !== stroke.varyByVelocity ? Boolean(stroke.varyByVelocity) : undefined,
        playbackLoop: prev.playbackLoop !== stroke.playbackLoop ? Boolean(stroke.playbackLoop) : undefined,
      })
      if (Object.keys(updates).length > 0) {
        worldMutationBus.broadcast({ kind: 'stroke_updated', payload: { id: stroke.id, updates } })
      }
    }
    for (const stroke of from.paintStrokes) {
      if (!toStrokes.has(stroke.id)) {
        worldMutationBus.broadcast({ kind: 'stroke_removed', payload: { id: stroke.id } })
      }
    }

    const fromText = new Map(from.text3dObjects.map(object => [object.id, object]))
    const toText = new Map(to.text3dObjects.map(object => [object.id, object]))
    for (const object of to.text3dObjects) {
      const prev = fromText.get(object.id)
      if (!prev) {
        worldMutationBus.broadcast({ kind: 'text3d_added', payload: object })
      } else if (JSON.stringify(prev) !== JSON.stringify(object)) {
        worldMutationBus.broadcast({ kind: 'text3d_updated', payload: { id: object.id, updates: object } })
      }
    }
    for (const object of from.text3dObjects) {
      if (!toText.has(object.id)) {
        worldMutationBus.broadcast({ kind: 'text3d_removed', payload: { id: object.id } })
      }
    }
    if (from.groundPresetId !== to.groundPresetId) {
      worldMutationBus.broadcast({ kind: 'ground_changed', payload: { groundPresetId: to.groundPresetId } })
    }
    const baseObjectFor = (snap: WorldSnapshot, id: string): { position?: [number, number, number]; rotation?: [number, number, number]; scale?: [number, number, number] | number } | undefined => {
      const stateNow = get()
      return snap.placedCatalogAssets.find(o => o.id === id)
        ?? snap.craftedScenes.find(o => o.id === id)
        ?? snap.portalGates.find(o => o.id === id)
        ?? snap.spatialWebObjects.find(o => o.id === id)
        ?? stateNow.placedAgentWindows.find(o => o.id === id)
        ?? stateNow.placedAgentAvatars.find(o => o.id === id)
    }
    const transformIds = new Set([...Object.keys(from.transforms), ...Object.keys(to.transforms)])
    for (const id of transformIds) {
      const prev = from.transforms[id]
      const next = to.transforms[id]
      if (JSON.stringify(prev ?? null) === JSON.stringify(next ?? null)) continue
      const base = baseObjectFor(to, id)
      const position = next?.position ?? base?.position
      if (!position) continue
      worldMutationBus.broadcast({
        kind: 'object_transformed',
        payload: {
          id,
          position,
          rotation: next?.rotation ?? base?.rotation ?? [0, 0, 0],
          scale: next?.scale ?? base?.scale ?? 1,
        },
      })
    }
    const fromLights = new Map(from.worldLights.map(light => [light.id, light]))
    const toLightIds = new Set(to.worldLights.map(light => light.id))
    for (const id of fromLights.keys()) {
      if (!toLightIds.has(id)) worldMutationBus.broadcast({ kind: 'light_removed', payload: { id } })
    }
    for (const light of to.worldLights) {
      const prev = fromLights.get(light.id)
      if (!prev) {
        worldMutationBus.broadcast({ kind: 'light_added', payload: { light } })
        continue
      }
      if (JSON.stringify(prev.position) === JSON.stringify(light.position)) continue
      worldMutationBus.broadcast({ kind: 'light_updated', payload: { id: light.id, updates: { position: light.position } } })
    }
  }

  const resolveDefaultPortalGates = (
    worldId: string,
    storedGates?: PortalGate[] | null,
    transforms?: Record<string, { position?: [number, number, number] } | undefined>,
  ): PortalGate[] => {
    if (isWelcomeHubWorld(worldId)) {
      return resolveWelcomeHubPortalGates(storedGates, get().worldRegistry, transforms)
    }
    if (Array.isArray(storedGates) && storedGates.length > 0) {
      return layoutPortalAreaGates(storedGates, transforms)
    }
    return []
  }

  const resolveDefaultSpatialWebObjects = (
    worldId: string,
    storedObjects?: SpatialWebObject[] | null,
  ): SpatialWebObject[] => {
    const existing = Array.isArray(storedObjects) ? storedObjects.filter(object => !isRetiredSpeakerStation(object)) : []
    if (!isWelcomeHubWorld(worldId)) return existing
    const altar = createPortalZeroGoogleFormsAltar()
    const testAltar = createPortalZeroGoogleTestAltar()
    const spellbookPickup = createPortalZeroSpellbookPickup()
    const next = [...existing]
    if (!next.some(object => object.id === altar.id)) next.push(altar)
    if (!next.some(object => object.id === testAltar.id)) next.push(testAltar)
    if (!next.some(object => object.id === spellbookPickup.id)) next.push(spellbookPickup)
    return next
  }

  const exitPlacementIfActive = () => {
    try {
      const inputManager = require('../lib/input-manager').useInputManager.getState()
      inputManager.endInteraction('placement')
    } catch {}
  }

  const runLocalWorldCommand = <K extends WorldCommandKind>(
    kind: K,
    payload: WorldCommandPayloadByKind[K],
  ) => {
    const result = applyStoreWorldCommand(get(), kind, payload, {
      worldId: currentLoadedWorldId(),
      actorId: 'local-user',
    })
    if (result.changed) byHand(() => set(result.patch))
    if (result.legacyMutation) worldMutationBus.broadcast(result.legacyMutation)
    return result
  }

  const deriveSharedAvatarSpawn = (
    agentType: AgentAvatarType,
    preferredWindowId?: string | null,
  ): { position: [number, number, number]; rotation: [number, number, number]; scale: number } => {
    const preferredWindow = preferredWindowId
      ? get().placedAgentWindows.find(entry => entry.id === preferredWindowId)
      : get().placedAgentWindows.find(entry => entry.agentType === agentType)

    if (preferredWindow) {
      const preferredWindowTransform = get().transforms[preferredWindow.id]
      const anchor = deriveWindowAvatarAnchor(preferredWindow, preferredWindowTransform)
      return {
        position: anchor.position,
        rotation: anchor.rotation,
        scale: deriveWindowAvatarScale(preferredWindow, preferredWindowTransform),
      }
    }

    if (agentType === 'openclaw') {
      return deriveStandaloneAgentAvatarSpawn(getCameraSnapshot(), 20)
    }

    return agentType === 'hermes' || agentType === 'realtime'
      ? deriveHermesAvatarSpawn(getCameraSnapshot())
      : deriveStandaloneAgentAvatarSpawn(getCameraSnapshot())
  }

  const assignSharedAgentAvatar = (
    agentType: AgentAvatarType,
    avatarUrl: string | null,
    options?: { preferredWindowId?: string | null },
  ): string | null => {
    const preferredWindowOwner = options?.preferredWindowId
      ? get().placedAgentWindows.find(entry => entry.id === options.preferredWindowId)?.ownerId
      : undefined
    const ownerId = preferredWindowOwner || getViewerUserIdClient()
    const existingAvatar = get().placedAgentAvatars.find(entry =>
      entry.agentType === agentType && sameAgentOwner(entry.ownerId, ownerId)
    ) || null

    if (!avatarUrl) {
      if (!existingAvatar) return null
      byHand(() => set(state => {
        const nextTransforms = { ...state.transforms }
        const nextAudio = { ...state.liveAgentAvatarAudio }
        delete nextTransforms[existingAvatar.id]
        delete nextAudio[existingAvatar.id]
        return {
          placedAgentWindows: state.placedAgentWindows.map(entry =>
            entry.agentType === agentType && sameAgentOwner(entry.ownerId, ownerId)
              ? { ...entry, linkedAvatarId: undefined, anchorMode: 'detached' }
              : entry,
          ),
          placedAgentAvatars: state.placedAgentAvatars.filter(entry => entry.id !== existingAvatar.id),
          liveAgentAvatarAudio: nextAudio,
          transforms: nextTransforms,
          selectedObjectId: state.selectedObjectId === existingAvatar.id ? null : state.selectedObjectId,
          inspectedObjectId: state.inspectedObjectId === existingAvatar.id ? null : state.inspectedObjectId,
        }
      }))
      worldMutationBus.broadcast({ kind: 'object_removed', payload: { id: existingAvatar.id } })
      broadcastAgentTypeWindows(agentType)
      scheduleSave()
      return null
    }

    const sanitizedAvatarUrl = resolveAgentAvatarUrl(avatarUrl).url
    const spawn = deriveSharedAvatarSpawn(agentType, options?.preferredWindowId)

    if (existingAvatar) {
      set(state => ({
        placedAgentWindows: state.placedAgentWindows.map(entry => {
          if (entry.agentType !== agentType || !sameAgentOwner(entry.ownerId, ownerId)) return entry
          const shouldSnapTarget = options?.preferredWindowId === entry.id
          return {
            ...entry,
            linkedAvatarId: existingAvatar.id,
            anchorMode: shouldSnapTarget && (!entry.anchorMode || entry.anchorMode === 'detached')
              ? 'next-to'
              : entry.anchorMode,
          }
        }),
        placedAgentAvatars: state.placedAgentAvatars
          .filter(entry => entry.id === existingAvatar.id || entry.agentType !== agentType || !sameAgentOwner(entry.ownerId, ownerId))
          .map(entry =>
            entry.id === existingAvatar.id
              ? {
                  ...entry,
                  avatar3dUrl: sanitizedAvatarUrl,
                  linkedWindowId: undefined,
                  label: entry.label || defaultAgentAvatarLabel(agentType),
                  position: entry.position || spawn.position,
                  rotation: entry.rotation || spawn.rotation,
                  scale: entry.scale || spawn.scale,
                  ownerId,
                }
              : entry,
          ),
      }))
      const updatedAvatar = get().placedAgentAvatars.find(entry => entry.id === existingAvatar.id)
      if (updatedAvatar) worldMutationBus.broadcast({ kind: 'agent_avatar_added', payload: updatedAvatar })
      broadcastAgentTypeWindows(agentType)
      scheduleSave()
      return existingAvatar.id
    }

    // ░▒▓ Stable singleton ID per agentType — Hermes/Merlin MCP tools address  ▓▒░
    // ░▒▓ their body by this fixed name. A timestamp suffix orphaned older    ▓▒░
    // ░▒▓ bodies instead of replacing them (now handled by existingAvatar     ▓▒░
    // ░▒▓ branch above — but the create path must use the same stable form). ▓▒░
    const avatarId = `agent-avatar-${agentType}-${safeAgentOwnerIdSegment(ownerId)}`
    set(state => ({
      placedAgentWindows: state.placedAgentWindows.map(entry => {
        if (entry.agentType !== agentType || !sameAgentOwner(entry.ownerId, ownerId)) return entry
        const shouldSnapTarget = options?.preferredWindowId === entry.id
        return {
          ...entry,
          linkedAvatarId: avatarId,
          anchorMode: shouldSnapTarget && (!entry.anchorMode || entry.anchorMode === 'detached')
            ? 'next-to'
            : entry.anchorMode,
        }
      }),
      placedAgentAvatars: [
        ...state.placedAgentAvatars.filter(entry => entry.agentType !== agentType || !sameAgentOwner(entry.ownerId, ownerId)),
        {
          id: avatarId,
          agentType,
          avatar3dUrl: sanitizedAvatarUrl,
          position: spawn.position,
          rotation: spawn.rotation,
          scale: spawn.scale,
          label: defaultAgentAvatarLabel(agentType),
          ownerId,
        },
      ],
    }))
    const createdAvatar = get().placedAgentAvatars.find(entry => entry.id === avatarId)
    if (createdAvatar) worldMutationBus.broadcast({ kind: 'agent_avatar_added', payload: createdAvatar })
    broadcastAgentTypeWindows(agentType)
    scheduleSave()
    return avatarId
  }

  let registryRead = 0
  // A trip publishes its destination before the load finishes. Its departure may
  // be deleted in the meantime, even when it is no longer the active id (Kid 4338).
  const deletedWorlds = new Set<string>()
  // Worlds this page is deleting right now, and whether their room has already said they are gone.
  const deletingWorlds = new Map<string, { roomSaidGone: boolean }>()
  const warnWorld = (message: string) => {
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('oasis:notice', { detail: { message, tone: 'warn' } }))
  }

  // A deleted world cannot be saved on departure or reloaded if a switch fails.
  // In that case the caller has already checked and loaded the destination.
  const switchToWorld = (worldId: string, loaded?: WorldState) => {
    // A Collab Room guest or active Online World visit stays fenced until Go Local restores the local world.
    if (isCollabWorldFenced() || deletedWorlds.has(worldId)) return
    const previousActiveWorldId = get().activeWorldId
    // Whether and where the world he leaves is saved, decided together while it is still on screen (leavingWorldSave).
    const saveLeavingWorld = loaded ? null : leavingWorldSave()
    // Exit view mode if active — user clicked one of their own worlds
    if (get().isViewMode) {
      set({ isViewMode: false, isViewModeEditable: false, viewingWorldId: null, viewingWorldMeta: null, _worldReady: false })
    }
    // ░▒▓ RACE CONDITION FIX — kill any pending debounced saves from the OLD world ▓▒░
    // Without this, a stale save timer can fire AFTER the new world loads,
    // overwriting the new world's lights/sky with the old world's stale state.
    cancelPendingSave()
    // Relief stamps still waiting belong to the old world's visit: never sent into the next one.
    terrainBroadcaster.reset()
    // Tear down Realtime subscription for the old world
    get()._realtimeChannel?.unsubscribe()
    set({ _realtimeChannel: null })
    // Save the world he leaves (immediate, not debounced) — but ONLY if it was loaded, and only where it belongs
    saveLeavingWorld?.()

    // ░▒▓ Block saves during transition — prevents empty state nuke ▓▒░
    // Also clear the armed spell — it belonged to the previous world's context.
    // A reload still out for the world he leaves returns without ending itself: its flag would hold every save from here on.
    set({ _worldReady: false, _isReceivingRemoteUpdate: false, activeWorldId: worldId, selectedSpellId: null, _worldLoadedAt: newLine(null), _worldCommandAuthority: null, _lastRoomSnapshotRevision: 0 })

    // Switch to new world
    setActiveWorldId(worldId, { publish: true })
    // Merge Kid and Merge Goat (19 Dec): when the switch fails, what is still on screen has no loaded time of its own (the
    // switch started a new line), and from a visit it is not even his world. Made ready again, its next save went with no
    // version guard (over a newer copy of his world) or under his world's id. The world he left is loaded again instead,
    // as a failed visit does; saves wait for it. A failed request is handled as a missing world is.
    const backToWorldLeft = (why: string) => {
      if (get().activeWorldId !== worldId || deletedWorlds.has(worldId) || get().isViewMode || isCollabWorldFenced()) return
      const back = previousActiveWorldId || worldId
      if (deletedWorlds.has(back)) {
        // Keep the blocked departure as the recovery key. Back from a preview
        // during an outage must never load the failed target as a blank world.
        set({ activeWorldId: back, _worldReady: false, _worldLoadedAt: newLine(null) })
        void returnAfterDelete(back)
        return
      }
      console.error(`[World] Switch aborted: "${worldId}" ${why}. Loading "${back}" again.`)
      if (back !== worldId) setActiveWorldId(back, { publish: true })
      set({ _worldReady: false, activeWorldId: back, selectedSpellId: null })
      get().loadWorldState()
    }
    const loading = loaded ? Promise.resolve(loaded) : loadWorld(worldId, { failures: 'throw' })
    loading.then(world => {
      if (get().activeWorldId !== worldId || deletedWorlds.has(worldId) || get().isViewMode || isCollabWorldFenced()) return
      if (!world) {
        backToWorldLeft('does not exist')
        return
      }
      // Seed defaults for old worlds that never had lights (lights field undefined)
      const defaultLights: WorldLight[] = DEFAULT_WORLD_LIGHTS.map((l, i) => ({ ...l, id: `light-${l.type}-default-${i}`, visible: true } as WorldLight))
      const lights = world?.lights !== undefined ? (world?.lights || []) : defaultLights
      const portalGates = resolveDefaultPortalGates(worldId, world?.portalGates, world?.transforms)
      const spatialWebObjects = resolveDefaultSpatialWebObjects(worldId, world?.spatialWebObjects)
      const switchObjCount = (world?.conjuredAssetIds?.length || 0) + (world?.catalogPlacements?.length || 0) + (world?.craftedScenes?.length || 0) + portalGates.length + spatialWebObjects.length + (world?.paintStrokes?.length || 0) + (world?.text3dObjects?.length || 0)
      const sanitizedAgentAvatars = sanitizeAgentAvatarList(world?.agentAvatars || [])
      const normalizedAgentWorldState = normalizeSharedAgentAvatarWorldState({
        windows: world?.agentWindows || [],
        avatars: sanitizedAgentAvatars.entries,
        transforms: world?.transforms || {},
      })

      set({
        _worldReady: true,
        _loadedObjectCount: switchObjCount,
        _worldLoadedAt: newLine(world.savedAt || null),
        _roomCommandSaveGuards: clearUnreconciledRejectionInGuards(get()._roomCommandSaveGuards, worldId),
        activeWorldId: worldId,
        terrainParams: world?.terrain || null,
        terrainHeights: normalizeTerrainHeights(world?.terrainHeights),
        groundPresetId: world?.groundPresetId || 'none',
        groundTiles: world?.groundTiles || {},
        craftedScenes: world?.craftedScenes || [],
        worldConjuredAssetIds: world?.conjuredAssetIds || [],
        _worldFromRoom: false,
        placedCatalogAssets: world?.catalogPlacements || [],
        portalGates,
        spatialWebObjects,
        paintStrokes: world?.paintStrokes || [],
        text3dObjects: world?.text3dObjects || [],
        paintStrokePlayback: {},
        transforms: normalizedAgentWorldState.transforms,
        behaviors: world?.behaviors || {},
        worldLights: lights,
        worldSkyBackground: world?.skyBackgroundId || 'night007',
        // Every field the leaving save sends, from this world's own data (Merge Kid on 0e0f14d4: a switch kept the
        // world before's ambience, and leaving wrote its rain into this world).
        worldAmbience: world?.ambience || '',
        worldZoneStarts: readZoneStarts(world?.zoneStarts),
        worldSpawn: readWorldSpawn(world?.spawn),
        ...slideDeckFields(world),
        customGroundPresets: withGroundPresetsOf(world),
        placedAgentWindows: normalizedAgentWorldState.windows,
        placedAgentAvatars: normalizedAgentWorldState.avatars,
        liveAgentAvatarAudio: {},
        audioPlaybackScopes: {},
        localAudioBehaviors: {},
        selectedObjectId: null,
        inspectedObjectId: null,
        paintMode: false,
        paintBrushPresetId: null,
        // Clear undo/redo — snapshots are world-scoped, can't leak across worlds
        undoStack: [],
        redoStack: [],
        _undoBatch: null,
      })
      rememberWorldVisit({ id: worldId })
      console.log(`[World] Switched to: ${worldId}`, world ? `(terrain: ${!!world.terrain}, scenes: ${world.craftedScenes?.length || 0}, assets: ${world.conjuredAssetIds?.length || 0}, catalog: ${world.catalogPlacements?.length || 0}, sky: ${world.skyBackgroundId || 'night007'})` : '(empty)')
      // Opening a world never writes to it: any avatar normalization already lives in store state and rides along on the next real save.

      // Shared SSE world-events fanout handles remote tool updates.
      if (isBrowser) {
        set({ _realtimeChannel: null })
      }
    }, () => backToWorldLeft('did not load'))
  }

  const returnAfterDelete = async (removed: string, retryMs = 5000, visitHome?: string) => {
    const stillHere = () => get().activeWorldId === removed
    const previous = previousVisit(removed)
    const hosted = isBrowser && window.__oasisModeFallback === 'hosted'
    const fallback = isBrowser ? window.__oasisFallbackWorldId : undefined
    // A hosted deployment can set its own landing. Locally the shipped village
    // takes priority, independent of how many older worlds the owner still has.
    const hasDusk = !hosted && get().worldRegistry.some(w => w.id === OASIS_DUSK_WORLD_ID)
    const landing = hasDusk ? null : await getServerActiveWorld()
    if (!stillHere()) return
    const registry = get().worldRegistry.filter(w => !deletedWorlds.has(w.id))
    // Following two public doors in a row leaves a preview in history, not the
    // owned address behind Back. Try that address before the ordinary defaults.
    const back = visitHome ? { id: visitHome } : previous
    const candidates = returnWorlds(registry, removed, back, hosted, landing?.source === 'stored' ? undefined : landing?.worldId, fallback)
    // A deployment that names its first world takes everybody there, the maker too (Anorakdev, 27 Dec).
    const first = landing?.landing && !deletedWorlds.has(landing.landing) ? landing.landing : undefined
    if (first) candidates.unshift(first)
    for (const id of candidates) {
      const world = await loadWorld(id)
      if (!stillHere()) return
      if (!world || deletedWorlds.has(id)) continue
      const visiting = get().isViewMode || isCollabWorldFenced()
      const preview = id !== first && previous?.preview && registry.some(w => w.id === previous.id)
      if (visiting || preview) {
        // A new visit keeps its contents. A previous public preview reopens under
        // its own permissions. Both need a real world behind Back.
        setActiveWorldId(id, { publish: true, allowWhileFenced: true })
        // Keep Online World return target off the deleted world id too so Go Local loads the surviving world.
        if (useCollabSession.getState().returnLocalWorldId === removed) {
          useCollabSession.setState({ returnLocalWorldId: id })
        }
        // Changing the return address never makes the departing contents savable
        // as home. Only an ongoing visit retains its own version and permission.
        set({ activeWorldId: id, ...(visiting ? {} : { _worldReady: false, _worldLoadedAt: newLine(null) }) })
        if (!visiting && previous) get().enterViewMode(previous.id, previous.editable)
        if (useCollabSession.getState().restoringLocal) get().loadWorldState({ restoreFromOnline: true })
      } else {
        switchToWorld(id, world)
      }
      return
    }
    // Nothing loaded. Keep saves off and retry, never initialise the deleted id as blank.
    if (retryMs === 5000) warnWorld('World deleted. Could not load another world yet. Retrying…')
    setTimeout(async () => {
      if (!stillHere()) return
      await get().refreshWorldRegistry()
      if (stillHere()) void returnAfterDelete(removed, Math.min(60_000, retryMs * 2), visitHome)
    }, retryMs)
  }

  return ({

  // ─═̷─═̷─🧠 AI MODEL SETTINGS ─═̷─═̷─🧠
  craftModel: storedCraftModel(),

  // ─═̷─═̷─🔥 REALM STATE ─═̷─═̷─🔥
  conjuredAssets: [],
  worldConjuredAssetIds: [],
  craftedScenes: [],
  conjureVfxType: normalizeConjureVfx(stored('oasis-vfx')) ?? 'random',
  placedCatalogAssets: [],
  portalGates: [],
  localPortalGates: [],
  spatialWebObjects: [],
  paintStrokes: [],
  text3dObjects: [],
  paintStrokePlayback: {},
  selectedSpellId: null,
  paintBrushPanelOpen: false,
  paintBrushStretch: 1,
  text3dPanelOpen: false,
  paintHeldActive: false,
  paintBrushSettings: {
    color: '#ff3df0',
    thickness: 0.04,
    shininess: 0.7,
    distance: 3.0,
    mode: '3d',
    varyByVelocity: false,
  },
  text3dSettings: {
    text: 'hello',
    fontId: 'helvetiker_regular',
    size: 0.5,
    depth: 0.12,
    color: '#ffd166',
    shininess: 0.8,
    toneBias: 0.5,
  },
  sceneLibrary: [],

  // ─═̷─═̷─🪄 PLACEMENT MODE + VFX ─═̷─═̷─🪄
  placementPending: null,
  placementVfxType: normalizePlacementVfx(stored('oasis-placement-vfx')) ?? 'random',
  placementVfxDuration: parseFloat(stored('oasis-placement-duration') || '2.2'),
  activePlacementVfx: [],
  activeMarchOrderVfx: [],
  agentMaterializations: {},
  activeObjectOverlay: null,
  conjurePreview: null,
  craftingInProgress: false,
  craftingPrompt: null,
  craftingPosition: null,

  // ─═̷─═̷─🌍 TERRAIN + WORLD STATE ─═̷─═̷─🌍
  terrainParams: null,
  terrainHeights: createFlatTerrainHeights(),
  terrainBrushPanelOpen: false,
  terrainBrushMode: 'texture' as TerrainBrushMode,
  groundTool: 'paintbrush' as 'paintbrush' | 'fullpaint',
  groundErase: false,
  terrainBrushIntensity: DEFAULT_TERRAIN_BRUSH_INTENSITY,
  terrainBrushRadius: DEFAULT_TERRAIN_BRUSH_RADIUS,
  terrainBrushDirection: 'up' as TerrainBrushDirection,
  groundPresetId: 'none',
  groundTiles: {},
  paintMode: false,
  paintBrushPresetId: null,
  paintBrushSize: 1,
  selectedObjectId: null,
  inspectedObjectId: null,
  transformMode: 'translate' as const,
  oldHandles: false,
  transforms: {},
  behaviors: {},
  audioPlaybackScopes: {},
  localAudioBehaviors: {},
  objectMeshStats: {},
  worldLights: [],
  worldSkyBackground: '',
  worldAmbience: '',
  worldSpawn: null, worldSpawnPending: false, worldZoneStarts: undefined,
  slidePlaces: [],
  slideTransitionSeconds: SLIDE_TRANSITION_DEFAULT,
  slideEffect: SLIDE_EFFECT_DEFAULT,
  slidePreset: DECK_LOOK_DEFAULT.preset,
  slideAlignment: DECK_LOOK_DEFAULT.alignment,
  slideTransition: DECK_LOOK_DEFAULT.transition,
  slideSky: DECK_LOOK_DEFAULT.sky,
  slideStandScale: STAND_SCALE_DEFAULT,
  slideAuthored: null,
  activeWorldId: isBrowser ? getActiveWorldId() : 'forge-default',
  worldRegistry: [],
  _worldFromRoom: false,
  _worldReady: false,  // ░▒▓ GUARD: prevents saving empty state before world load completes ▓▒░
  _loadedObjectCount: 0,  // ░▒▓ SANITY CHECK: set on load, checked on save — blocks catastrophic nukes ▓▒░
  _realtimeChannel: null,
  _isReceivingRemoteUpdate: false,
  _worldLoadedAt: null,
  _worldCommandAuthority: null,
  _lastRoomSnapshotRevision: 0,
  _roomCommandSaveGuards: {},
  setWorldCommandAuthority: (authority) => {
    const prevAuthority = get()._worldCommandAuthority
    set({ _worldCommandAuthority: authority })
    // Connection dropped while waiting for a room `spawn.set` reply: restore the old spot, re-enable buttons,
    // and warn if we are still standing in that same world.
    if (pendingSpawnCommand && (!authority || authority.worldId !== pendingSpawnCommand.worldId || !authority.canWrite)) {
      const pending = pendingSpawnCommand
      pendingSpawnCommand = null
      const stillHere = pending.worldId === currentLoadedWorldId()
      if (stillHere) {
        suppressSpawnTeleportForWorld(pending.worldId)
        set({ worldSpawn: pending.prevSpawn, worldSpawnPending: false })
        if (pending.notice && prevAuthority?.worldId === pending.worldId) {
          tellWorld('Could not set arrival spot here. Try again.', 'warn')
        }
      } else {
        set({ worldSpawnPending: false })
      }
    }
  },
  markWorldCommandSubmitted: (worldId, commandId, kind) => {
    if (capturingSpawnCommand && kind === 'spawn.set' && capturingSpawnCommand.worldId === worldId) {
      capturingSpawnCommand.commandId = commandId
    }
    const now = Date.now()
    set(state => {
      const existing = state._roomCommandSaveGuards[worldId] || {
        pending: {},
        suppressFullSaveUntil: 0,
        legacyFallbackUntil: 0,
      }
      return {
        _roomCommandSaveGuards: {
          ...state._roomCommandSaveGuards,
          [worldId]: {
            pending: { ...existing.pending, [commandId]: now + 30_000 },
            suppressFullSaveUntil: Math.max(existing.suppressFullSaveUntil, now + 30_000),
            legacyFallbackUntil: existing.legacyFallbackUntil,
            ...(existing.unreconciledRejectedIds ? { unreconciledRejectedIds: existing.unreconciledRejectedIds } : {}),
          },
        },
      }
    })
  },
  markWorldCommandSettled: (worldId, commandId, outcome, _kind) => {
    const now = Date.now()
    set(state => {
      const existing = state._roomCommandSaveGuards[worldId]
      if (!existing && outcome !== 'rejected') return {}
      const pending = { ...(existing?.pending ?? {}) }
      delete pending[commandId]
      const activePending = Object.fromEntries(
        Object.entries(pending).filter(([, expiresAt]) => expiresAt > now),
      )
      const hasPending = Object.keys(activePending).length > 0
      const legacyFallbackUntil = outcome === 'legacy' ? now + 3_000 : (existing?.legacyFallbackUntil ?? 0)
      const suppressFullSaveUntil = outcome === 'legacy'
        ? 0
        : hasPending
          ? Math.max(existing?.suppressFullSaveUntil ?? 0, now + 30_000)
          : now + (outcome === 'accepted' ? 2_000 : 750)
      const nextRejectedIds: Record<string, true> = { ...(existing?.unreconciledRejectedIds ?? {}) }
      if (outcome === 'rejected') nextRejectedIds[commandId] = true
      else if (outcome === 'legacy') delete nextRejectedIds[commandId]
      const hasUnreconciled = Object.keys(nextRejectedIds).length > 0
      return {
        _roomCommandSaveGuards: {
          ...state._roomCommandSaveGuards,
          [worldId]: {
            pending: activePending,
            suppressFullSaveUntil,
            legacyFallbackUntil,
            ...(hasUnreconciled ? { unreconciledRejectedIds: nextRejectedIds } : {}),
          },
        },
      }
    })
    if (outcome === 'rejected' && worldId === currentLoadedWorldId()) {
      // Drop any waiting full-snapshot save so a rejected optimistic mutation cannot ride out with an earlier edit.
      cancelPendingSave()
    }
    if (pendingSpawnCommand && pendingSpawnCommand.id === commandId) {
      const pending = pendingSpawnCommand
      pendingSpawnCommand = null
      const stillHere = pending.worldId === currentLoadedWorldId()
      if (!stillHere) {
        set({ worldSpawnPending: false })
        return
      }
      if (outcome === 'accepted') {
        set({ worldSpawnPending: false })
        if (pending.notice) {
          if (pending.nextSpawn) get().spawnPlacementVfx(pending.nextSpawn.position)
          tellWorld(pending.notice, 'info')
        }
      } else {
        suppressSpawnTeleportForWorld(pending.worldId)
        set({ worldSpawn: pending.prevSpawn, worldSpawnPending: false })
        if (pending.notice) {
          tellWorld('Could not set arrival spot here. Try again.', 'warn')
        }
      }
    }
  },

  // ─═̷─═̷─📋 MINDCRAFT 3D ─═̷─═̷─📋
  applyRoomWorldSnapshot: (worldId, world, options = {}) => {
    const state = get()
    const onlineSession = useCollabSession.getState()
    const onlineActive = onlineSession.role === 'online' && !onlineSession.restoringLocal
    const currentWorldId = state.viewingWorldId || state.activeWorldId
    if (!worldId || (!onlineActive && (currentWorldId !== worldId || deletedWorlds.has(worldId)))) return
    const incomingRevision = Number.isFinite(options.revision) ? Math.max(0, Math.floor(options.revision as number)) : 0
    if (incomingRevision > 0 && incomingRevision < state._lastRoomSnapshotRevision) {
      console.warn('[World] Ignored stale room snapshot:', worldId, 'rev=', incomingRevision, 'current=', state._lastRoomSnapshotRevision)
      return
    }
    const guard = state._roomCommandSaveGuards[worldId]
    const now = Date.now()
    const hasPendingCommand = Boolean(guard && Object.values(guard.pending).some(expiresAt => expiresAt > now))
    if (hasPendingCommand && incomingRevision > 0 && incomingRevision <= state._lastRoomSnapshotRevision) {
      console.warn('[World] Deferred room snapshot while local commands are pending:', worldId, 'rev=', incomingRevision)
      return
    }

    cancelPendingSave()
    const defaultLights: WorldLight[] = DEFAULT_WORLD_LIGHTS.map((l, i) => ({ ...l, id: `light-${l.type}-default-${i}`, visible: true } as WorldLight))
    const lights = world.lights !== undefined ? world.lights : defaultLights
    // A room's world comes in under this page's local world id. Portals and web objects never cross (COLLAB_WORLD_KEYS),
    // and that id must not bring the local world's own back: an empty Online World showed Portal Zero's portals and altars.
    const fromRoom = onlineActive || isCollabGuest()
    const portalGates = fromRoom ? [] : resolveDefaultPortalGates(worldId, world.portalGates, world.transforms)
    const spatialWebObjects = fromRoom ? [] : resolveDefaultSpatialWebObjects(worldId, world.spatialWebObjects)
    const loadedObjCount = (world.conjuredAssetIds?.length || 0)
      + (world.catalogPlacements?.length || 0)
      + (world.craftedScenes?.length || 0)
      + portalGates.length
      + spatialWebObjects.length
      + (world.paintStrokes?.length || 0)
      + (world.text3dObjects?.length || 0)
    const existingCustomIds = new Set(state.customGroundPresets.map(p => p.id))
    const newCustom = (world.customGroundPresets || []).filter((p: import('../lib/forge/ground-textures').GroundPreset) => !existingCustomIds.has(p.id))
    const mergedCustom = [...state.customGroundPresets, ...newCustom]
    if (newCustom.length > 0) persist('oasis-custom-ground', JSON.stringify(mergedCustom))
    const sanitizedAgentAvatars = sanitizeAgentAvatarList(world.agentAvatars || [])
    const normalizedAgentWorldState = normalizeSharedAgentAvatarWorldState({
      windows: world.agentWindows || [],
      avatars: sanitizedAgentAvatars.entries,
      transforms: world.transforms || {},
    })
    runWithoutQuestTracking(() => set({
      // Ready only with the world's own version: without one, a save would go with no version guard (Merge Goat, 19 Dec).
      // A Collab Room guest or an active Online World visit is ready without savedAt — preview view-mode flags are
      // already cleared on online entry before the socket opens, so the connection never restarts on snapshot.
      // Local oasis.db writes remain fenced at every entry point by isCollabWorldFenced().
      _worldReady: onlineActive || isCollabGuest() || ((state.isViewMode ? state.isViewModeEditable : true) && Boolean(world.savedAt)),
      ...(isCollabGuest() || isCollabOnlineWorld() ? { undoStack: [], redoStack: [], _undoBatch: null } : {}),
      _isReceivingRemoteUpdate: false,
      _loadedObjectCount: loadedObjCount,
      _worldLoadedAt: newLine(world.savedAt || null),
      _lastRoomSnapshotRevision: Math.max(state._lastRoomSnapshotRevision, incomingRevision),
      _roomCommandSaveGuards: clearUnreconciledRejectionInGuards(state._roomCommandSaveGuards, worldId),
      terrainParams: world.terrain || null,
      terrainHeights: normalizeTerrainHeights(world.terrainHeights),
      groundPresetId: world.groundPresetId || 'none',
      groundTiles: world.groundTiles || {},
      craftedScenes: world.craftedScenes || [],
      worldConjuredAssetIds: world.conjuredAssetIds || [],
      _worldFromRoom: fromRoom,
      placedCatalogAssets: world.catalogPlacements || [],
      portalGates,
      spatialWebObjects,
      paintStrokes: world.paintStrokes || [],
      text3dObjects: world.text3dObjects || [],
      paintStrokePlayback: {},
      transforms: normalizedAgentWorldState.transforms,
      behaviors: world.behaviors || {},
      worldLights: lights,
      worldSkyBackground: world.skyBackgroundId || 'night007',
      worldAmbience: world.ambience || '',
      worldZoneStarts: readZoneStarts(world.zoneStarts),
      worldSpawn: readWorldSpawn(world.spawn),
      ...slideDeckFields(world),
      customGroundPresets: mergedCustom,
      placedAgentWindows: normalizedAgentWorldState.windows,
      placedAgentAvatars: normalizedAgentWorldState.avatars,
      liveAgentAvatarAudio: {},
      audioPlaybackScopes: {},
      localAudioBehaviors: {},
    }))
    console.info('[World] Applied room snapshot:', worldId, 'rev=', options.revision ?? '?', 'reason=', options.reason || 'room', '| objects:', loadedObjCount)
  },


  // ─═̷─═̷─💻 3D AGENT WINDOWS ─═̷─═̷─💻
  placedAgentWindows: [],
  placedAgentAvatars: [],
  liveAgentAvatarAudio: {},
  agentActivity: {},
  focusedAgentWindowId: null,
  focusedImageId: null,
  _preFocusCameraState: null,

  // ─═̷─═̷─🧑 AVATAR ─═̷─═̷─🧑
  avatar3dUrl: rememberedOwnBody() ?? DEFAULT_PROFILE_AVATAR_3D_URL, // the profile's own comes a moment later (ProfileButton)

  // ─═̷─═̷─🖼️ IMAGINE — text-to-image ─═̷─═̷─🖼️
  generatedImages: JSON.parse(stored('oasis-generated-images') || '[]') as GeneratedImage[],
  customGroundPresets: JSON.parse(stored('oasis-custom-ground') || '[]') as import('../lib/forge/ground-textures').GroundPreset[],

  // ─═̷─═̷─👁️ VIEW MODE ─═̷─═̷─👁️
  isViewMode: false,
  viewingWorldMeta: null,
  isViewModeEditable: false,
  viewingWorldId: null,

  // ─═̷─═̷─⏪ UNDO/REDO STATE ─═̷─═̷─⏪
  undoStack: [],
  redoStack: [],
  _undoBatch: null,
  _isUndoRedoing: false,

  // ─═̷─═̷─⚙️ SETTINGS ACTIONS ─═̷─═̷─⚙️
  setCraftModel: (craftModel) => {
    const normalizedCraftModel = normalizeCraftChoice(craftModel)
    persist('oasis-craft-model.v2', normalizedCraftModel)
    set({ craftModel: normalizedCraftModel })
  },

  // ─═̷─═̷─🔥 REALM ACTIONS ─═̷─═̷─🔥
  setConjuredAssets: (conjuredAssets) => set({ conjuredAssets }),
  addConjuredAsset: (asset) => set((state) => ({ conjuredAssets: [...state.conjuredAssets, asset] })),
  updateConjuredAsset: (id, updates) => set((state) => ({
    conjuredAssets: state.conjuredAssets.map(a => a.id === id ? { ...a, ...updates } : a),
  })),
  removeConjuredAsset: (id) => set((state) => ({
    conjuredAssets: state.conjuredAssets.filter(a => a.id !== id),
  })),
  placeConjuredAssetInWorld: (assetId) => {
    withUndo('Place conjured', '✨', () => {
      set((state) => ({
        worldConjuredAssetIds: state.worldConjuredAssetIds.includes(assetId)
          ? state.worldConjuredAssetIds
          : [...state.worldConjuredAssetIds, assetId],
      }))
    })
    scheduleSave()
  },
  setAgentAvatarTransform: (id, transform) => {
    set((state) => {
      const avatarIndex = state.placedAgentAvatars.findIndex(avatar => avatar.id === id)
      if (avatarIndex < 0) return state

      const nextTransforms = { ...state.transforms }
      delete nextTransforms[id]

      const folded = foldTransformIntoAgentAvatar(state.placedAgentAvatars[avatarIndex], transform)
      const nextAvatars = [...state.placedAgentAvatars]
      nextAvatars[avatarIndex] = folded.avatar

      return {
        placedAgentAvatars: nextAvatars,
        transforms: nextTransforms,
      }
    })
    // Mirror the bus broadcast in setObjectTransform — when setObjectTransform
    // detects an agent-avatar id it re-routes here, but the broadcast was
    // missing on this branch, so dragging an agent avatar was invisible to
    // peers even though applyRemoteObjectTransform already handles the
    // receive-side agent-avatar branch.
    worldMutationBus.broadcast({
      kind: 'object_transformed',
      payload: { id, position: transform.position, rotation: transform.rotation, scale: transform.scale },
    })
    scheduleSave()
  },
  removeConjuredAssetFromWorld: (assetId) => {
    if (!canWriteCurrentWorld()) return
    if (!get().worldConjuredAssetIds.includes(assetId)) return
    withUndo('Remove conjured', '🗑️', () => {
      runLocalWorldCommand('object.remove', { id: assetId })
      set((state) => ({
        selectedObjectId: state.selectedObjectId === assetId ? null : state.selectedObjectId,
        inspectedObjectId: state.inspectedObjectId === assetId ? null : state.inspectedObjectId,
      }))
    })
    scheduleSave()
  },
  addCraftedScene: (scene, options) => {
    // ░▒▓ Spawn at the position already set on the scene (derived from avatar forward) ▓▒░
    withUndo('Add crafted', '🔮', () => {
      runLocalWorldCommand('crafted.add', { scene })
    }, options)
    // Persist to library — survives deletion from world (not a gallery copy: its scene is there already, or ships)
    if (options?.library !== false) {
      addToSceneLibrary(scene).then(() =>
        getSceneLibrary().then(lib => set({ sceneLibrary: lib }))
      )
    }
    // ░▒▓ Spell VFX on materialization ▓▒░ (not for a small gift put down: the burst hid it)
    if (options?.effect !== false) {
      get().spawnPlacementVfx(scene.position)
      worldMutationBus.broadcast({ kind: 'placement_vfx', payload: { position: scene.position } })
    }
    // Auto-save world on scene add
    scheduleSave()
  },
  canWriteCurrentWorld: () => canWriteCurrentWorld(),
  removeCraftedScene: (id) => {
    if (!canWriteCurrentWorld()) return
    if (!get().craftedScenes.some(scene => scene.id === id)) return
    withUndo('Remove crafted', '🗑️', () => {
      runLocalWorldCommand('crafted.remove', { id })
      set((state) => ({
        selectedObjectId: state.selectedObjectId === id ? null : state.selectedObjectId,
        inspectedObjectId: state.inspectedObjectId === id ? null : state.inspectedObjectId,
      }))
    })
    scheduleSave()
  },
  updateCraftedScene: (id, updates) => {
    runLocalWorldCommand('crafted.update', { id, updates })
  },
  applyRemoteCraftedScene: (scene) => {
    set(state => {
      const existed = state.craftedScenes.some(existing => existing.id === scene.id)
      return {
        craftedScenes: existed
          ? state.craftedScenes.map(existing => existing.id === scene.id ? { ...existing, ...scene, id: existing.id } : existing)
          : [...state.craftedScenes, scene],
        _loadedObjectCount: existed ? state._loadedObjectCount : state._loadedObjectCount + 1,
      }
    })
  },
  applyRemoteCraftedSceneUpdate: (id, updates) => {
    set(state => {
      const existing = state.craftedScenes.find(scene => scene.id === id)
      const hadObjects = (existing?.objects?.length || 0) > 0
      const nextScenes = state.craftedScenes.map(scene => scene.id === id ? { ...scene, ...updates } : scene)
      const nextScene = nextScenes.find(scene => scene.id === id)
      const hasObjects = (nextScene?.objects?.length || 0) > 0
      if (!hadObjects && hasObjects && nextScene?.position && isBrowser) {
        window.setTimeout(() => get().spawnPlacementVfx(nextScene.position), 0)
      }
      return { craftedScenes: nextScenes }
    })
  },
  setConjureVfxType: (conjureVfxType) => {
    persist('oasis-vfx', conjureVfxType)
    set({ conjureVfxType })
  },

  // ─═̷─═̷─📦 CATALOG ASSET ACTIONS ─═̷─═̷─📦
  removeCatalogAsset: (id) => {
    if (!canWriteCurrentWorld()) return
    const asset = get().placedCatalogAssets.find(a => a.id === id)
    if (!asset) return
    withUndo(`Delete ${asset?.name || 'object'}`, 'delete', () => {
      runLocalWorldCommand('object.remove', { id })
      set(state => ({
        selectedObjectId: state.selectedObjectId === id ? null : state.selectedObjectId,
        inspectedObjectId: state.inspectedObjectId === id ? null : state.inspectedObjectId,
        audioPlaybackScopes: Object.fromEntries(Object.entries(state.audioPlaybackScopes).filter(([key]) => key !== id)),
        localAudioBehaviors: Object.fromEntries(Object.entries(state.localAudioBehaviors).filter(([key]) => key !== id)),
      }))
    })
    scheduleSave()
  },
  applyRemoteCatalogPlacement: (placement: CatalogPlacement) => {
    set(state => {
      if (state.placedCatalogAssets.some(existing => existing.id === placement.id)) return state
      return { placedCatalogAssets: [...state.placedCatalogAssets, placement] }
    })
  },
  applyRemoteCatalogUpdate: (id: string, updates: Partial<CatalogPlacement>) => {
    set(state => ({
      placedCatalogAssets: state.placedCatalogAssets.map(asset =>
        asset.id === id ? { ...asset, ...updates } : asset
      ),
    }))
  },
  applyRemoteCatalogRemoval: (id: string) => {
    set(state => ({
      placedCatalogAssets: state.placedCatalogAssets.filter(a => a.id !== id),
      selectedObjectId: state.selectedObjectId === id ? null : state.selectedObjectId,
    }))
  },
  applyRemoteSpatialWebObject: (object) => {
    set(state => {
      const existed = state.spatialWebObjects.some(existing => existing.id === object.id)
      return {
        spatialWebObjects: existed
          ? state.spatialWebObjects.map(existing => existing.id === object.id ? { ...existing, ...object, id: existing.id } : existing)
          : [...state.spatialWebObjects, object],
        _loadedObjectCount: existed ? state._loadedObjectCount : state._loadedObjectCount + 1,
      }
    })
  },
  applyRemoteSpatialWebUpdate: (id, updates) => {
    set(state => ({
      spatialWebObjects: state.spatialWebObjects.map(object =>
        object.id === id ? { ...object, ...updates, id: object.id } : object,
      ),
    }))
  },
  applyRemoteSpatialWebValue: (payload) => {
    const { id, value, event, lastInteractionAt, interactionCount, statusMessage, errorMessage } = payload
    set(state => ({
      spatialWebObjects: state.spatialWebObjects.map(object =>
        object.id === id
          ? {
              ...object,
              value,
              ...(event ? { lastEvent: event } : {}),
              ...(lastInteractionAt ? { lastInteractionAt } : {}),
              ...(typeof interactionCount === 'number' ? { interactionCount } : {}),
              ...(statusMessage !== undefined ? { statusMessage } : {}),
              ...(errorMessage !== undefined ? { errorMessage } : {}),
            }
          : object,
      ),
    }))
  },

  // ─═̷─═̷─📚 SCENE LIBRARY ACTIONS ─═̷─═̷─📚
  // Spatial web primitives: the "website as a place" object layer.
  placeSpatialWebObjectAt: (object, position) => {
    const placedObject: SpatialWebObject = {
      ...object,
      position: [position[0], object.position?.[1] ?? 1.15, position[2]],
    }
    withUndo(`Place ${object.label}`, 'WWW', () => {
      runLocalWorldCommand('spatial.add', { object: placedObject })
      set({ placementPending: null })
    })
    exitPlacementIfActive()
    get().spawnPlacementVfx(placedObject.position)
    worldMutationBus.broadcast({ kind: 'placement_vfx', payload: { position: placedObject.position } })
    scheduleSave()
    awardXp('PLACE_CATALOG_OBJECT', get().activeWorldId)
  },
  updateSpatialWebObject: (id, updates) => {
    runLocalWorldCommand('spatial.update', { id, updates })
    scheduleSave()
  },
  setSpatialWebObjectValue: (id, value) => {
    const now = new Date().toISOString()
    const existing = get().spatialWebObjects.find(object => object.id === id)
    if (existing && spatialObjectBelongsToGoogleForm(existing) && existing.type !== 'button' && existing.type !== 'output'
      && formAnswersFrozen(get().spatialWebObjects, existing.formId)) return
    const interactionCount = (existing?.interactionCount || 0) + 1
    const keepLocal = spatialObjectBelongsToGoogleForm(existing)
    set(state => ({
      spatialWebObjects: state.spatialWebObjects.map(object =>
        object.id === id ? { ...object, value, lastEvent: 'change', lastInteractionAt: now, interactionCount } : object,
      ),
    }))
    if (!keepLocal) {
      worldMutationBus.broadcast({ kind: 'spatial_web_value_set', payload: { id, value, event: 'change', lastInteractionAt: now, interactionCount } })
      scheduleSave()
    }
  },
  interactSpatialWebObject: async (id, event = 'press', requestedValue) => {
    const object = get().spatialWebObjects.find(entry => entry.id === id)
    if (!object) return
    // An answered question stays answerable: E or a click reopens it with its current answer, until Send.
    // A readout plate only shows; and once the form is sent nothing in it changes any more (only its exit button answers).
    if (object.visualStyle === 'answer-readout' || object.visualStyle === 'form-state' || object.visualStyle === 'visa-state') return
    if (object.formId && spatialObjectBelongsToGoogleForm(object) && object.action?.type !== 'submit_form'
      && formAnswersFrozen(get().spatialWebObjects, object.formId)) return
    // A gift goes into the presser's own hands: nothing is marked, saved, sent to others or lit up in the world, so it
    // works in a read-only world too.
    if (object.type === 'button' && object.action?.type === 'gift') {
      playSpatialWebSound(giveGift(object.action.targetObjectId || '') ? 'buttonClick' : 'error')
      return
    }

    const now = new Date().toISOString()
    const effectPosition = resolveSpatialWebObjectPosition(object, get().transforms[id])
    const loadedWorldId = currentLoadedWorldId()
    const keepInteractionLocal = (
      isWelcomeHubWorld(loadedWorldId)
      && object.action?.type === 'create_world_from_google_form'
    ) || object.id === PORTAL_ZERO_SPELLBOOK_PICKUP_ID || spatialObjectBelongsToGoogleForm(object)
    const scheduleSpatialInteractionSave = () => {
      if (keepInteractionLocal) return
      scheduleSave()
    }
    const patchSpatialObject = (targetId: string, updates: Partial<SpatialWebObject>) => {
      set(state => ({
        spatialWebObjects: state.spatialWebObjects.map(entry =>
          entry.id === targetId ? { ...entry, ...updates, id: entry.id } : entry,
        ),
      }))
      const target = get().spatialWebObjects.find(entry => entry.id === targetId)
      if (!keepInteractionLocal && !spatialObjectBelongsToGoogleForm(target)) {
        worldMutationBus.broadcast({ kind: 'spatial_web_updated', payload: { id: targetId, updates } })
      }
    }
    const markInteraction = (updates: Partial<SpatialWebObject> = {}, actualEvent: SpatialWebEventName = event) => {
      const existing = get().spatialWebObjects.find(entry => entry.id === id)
      const nextUpdates: Partial<SpatialWebObject> = {
        ...updates,
        lastEvent: actualEvent,
        lastInteractionAt: now,
        interactionCount: (existing?.interactionCount || 0) + 1,
      }
      set(state => ({
        spatialWebObjects: state.spatialWebObjects.map(entry =>
          entry.id === id ? { ...entry, ...nextUpdates, id: entry.id } : entry,
        ),
      }))
      if (!keepInteractionLocal) {
        worldMutationBus.broadcast({ kind: 'spatial_web_updated', payload: { id, updates: nextUpdates } })
      }
    }
    const clearSpatialPromptSelection = () => {
      set(state => ({
        selectedObjectId: state.selectedObjectId === id ? null : state.selectedObjectId,
        inspectedObjectId: state.inspectedObjectId === id ? null : state.inspectedObjectId,
      }))
    }

    const runWorldToolAction = async (
      action: NonNullable<SpatialWebObject['action']>,
      valueForArgs: SpatialWebValue | undefined,
    ): Promise<boolean> => {
      const tool = action.tool?.trim()
      if (!tool || !SPATIAL_WEB_WORLD_TOOL_ALLOWLIST.has(tool)) return false
      const worldId = get().viewingWorldId || get().activeWorldId
      const args = resolveSpatialWorldToolArgs(action, valueForArgs, worldId)

      try {
        const response = await fetch('/api/oasis-tools', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tool, args }),
        })
        const result = await response.json().catch(() => null) as { ok?: boolean } | null
        if (!response.ok || result?.ok === false) return false

        if (tool === 'set_sky' && (typeof args.presetId === 'string' || typeof args.skyBackgroundId === 'string')) {
          const resolvedSky = resolveSkyBackgroundToolPreset(args.presetId || args.skyBackgroundId)
          if (resolvedSky) {
            set({ worldSkyBackground: resolvedSky.id })
            worldMutationBus.broadcast({ kind: 'sky_changed', payload: { skyBackgroundId: resolvedSky.id } })
          }
        } else if (tool === 'set_ground_preset' && typeof args.presetId === 'string') {
          set({ groundPresetId: args.presetId })
          worldMutationBus.broadcast({ kind: 'ground_changed', payload: { groundPresetId: args.presetId } })
        } else if (tool === 'paint_ground_tiles' && Array.isArray(args.tiles)) {
          const paintedTiles: Array<{ x: number; z: number; presetId: string }> = []
          set(state => {
            const nextTiles = { ...state.groundTiles }
            for (const tile of args.tiles as Array<Record<string, unknown>>) {
              if (!tile || typeof tile !== 'object') continue
              const x = Math.floor(Number(tile.x))
              const z = Math.floor(Number(tile.z))
              const presetId = typeof tile.presetId === 'string' ? tile.presetId : typeof args.presetId === 'string' ? args.presetId : ''
              if (!Number.isFinite(x) || !Number.isFinite(z) || !presetId) continue
              nextTiles[`${x},${z}`] = presetId
              paintedTiles.push({ x, z, presetId })
            }
            return { groundTiles: nextTiles }
          })
          for (const tile of paintedTiles) {
            worldMutationBus.broadcast({
              kind: 'ground_painted',
              payload: { cx: tile.x, cz: tile.z, presetId: tile.presetId, size: 1, stretch: 1 },
            })
          }
        } else if (tool === 'modify_object' && typeof args.objectId === 'string') {
          const objectId = args.objectId
          const behaviorUpdates: Partial<ObjectBehavior> = {}
          if (typeof args.visible === 'boolean') behaviorUpdates.visible = args.visible
          if (typeof args.label === 'string') behaviorUpdates.label = args.label
          if (Object.keys(behaviorUpdates).length > 0) {
            set(state => ({
              behaviors: {
                ...state.behaviors,
                [objectId]: {
                  ...(state.behaviors[objectId] || { visible: true, movement: { type: 'static' as const } }),
                  ...behaviorUpdates,
                },
              },
            }))
            worldMutationBus.broadcast({ kind: 'behavior_updated', payload: { id: objectId, updates: behaviorUpdates } })
          }
        }
        return true
      } catch {
        return false
      }
    }

    const altarLine = contentLine
    const stillAtAltar = () => contentLine === altarLine && currentLoadedWorldId() === loadedWorldId &&
      get().spatialWebObjects.some(entry => entry.id === id)
    const openPortalToWorld = (targetWorldId: string, targetWorldName: string, delayMs: number) => {
      if (typeof window === 'undefined') return
      const sourceWorldId = loadedWorldId
      if (!sourceWorldId || sourceWorldId === targetWorldId) return
      const shouldKeepPortalLocal = isWelcomeHubWorld(sourceWorldId)
      const portalPosition: [number, number, number] = shouldKeepPortalLocal
        ? derivePersonalPortalPosition(object, effectPosition)
        : [effectPosition[0] + 3, 0, effectPosition[2]]
      const schedule = window.setTimeout || globalThis.setTimeout
      schedule(() => {
        if (!stillAtAltar()) return
        const portalGate: PortalGate = {
          id: `${shouldKeepPortalLocal ? 'local-' : ''}portal-${id}-generated-world`,
          variant: 'stargate-vortex',
          label: targetWorldName,
          position: portalPosition,
          rotationY: portalRotationTowardCenter(portalPosition),
          scale: 1,
          width: 2.8,
          height: 3.4,
          direction: 'one-way',
          sourceWorldId,
          targetWorldId,
          targetWorldName,
          action: { type: 'load_world', worldId: targetWorldId, worldName: targetWorldName },
        }
        set(state => ({
          ...(shouldKeepPortalLocal
            ? {
              localPortalGates: [
                ...state.localPortalGates.filter(gate => gate.id !== portalGate.id),
                portalGate,
              ],
            }
            : {
              portalGates: [
                ...state.portalGates.filter(gate => gate.id !== portalGate.id),
                portalGate,
              ],
            }),
        }))
        playFormsPortalRevealSound()
        get().spawnPlacementVfx(portalPosition, 'realitydetonation')
        if (!shouldKeepPortalLocal) {
          scheduleSpatialInteractionSave()
          worldMutationBus.broadcast({ kind: 'portal_added', payload: portalGate })
          worldMutationBus.broadcast({ kind: 'placement_vfx', payload: { position: portalPosition, typeOverride: 'realitydetonation' } })
        }
      }, delayMs)
    }

    const openLocalPortalToPortalZero = (delayMs: number) => {
      if (typeof window === 'undefined') return
      const sourceWorldId = get().viewingWorldId || get().activeWorldId
      if (!sourceWorldId || sourceWorldId === WELCOME_HUB_WORLD_ID) return
      // Place the exit portal clearly to the right of the 6.6 m receipt (edge at +3.3) at the receipt's depth (local +5.2, -4.6) so neither the portal nor its sign runs into the receipt in any layout.
      const portalPosition = formExitPortalPosition(effectPosition, object.rotation?.[1] ?? 0)
      const schedule = window.setTimeout || globalThis.setTimeout
      schedule(async () => {
        // Only on an Oasis that has Portal Zero (the deployed Oasis and the package do not): no gate to nowhere.
        if (!(await loadWorld(WELCOME_HUB_WORLD_ID).catch(() => null))) return
        const portalGate: PortalGate = {
          id: `portal-${id}-portal-zero`,
          variant: 'stargate-vortex',
          label: 'Portal Zero',
          position: portalPosition,
          rotationY: portalRotationTowardCenter(portalPosition),
          scale: 1,
          width: 2.8,
          height: 3.4,
          direction: 'one-way',
          sourceWorldId,
          targetWorldId: WELCOME_HUB_WORLD_ID,
          targetWorldName: 'Portal Zero',
          action: { type: 'load_world', worldId: WELCOME_HUB_WORLD_ID, worldName: 'Portal Zero' },
        }
        set(state => ({
          worldRegistry: upsertWorldRegistryMeta(state.worldRegistry, {
            id: WELCOME_HUB_WORLD_ID,
            name: 'Portal Zero',
            icon: '0',
            visibility: 'core',
            objectCount: 0,
            visitCount: 0,
            createdAt: new Date().toISOString(),
            lastSavedAt: new Date().toISOString(),
          }),
          portalGates: [
            ...state.portalGates.filter(gate => gate.id !== portalGate.id),
            portalGate,
          ],
        }))
        get().spawnPlacementVfx(portalPosition)
        worldMutationBus.broadcast({ kind: 'portal_added', payload: portalGate })
        worldMutationBus.broadcast({ kind: 'placement_vfx', payload: { position: portalPosition } })
      }, delayMs)
    }

    const openLocalPortalToOasis = (delayMs: number, customPosition?: [number, number, number]) => {
      if (typeof window === 'undefined') return
      const sourceWorldId = get().viewingWorldId || get().activeWorldId
      if (!sourceWorldId) return
      // Place the exit portal clearly to the right of the 6.6 m receipt (edge at +3.3) at the receipt's depth (local +5.2, -4.6) so neither the portal nor its "Enter the Oasis" sign runs into the receipt in any layout.
      const portalPosition = customPosition ?? formExitPortalPosition(effectPosition, object.rotation?.[1] ?? 0)
      const schedule = window.setTimeout || globalThis.setTimeout
      schedule(() => {
        // The visitor may have travelled on since the Send: the exit belongs to the hall that was sent from.
        if ((get().viewingWorldId || get().activeWorldId) !== sourceWorldId) return
        const portalGate: PortalGate = {
          id: `local-portal-${id}-play-oasis`,
          variant: 'stargate-vortex',
          label: 'Enter the Oasis',
          position: portalPosition,
          rotationY: portalRotationTowardCenter(portalPosition),
          scale: 1,
          width: 2.8,
          height: 3.4,
          direction: 'one-way',
          sourceWorldId,
          action: {
            type: 'external_url',
            url: OASIS_PLAY_PATH,
            label: 'Enter the Oasis',
            requiresConfirm: false,
          },
        }
        set(state => ({
          localPortalGates: [
            ...state.localPortalGates.filter(gate => gate.id !== portalGate.id),
            portalGate,
          ],
        }))
        playFormsPortalRevealSound()
        get().spawnPlacementVfx(portalPosition, 'fireflies', { duration: 1.2 })
      }, delayMs)
    }

    if (object.id === PORTAL_ZERO_SPELLBOOK_PICKUP_ID) {
      playSpatialWebSound('winner')
      markInteraction({
        statusMessage: 'SPELLBOOK AWAKENED',
        submittedAt: now,
        errorMessage: undefined,
      }, event)
      clearSpatialPromptSelection()
      get().spawnPlacementVfx(effectPosition, 'hexstorm')
      if (isBrowser) {
        window.dispatchEvent(new CustomEvent('oasis:spellbook-open', {
          detail: { spellId: 'catalog-place', source: 'portal-zero-spellbook-pickup' },
        }))
      }
      scheduleSpatialInteractionSave()
      return
    }

    if (object.type === 'text') {
      if (isFormsFrontDoorAltar(object)) {
        // The front door's altar: the page's own paste dialog (FormsFrontDoor) takes it from here.
        if (isBrowser) window.dispatchEvent(new CustomEvent(FORMS_DOOR_OPEN_EVENT))
        return
      }
      if (object.action?.type === 'create_world_from_google_form') {
        // Portal Zero always accepts a fresh form. Other built altars advertise Copy URL.
        if (!isWelcomeHubWorld(loadedWorldId) && object.visualStyle === 'google-form-altar' &&
            object.generatedWorldId && object.generatedWorldUrl) {
          const copied = await copyText(object.generatedWorldUrl)
          if (stillAtAltar()) tellWorld(copied ? 'World link copied.' : 'Could not copy the world link.', copied ? 'info' : 'warn')
          return
        }
        const isTestAltar = object.action.testMode === true
        const currentValue = Array.isArray(object.value)
          ? object.value.join(', ')
          : object.value === null || object.value === undefined
            ? ''
            : String(object.value)
        const promptInitialValue = isGoogleFormsInput(currentValue) ? currentValue : ''
        // The Oasis's own dialog (loaded here, so the store does not import the UI).
        const promptText = typeof window !== 'undefined'
          ? await (await import('@/components/ui-kit')).kitPrompt({ title: object.label || 'Your answer', placeholder: object.placeholder, defaultValue: promptInitialValue, confirm: 'OK' })
          : null
        if (promptText === null || !stillAtAltar()) return
        const formUrl = extractFirstUrl(promptText)
        const answerKey = isTestAltar ? parseTestAnswerKey(promptText) : undefined
        playSpatialWebSound('buttonClick')
        markInteraction({
          value: promptText,
          statusMessage: isTestAltar ? 'BUILDING TEST WORLD' : 'BUILDING WORLD',
          errorMessage: undefined,
          generatedWorldId: undefined,
          generatedWorldName: undefined,
          generatedWorldUrl: undefined,
          generatedQrUrl: undefined,
        }, 'change')
        clearSpatialPromptSelection()

        try {
          const response = await fetch('/api/oasis-tools', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              tool: isTestAltar ? 'create_test_world_from_google_form' : 'create_world_from_google_form',
              args: {
                formUrl,
                visibility: 'unlisted',
                publicBaseUrl: isBrowser ? window.location.origin : undefined,
                ...(answerKey ? { answerKey } : {}),
              },
            }),
          })
          const result = await response.json().catch(() => null) as {
            ok?: boolean
            message?: string
            error?: string
            data?: { worldId?: string; worldName?: string; worldUrl?: string; qrUrl?: string; visibility?: WorldMeta['visibility'] }
          } | null
          if (!stillAtAltar()) return
          if (!response.ok || result?.ok === false || !result?.data?.worldId || !result.data.worldUrl) {
            const message = result?.error || result?.message || `Could not build form world: HTTP ${response.status}`
            markInteraction({ statusMessage: 'Build failed.', errorMessage: message }, 'change')
            playSpatialWebSound('error')
            scheduleSpatialInteractionSave()
            return
          }

          const generatedWorldName = result.data.worldName || 'Generated form world'
          const generatedAt = new Date().toISOString()
          set(state => ({
            worldRegistry: upsertWorldRegistryMeta(state.worldRegistry, {
              id: result.data!.worldId!,
              name: generatedWorldName,
              icon: 'UI',
              visibility: result.data!.visibility || 'unlisted',
              objectCount: 0,
              visitCount: 0,
              createdAt: generatedAt,
              lastSavedAt: generatedAt,
            }),
          }))
          markInteraction({
            value: promptText,
            generatedWorldId: result.data.worldId,
            generatedWorldName,
            generatedWorldUrl: result.data.worldUrl,
            generatedQrUrl: result.data.qrUrl,
            statusMessage: isTestAltar ? 'TEST WORLD BUILT! PORTAL OPENING...' : 'FORMS WORLD BUILT! PORTAL OPENING...',
            errorMessage: undefined,
            submittedAt: new Date().toISOString(),
          }, 'submit')
          openPortalToWorld(result.data.worldId, generatedWorldName, 3000)
          if (isBrowser) get().refreshWorldRegistry()
        } catch (error) {
          if (!stillAtAltar()) return
          markInteraction({
            statusMessage: 'Build failed.',
            errorMessage: error instanceof Error ? error.message : 'Could not build form world.',
          }, 'change')
          playSpatialWebSound('error')
        }
        scheduleSpatialInteractionSave()
        return
      }

      const currentValue = Array.isArray(object.value)
        ? object.value.join(', ')
        : object.value === null || object.value === undefined
          ? ''
          : String(object.value)
      // A date or a time is checked (and asked again with the format) before it becomes the answer.
      let nextText: string | null = null
      let ask = object.label || 'Your text'
      let lastTyped: string | null = null
      setActiveSpatialTypingId(id)
      try {
        for (let attempt = 0; attempt < 4 && typeof window !== 'undefined'; attempt += 1) {
          const typed: string | null = await (await import('@/components/ui-kit')).kitPrompt({ title: ask, placeholder: object.placeholder, defaultValue: lastTyped ?? currentValue, confirm: 'OK' })
          if (typed === null) break
          // A prompt that answers after the Send began (or after it finished) changes nothing.
          if (formAnswersFrozen(get().spatialWebObjects, object.formId)) return
          lastTyped = typed
          if (typed.trim() === '' && !object.required) { nextText = ''; break } // an optional answer can be cleared
          const clean = normalizeFormAnswer(object.inputKind, typed)
          if (clean !== null) { nextText = clean; break }
          ask = `${object.label || 'Your text'}\n${formAnswerFormatHint(object.inputKind)}`
          playSpatialWebSound('error')
        }
      } finally {
        if (getActiveSpatialTypingId() === id) setActiveSpatialTypingId(null)
      }
      if (nextText !== null && !formAnswersFrozen(get().spatialWebObjects, object.formId)) {
        playSpatialWebSound('buttonClick')
        markInteraction({ value: nextText }, 'change')
        clearSpatialPromptSelection()
        if (object.visualStyle === 'form-paper' || object.visualStyle === 'visa-paper') {
          // Physical visa/form paper writes quietly in ink — zero confetti or random placement VFX.
        } else if (spatialObjectBelongsToGoogleForm(object)) {
          get().spawnPlacementVfx(effectPosition, 'fireflies', { duration: 1.0 })
        } else {
          get().spawnPlacementVfx(effectPosition)
        }
        scheduleSpatialInteractionSave()
      }
      return
    }

    // A Studio station the video job cannot do yet (soon), or one that always runs (transcription): F or a click changes
    // nothing; its plate shows one line of what it will do (Anorak, 1 Dec 15:03: never look as if it works). Before the
    // key check: SOON wins over NEEDS A KEY.
    const stationHere = stationById(id)
    if (stationHere && stationStatus(stationHere.key) !== 'works') {
      if (isBrowser) {
        try { useAudioManager.getState().playUrl(STATION_CUES.auto.sound) } catch { /* no sound */ }
        window.dispatchEvent(new CustomEvent('oasis:studio-station-line', { detail: { id, line: stationStatusLine(stationHere.key) } }))
      }
      return
    }

    // A Studio station whose key this person lacks (AI voice, Illustration): F or a click opens the keychain at that key
    // (Architect, 6 Dec, Anorak's call; the panel says NEEDS A KEY with the key's name).
    const keychainEntry = studioStationKeychain(id)
    if (keychainEntry) {
      playSpatialWebSound('modeSwitch')
      if (typeof window !== 'undefined') void import('@/components/village/keychain-store').then(m => m.openKeychain(keychainEntry)).catch(() => {})
      return
    }

    // A Studio station whose skill this machine lacks is one to learn: F or a click opens that skill's sheet (the
    // Academy's pop-up, oasis:open-skill-sheet) instead of turning it (lib/studio/studio-locks.ts).
    const skillToLearn = studioSkillToLearn(id)
    if (skillToLearn) {
      playSpatialWebSound('modeSwitch')
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('oasis:open-skill-sheet', { detail: { skillId: skillToLearn } }))
      return
    }

    // A Studio station also takes any value of its own set that its stored options don't list (a panel's count, range
    // or level: show worlds, step 2).
    const ownStation = stationById(id)
    const chosen = requestedValue !== undefined && object.type === 'select' && (
      (object.options || []).some(option => option.value === requestedValue)
      || (ownStation !== null && typeof requestedValue === 'string' && stationValue(ownStation, requestedValue) === requestedValue)
    )
    const nextValue = chosen ? requestedValue : getNextSpatialWebValue(object)
    if (nextValue !== undefined) {
      // A Studio station's drum answers the press itself (lastInteractionAt): its glows, its ring and the one turn
      // sound, the same for an agent's set_studio_station (Anorak 15:17 and 15:25). Other controls click here.
      const turned = stationById(id)
      if (!turned) {
        playSpatialWebSound(object.type === 'toggle' || object.type === 'slider' ? 'modeSwitch' : 'buttonClick')
      } else if (typeof nextValue === 'string') {
        // His turn rides with his next message to Tyler (Anorak 15:25; lib/studio/studio-notes.ts).
        noteStationTurn(turned.key, nextValue)
        // And into the current show's file, once the show switch stands in the Studio (show worlds, step 2).
        noteShowStation(turned.key, nextValue, get().spatialWebObjects)
      }
      markInteraction({ value: nextValue }, 'change')
      // The show switch turned: that show's values onto the stations, swept out from the switch (shows-client.ts).
      if (id === SHOW_SWITCH_ID && typeof nextValue === 'string') {
        applyShow(nextValue, get().spatialWebObjects, (stationId, value) => get().updateSpatialWebObject(stationId, { value }))
      }
      if (object.action?.type === 'world_tool') {
        const ok = await runWorldToolAction(object.action, nextValue)
        if (ok) get().spawnPlacementVfx(effectPosition)
      }
      scheduleSpatialInteractionSave()
      return
    }

    if (object.type !== 'button') {
      playSpatialWebSound('buttonClick')
      markInteraction()
      scheduleSpatialInteractionSave()
      return
    }

    const action = object.action
    // The shrine opens its in-scene path field; the recording stays at its original path.
    // Make Video still sends the one message the server builds.
    if (action?.type === 'pick_clip') {
      playSpatialWebSound('buttonClick')
      markInteraction({}, event)
      openStudioRecording(id)
      return
    }
    if (action?.type === 'studio_make_video') {
      // A summon or a job going: further presses do nothing until it resolves (Anorak, 2 Dec 03:40; studio-job-follow.ts).
      if (studioJobBusy()) return
      // One sound for every press that gets an answer, also with no recording yet (the owner pressed F there, 1 Jan: "I
      // don't like that"). The line on the button says what is missing. Pressed again, the sound starts over.
      if (isBrowser) try { useAudioManager.getState().playUrl(MAKE_VIDEO_SOUND.url, MAKE_VIDEO_SOUND.volume) } catch { /* no sound */ }
      const pressedAt = Date.now()
      const state = get()
      const valueOf = (objectId: string) => state.spatialWebObjects.find(entry => entry.id === objectId)?.value
      // No clip yet: no flash, one plain line (Anorak, 1 Dec: say exactly what he sees, plainly).
      // A picked clip still on its way (a long take copies for a minute or more): say so, whether or not an older clip
      // is on the shrine (Tyler: it would have sent the old one), and not 'Pick a clip first'.
      const copy = clipCopying()
      if (copy) {
        const line = studioCopyingLine(copy.name, copy.percent)
        markInteraction({ description: line, errorMessage: undefined }, event)
        scheduleSpatialInteractionSave()
        return
      }
      const pickedClip = valueOf(STUDIO_IDS.shrine)
      if (typeof pickedClip !== 'string' || !pickedClip) {
        markInteraction({ description: STUDIO_NO_CLIP_LINE, errorMessage: STUDIO_NO_CLIP_LINE }, event)
        scheduleSpatialInteractionSave()
        return
      }
      markInteraction({ description: 'Sending…', errorMessage: undefined }, event)
      get().spawnPlacementVfx(effectPosition, 'realitydetonation', { silent: true })
      setStudioJobPhase('sending')
      let result: Awaited<ReturnType<typeof makeStudioVideo>>
      try {
        result = await makeStudioVideo({
          clipPath: valueOf(STUDIO_IDS.shrine),
          stations: Object.fromEntries(STUDIO_STATIONS.map(station => [station.key, valueOf(station.id)])),
          worldId: currentLoadedWorldId(),
          agents: Object.values(state.agentEngine.agents).map(agent => ({ id: agent.id, name: agent.name })),
          // Summon Tyler: 'Summoning Tyler…', then his tools' one-time setup, shown on the button as it goes.
          // Saved too, so the line is the world's (other visitors, a test reading the save), not only this tab's.
          onUpdate: line => { patchSpatialObject(id, { description: line, errorMessage: undefined }); scheduleSpatialInteractionSave() },
        })
      } catch (error) {
        result = { ok: false, line: `Make Video failed: ${error instanceof Error ? error.message : String(error)}` }
      }
      // Refused at once: the line says why, and nothing clanks into the drums. A failure that comes later is heard.
      if (!result.ok && Date.now() - pressedAt > 2000) playSpatialWebSound('error')
      patchSpatialObject(id, { description: result.line, errorMessage: result.ok ? undefined : result.line })
      // Sent: the button follows the job: 'Tyler is editing…' until his result is in the world (Done) or his turn ends
      // without it (his own reason); presses stay idle meanwhile (Anorak 03:40).
      if (result.ok && result.job && result.agentId) {
        const agentId = result.agentId
        setStudioJobPhase('editing')
        followStudioJob({
          job: result.job,
          sentAt: Date.now(),
          read: () => ({ placements: get().placedCatalogAssets, agent: get().agentEngine.agents[agentId], run: get().spatialWebObjects.find(o => o.id === RUN_STATUS_ID)?.value }),
          onLine: line => patchSpatialObject(id, { description: line, errorMessage: undefined }),
          onEnd: outcome => {
            setStudioJobPhase('idle')
            patchSpatialObject(id, { description: outcome.line, errorMessage: outcome.state === 'failed' ? outcome.line : undefined })
            if (outcome.state === 'failed') playSpatialWebSound('error')
            scheduleSpatialInteractionSave()
            // A job that ended may have changed what this machine has: the Academy's station plates read again (5197010a).
            if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('oasis:skill-needs-refresh'))
          },
        })
      } else {
        setStudioJobPhase('idle')
      }
      // Sent: Upload goes back to OFF, so it never carries over to a next job (Tyler; Anorak 22:02).
      if (result.ok) for (const oneJob of oneJobStationsToReset(get().spatialWebObjects)) patchSpatialObject(oneJob, { value: STUDIO_ONE_JOB_REST })
      scheduleSpatialInteractionSave()
      return
    }
    if (action?.type === 'set_value' && action.targetObjectId) {
      playSpatialWebSound('buttonClick')
      const target = get().spatialWebObjects.find(entry => entry.id === action.targetObjectId)
      let targetValue = action.value ?? target?.value ?? null
      // A checkbox field: each orb toggles its own choice in the list, so any subset can be picked.
      if (target?.type === 'multiselect' && typeof action.value === 'string') {
        const held = Array.isArray(target.value) ? target.value.map(String) : []
        targetValue = held.includes(action.value) ? held.filter(entry => entry !== action.value) : [...held, action.value]
      }
      if (target) {
        const targetUpdates: Partial<SpatialWebObject> = {
          value: targetValue,
          lastEvent: 'change',
          lastInteractionAt: now,
          interactionCount: (target.interactionCount || 0) + 1,
        }
        patchSpatialObject(action.targetObjectId, targetUpdates)
      }
      markInteraction({}, event)
      scheduleSpatialInteractionSave()
      return
    }

    if (action?.type === 'submit_form' && object.formId) {
      if (object.submittedAt) {
        playSpatialWebSound('modeSwitch')
        if (action.destination?.type === 'google_form' || spatialObjectBelongsToGoogleForm(object)) {
          openLocalPortalToOasis(250)
        }
        return
      }
      // Google refuses a response that leaves a Required question empty: say which ones, before anything is sent.
      const missing = missingRequiredLabels(get().spatialWebObjects, object.formId)
      if (missing.length > 0) {
        playSpatialWebSound('error')
        const note = `Answer the Required question${missing.length === 1 ? '' : 's'} first:\n${missing.map(label => `- ${label}`).join('\n')}`
        for (const entry of get().spatialWebObjects.filter(entry => entry.formId === object.formId && entry.type === 'output' && entry.id !== id && entry.visualStyle === 'form-receipt')) {
          patchSpatialObject(entry.id, { value: note, receiptRows: undefined })
        }
        return
      }
      // One Send at a time per form: a click plus E, or a double tap, must not post two responses.
      if (sendingFormIds.has(object.formId)) return
      sendingFormIds.add(object.formId)
      playSpatialWebSound('buttonClick')
      const originWorldId = get().viewingWorldId || get().activeWorldId
      const built = buildSpatialWebSubmission(get().spatialWebObjects, object.formId)
      // A scale nobody moved has no answer (its slider only starts at the minimum): Google gets nothing for it.
      const untouchedScales = new Set(get().spatialWebObjects
        .filter(entry => entry.formId === object.formId && entry.type === 'slider' && (entry.interactionCount ?? 0) === 0)
        .map(entry => entry.id))
      const toGoogle = action.destination?.type === 'google_form'
      const payload = {
        ...built,
        fields: toGoogle ? built.fields.filter(field => !untouchedScales.has(field.id)) : built.fields,
        ...(action.destination ? { destination: action.destination } : {}),
      }
      // The receipt is made from what went out, not from the fields as they stand when the answer comes back.
      const receiptRows = formReceiptRowsFromFields(built.fields.map(field => toGoogle && untouchedScales.has(field.id) ? { ...field, value: null } : field))
      // Only this Oasis's own form endpoints, judged after ../ and escapes (Merge Goat, 28 Nov).
      const endpoint = safeSpatialSubmitEndpoint(action.endpoint)
      let status = action.successMessage || 'Submitted.'
      let submitSucceeded = false
      let submitResult: SpatialSubmitResponse | null = null

      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        submitResult = await response.json().catch(() => null) as SpatialSubmitResponse | null
        if (!response.ok || submitResult?.ok === false) {
          status = submitResult?.error || submitResult?.message || `Submit failed: HTTP ${response.status}`
        } else if (submitResult?.message) {
          status = submitResult.message
          submitSucceeded = true
        } else {
          submitSucceeded = true
        }
      } catch (error) {
        status = error instanceof Error ? `Submit failed: ${error.message}` : 'Submit failed.'
      } finally {
        sendingFormIds.delete(object.formId)
      }
      // The visitor travelled to another world while Google answered: what was sent stays sent, but nothing of this
      // hall (receipt, exit portal, sounds) is written into the world they are standing in now.
      if ((get().viewingWorldId || get().activeWorldId) !== originWorldId) return

      const grade = submitResult?.data?.grade
      const gradeLines = grade?.details?.length
        ? [
            '',
            `Score: ${grade.correctCount ?? 0}/${grade.totalCount ?? grade.details.length} (${grade.percent ?? 0}%)`,
            ...grade.details.map((detail: { label?: string; correct?: boolean }) => `${detail.correct ? 'OK' : 'MISS'} ${detail.label || 'Question'}`),
          ].join('\n')
        : ''
      const receipt = `${status}${gradeLines}\n\n${summarizeSpatialWebSubmission(payload)}`
      const isSample = isShowcaseResponseUrl(action.destination?.responseUrl)
      const receiptHeader = formatFormReceiptHeader({ status, grade, isSample, submitSucceeded })
      const outputIds = get().spatialWebObjects
        .filter(entry => entry.formId === object.formId && entry.type === 'output' && entry.id !== id)
        .map(entry => entry.id)
      for (const outputId of outputIds) {
        patchSpatialObject(outputId, { value: receipt, submittedAt: payload.submittedAt, receiptRows, receiptStatus: receiptHeader })
      }
      markInteraction({ submittedAt: submitSucceeded ? payload.submittedAt : object.submittedAt }, 'submit')
      if (submitSucceeded) {
        const isStampStyle = object.visualStyle === 'form-stamp' || object.visualStyle === 'visa-stamp'
        if (!isStampStyle) {
          playSpatialWebSound('winner')
        }
        const isGoogleForm = action.destination?.type === 'google_form' || spatialObjectBelongsToGoogleForm(object)
        // Google Form halls celebrate with the pedestal's own short confetti burst; stamp crossings use the officer's thud + dry dust.
        if (!isGoogleForm) {
          get().spawnPlacementVfx(effectPosition)
        }
        if (isGoogleForm) {
          if (isBrowser) {
            const stampDetail = { formId: object.formId, submitId: id, submittedAt: payload.submittedAt }
            window.dispatchEvent(new CustomEvent('oasis:form-stamped', { detail: stampDetail }))
            window.dispatchEvent(new CustomEvent('oasis:visa-stamped', { detail: stampDetail }))
            const submitYaw = object.rotation?.[1] ?? 0
            const browserPos: [number, number, number] = isStampStyle
              ? [2.45, 2.05, -13.0]
              : [
                  Number((effectPosition[0] + Math.cos(submitYaw) * 3.15).toFixed(3)),
                  2.05,
                  Number((effectPosition[2] - Math.sin(submitYaw) * 3.15).toFixed(3)),
                ]
            const browserYaw = isStampStyle ? -0.28 : submitYaw - 0.24
            const sourceWorldId = currentLoadedWorldId()
            const activeMeta = get().worldRegistry.find(w => w.id === sourceWorldId)
            window.dispatchEvent(new CustomEvent('oasis:form-submitted-preview', {
              detail: {
                formId: object.formId || id,
                submitId: id,
                submittedAt: payload.submittedAt,
                sourceWorldId,
                title: activeMeta?.name || 'Google Form',
                embedUrl: null,
                isSample,
                rows: receiptRows,
                position: browserPos,
                rotationY: browserYaw,
                delayMs: isStampStyle ? 2000 : 1000,
              },
            }))
          }
          // Visa crossing places the portal straight down the road beyond the lifted boom barrier (after officer slam!).
          const visaPortalPos: [number, number, number] | undefined = isStampStyle
            ? [0.4, 0, effectPosition[2] - 6.0]
            : undefined
          openLocalPortalToOasis(isStampStyle ? 2200 : 1600, visaPortalPos)
        } else {
          openLocalPortalToPortalZero(5000)
        }
        if (isBrowser && submitResult?.data?.geminiPrompt) {
          window.dispatchEvent(new CustomEvent('oasis:gemini-live-prompt', {
            detail: { prompt: submitResult.data.geminiPrompt, source: 'spatial-test-submit' },
          }))
        }
      } else {
        playSpatialWebSound('error')
      }
      scheduleSpatialInteractionSave()
      return
    }

    if (action?.type === 'world_tool') {
      playSpatialWebSound('buttonClick')
      markInteraction()
      const ok = await runWorldToolAction(action, object.value)
      if (ok) get().spawnPlacementVfx(effectPosition)
      scheduleSpatialInteractionSave()
      return
    }

    playSpatialWebSound('buttonClick')
    markInteraction()
    get().spawnPlacementVfx(effectPosition)
    scheduleSpatialInteractionSave()
  },
  removeSpatialWebObject: (id) => {
    if (!canWriteCurrentWorld()) return
    const object = get().spatialWebObjects.find(entry => entry.id === id)
    if (!object) return
    withUndo(`Delete ${object?.label || 'spatial web object'}`, 'delete', () => {
      runLocalWorldCommand('spatial.remove', { id })
      set(state => ({
        selectedObjectId: state.selectedObjectId === id ? null : state.selectedObjectId,
        inspectedObjectId: state.inspectedObjectId === id ? null : state.inspectedObjectId,
      }))
    })
    scheduleSave()
  },

  // ─═̷─═̷─🎨 PAINT STROKE ACTIONS ─═̷─═̷─🎨
  // Strokes are flat point lists rebuilt into TubeGeometry/Line on render.
  // Local writer adds + saves; applyRemote* paths skip the save (author saves).
  addPaintStroke: (stroke) => {
    if (!canWriteCurrentWorld()) return
    withUndo('Paint stroke', 'paint', () => {
      set(state => ({ paintStrokes: [...state.paintStrokes, stroke] }))
    })
    scheduleSave()
  },
  updatePaintStroke: (id, updates) => {
    if (!canWriteCurrentWorld()) return
    const clean = sanitizePaintStrokeUpdates(updates)
    if (Object.keys(clean).length === 0) return
    withUndo('Update stroke', 'paint', () => {
      runLocalWorldCommand('stroke.update', { id, updates: clean })
    })
    scheduleSave()
  },
  removePaintStroke: (id) => {
    if (!canWriteCurrentWorld()) return
    if (!get().paintStrokes.some(stroke => stroke.id === id)) return
    withUndo('Delete stroke', 'delete', () => {
      runLocalWorldCommand('stroke.remove', { id })
      set(state => ({
        selectedObjectId: state.selectedObjectId === id ? null : state.selectedObjectId,
        inspectedObjectId: state.inspectedObjectId === id ? null : state.inspectedObjectId,
      }))
    })
    scheduleSave()
  },
  applyRemotePaintStroke: (stroke) => {
    set(state => {
      if (state.paintStrokes.some(existing => existing.id === stroke.id)) return state
      return { paintStrokes: [...state.paintStrokes, stroke] }
    })
  },
  applyRemotePaintStrokeUpdated: (id, updates) => {
    const clean = sanitizePaintStrokeUpdates(updates)
    if (Object.keys(clean).length === 0) return
    set(state => ({
      paintStrokes: state.paintStrokes.map(stroke => stroke.id === id ? { ...stroke, ...clean } : stroke),
    }))
  },
  applyRemotePaintStrokeRemoval: (id) => {
    set(state => ({
      paintStrokes: state.paintStrokes.filter(s => s.id !== id),
      selectedObjectId: state.selectedObjectId === id ? null : state.selectedObjectId,
      inspectedObjectId: state.inspectedObjectId === id ? null : state.inspectedObjectId,
    }))
  },
  playPaintStroke: (id, durationSec, loop = false) => {
    set(state => ({
      paintStrokePlayback: {
        ...state.paintStrokePlayback,
        [id]: { progress: 0, durationSec: Math.max(0.5, durationSec), startedAt: performance.now(), loop },
      },
    }))
  },
  setPaintStrokePlaybackProgress: (id, progress) => {
    set(state => {
      const entry = state.paintStrokePlayback?.[id]
      if (!entry) return state
      return {
        paintStrokePlayback: { ...state.paintStrokePlayback, [id]: { ...entry, progress } },
      }
    })
  },
  stopPaintStrokePlayback: (id) => {
    set(state => {
      if (!state.paintStrokePlayback?.[id]) return state
      const next = { ...state.paintStrokePlayback }
      delete next[id]
      return { paintStrokePlayback: next }
    })
  },

  // ─═̷─═̷─📜 TEXT 3D ACTIONS ─═̷─═̷─📜
  addText3dObject: (object) => {
    if (!canWriteCurrentWorld()) return
    const normalizedObject: Text3DObject = { ...object, text: clampText3DInput(object.text) }
    withUndo('Place 3D text', 'text', () => {
      runLocalWorldCommand('text3d.add', { object: normalizedObject })
    })
    get().spawnPlacementVfx(normalizedObject.position)
    scheduleSave()
  },
  updateText3dObject: (id, updates) => {
    if (!canWriteCurrentWorld()) return
    const sanitizedUpdates = updates.text !== undefined
      ? { ...updates, text: clampText3DInput(updates.text) }
      : updates
    withUndo('Update 3D text', 'text', () => {
      runLocalWorldCommand('text3d.update', { id, updates: sanitizedUpdates })
    })
    scheduleSave()
  },
  removeText3dObject: (id) => {
    if (!canWriteCurrentWorld()) return
    if (!get().text3dObjects.some(object => object.id === id)) return
    withUndo('Delete 3D text', 'delete', () => {
      runLocalWorldCommand('text3d.remove', { id })
      set(state => ({
        selectedObjectId: state.selectedObjectId === id ? null : state.selectedObjectId,
        inspectedObjectId: state.inspectedObjectId === id ? null : state.inspectedObjectId,
      }))
    })
    scheduleSave()
  },
  applyRemoteText3dAdded: (object) => {
    set(state => {
      if (state.text3dObjects.some(existing => existing.id === object.id)) return state
      return { text3dObjects: [...state.text3dObjects, object] }
    })
  },
  applyRemoteText3dUpdated: (id, updates) => {
    set(state => ({
      text3dObjects: state.text3dObjects.map(t => t.id === id ? { ...t, ...updates } : t),
    }))
  },
  applyRemoteText3dRemoved: (id) => {
    set(state => ({
      text3dObjects: state.text3dObjects.filter(t => t.id !== id),
      selectedObjectId: state.selectedObjectId === id ? null : state.selectedObjectId,
      inspectedObjectId: state.inspectedObjectId === id ? null : state.inspectedObjectId,
    }))
  },

  // ─═̷─═̷─📖 SPELLBOOK ACTIONS ─═̷─═̷─📖
  setSelectedSpellId: (id) => set({ selectedSpellId: id }),

  // ─═̷─═̷─🎨 PAINT TOOL UI ACTIONS ─═̷─═̷─🎨
  setPaintBrushPanelOpen: (open) => {
    // Mutual exclusion: opening the paint wand retracts the terrain brush
    // (both want canvas pointer events + the InputManager 'paint' state).
    // Also exit any in-progress ground-paint or sculpt mode + cancel a
    // pending object placement.
    set(open ? {
      paintBrushPanelOpen: true,
      terrainBrushPanelOpen: false,
      paintMode: false,
      paintBrushPresetId: null,
      terrainBrushMode: 'texture' as TerrainBrushMode,
      placementPending: null,
    } : { paintBrushPanelOpen: false })
  },
  setText3dPanelOpen: (open) => set({ text3dPanelOpen: open }),
  setPaintHeldActive: (active) => {
    if (active && !canWriteCurrentWorld()) {
      set({ paintHeldActive: false })
      return
    }
    set({ paintHeldActive: active })
    // The wand is an overlay on the current base camera mode, not its own
    // camera state. Third-person stays third-person; noclip stays noclip.
    // Scene.tsx performs the only allowed auto-switch: orbit -> noclip.
    // PaintBrushPanel deliberately doesn't push a UI layer, so pointer lock
    // can be requested here when the active base mode supports it.
    try {
      const im = require('../lib/input-manager').useInputManager.getState()
      if (active) {
        im.requestPointerLock()
      } else if (im.inputState === 'paint') {
        // Cleanup for older sessions that may still have entered the legacy
        // temporary paint state.
        im.returnToPrevious()
      }
    } catch { /* noop in non-browser contexts */ }
  },
  updatePaintBrushSettings: (updates) => set(state => ({ paintBrushSettings: { ...state.paintBrushSettings, ...updates } })),
  updateText3dSettings: (updates) => set(state => ({ text3dSettings: { ...state.text3dSettings, ...updates } })),

  placePortalGateAt: ({ variant, label, action, targetWorldId, targetWorldName, direction = 'two-way', position, rotationY = 0 }) => {
    const activeWorldId = currentLoadedWorldId()
    const activeWorldName = (get().viewingWorldId && get().viewingWorldMeta?.name)
      || get().worldRegistry.find(world => world.id === activeWorldId)?.name || 'This world'
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    const gateId = `portal-${stamp}-a`
    const resolvedTargetWorldId = action?.type === 'load_world' ? action.worldId : targetWorldId
    const resolvedTargetWorldName = action?.type === 'load_world' ? action.worldName : targetWorldName
    const resolvedAction = action || (resolvedTargetWorldId
      ? { type: 'load_world' as const, worldId: resolvedTargetWorldId, worldName: resolvedTargetWorldName }
      : undefined)
    const linkedPortalId = direction === 'two-way' && resolvedTargetWorldId ? `portal-${stamp}-b` : undefined
    const gate: PortalGate = {
      id: gateId,
      variant,
      label,
      position,
      rotationY,
      scale: 1,
      width: 2.4,
      height: 3.2,
      direction,
      sourceWorldId: activeWorldId,
      targetWorldId: resolvedTargetWorldId,
      targetWorldName: resolvedTargetWorldName,
      action: resolvedAction,
      linkedPortalId,
      inert: !resolvedAction && !resolvedTargetWorldId,
    }

    withUndo(`Place portal${resolvedTargetWorldName ? ` to ${resolvedTargetWorldName}` : ''}`, 'portal', () => {
      runLocalWorldCommand('portal.add', { gate })
      set({ placementPending: null })
    })
    exitPlacementIfActive()
    get().spawnPlacementVfx(position)
    scheduleSave()

    if (!isCollabWorldFenced() && direction === 'two-way' && resolvedTargetWorldId && linkedPortalId) {
      void (async () => {
        if (isCollabWorldFenced()) return
        const targetState = await loadWorld(resolvedTargetWorldId)
        if (!targetState || isCollabWorldFenced()) return
        if ((targetState.portalGates || []).some(existing => existing.id === linkedPortalId || existing.linkedPortalId === gateId)) return
        const existingTargetGates = targetState.portalGates || []
        const returnPosition: [number, number, number] = [30, 0, 0]
        const returnGate: PortalGate = {
          id: linkedPortalId,
          variant,
          position: returnPosition,
          rotationY: portalRotationTowardCenter(returnPosition),
          scale: 1,
          width: 2.4,
          height: 3.2,
          direction: 'two-way',
          sourceWorldId: resolvedTargetWorldId,
          targetWorldId: activeWorldId,
          targetWorldName: activeWorldName,
          action: { type: 'load_world', worldId: activeWorldId, worldName: activeWorldName },
          linkedPortalId: gateId,
          autoLayout: 'portal-area',
        }
        const { version: _version, savedAt: _savedAt, ...targetSaveState } = targetState
        await saveWorld({
          ...targetSaveState,
          portalGates: layoutPortalAreaGates(
            [...existingTargetGates, returnGate],
            targetState.transforms,
          ),
        }, resolvedTargetWorldId, targetState.savedAt ? { clientLoadedAt: targetState.savedAt } : {})
      })()
    }

    awardXp('PLACE_CATALOG_OBJECT', activeWorldId)
    return gateId
  },

  removePortalGate: (id) => {
    if (!canWriteCurrentWorld()) return
    const gate = get().portalGates.find(portal => portal.id === id)
    if (!gate) return
    withUndo('Delete portal', 'portal', () => {
      runLocalWorldCommand('portal.remove', { id })
      set(state => ({
        selectedObjectId: state.selectedObjectId === id ? null : state.selectedObjectId,
        inspectedObjectId: state.inspectedObjectId === id ? null : state.inspectedObjectId,
      }))
    })
    scheduleSave()

    if (!isCollabWorldFenced() && gate?.direction === 'two-way' && gate.targetWorldId && gate.linkedPortalId) {
      void (async () => {
        if (isCollabWorldFenced()) return
        const targetState = await loadWorld(gate.targetWorldId)
        if (!targetState?.portalGates?.length || isCollabWorldFenced()) return
        const { version: _version, savedAt: _savedAt, ...targetSaveState } = targetState
        await saveWorld({
          ...targetSaveState,
          portalGates: targetState.portalGates.filter(portal => portal.id !== gate.linkedPortalId),
        }, gate.targetWorldId, { clearsWorld: true, ...(targetState.savedAt ? { clientLoadedAt: targetState.savedAt } : {}) })
      })()
    }
  },
  updatePortalGate: (id, updates) => {
    const gate = get().portalGates.find(portal => portal.id === id)
    if (!gate) return
    const mergedGate = { ...gate, ...updates }
    const mergedAction = mergedGate.action?.type === 'load_world' ? mergedGate.action : null
    const shouldNormalizeLoadWorld = updates.action?.type === 'load_world'
      || (!updates.action && (mergedGate.action?.type === 'load_world' || Boolean(updates.targetWorldId || gate.targetWorldId)))
    const targetWorldId = shouldNormalizeLoadWorld
      ? (updates.targetWorldId || mergedAction?.worldId || gate.targetWorldId)
      : undefined
    const targetWorldName = targetWorldId
      ? get().worldRegistry.find(world => world.id === targetWorldId)?.name
        || updates.targetWorldName
        || mergedAction?.worldName
        || gate.targetWorldName
      : undefined
    const normalizedUpdates: Partial<PortalGate> = targetWorldId && targetWorldName
      ? {
        ...updates,
        label: targetWorldName,
        targetWorldId,
        targetWorldName,
        action: { type: 'load_world', worldId: targetWorldId, worldName: targetWorldName },
      }
      : updates
    let updatedGate: PortalGate | undefined
    withUndo('Update portal', 'portal', () => {
      const result = runLocalWorldCommand('portal.update', { id, updates: normalizedUpdates })
      updatedGate = result.patch.portalGates?.find(portal => portal.id === id) || get().portalGates.find(portal => portal.id === id)
    })
    if (updatedGate) worldMutationBus.broadcast({ kind: 'portal_added', payload: updatedGate })
    scheduleSave()
  },
  addLocalPortalGate: (gate) => {
    set(state => ({
      localPortalGates: [
        ...state.localPortalGates.filter(existing => existing.id !== gate.id),
        gate,
      ],
    }))
  },
  removeLocalPortalGate: (id) => {
    set(state => ({
      localPortalGates: state.localPortalGates.filter(gate => gate.id !== id),
      selectedObjectId: state.selectedObjectId === id ? null : state.selectedObjectId,
      inspectedObjectId: state.inspectedObjectId === id ? null : state.inspectedObjectId,
    }))
  },

  deleteFromLibrary: (sceneId) => {
    removeFromSceneLibrary(sceneId).then(() =>
      getSceneLibrary().then(lib => set({ sceneLibrary: lib }))
    )
  },

  // ─═̷─═̷─🪄 PLACEMENT + VFX ACTIONS ─═̷─═̷─🪄
  // ░▒▓ The ritual of placing objects into the world ▓▒░
  ...createPlacementSlice({ set, get, withUndo, persist, exitPlacementIfActive, scheduleSave }),

  openObjectOverlay: (overlay) => {
    set({
      activeObjectOverlay: {
        ...overlay,
        opacity: Math.max(0.35, Math.min(0.96, overlay.opacity || 0.8)),
      },
    })
    playSpatialWebSound('panelOpen')
  },

  closeObjectOverlay: () => {
    if (!get().activeObjectOverlay) return
    set({ activeObjectOverlay: null })
    playSpatialWebSound('panelClose')
  },

  interactObject: async (id) => {
    const state = get()
    const behavior = state.behaviors[id]
    const interaction = behavior?.interaction
    if (!interaction || !Array.isArray(interaction.actions) || interaction.actions.length === 0) return

    const firstOverlay = interaction.actions.find((action): action is Extract<ObjectInteractionAction, { type: 'html_overlay' }> => action.type === 'html_overlay')
    if (firstOverlay && state.activeObjectOverlay?.objectId === id) {
      get().closeObjectOverlay()
      return
    }

    const position = resolveObjectPosition(state, id)
    const title = resolveObjectLabel(state, id)
    for (const action of interaction.actions) {
      if (action.type === 'html_overlay') {
        get().openObjectOverlay({
          objectId: id,
          title: action.title || title,
          url: action.url,
          html: action.html,
          opacity: action.opacity ?? 0.8,
        })
        continue
      }

      if (action.type === 'open_skills') {
        // Only this: the Academy opens its Skills tab (academy-store.ts listens). The lane is a plain word.
        const agent = typeof action.agent === 'string' && /^[a-z0-9-]{1,40}$/.test(action.agent) ? action.agent : undefined
        if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('oasis:open-skills', { detail: { agent } }))
        continue
      }

      if (action.type === 'api_call') {
        // Never run (Merge Goat's second HIGH, 28 Nov): an action from world data called any route with the
        // visitor's session on one press of F. The server also strips it from every saved world.
        continue
      }

      if (action.type === 'spawn_vfx') {
        const effectPosition = action.position || position
        const typeOverride = action.vfxType as PlacementVfxType | undefined
        get().spawnPlacementVfx(effectPosition, typeOverride)
        worldMutationBus.broadcast({ kind: 'placement_vfx', payload: { position: effectPosition, typeOverride } })
        continue
      }

      if (action.type === 'audio_toggle') {
        const existing = get().behaviors[id] || { visible: true, movement: { type: 'static' as const } }
        const currentAudioUrl = action.audioUrl || existing.audioUrl
        const nextState = existing.audioState === 'playing' && (!action.audioUrl || action.audioUrl === existing.audioUrl)
          ? 'paused'
          : 'playing'
        get().setObjectBehavior(id, {
          ...(currentAudioUrl ? { audioUrl: currentAudioUrl } : {}),
          ...(typeof action.loop === 'boolean' ? { audioLoop: action.loop } : {}),
          ...(typeof action.volume === 'number' ? { audioVolume: Math.max(0, Math.min(1, action.volume)) } : {}),
          audioState: nextState,
        })
        continue
      }

      if (action.type === 'focus_agent_window') {
        const directWindowId = action.windowId || (state.placedAgentWindows.some(window => window.id === id) ? id : undefined)
        const linkedWindowId = directWindowId
          || state.placedAgentAvatars.find(avatar => avatar.id === id)?.linkedWindowId
        if (linkedWindowId && state.placedAgentWindows.some(window => window.id === linkedWindowId)) {
          get().focusAgentWindow(linkedWindowId)
        }
        continue
      }

      if (action.type === 'spell' && isBrowser) {
        window.dispatchEvent(new CustomEvent(`oasis:cast-${action.spellId}`, { detail: { objectId: id } }))
        window.dispatchEvent(new CustomEvent('oasis:open-spelltab', { detail: { spellId: action.spellId, objectId: id } }))
      }
    }
  },

  startAgentMaterialization: (objectId) => {
    if (!objectId) return
    const now = Date.now()
    set(state => ({
      agentMaterializations: {
        ...state.agentMaterializations,
        [objectId]: {
          objectId,
          phase: 'pending',
          // ─═̷─ Agent avatars used to spawn at 25% size and grow over 1.5s,
          // which made every agent look like a kid for the first beat. Spawn
          // at full size; the "reveal" still runs but with no visible scale
          // change — keeps any downstream phase-aware code happy. ─═̷─
          minScale: 1.0,
          startedAt: now,
          revealStartedAt: null,
          revealDurationMs: 1500,
        },
      },
    }))
  },

  revealAgentMaterialization: (objectId) => {
    if (!objectId) return
    set(state => {
      const current = state.agentMaterializations[objectId]
      if (!current || current.phase === 'revealing') return state
      return {
        agentMaterializations: {
          ...state.agentMaterializations,
          [objectId]: {
            ...current,
            phase: 'revealing',
            revealStartedAt: Date.now(),
          },
        },
      }
    })
  },

  clearAgentMaterialization: (objectId) => {
    if (!objectId) return
    set(state => {
      if (!state.agentMaterializations[objectId]) return state
      const { [objectId]: _removed, ...rest } = state.agentMaterializations
      return { agentMaterializations: rest }
    })
  },

  spawnMarchOrderVfx: (position) => {
    const vfx: ActiveMarchOrderVfx = {
      id: `march-order-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      position,
      startedAt: performance.now(),
      duration: 2.05,
    }
    set(state => ({
      activeMarchOrderVfx: [
        ...state.activeMarchOrderVfx.slice(-(MAX_ACTIVE_MARCH_ORDER_VFX - 1)),
        vfx,
      ],
    }))
  },
  removeMarchOrderVfx: (id) => {
    set(state => ({ activeMarchOrderVfx: state.activeMarchOrderVfx.filter(v => v.id !== id) }))
  },

  // ─═̷─═̷─👁 SPELL PREVIEW — see the magic before you commit ─═̷─═̷─👁
  startConjurePreview: (type) => {
    set({ conjurePreview: { type, startedAt: Date.now() } })
  },
  clearConjurePreview: () => {
    set({ conjurePreview: null })
  },
  setCraftingState: (inProgress, prompt = null, position = null) => {
    // A craft started while another runs moves the effect to the newest one; the last to end clears it.
    set({ craftingInProgress: inProgress, craftingPrompt: inProgress ? (prompt ?? null) : null, craftingPosition: inProgress ? (position ?? get().craftingPosition) : null })
  },

  // ─═̷─═̷─🌍 TERRAIN + WORLD ACTIONS ─═̷─═̷─🌍
  setTerrainParams: (terrainParams) => {
    withUndo('Terrain', '🏔️', () => byHand(() => set({ terrainParams })))
    scheduleSave()
  },
  setTerrainBrushPanelOpen: (terrainBrushPanelOpen) => {
    set({
      terrainBrushPanelOpen,
      // Mutual exclusion: opening the terrain brush retracts the paint wand
      // (both compete for canvas pointer events; the InputManager 'paint'
      // state would also collide). Closing terrain leaves paint untouched.
      ...(terrainBrushPanelOpen ? { paintBrushPanelOpen: false, paintHeldActive: false } : {
        terrainBrushMode: 'texture' as TerrainBrushMode,
        paintMode: false,
        paintBrushPresetId: null,
      }),
    })
    if (!terrainBrushPanelOpen) {
      useInputManager.getState().endInteraction('paint')
    }
  },
  setGroundTool: (groundTool) => set({ groundTool }),
  setGroundErase: (groundErase) => set({ groundErase }),
  setTerrainBrushMode: (terrainBrushMode) => {
    if (terrainBrushMode === 'sculpt') {
      set({
        terrainBrushMode,
        terrainBrushPanelOpen: true,
        paintMode: false,
        paintBrushPresetId: null,
        placementPending: null,
      })
      try { require('../lib/input-manager').useInputManager.getState().transition('paint') } catch {}
      return
    }
    set({ terrainBrushMode, terrainBrushPanelOpen: true })
  },
  setTerrainBrushIntensity: (terrainBrushIntensity) => {
    set({ terrainBrushIntensity: Math.max(0.1, Math.min(8, terrainBrushIntensity)) })
  },
  setTerrainBrushRadius: (terrainBrushRadius) => {
    set({ terrainBrushRadius: Math.max(1, Math.min(10, terrainBrushRadius)) })
  },
  setTerrainBrushDirection: (terrainBrushDirection) => set({ terrainBrushDirection }),
  sculptTerrainAt: (x, z, deltaSeconds) => {
    const s = get()
    const radius = s.terrainBrushRadius
    const intensity = s.terrainBrushIntensity
    const direction = s.terrainBrushDirection
    byHand(() => set(state => ({
      terrainHeights: applyTerrainBrush(state.terrainHeights, x, z, {
        radius,
        intensity,
        direction,
        deltaSeconds,
      }),
    })))
    // Real-time multiplayer terrain. Broadcast the brush OPERATION not the
    // full heights array (the array is too big for the bus 16KiB cap and
    // most ticks change only a small neighborhood). Receivers re-run the
    // same applyTerrainBrush call against their local heights — deterministic
    // given the same inputs. Frames go out as pinned stamps, 20 a second at most
    // (lib/forge/terrain-brush-broadcast.ts), under the room's 30/s for one player.
    terrainBroadcaster.add({ x, z, radius, intensity, direction, deltaSeconds }, currentLoadedWorldId())
  },
  flushTerrainBrushBroadcast: () => terrainBroadcaster.flush(),
  applyRemoteTerrainBrush: (
    x: number,
    z: number,
    radius: number,
    intensity: number,
    direction: TerrainBrushDirection,
    deltaSeconds: number,
  ) => {
    set(state => ({
      terrainHeights: applyTerrainBrush(state.terrainHeights, x, z, {
        radius,
        intensity,
        direction,
        deltaSeconds,
      }),
    }))
  },
  resetTerrainHeights: () => {
    // Relief stamps not sent yet were raised before this reset: sent after it they would raise the flat ground
    // again in the room (Merge Kid on 1a97c7c0). The reset supersedes them.
    terrainBroadcaster.reset()
    bumpTerrainResetEpoch() // and stamps already handed to the room sender, refused or held, are dropped there
    withUndo('Reset relief', 'terrain', () => runLocalWorldCommand('terrain.reset', {}))
    scheduleSave()
  },
  applyRemoteTerrainReset: () => {
    terrainBroadcaster.reset() // our unsent stamps were raised before this reset, here and in the room's order
    bumpTerrainResetEpoch() // including ones the room refused for rate or held behind a retry
    set({ terrainHeights: createFlatTerrainHeights() })
  },
  setGroundPreset: (groundPresetId) => {
    if (!canWriteCurrentWorld() || get().groundPresetId === groundPresetId) return
    withUndo('Paint ground', 'ground', () => {
      runLocalWorldCommand('ground.setPreset', { groundPresetId })
    })
    scheduleSave()
  },
  applyRemoteGroundChange: (groundPresetId: string) => {
    set({ groundPresetId })
  },
  // ─═̷─═̷─🎨 PAINT MODE — tile-by-tile ground painting ─═̷─═̷─🎨
  enterPaintMode: (presetId) => {
    set({ paintMode: true, paintBrushPresetId: presetId, terrainBrushPanelOpen: true, terrainBrushMode: 'texture', placementPending: null })
    try { require('../lib/input-manager').useInputManager.getState().transition('paint') } catch {}
  },
  exitPaintMode: () => {
    set({ paintMode: false, paintBrushPresetId: null })
    useInputManager.getState().endInteraction('paint')
  },
  setPaintBrushSize: (size) => {
    set({ paintBrushSize: Math.max(1, Math.min(5, size)) })
  },
  setPaintBrushStretch: (stretch) => {
    // Lock to powers of 2 within 1..8 — matches the UI choices.
    const valid = [1, 2, 4, 8]
    const clamped = valid.includes(stretch) ? stretch : 1
    set({ paintBrushStretch: clamped })
  },
  paintGroundArea: (cx, cz) => {
    const { paintBrushPresetId, paintBrushSize, paintBrushStretch, groundTiles } = get()
    if (!paintBrushPresetId) return
    const stretch = Math.max(1, Math.floor(paintBrushStretch || 1))
    // ─═̷─ Stretched brush stride: each cell renders at stretchxstretch m, so
    // we paint at stride=stretch and snap the center to that lattice. Brush
    // footprint expands accordingly: 3x3 brush @ 2x stretch → 3x3 grid of 2m
    // cells = 6m covered area. ─═̷─
    runLocalWorldCommand('ground.paint', { cx, cz, presetId: paintBrushPresetId, size: paintBrushSize, stretch })
    get().saveWorldState()
  },
  eraseGroundTile: (x, z) => {
    const { groundTiles } = get()
    const newTiles = { ...groundTiles }
    if (!removeGroundTileContaining(newTiles, x, z)) return
    runLocalWorldCommand('ground.tile.erase', { x, z })
    get().saveWorldState()
  },
  clearAllGroundTiles: () => {
    withUndo('Clear all tiles', 'clear', () => {
      runLocalWorldCommand('ground.tiles.clear', {})
    })
    scheduleSave()
  },
  // ─═̷─═̷─🖼️ IMAGINE ACTIONS ─═̷─═̷─🖼️
  applyRemoteGroundPaint: (cx, cz, presetId, size, stretch) => {
    set(state => ({
      groundTiles: paintGroundTiles(state.groundTiles, cx, cz, presetId, size, stretch),
    }))
  },
  applyRemoteGroundTileErase: (x, z) => {
    set(state => {
      const nextTiles = { ...state.groundTiles }
      if (!removeGroundTileContaining(nextTiles, x, z)) return state
      return { groundTiles: nextTiles }
    })
  },
  applyRemoteGroundTilesClear: () => {
    set({ groundTiles: {} })
  },
  addGeneratedImage: (image) => {
    set(s => {
      // Dedupe by id — manual generations call this directly while the SSE
      // mirror also fires from /api/imagine; first-write-wins.
      if (s.generatedImages.some(g => g.id === image.id)) return s
      const next = [...s.generatedImages, image]
      persist('oasis-generated-images', JSON.stringify(next))
      return { generatedImages: next }
    })
  },
  removeGeneratedImage: (id) => {
    set(s => {
      const next = s.generatedImages.filter(i => i.id !== id)
      persist('oasis-generated-images', JSON.stringify(next))
      return { generatedImages: next }
    })
  },
  addCustomGroundPreset: (preset) => {
    set(s => {
      // Don't add duplicates
      if (s.customGroundPresets.some(p => p.id === preset.id)) return s
      const next = [...s.customGroundPresets, preset]
      persist('oasis-custom-ground', JSON.stringify(next))
      return { customGroundPresets: next }
    })
  },

  // A Google Form world is static: its arches, panels and orbs are never selected as editable objects, so a click only ever answers the form.
  // A slide deck is a presentation: its boards cannot be picked up, moved or inspected (lib/presentation-mode.ts).
  selectObject: (selectedObjectId) => set(state => (
    selectedObjectId !== null && (isGoogleFormWorldObjects(state.spatialWebObjects) || isSlideDeckWorld(state.placedCatalogAssets)
      || fixedBoardId(state.spatialWebObjects, selectedObjectId))
      ? (state.selectedObjectId === null ? state : { selectedObjectId: null })
      : { selectedObjectId }
  )),
  // A slide deck's boards open no inspector either (a double-click in Build would otherwise reach it past selectObject).
  setInspectedObject: (inspectedObjectId) => set(state => (
    inspectedObjectId !== null && (isSlideDeckWorld(state.placedCatalogAssets) || fixedBoardId(state.spatialWebObjects, inspectedObjectId))
      ? (state.inspectedObjectId === null ? state : { inspectedObjectId: null })
      : { inspectedObjectId }
  )),
  setTransformMode: (transformMode) => set({ transformMode }),
  setObjectBehavior: (id, partial) => {
    // Only push undo for meaningful changes (not ephemeral moveTarget/moveSpeed)
    const isUndoable = partial.movement || partial.animation || Object.prototype.hasOwnProperty.call(partial, 'interaction') || partial.visible !== undefined || partial.label !== undefined
    if (isUndoable) {
      withUndo('Change behavior', '⚙️', () => {
        runLocalWorldCommand('object.behavior.update', { id, updates: partial })
      })
    } else {
      runLocalWorldCommand('object.behavior.update', { id, updates: partial })
    }
    scheduleSave()
  },
  applyRemoteObjectBehavior: (id, updates) => {
    set((state) => {
      const existing = state.behaviors[id] || { movement: { type: 'static' as const }, visible: true }
      const hasMoveTargetUpdate = Object.prototype.hasOwnProperty.call(updates, 'moveTarget')
      const nextBehavior = { ...existing, ...updates } as ObjectBehavior
      if (hasMoveTargetUpdate && !Array.isArray((updates as { moveTarget?: unknown }).moveTarget)) {
        delete nextBehavior.moveTarget
      }
      return { behaviors: { ...state.behaviors, [id]: nextBehavior } }
    })
  },
  setAudioPlaybackScope: (id, scope) => {
    set(state => ({
      audioPlaybackScopes: { ...state.audioPlaybackScopes, [id]: scope },
      localAudioBehaviors: scope === 'shared'
        ? state.localAudioBehaviors
        : {
            ...state.localAudioBehaviors,
            [id]: {
              ...state.localAudioBehaviors[id],
              audioState: state.localAudioBehaviors[id]?.audioState ?? state.behaviors[id]?.audioState,
              audioMuted: state.localAudioBehaviors[id]?.audioMuted ?? state.behaviors[id]?.audioMuted,
              audioLoop: state.localAudioBehaviors[id]?.audioLoop ?? state.behaviors[id]?.audioLoop,
              audioVolume: state.localAudioBehaviors[id]?.audioVolume ?? state.behaviors[id]?.audioVolume,
              audioMaxDistance: state.localAudioBehaviors[id]?.audioMaxDistance ?? state.behaviors[id]?.audioMaxDistance,
            },
          },
    }))
  },
  setAudioPlaybackBehavior: (id, partial) => {
    const scope = get().audioPlaybackScopes[id] || 'shared'
    if (scope === 'local') {
      set(state => ({
        localAudioBehaviors: {
          ...state.localAudioBehaviors,
          [id]: {
            ...state.localAudioBehaviors[id],
            ...partial,
          },
        },
      }))
      return
    }
    get().setObjectBehavior(id, partial)
  },
  setObjectMeshStats: (id, stats) => {
    set((state) => ({ objectMeshStats: { ...state.objectMeshStats, [id]: stats } }))
  },
  setMoveTarget: (id, target) => {
    let moveSpeed = 3
    set((state) => {
      const existing = state.behaviors[id] || { movement: { type: 'static' as const }, visible: true }
      moveSpeed = existing.moveSpeed || 3
      return {
        behaviors: { ...state.behaviors, [id]: { ...existing, moveTarget: target, moveSpeed } },
      }
    })
    worldMutationBus.broadcast({
      kind: 'behavior_updated',
      payload: { id, updates: { moveTarget: target, moveSpeed } as Partial<ObjectBehavior> & { moveTarget: [number, number, number] } },
    })
    worldMutationBus.broadcast({ kind: 'march_order_vfx', payload: { position: target } })
    scheduleSave()
  },
  clearMoveTarget: (id) => {
    set((state) => {
      const existing = state.behaviors[id]
      if (!existing) return state
      const { moveTarget: _moveTarget, ...rest } = existing
      return {
        behaviors: { ...state.behaviors, [id]: rest as ObjectBehavior },
      }
    })
    worldMutationBus.broadcast({
      kind: 'behavior_updated',
      payload: { id, updates: { moveTarget: null } as Partial<ObjectBehavior> & { moveTarget: null } },
    })
    // Final position is synced by the caller after arrival.
    scheduleSave()
  },
  setObjectTransform: (id, transform) => {
    if (fixedBoardId(get().spatialWebObjects, id)) return
    if (get().placedAgentAvatars.some(avatar => avatar.id === id)) {
      get().setAgentAvatarTransform(id, transform)
      return
    }

    runLocalWorldCommand('object.transform', { id, position: transform.position, rotation: transform.rotation, scale: transform.scale })
    // Use the canonical saveWorldState — never assemble payload manually
    scheduleSave()
  },
  applyRemoteObjectTransform: (
    id: string,
    transform: { position: [number, number, number]; rotation?: [number, number, number]; scale?: [number, number, number] | number },
  ) => {
    if (get().placedAgentAvatars.some(avatar => avatar.id === id)) {
      set(state => ({
        placedAgentAvatars: state.placedAgentAvatars.map(avatar => {
          if (avatar.id !== id) return avatar
          const rotation = transform.rotation || avatar.rotation
          const scale = transform.scale !== undefined
            ? (typeof transform.scale === 'number'
              ? transform.scale
              : Math.max(transform.scale[0] || 1, transform.scale[1] || 1, transform.scale[2] || 1))
            : avatar.scale
          return {
            ...avatar,
            position: transform.position,
            rotation,
            scale,
          }
        }),
        transforms: { ...state.transforms, [id]: transform },
      }))
      return
    }
    set(state => ({ transforms: { ...state.transforms, [id]: transform } }))
  },
  // ─═̷─═̷─🌅 SKY — per-world sky preset ─═̷─═̷─🌅
  setWorldSkyBackground: (id) => {
    runLocalWorldCommand('sky.set', { skyBackgroundId: id })
    scheduleSave()
  },
  // The step between places. 0 is a cut. A deck with no places never writes it (slideDeckForSave).
  setSlideTransitionSeconds: (seconds) => {
    const next = readSlideTransitionSeconds(seconds)
    if (get().slideTransitionSeconds === next) return
    set({ slideTransitionSeconds: next })
    scheduleSave()
  },
  setSlideStandScale: (scale) => {
    const next = readStandScale(scale)
    if (get().slideStandScale === next) return
    set({ slideStandScale: next })
    scheduleSave()
  },
  setSlideEffect: (effect) => {
    const next = readSlideEffect(effect)
    const transition = readDeckLook({ slideEffect: next }).transition
    if (get().slideEffect === next && get().slideTransition === transition) return
    set({ slideEffect: next, slideTransition: transition })
    scheduleSave()
  },
  setSlidePreset: (preset) => {
    const next = readDeckLook({ slidePreset: preset }).preset
    if (!canWriteCurrentWorld() || get().slidePreset === next) return
    set({ slidePreset: next })
    scheduleSave()
  },
  setSlideAlignment: (alignment) => {
    const next = readDeckLook({ slideAlignment: alignment }).alignment
    if (!canWriteCurrentWorld()) return
    const state = get()
    if (next === state.slideAlignment) return
    if (next === 'places') {
      if (!state.slideAuthored) {
        set({ slideAlignment: 'places' })
        scheduleSave()
        return
      }
      const restored = restoreAuthored(state.placedCatalogAssets, state.transforms, state.slideAuthored)
      set({
        slideAlignment: 'places',
        placedCatalogAssets: restored.placements,
        slidePlaces: restored.places,
        transforms: restored.transforms,
        slideAuthored: null,
      })
      scheduleSave()
      return
    }
    // Leaving Places keeps the authored copy. A later line-up is laid out from that copy, not from the one on screen.
    const authored = state.slideAlignment === 'places' || !state.slideAuthored
      ? captureAuthored(state.slidePlaces, state.placedCatalogAssets, state.transforms)
      : state.slideAuthored
    const laid = applyAlignment(state.placedCatalogAssets, authored.places, next)
    const transforms = { ...state.transforms }
    for (const slide of slideDeckSlides(laid.placements)) {
      const prior = transforms[slide.id]
      transforms[slide.id] = { ...(prior && typeof prior === 'object' ? prior : {}), position: [slide.position[0], slide.position[1], slide.position[2]] }
    }
    set({
      slideAlignment: next,
      placedCatalogAssets: laid.placements,
      slidePlaces: readSlidePlaces(laid.places),
      transforms,
      slideAuthored: authored,
    })
    scheduleSave()
  },
  setSlideTransition: (transition) => {
    const next = readDeckLook({ slideTransition: transition }).transition
    const effect = legacyEffect(next)
    if (get().slideTransition === next && get().slideEffect === effect) return
    set({ slideTransition: next, slideEffect: effect })
    scheduleSave()
  },
  setSlideSky: (sky) => {
    const next = readDeckLook({ slideSky: sky }).sky
    if (!canWriteCurrentWorld() || get().slideSky === next) return
    set({ slideSky: next })
    scheduleSave()
  },
  setSlideCompanion: (slideKey, companion) => {
    if (!canWriteCurrentWorld()) return false
    const { placedCatalogAssets } = get()
    const slide = slideDeckSlides(placedCatalogAssets).find(row => (row.slideKey || row.id) === slideKey)
    if (!slide) return false
    const updated = { ...slide }
    if (companion) updated.slideCompanion = companion
    else delete updated.slideCompanion
    set({ placedCatalogAssets: placedCatalogAssets.map(row => row === slide ? updated : row) })
    scheduleSave()
    return true
  },
  replaceSlideDeck: (placements, places, ids) => {
    if (!canWriteCurrentWorld()) return
    const state = get()
    // ids is the renumber map (old -> new). Two identical slides cannot be matched by their fields.
    const map = ids ?? slideIdMapOf(placements)
    const transforms = remapSlideTransforms(state.transforms, slideDeckSlides(state.placedCatalogAssets), slideDeckSlides(placements), map)
    // A line-up keeps its authored copy. A slide added there gets a place in that copy, or choosing Places would drop the deck out of place mode.
    const remapped = state.slideAuthored ? remapAuthored(state.slideAuthored, map) ?? { places: [], rows: {}, overrides: {} } : null
    const adopted = remapped ? adoptAuthoredSlides(remapped, placements, places) : null
    const slideAuthored = adopted && adopted.places.length > 0 ? adopted : null
    set({ placedCatalogAssets: placements.slice(), slidePlaces: readSlidePlaces(places), transforms, slideAuthored })
    scheduleSave()
  },
  undoSlideDelete: (before, after) => {
    if (!canWriteCurrentWorld()) return false
    const back = undoDelete(get(), before, after)
    if (!back) return false
    const slideAuthored = back.slideAuthored ? adoptAuthoredSlides(back.slideAuthored, back.placedCatalogAssets, back.slidePlaces) : null
    set({ ...back, slideAuthored, transforms: back.transforms as OasisState['transforms'] })
    scheduleSave()
    return true
  },
  applyRemoteSkyChange: (skyBackgroundId: string) => {
    set({ worldSkyBackground: skyBackgroundId })
  },
  // The world's own ambience (Settings > Sound > Ambience, "The world's own"): saved with the world like its sky
  setWorldAmbience: (id) => {
    runLocalWorldCommand('ambience.set', { ambience: id })
    scheduleSave()
  },
  // Where visitors land in this world (owner's wish, 22 Dec: each world can set its own spawn position + facing).
  // Travels as its own ordered `spawn.set` command in rooms (like `sky.set`), and via the normal save in local worlds.
  // One request at a time: repeat taps while waiting do nothing; in rooms there is no legacy fallback and no full save.
  setWorldSpawn: (spawn, options) => {
    if (!canWriteCurrentWorld()) return false
    const state = get()
    if (state.isViewMode) return false
    const meta = state.worldRegistry.find(world => world.id === state.activeWorldId)
    if (meta && meta.canEditSettings === false) return false
    const normalized = spawn === null ? null : readWorldSpawn(spawn)
    if (spawn !== null && !normalized) return false
    if (pendingSpawnCommand) return true
    const notice = normalized ? 'Visitors now arrive where you stand.' : 'Arrival spot reset to default.'
    const prevSpawn = state.worldSpawn
    if (sameWorldSpawn(prevSpawn, normalized)) {
      if (options?.notify) tellWorld(notice, 'info')
      return true
    }
    const worldId = currentLoadedWorldId()
    const inRoom = Boolean(state._worldCommandAuthority && state._worldCommandAuthority.worldId === worldId)
    suppressSpawnTeleportForWorld(worldId)
    capturingSpawnCommand = { worldId, commandId: null }
    let capturedCommandId: string | null = null
    try {
      runLocalWorldCommand('spawn.set', { spawn: normalized })
      capturedCommandId = capturingSpawnCommand.commandId
    } finally {
      capturingSpawnCommand = null
    }
    if (capturedCommandId) {
      // In a room, confirm only after `command.accepted` for this exact command id; never fall back to full save.
      pendingSpawnCommand = {
        id: capturedCommandId,
        worldId,
        prevSpawn,
        nextSpawn: normalized,
        notice: options?.notify ? notice : null,
      }
      set({ worldSpawnPending: true })
    } else if (inRoom) {
      // Room authority is active for this world, but no room command went out (connection gone): keep old spot.
      suppressSpawnTeleportForWorld(worldId)
      set({ worldSpawn: prevSpawn, worldSpawnPending: false })
      if (options?.notify) tellWorld('Could not set arrival spot here. Try again.', 'warn')
      return false
    } else {
      scheduleSave()
      if (normalized) get().spawnPlacementVfx(normalized.position)
      if (options?.notify) tellWorld(notice, 'info')
    }
    return true
  },
  applyRemoteSpawnChange: (spawn) => {
    const normalized = spawn === null ? null : readWorldSpawn(spawn)
    if (spawn !== null && !normalized) return
    suppressSpawnTeleportForWorld(currentLoadedWorldId())
    set({ worldSpawn: normalized })
  },
  // ─═̷─═̷─💡 LIGHT CRUD — placeable light sources, per-world ─═̷─═̷─💡
  addWorldLight: (type) => {
    // Only allow one environment light per world
    if (type === 'environment' && get().worldLights.some(l => l.type === 'environment')) return
    // Point + spot are spatial lights — let the user pick the spot with a
    // click, same UX as placing a catalog asset (oasisspec3 request).
    if (type === 'point' || type === 'spot') {
      get().enterPlacementMode({ type: 'light', name: `${type} light`, lightType: type })
      return
    }
    withUndo(`Add ${type} light`, '💡', () => {
      const light: WorldLight = {
        id: `light-${type}-${Date.now()}`,
        type,
        color: type === 'hemisphere' ? '#87CEEB' : type === 'ambient' ? '#B0C4DE' : type === 'environment' ? '#ffffff' : '#FFF5E6',
        // Environment at 40% of its sky's top, Ambient at 6 (the owner, 1 Dec; lib/forge/light-scale.ts).
        intensity: newLightIntensity(type, get().worldSkyBackground, type === 'ambient' ? 0.4 : type === 'hemisphere' ? 0.3 : type === 'directional' ? 1.2 : 1.0),
        position: type === 'directional' ? [30, 40, 20] : [0, 5, 0],
        ...(type === 'hemisphere' ? { groundColor: '#3a5f0b' } : {}),
        visible: true,
      }
      runLocalWorldCommand('light.add', { light })
    })
    scheduleSave()
    awardXp('ADD_LIGHT', get().activeWorldId)
  },
  placeLightAt: (type, position) => {
    withUndo(`Place ${type} light`, '💡', () => {
      const light: WorldLight = {
        id: `light-${type}-${Date.now()}`,
        type,
        color: '#FFF5E6',
        intensity: 100,
        position,
        // A light's target is the way it points, not a place: a new spot shines straight down. Spots saved with another
        // target keep it, and so keep their look (Academy's C099).
        ...(type === 'spot' ? { angle: 45, target: [0, -1, 0] } : {}),
        visible: true,
      }
      runLocalWorldCommand('light.add', { light })
      set({ placementPending: null })
    })
    exitPlacementIfActive()
    get().spawnPlacementVfx(position)
    scheduleSave()
    awardXp('ADD_LIGHT', get().activeWorldId)
  },
  removeWorldLight: (id) => {
    if (!canWriteCurrentWorld()) return
    if (!get().worldLights.some(light => light.id === id)) return
    withUndo('Remove light', '🗑️', () => {
      runLocalWorldCommand('light.remove', { id })
      set(s => ({
        selectedObjectId: s.selectedObjectId === id ? null : s.selectedObjectId,
        inspectedObjectId: s.inspectedObjectId === id ? null : s.inspectedObjectId,
      }))
    })
    scheduleSave()
  },
  updateWorldLight: (id, updates) => {
    runLocalWorldCommand('light.update', { id, updates })
    scheduleSave()
  },
  setWorldLightTransform: (id, position) => {
    runLocalWorldCommand('light.update', { id, updates: { position } })
    scheduleSave()
  },
  applyRemoteLightAdded: (light: WorldLight) => {
    set(state => {
      if (state.worldLights.some(l => l.id === light.id)) return state
      return { worldLights: [...state.worldLights, light] }
    })
  },
  applyRemoteLightRemoved: (id: string) => {
    set(state => ({ worldLights: state.worldLights.filter(l => l.id !== id) }))
  },
  applyRemoteLightUpdated: (id: string, updates: Partial<WorldLight>) => {
    set(state => ({
      worldLights: state.worldLights.map(l => l.id === id ? { ...l, ...updates } : l),
    }))
  },

  loadWorldState: (options: { silent?: boolean; remote?: boolean; restoreFromOnline?: boolean } = {}) => {
    if (deletedWorlds.has(get().activeWorldId)) return
    const restoreFromOnline = options.restoreFromOnline === true
    const releaseRestoreIfAborted = () => {
      if (restoreFromOnline && useCollabSession.getState().role !== 'online') {
        useCollabSession.getState().finishRestoreLocal()
      }
    }
    if (get().isViewMode) { releaseRestoreIfAborted(); return } // don't overwrite viewed world with user's own data
    // A Collab Room guest or active Online World is showing remote state: block local loads unless explicitly restoring on exit.
    // Never let a local restore run if another Online World visit (role === 'online') has already started!
    if (collabGuestHoldsWorld()) { releaseRestoreIfAborted(); return }
    if (useCollabSession.getState().role === 'online' || (isCollabWorldFenced() && !restoreFromOnline)) return
    const keepWorldReady = options.silent === true && get()._worldReady
    const markRemote = options.remote === true
    // A reload for someone else's change would drop what waits to be put on top of the read under way (readUnderRefusedScreen).
    if (markRemote && isReading()) { changedElsewhere = true; return }
    // What a merge put on screen is not stored yet: a reload would drop it, so their change is merged under it.
    const held = markRemote ? load.unsaved : undefined
    if (held) { readUnderRefusedScreen(held.base, held.conflicts); return }

    // ░▒▓ CRITICAL: Cancel any pending saves BEFORE loading ▓▒░
    // Without this, a debounced save of stale/empty state can fire AFTER
    // the load starts, overwriting the world we're about to read.
    const droppedSave = cancelPendingSave()
    const loadLine = contentLine
    const commandSuppressedAtStart = shouldSkipFullSaveForRoomCommandAuthority()
    set({
      ...(keepWorldReady ? {} : { _worldReady: false, worldSkyBackground: '', worldAmbience: '', worldSpawn: null, worldZoneStarts: undefined, undoStack: [], redoStack: [], _undoBatch: null }),
      ...(markRemote ? { _isReceivingRemoteUpdate: true } : {}),
    }) // Block saves until load completes unless this is a silent remote refresh

    // Helper: seed default lights with proper IDs (for fresh/old worlds)
    const seedDefaultLights = (): WorldLight[] =>
      DEFAULT_WORLD_LIGHTS.map((l, i) => ({ ...l, id: `light-${l.type}-default-${i}`, visible: true } as WorldLight))

    const loadingWorldId = get().activeWorldId
    loadWorld(loadingWorldId, { failures: 'throw' }).then(world => {
      if (get().isViewMode) { releaseRestoreIfAborted(); return } // check again after async — view mode may have been entered during fetch
      if (get().activeWorldId !== loadingWorldId || deletedWorlds.has(loadingWorldId)) { releaseRestoreIfAborted(); return }
      if (collabGuestHoldsWorld()) { releaseRestoreIfAborted(); return } // the host's world arrived while this load was out
      if (useCollabSession.getState().role === 'online' || (isCollabWorldFenced() && !restoreFromOnline)) return
      worldLoadRetryMs = 5000
      if (!world) {
        runWithoutQuestTracking(() => set({
          _worldReady: true,
          _isReceivingRemoteUpdate: false,
          _loadedObjectCount: 0,
          _worldLoadedAt: newLine(null),
          _roomCommandSaveGuards: clearUnreconciledRejectionInGuards(get()._roomCommandSaveGuards, loadingWorldId),
          ...(keepWorldReady ? {} : { undoStack: [], redoStack: [], _undoBatch: null }),
          terrainParams: null,
          terrainHeights: createFlatTerrainHeights(),
          groundPresetId: 'none',
          groundTiles: {},
          craftedScenes: [],
          worldConjuredAssetIds: [],
          _worldFromRoom: false,
          placedCatalogAssets: [],
          portalGates: [],
          spatialWebObjects: [],
          paintStrokes: [],
          text3dObjects: [],
          paintStrokePlayback: {},
          transforms: {},
          behaviors: {},
          worldLights: seedDefaultLights(),
          worldSkyBackground: '',
          worldAmbience: '',
          worldSpawn: null, worldSpawnPending: false, worldZoneStarts: undefined,
          ...slideDeckFields(null),
          placedAgentWindows: [],
          placedAgentAvatars: [],
          liveAgentAvatarAudio: {},
          audioPlaybackScopes: {},
          localAudioBehaviors: {},
        }))
        if (restoreFromOnline) {
          useCollabSession.getState().finishRestoreLocal()
          setActiveWorldId(loadingWorldId)
        }
        console.log('[World] No data — initialized empty world')
        return
      }
      // If lights field is undefined (old world never had lights) → seed with defaults
      // If lights is an array (even empty = user chose darkness) → respect it
      const lights = world.lights !== undefined ? world.lights : seedDefaultLights()
      // Merge world's custom ground presets into user's collection (no duplicates)
      const existingCustomIds = new Set(get().customGroundPresets.map(p => p.id))
      const newCustom = (world.customGroundPresets || []).filter((p: import('../lib/forge/ground-textures').GroundPreset) => !existingCustomIds.has(p.id))
      const mergedCustom = [...get().customGroundPresets, ...newCustom]
      if (newCustom.length > 0) persist('oasis-custom-ground', JSON.stringify(mergedCustom))
      const portalGates = resolveDefaultPortalGates(loadingWorldId, world.portalGates, world.transforms)
      const spatialWebObjects = resolveDefaultSpatialWebObjects(loadingWorldId, world.spatialWebObjects)
      const loadedObjCount = (world.conjuredAssetIds?.length || 0) + (world.catalogPlacements?.length || 0) + (world.craftedScenes?.length || 0) + portalGates.length + spatialWebObjects.length + (world.paintStrokes?.length || 0) + (world.text3dObjects?.length || 0)
      const sanitizedAgentAvatars = sanitizeAgentAvatarList(world.agentAvatars || [])
      const normalizedAgentWorldState = normalizeSharedAgentAvatarWorldState({
        windows: world.agentWindows || [],
        avatars: sanitizedAgentAvatars.entries,
        transforms: world.transforms || {},
      })
      runWithoutQuestTracking(() => set({
        _worldReady: true,
        _isReceivingRemoteUpdate: false,
        _loadedObjectCount: loadedObjCount,
        _worldLoadedAt: newLine(world.savedAt || null),
        _roomCommandSaveGuards: clearUnreconciledRejectionInGuards(get()._roomCommandSaveGuards, loadingWorldId),
        ...(keepWorldReady ? {} : { undoStack: [], redoStack: [], _undoBatch: null }),
        terrainParams: world.terrain || null,
        terrainHeights: normalizeTerrainHeights(world.terrainHeights),
        groundPresetId: world.groundPresetId || 'none',
        groundTiles: world.groundTiles || {},
        craftedScenes: world.craftedScenes || [],
        worldConjuredAssetIds: world.conjuredAssetIds || [],
        _worldFromRoom: false,
        placedCatalogAssets: world.catalogPlacements || [],
        portalGates,
        spatialWebObjects,
        paintStrokes: world.paintStrokes || [],
        text3dObjects: world.text3dObjects || [],
        paintStrokePlayback: {},
        transforms: normalizedAgentWorldState.transforms,
        behaviors: world.behaviors || {},
        worldLights: lights,
        worldSkyBackground: world.skyBackgroundId || 'night007',
        worldAmbience: world.ambience || '',
        worldZoneStarts: readZoneStarts(world.zoneStarts),
        worldSpawn: readWorldSpawn(world.spawn),
        ...slideDeckFields(world),
        customGroundPresets: mergedCustom,
        placedAgentWindows: normalizedAgentWorldState.windows,
        placedAgentAvatars: normalizedAgentWorldState.avatars,
        liveAgentAvatarAudio: {},
        audioPlaybackScopes: {},
        localAudioBehaviors: {},
      }))
      rememberWorldVisit({ id: loadingWorldId })
      if (restoreFromOnline) {
        useCollabSession.getState().finishRestoreLocal()
        setActiveWorldId(loadingWorldId)
      }
      // Opening a world never writes to it: any avatar normalization already lives in store state and rides along on the next real save.
      console.log('[World] Loaded:', world.savedAt, '| objects:', loadedObjCount, '| preset:', world.groundPresetId || 'none', '| tiles:', Object.keys(world.groundTiles || {}).length, '| catalog:', world.catalogPlacements?.length || 0, '| lights:', lights.length, '| sky:', world.skyBackgroundId || 'night007', '| agents:', (world.agentWindows || []).length, '| avatars:', sanitizedAgentAvatars.entries.length)
    }).catch(error => {
      if (get().isViewMode || get().activeWorldId !== loadingWorldId) { releaseRestoreIfAborted(); return }
      console.error('[World] Load failed:', error)
      // Merge Kid and Merge Goat (19 Dec): a failed request is not a missing world. Read as one, it put an empty world on
      // screen, ready to save with no version (a blip, then any change, and his world was wiped); made ready as it was,
      // what is still on screen (the world he left) was saved over his. It stays unready, saves wait, and it loads again
      // in a few seconds (then less often, up to once a minute). A silent refresh keeps its world as it was: still that
      // world's own, with its own time.
      set({ _isReceivingRemoteUpdate: false })
      if (keepWorldReady) {
        // Silent same-world refresh failed (Hacker 1564): if it cancelled a waiting local edit on this same load line
        // and no newer edit timer has taken over, re-queue ONE versioned save without replaying rejected commands.
        if (
          droppedSave
          && loadLine === contentLine
          && !commandSuppressedAtStart
          && !hasUnreconciledRejectedCommand(loadingWorldId)
          && !isCollabWorldFenced()
          && !hasDelayedWorldSave()
          && !shouldSkipFullSaveForRoomCommandAuthority()
        ) {
          get().saveWorldState()
        }
        releaseRestoreIfAborted()
        return
      }
      if (!isBrowser) { releaseRestoreIfAborted(); return }
      const line = contentLine
      const wait = worldLoadRetryMs
      worldLoadRetryMs = Math.min(60_000, worldLoadRetryMs * 2)
      setTimeout(() => {
        const now = get()
        if (line !== contentLine || now._worldReady || now.isViewMode || now.activeWorldId !== loadingWorldId || useCollabSession.getState().role === 'online') {
          releaseRestoreIfAborted()
          return
        }
        now.loadWorldState(restoreFromOnline ? { restoreFromOnline: true } : {})
      }, wait)
    })

    // World mutation fanout now comes from the shared SSE world-events bus.
    // Scene.tsx mounts useWorldEvents(), so the store no longer opens its own
    // event channel here.
    if (isBrowser) {
      get()._realtimeChannel?.unsubscribe()
      set({ _realtimeChannel: null })
    }
  },
  saveWorldState: () => { void saveCurrentWorld(false) },
  saveWorldNow: () => saveCurrentWorld(true),

  // ─═̷─═̷─🌍 MULTI-WORLD ACTIONS ─═̷─═̷─🌍
  switchWorld: worldId => switchToWorld(worldId),

  createNewWorld: (name, icon = '🌍') => {
    // While fenced (Collab guest or Online World), never create a local world, place a local portal door into the shared
    // world, or swap a local world onto screen (Merge Goat + Hacker HOLD on 4f0e1aa6).
    if (isCollabWorldFenced()) return ''
    // Save current world first — only if world was loaded (prevent empty-state nuke), and only to itself: made from a
    // visit, the same save sent the visited world's objects under his own world's id (leavingWorldSave).
    const saveLeavingWorld = leavingWorldSave()
    cancelPendingSave()
    saveLeavingWorld?.()

    // The owner, 28 Nov: "when I create a new world, I actually want a portal to open in the original world and lead
    // to the new world. And in the new world, it's a two-way portal, so the only thing in the new world is gonna be a
    // portal back to wherever it came from." Where the maker may build here: the world is made, a two-way gate opens
    // a few steps ahead of them, facing them, and its partner (the same style) is the only thing in the new world;
    // they stay here and walk through. Where they may not build (someone else's world), they are taken there as before.
    // A world already full of gates (a busy commons on the deployed Oasis: Merge Goat, 28 Nov) gets no more: past
    // NEW_WORLD_GATE_CAP its maker is taken to the new world instead. The gate goes into the world they made it from;
    // if they have left it by the time the new world exists, it is not dropped into wherever they are now.
    // The World menu has closed by the time this is known: said in a notice, or the press looks like nothing happened.
    const notMade = (err: unknown) => {
      console.error('[World] Could not create the world:', err)
      warnWorld(`The new world "${name}" could not be opened. Look in the World menu before you make it again.`)
    }
    if (get()._worldReady && canWriteCurrentWorld() && get().portalGates.length < NEW_WORLD_GATE_CAP) {
      const pose = gatePoseAhead(derivePlayerCastSpawn(4))
      const fromWorldId = get().activeWorldId
      createWorld(name, icon, { ground: true }).then(meta => {
        get().refreshWorldRegistry()
        if (isCollabWorldFenced() || get().activeWorldId !== fromWorldId) {
          console.warn(`[World] Made "${name}" (${meta.id}); left ${fromWorldId} or entered online meanwhile, so no gate was placed`)
          return
        }
        get().placePortalGateAt({
          variant: 'threshold-ring',
          action: { type: 'load_world', worldId: meta.id, worldName: meta.name },
          direction: 'two-way',
          position: pose.position,
          rotationY: pose.rotationY,
        })
        console.log(`[World] Created new world: "${name}" (${meta.id}), a gate to it opened here`)
      }).catch(err => notMade(err))
      return ''
    }

    // Create and switch to new world (async) — seed with default lights so it's not pitch black
    createWorld(name, icon, { ground: true }).then(meta => {
      if (isCollabWorldFenced()) {
        void get().refreshWorldRegistry()
        return
      }
      const defaultLights: WorldLight[] = DEFAULT_WORLD_LIGHTS.map((l, i) => ({ ...l, id: `light-${l.type}-default-${i}`, visible: true } as WorldLight))
      setActiveWorldId(meta.id, { publish: true })
      return getWorldRegistry().then(registry => {
        if (isCollabWorldFenced()) {
          set({ worldRegistry: registry })
          return
        }
        set({
          _worldReady: true,  // New world is "loaded" — it's empty by definition
          _isReceivingRemoteUpdate: false,
          _loadedObjectCount: 0,
          _worldLoadedAt: newLine(meta.lastSavedAt || null),
          _worldCommandAuthority: null,
          _lastRoomSnapshotRevision: 0,
          _roomCommandSaveGuards: clearUnreconciledRejectionInGuards(get()._roomCommandSaveGuards, meta.id),
          isViewMode: false,
          isViewModeEditable: false,
          viewingWorldId: null,
          viewingWorldMeta: null,
          activeWorldId: meta.id,
          worldRegistry: registry,
          terrainParams: null,
          terrainHeights: createFlatTerrainHeights(),
          groundPresetId: meta.start?.groundPresetId || 'none',
          groundTiles: {},
          craftedScenes: [],
          worldConjuredAssetIds: [],
          _worldFromRoom: false,
          placedCatalogAssets: [],
          portalGates: [],
          spatialWebObjects: [],
          paintStrokes: [],
          text3dObjects: [],
          paintStrokePlayback: {},
          placedAgentWindows: [],
          placedAgentAvatars: [],
          liveAgentAvatarAudio: {},
          transforms: {},
          behaviors: {},
          worldLights: defaultLights,
          worldSkyBackground: meta.start?.skyBackgroundId || '',
          worldAmbience: '',
          worldSpawn: null, worldSpawnPending: false, worldZoneStarts: undefined,
          ...slideDeckFields(null),
          selectedObjectId: null,
          paintMode: false,
          paintBrushPresetId: null,
          // Fresh world = fresh undo history
          undoStack: [],
          redoStack: [],
          _undoBatch: null,
        })
        rememberWorldVisit({ id: meta.id })
        console.log(`[World] Created new world: "${name}" (${meta.id})`)
      })
    }).catch(err => notMade(err))
    return '' // id available async via worldRegistry
  },

  deleteWorldById: async (worldId, onRefused) => {
    let why = 'Could not delete the world. Please try again.'
    const deleting = { roomSaidGone: false }
    let gone = false
    if (!isCollabWorldFenced()) {
      deletingWorlds.set(worldId, deleting)
      try {
        gone = await deleteWorld(worldId, said => { why = said; onRefused?.(said) })
      } finally {
        deletingWorlds.delete(worldId)
      }
    }
    // The answer can get lost after the world is gone; its room only ever says so on the server's word.
    if (!gone && !deleting.roomSaidGone) {
      warnWorld(why)
      return false
    }
    deletedWorlds.add(worldId)
    const here = get().activeWorldId === worldId
    if (here && !get().isViewMode && !isCollabWorldFenced()) {
      cancelPendingSave()
      terrainBroadcaster.reset()
      set({ _worldReady: false, _isReceivingRemoteUpdate: false, _worldLoadedAt: newLine(null), _worldCommandAuthority: null, selectedSpellId: null })
    }
    set(state => ({ worldRegistry: state.worldRegistry.filter(w => w.id !== worldId) }))
    await get().refreshWorldRegistry()
    if (here && get().activeWorldId === worldId) await returnAfterDelete(worldId)
    return true
  },

  leaveDeletedWorld: (worldId) => {
    if (!worldId || isCollabWorldFenced()) return
    // The page that deletes it goes its own way, with no word about a maker.
    const deleting = deletingWorlds.get(worldId)
    if (deleting) { deleting.roomSaidGone = true; return }
    if (deletedWorlds.has(worldId)) return
    deletedWorlds.add(worldId)
    set(state => ({ worldRegistry: state.worldRegistry.filter(w => w.id !== worldId) }))
    const { isViewMode, viewingWorldId, activeWorldId } = get()
    if ((isViewMode ? viewingWorldId : activeWorldId) === worldId) {
      cancelPendingSave()
      terrainBroadcaster.reset()
      // A visit ends here too. Until the first world has loaded, this page stands in a world that is gone: nothing of it
      // can be saved, here or anywhere else.
      set({
        isViewMode: false, isViewModeEditable: false, viewingWorldId: null, viewingWorldMeta: null, activeWorldId: worldId,
        _worldReady: false, _isReceivingRemoteUpdate: false, _worldLoadedAt: newLine(null), _worldCommandAuthority: null, _lastRoomSnapshotRevision: 0,
        selectedSpellId: null, undoStack: [], redoStack: [], _undoBatch: null,
      })
      warnWorld('This world was deleted by its maker.')
    }
    if (get().activeWorldId === worldId) {
      const home = isViewMode && viewingWorldId === worldId ? activeWorldId : undefined
      void returnAfterDelete(worldId, 5000, home)
    }
  },

  refreshWorldRegistry: async () => {
    const read = ++registryRead
    const registry = await getWorldRegistry({ failures: 'throw' }).catch(() => null)
    if (registry && read === registryRead) {
      set({ worldRegistry: registry.filter(w => !deletedWorlds.has(w.id)) })
    }
  },

  exportCurrentWorld: async () => {
    return exportWorld(get().activeWorldId)
  },

  importWorldFromJson: async (json) => {
    if (isCollabWorldFenced()) return null
    const meta = await importWorld(json)
    if (!meta) return null
    const registry = await getWorldRegistry()
    set({ worldRegistry: registry })
    get().switchWorld(meta.id)
    return meta.id
  },

  // ─═̷─═̷─ॐ─═̷─═̷─ INIT — hydrate from server on mount ─═̷─═̷─ॐ─═̷─═̷─
  initWorlds: async () => {
    const [registry, library, serverActiveWorld] = await Promise.all([
      getWorldRegistry(),
      getSceneLibrary(),
      getServerActiveWorld(),
    ])

    // If stored activeWorldId doesn't exist in the registry (e.g. old 'forge-default'
    // from an earlier persistence layout), switch to the first available world
    const currentId = get().activeWorldId
    const worldExists = registry.some(w => w.id === currentId)
    const serverActiveExists = Boolean(serverActiveWorld?.worldId && registry.some(w => w.id === serverActiveWorld.worldId))
    const serverActiveIsStored = serverActiveWorld?.source === 'stored'
    const preferredWorldId = typeof window !== 'undefined' ? window.__oasisPreferredWorldId : undefined
    const fallbackWorldId = typeof window !== 'undefined' ? window.__oasisFallbackWorldId : undefined
    const preferredWorldExists = Boolean(preferredWorldId && registry.some(w => w.id === preferredWorldId))
    const fallbackWorldExists = Boolean(fallbackWorldId && registry.some(w => w.id === fallbackWorldId))
    if (preferredWorldId && preferredWorldExists) {
      setActiveWorldId(preferredWorldId, { publish: true })
      set({ worldRegistry: registry, sceneLibrary: library, activeWorldId: preferredWorldId })
    } else if (serverActiveWorld?.authoritative && serverActiveExists && serverActiveIsStored) {
      setActiveWorldId(serverActiveWorld.worldId, { publish: true, keepDeepLink: true })
      set({ worldRegistry: registry, sceneLibrary: library, activeWorldId: serverActiveWorld.worldId })
    } else if (!worldExists && serverActiveExists && serverActiveWorld?.worldId && serverActiveIsStored) {
      setActiveWorldId(serverActiveWorld.worldId, { publish: true, keepDeepLink: true })
      set({ worldRegistry: registry, sceneLibrary: library, activeWorldId: serverActiveWorld.worldId })
    } else if (!worldExists && fallbackWorldId && fallbackWorldExists) {
      setActiveWorldId(fallbackWorldId, { publish: true, keepDeepLink: true })
      set({ worldRegistry: registry, sceneLibrary: library, activeWorldId: fallbackWorldId })
    } else if (serverActiveWorld?.authoritative && serverActiveExists) {
      setActiveWorldId(serverActiveWorld.worldId, { publish: true, keepDeepLink: true })
      set({ worldRegistry: registry, sceneLibrary: library, activeWorldId: serverActiveWorld.worldId })
    } else if (!worldExists && serverActiveExists && serverActiveWorld?.worldId) {
      setActiveWorldId(serverActiveWorld.worldId, { publish: true, keepDeepLink: true })
      set({ worldRegistry: registry, sceneLibrary: library, activeWorldId: serverActiveWorld.worldId })
    } else if (!worldExists && registry.length > 0) {
      const firstWorld = registry[0]
      setActiveWorldId(firstWorld.id, { publish: true, keepDeepLink: true })
      set({ worldRegistry: registry, sceneLibrary: library, activeWorldId: firstWorld.id })
    } else {
      set({ worldRegistry: registry, sceneLibrary: library })
    }

    // Load active world state
    get().loadWorldState()
  },

  setAvatar3dUrl: (url) => {
    const avatar3dUrl = url || DEFAULT_PROFILE_AVATAR_3D_URL
    rememberOwnBody(avatar3dUrl)
    set({ avatar3dUrl })
  },

  // ─═̷─═̷─🪟 PANEL Z-ORDERING ─═̷─═̷─🪟
  ...createPanelZSlice({ set, get }),

  // ─═̷─═̷─🏘 AGENT ENGINE — engine agents, attention queue, session list ─═̷─═̷─🏘
  ...createAgentEngineSlice({ set, get }),

  addAgentWindow: (window) => {
    // A retired kind (One Oasis, 19 Dec) is drawn by no page: placing one would make an invisible window.
    if (isRetiredAgentWindow(window)) return
    // ░▒▓ Agent ownership stamp — the viewer who placed this window claims it. ▓▒░
    // Legacy snapshots may have no ownerId (treated as "open"). Future-placed
    // windows always carry the placer's cookie id so non-owners can see the
    // body/transcript but can't type, connect, or delete via window controls.
    const ownerId = window.ownerId || getViewerUserIdClient()
    set(state => {
      const sharedAvatar = isSharedAgentAvatarType(window.agentType)
        ? state.placedAgentAvatars.find(entry => entry.agentType === window.agentType && sameAgentOwner(entry.ownerId, ownerId)) || null
        : null
      return ({
      placedAgentWindows: [
        ...state.placedAgentWindows,
        {
          ...window,
          ownerId,
          linkedAvatarId: window.linkedAvatarId || sharedAvatar?.id,
          renderMode: window.renderMode || DEFAULT_AGENT_WINDOW_RENDER_MODE,
          anchorMode: window.anchorMode || (sharedAvatar ? 'next-to' : 'detached'),
        },
      ],
      placementPending: null,
      })
    })
    exitPlacementIfActive()
    const placedWindow = get().placedAgentWindows.find(entry => entry.id === window.id)
    if (placedWindow && !placedWindow.linkedAvatarId && shouldAutoAssignAgentAvatar(placedWindow.agentType)) {
      get().assignAvatarToAgentWindow(placedWindow.id, getDefaultAgentAvatarUrl(placedWindow.agentType))
      // A window placed by a click stays where it was clicked. Giving it a body snaps it to 'next-to', and from then on the renderer
      // draws it from the body, which the terrain snaps to the ground: a click on a platform at y = 6 drew the window at y = 2.2
      // (Merge Kid, 16 Dec). The body keeps its voice link; only the anchor goes back to what the click asked for.
      if (window.anchorMode === 'detached') {
        set(state => ({
          placedAgentWindows: state.placedAgentWindows.map(entry =>
            entry.id === window.id ? { ...entry, anchorMode: 'detached' as const } : entry,
          ),
        }))
      }
    }
    broadcastAgentWindowAndLinkedAvatar(window.id)
    get().spawnPlacementVfx(window.position)
    scheduleSave()
    // A browser window he just placed: zoom into it as E does, the cursor in its address bar (the owner, 1 Dec;
    // lib/browser-window-arrival.ts). Not while something else already holds the view.
    if (window.agentType === 'browser') {
      markPlacedBrowserWindow(window.id)
      setTimeout(() => {
        const now = get()
        if (!now.placedAgentWindows.some(entry => entry.id === window.id)) return
        if (now.focusedAgentWindowId || now.focusedImageId) return
        now.focusAgentWindow(window.id)
        if (typeof globalThis.dispatchEvent === 'function') {
          globalThis.dispatchEvent(new CustomEvent(BROWSER_ADDRESS_FOCUS_EVENT, { detail: { id: window.id } }))
        }
      }, BROWSER_FOCUS_DELAY_MS)
    }
  },
  removeAgentWindow: (id) => {
    if (!canWriteCurrentWorld()) return
    const removedWindowBeforeDelete = get().placedAgentWindows.find(window => window.id === id)
    if (!removedWindowBeforeDelete) return
    const viewerUserId = getViewerUserIdClient()
    if (
      removedWindowBeforeDelete.ownerId
      && removedWindowBeforeDelete.ownerId !== viewerUserId
      && PRIVATE_AGENT_WINDOW_TYPES.has(removedWindowBeforeDelete.agentType)
    ) {
      return
    }
    let linkedAvatarIds: string[] = []
    byHand(() => set(state => {
      const removedWindow = state.placedAgentWindows.find(w => w.id === id)
      const remainingWindows = state.placedAgentWindows.filter(w => w.id !== id)
      linkedAvatarIds = state.placedAgentAvatars
        .filter(entry =>
          entry.linkedWindowId === id
          || (
            removedWindow?.linkedAvatarId === entry.id
            && !remainingWindows.some(window => window.linkedAvatarId === entry.id)
          )
        )
        .map(entry => entry.id)
      const linkedAvatarIdSet = new Set(linkedAvatarIds)
      const nextTransforms = { ...state.transforms }
      const nextAudio = { ...state.liveAgentAvatarAudio }
      for (const avatarId of linkedAvatarIds) {
        delete nextTransforms[avatarId]
        delete nextAudio[avatarId]
      }
      return {
        placedAgentWindows: state.placedAgentWindows.filter(w => w.id !== id),
        placedAgentAvatars: state.placedAgentAvatars.filter(entry => !linkedAvatarIdSet.has(entry.id)),
        liveAgentAvatarAudio: nextAudio,
        transforms: nextTransforms,
        focusedAgentWindowId: state.focusedAgentWindowId === id ? null : state.focusedAgentWindowId,
        selectedObjectId: state.selectedObjectId === id || linkedAvatarIdSet.has(state.selectedObjectId || '') ? null : state.selectedObjectId,
        inspectedObjectId: state.inspectedObjectId === id || linkedAvatarIdSet.has(state.inspectedObjectId || '') ? null : state.inspectedObjectId,
      }
    }))
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('oasis:agent-window-removed', {
        detail: {
          id,
          agentType: removedWindowBeforeDelete.agentType,
          ownerId: removedWindowBeforeDelete.ownerId,
        },
      }))
    }
    worldMutationBus.broadcast({ kind: 'object_removed', payload: { id, linkedAvatarIds } })
    scheduleSave()
  },
  updateAgentWindow: (id, partial) => {
    set(state => ({
      placedAgentWindows: state.placedAgentWindows.map(w => w.id === id ? { ...w, ...partial } : w),
    }))
    broadcastAgentWindowAndLinkedAvatar(id)
    scheduleSave()
  },
  removeAgentAvatar: (id) => {
    if (!canWriteCurrentWorld()) return
    const removedAvatar = get().placedAgentAvatars.find(avatar => avatar.id === id)
    if (!removedAvatar) return
    const viewerUserId = getViewerUserIdClient()
    if (
      removedAvatar.ownerId
      && removedAvatar.ownerId !== viewerUserId
      && PRIVATE_AGENT_WINDOW_TYPES.has(removedAvatar.agentType)
    ) {
      return
    }
    const affectedWindowIds = get().placedAgentWindows
      .filter(window => window.linkedAvatarId === id)
      .map(window => window.id)
    byHand(() => set(state => {
      const nextTransforms = { ...state.transforms }
      delete nextTransforms[id]
      const nextAudio = { ...state.liveAgentAvatarAudio }
      delete nextAudio[id]
      return {
        placedAgentAvatars: state.placedAgentAvatars.filter(a => a.id !== id),
        placedAgentWindows: state.placedAgentWindows.map(w =>
          w.linkedAvatarId === id ? { ...w, linkedAvatarId: undefined } : w,
        ),
        transforms: nextTransforms,
        liveAgentAvatarAudio: nextAudio,
        selectedObjectId: state.selectedObjectId === id ? null : state.selectedObjectId,
        inspectedObjectId: state.inspectedObjectId === id ? null : state.inspectedObjectId,
      }
    }))
    worldMutationBus.broadcast({ kind: 'object_removed', payload: { id } })
    affectedWindowIds.forEach(windowId => broadcastAgentWindowAndLinkedAvatar(windowId))
    scheduleSave()
  },
  setAgentWindowAnchorMode: (id, anchorMode) => {
    set(state => {
      const targetWindow = state.placedAgentWindows.find(entry => entry.id === id)
      if (!targetWindow) return state

      let frozenPosition = targetWindow.position
      let frozenRotation = targetWindow.rotation

      if (anchorMode === 'detached' && targetWindow.anchorMode && targetWindow.anchorMode !== 'detached' && targetWindow.linkedAvatarId) {
        const linkedAvatar = state.placedAgentAvatars.find(entry => entry.id === targetWindow.linkedAvatarId)
        if (linkedAvatar) {
          const avatarTransform = state.transforms[linkedAvatar.id]
          const derivedPlacement = deriveAvatarAnchoredWindowPlacement(
            targetWindow,
            linkedAvatar,
            avatarTransform,
            targetWindow.anchorMode,
          )
          frozenPosition = derivedPlacement.position
          frozenRotation = derivedPlacement.rotation
        }
      }

      return {
        placedAgentWindows: state.placedAgentWindows.map(entry =>
          entry.id === id
            ? {
                ...entry,
                anchorMode,
                position: anchorMode === 'detached' ? frozenPosition : entry.position,
                rotation: anchorMode === 'detached' ? frozenRotation : entry.rotation,
              }
            : entry,
        ),
      }
    })
    broadcastAgentWindowAndLinkedAvatar(id)
    scheduleSave()
  },
  assignAvatarToAgentWindow: (windowId, avatarUrl) => {
    const window = get().placedAgentWindows.find(entry => entry.id === windowId)
    if (!window) return null

    if (isSharedAgentAvatarType(window.agentType)) {
      return assignSharedAgentAvatar(window.agentType, avatarUrl, { preferredWindowId: windowId })
    }

    const existingAvatar = get().placedAgentAvatars.find(entry => entry.linkedWindowId === windowId)

    if (!avatarUrl) {
      if (!existingAvatar) return null
      byHand(() => set(state => {
        const nextTransforms = { ...state.transforms }
        const nextAudio = { ...state.liveAgentAvatarAudio }
        delete nextTransforms[existingAvatar.id]
        delete nextAudio[existingAvatar.id]
        return {
          placedAgentWindows: state.placedAgentWindows.map(entry =>
            entry.id === windowId
              ? { ...entry, linkedAvatarId: undefined, anchorMode: 'detached' }
              : entry
          ),
          placedAgentAvatars: state.placedAgentAvatars.filter(entry => entry.id !== existingAvatar.id),
          liveAgentAvatarAudio: nextAudio,
          transforms: nextTransforms,
          selectedObjectId: state.selectedObjectId === existingAvatar.id ? null : state.selectedObjectId,
          inspectedObjectId: state.inspectedObjectId === existingAvatar.id ? null : state.inspectedObjectId,
        }
      }))
      worldMutationBus.broadcast({ kind: 'object_removed', payload: { id: existingAvatar.id } })
      broadcastAgentWindowAndLinkedAvatar(windowId)
      scheduleSave()
      return null
    }

    const sanitizedAvatarUrl = resolveAgentAvatarUrl(avatarUrl).url
    const windowTransform = get().transforms[windowId]
    const anchor = deriveWindowAvatarAnchor(window, windowTransform)
    const scale = deriveWindowAvatarScale(window, windowTransform)

    if (existingAvatar) {
      set(state => ({
        placedAgentWindows: state.placedAgentWindows.map(entry =>
          entry.id === windowId
            ? {
                ...entry,
                linkedAvatarId: existingAvatar.id,
                anchorMode: entry.anchorMode && entry.anchorMode !== 'detached' ? entry.anchorMode : 'next-to',
              }
            : entry
        ),
        placedAgentAvatars: state.placedAgentAvatars.map(entry =>
          entry.id === existingAvatar.id
            ? {
                ...entry,
                avatar3dUrl: sanitizedAvatarUrl,
                linkedWindowId: windowId,
                label: entry.label || window.label || defaultAgentAvatarLabel(window.agentType),
                position: entry.position || anchor.position,
                rotation: entry.rotation || anchor.rotation,
                scale: entry.scale || scale,
              }
            : entry
        ),
      }))
      broadcastAgentWindowAndLinkedAvatar(windowId)
      scheduleSave()
      return existingAvatar.id
    }

    const avatarId = `agent-avatar-${windowId}`
    // Inherit ownership from the parent window so a non-shared avatar can never
    // outlive (or out-permit) the window that birthed it.
    const newAvatarOwnerId = window.ownerId || getViewerUserIdClient()
    set(state => ({
      placedAgentWindows: state.placedAgentWindows.map(entry =>
        entry.id === windowId
          ? {
              ...entry,
              linkedAvatarId: avatarId,
              anchorMode: entry.anchorMode && entry.anchorMode !== 'detached' ? entry.anchorMode : 'next-to',
            }
          : entry
      ),
      placedAgentAvatars: [
        ...state.placedAgentAvatars,
        {
          id: avatarId,
          agentType: window.agentType,
          avatar3dUrl: sanitizedAvatarUrl,
          linkedWindowId: windowId,
          position: anchor.position,
          rotation: anchor.rotation,
          scale,
          label: window.label || defaultAgentAvatarLabel(window.agentType),
          ownerId: newAvatarOwnerId,
        },
      ],
    }))
    broadcastAgentWindowAndLinkedAvatar(windowId)
    scheduleSave()
    return avatarId
  },
  assignSharedAgentAvatar: (agentType, avatarUrl, options) => {
    return assignSharedAgentAvatar(agentType, avatarUrl, options)
  },
  assignHermesAvatar: (avatarUrl) => {
    return assignSharedAgentAvatar('hermes', avatarUrl)
  },
  assignMerlinAvatar: (avatarUrl) => {
    return assignSharedAgentAvatar('merlin', avatarUrl)
  },
  setAgentAvatarAudio: (avatarId, audio) => {
    set(state => {
      const nextAudio = { ...state.liveAgentAvatarAudio }
      if (!audio) {
        delete nextAudio[avatarId]
      } else {
        nextAudio[avatarId] = audio
      }
      return { liveAgentAvatarAudio: nextAudio }
    })
  },
  startAgentWork: (agentKey, runId, sessionId) => {
    if (!agentKey || !runId) return
    const now = Date.now()
    set(state => ({
      agentActivity: {
        ...state.agentActivity,
        [agentKey]: {
          agentKey,
          runId,
          sessionId,
          state: 'working',
          startedAt: now,
          updatedAt: now,
          confidence: 'explicit',
        },
      },
    }))
  },
  setAgentWorkTool: (agentKey, runId, activeTool) => {
    if (!agentKey || !runId) return
    set(state => {
      const current = state.agentActivity[agentKey]
      if (!current || current.runId !== runId) return state
      return {
        agentActivity: {
          ...state.agentActivity,
          [agentKey]: {
            ...current,
            state: activeTool ? 'tooling' : 'working',
            activeTool: activeTool || undefined,
            updatedAt: Date.now(),
          },
        },
      }
    })
  },
  finishAgentWork: (agentKey, runId) => {
    if (!agentKey || !runId) return
    set(state => {
      const current = state.agentActivity[agentKey]
      if (!current || current.runId !== runId) return state
      return {
        agentActivity: {
          ...state.agentActivity,
          [agentKey]: {
            ...current,
            state: 'idle',
            activeTool: undefined,
            updatedAt: Date.now(),
          },
        },
      }
    })
  },
  failAgentWork: (agentKey, runId) => {
    if (!agentKey || !runId) return
    set(state => {
      const current = state.agentActivity[agentKey]
      if (!current || current.runId !== runId) return state
      return {
        agentActivity: {
          ...state.agentActivity,
          [agentKey]: {
            ...current,
            state: 'error',
            activeTool: undefined,
            updatedAt: Date.now(),
          },
        },
      }
    })
  },
  focusAgentWindow: (id) => {
    // A saved retired window (drawn nowhere) is never focused: the camera would lock onto nothing.
    if (id && get().placedAgentWindows.some(entry => entry.id === id && isRetiredAgentWindow(entry))) return
    if (id) {
      useInputManager.getState().enterAgentFocus()
      set({ focusedAgentWindowId: id, focusedImageId: null })
    } else {
      set({ focusedAgentWindowId: null })
    }
  },

  // Agent window navigation - mirrors slide ordering for 3D windows.
  navigateAgentWindow: (direction) => {
    const { placedAgentWindows, placedAgentAvatars, transforms, behaviors, focusedAgentWindowId } = get()
    const viewerUserId = getViewerUserIdClient()
    const focusableWindows = placedAgentWindows.filter(window =>
      behaviors[window.id]?.visible !== false
      && canFocusAgentWindowForViewer(window, viewerUserId)
    )
    if (focusableWindows.length === 0) return

    const positionForWindow = (window: AgentWindow): [number, number, number] => {
      const windowTransform = transforms[window.id]
      const linkedAvatar = window.linkedAvatarId
        ? placedAgentAvatars.find(entry => entry.id === window.linkedAvatarId) || null
        : placedAgentAvatars.find(entry => entry.linkedWindowId === window.id) || null

      if (linkedAvatar && window.anchorMode && window.anchorMode !== 'detached') {
        return deriveAvatarAnchoredWindowPlacement(
          window,
          linkedAvatar,
          transforms[linkedAvatar.id],
          window.anchorMode,
          windowTransform,
        ).position
      }

      return windowTransform?.position || window.position
    }

    const sorted = [...focusableWindows].sort((a, b) => {
      const [ax, ay, az] = positionForWindow(a)
      const [bx, by, bz] = positionForWindow(b)
      if (Math.abs(ax - bx) > 0.5) return ax - bx
      if (Math.abs(az - bz) > 0.5) return az - bz
      if (Math.abs(ay - by) > 0.5) return ay - by
      return a.id.localeCompare(b.id)
    })

    const currentIdx = focusedAgentWindowId
      ? sorted.findIndex(window => window.id === focusedAgentWindowId)
      : -1
    let nextIdx = currentIdx === -1
      ? (direction === 1 ? 0 : sorted.length - 1)
      : currentIdx + direction

    if (nextIdx < 0) nextIdx = sorted.length - 1
    if (nextIdx >= sorted.length) nextIdx = 0

    get().focusAgentWindow(sorted[nextIdx].id)
  },

  // Image focus - camera locks to fill viewport with image.
  focusImage: (id) => {
    if (id) {
      // Reuse agent-focus input state — same UX (ESC to exit, no orbit controls)
      useInputManager.getState().enterAgentFocus()
      set({ focusedImageId: id, focusedAgentWindowId: null })
    } else {
      set({ focusedImageId: null })
    }
  },

  // ─═̷─═̷─📄 SLIDE NAVIGATION — PgUp/PgDown cycles a deck by slide number ─═̷─═̷─📄
  navigateSlide: (direction) => {
    const { placedCatalogAssets, transforms, focusedImageId } = get()
    // Collect all image + video placements (anything that's a "slide")
    const images = placedCatalogAssets.filter(a => a.imageUrl || a.videoUrl)
    if (images.length === 0) return

    // A deck steps in the order slideDeckSlides already keeps. An ordinary picture
    // whose name ends in a number is not a slide, so a gallery still steps left to right.
    const deck = slideDeckSlides(placedCatalogAssets)
    const sorted = deck.length > 0 ? deck : [...images].sort((a, b) => {
      const ax = transforms[a.id]?.position?.[0] ?? a.position[0]
      const bx = transforms[b.id]?.position?.[0] ?? b.position[0]
      if (Math.abs(ax - bx) > 0.5) return ax - bx
      const az = transforms[a.id]?.position?.[2] ?? a.position[2]
      const bz = transforms[b.id]?.position?.[2] ?? b.position[2]
      return az - bz
    })

    // Find current index
    const currentIdx = focusedImageId ? sorted.findIndex(img => img.id === focusedImageId) : -1

    // Navigate
    let nextIdx: number
    if (currentIdx === -1) {
      // Not focused on any image — go to first (PgDown) or last (PgUp)
      nextIdx = direction === 1 ? 0 : sorted.length - 1
    } else {
      nextIdx = currentIdx + direction
      // Wrap around
      if (nextIdx < 0) nextIdx = sorted.length - 1
      if (nextIdx >= sorted.length) nextIdx = 0
    }

    // Focus the target image
    get().focusImage(sorted[nextIdx].id)
  },

  // ─═̷─═̷─👁️ VIEW MODE — peek into someone else's world (read-only) ─═̷─═̷─👁️
  enterViewMode: (worldId, allowEdit = true) => {
    if (isCollabWorldFenced()) return
    terrainBroadcaster.reset() // waiting relief stamps belong to the world being left
    // Save the world he leaves before entering view mode: his own world, or an open-build visit with a change still
    // waiting (one visit to the next used to drop it), each to itself (leavingWorldSave; it keeps ambience and spawn).
    const saveLeavingWorld = leavingWorldSave()
    const leftVisit = get().isViewMode
    if (!leftVisit) cancelPendingSave()
    saveLeavingWorld?.()

    // Set view mode flag IMMEDIATELY — prevents initWorlds/loadWorldState from overwriting,
    // and clears undo/redo/open batch in the same update so home (or previous visit) history cannot leak into the preview.
    set({ _isReceivingRemoteUpdate: false, isViewMode: true, isViewModeEditable: false, viewingWorldId: worldId, viewingWorldMeta: { name: 'Loading...', icon: '⏳' }, worldSpawn: null, worldZoneStarts: undefined, ...slideDeckFields(null), _worldLoadedAt: newLine(null), _worldCommandAuthority: null, _lastRoomSnapshotRevision: 0, undoStack: [], redoStack: [], _undoBatch: null })

    const requestId = ++viewModeRequestSeq
    loadPublicWorld(worldId).then(result => {
      // A newer request (even for the same world) or an exit has replaced this one: it neither loads nor settles anything.
      if (requestId !== viewModeRequestSeq || get().viewingWorldId !== worldId) return
      if (!result) {
        console.error(`[ViewMode] World ${worldId} not found or not public`)
        // From a visit, the visit's things are still on screen: they never become his world (its next save would write
        // them into it); his own world is loaded instead, as switchWorld does when the world he clicked does not load.
        // From his own world too: entering cleared its loaded time and started a new load line, so what is on screen
        // has no time of its own to save with (a save would go without the version guard); loaded again, it has.
        set({ isViewMode: false, isViewModeEditable: false, viewingWorldId: null, viewingWorldMeta: null, _worldReady: false, ...slideDeckFields(null), undoStack: [], redoStack: [], _undoBatch: null })
        get().loadWorldState()
        // The deep link failed and the visitor stays in the world initWorlds chose: the address bar (held while the preview
        // was pending, see keepDeepLink) settles on that world, so a refresh or a shared link never lands on the dead one.
        setActiveWorldId(get().activeWorldId)
        return
      }
      const { state, meta } = result
      // Only allow editing if caller permits AND world is open-build.
      const isEditable = allowEdit && (
        meta.visibility === 'public_edit' ||
        meta.visibility === 'ffa' ||
        meta.visibility === 'unlisted_edit'
      )
      const defaultLights: WorldLight[] = DEFAULT_WORLD_LIGHTS.map((l, i) => ({ ...l, id: `light-${l.type}-default-${i}`, visible: true } as WorldLight))
      const lights = state.lights !== undefined ? state.lights : defaultLights
      const portalGates = resolveDefaultPortalGates(worldId, state.portalGates, state.transforms)
      const spatialWebObjects = resolveDefaultSpatialWebObjects(worldId, state.spatialWebObjects)
      const viewObjCount = (state.conjuredAssetIds?.length || 0) + (state.catalogPlacements?.length || 0) + (state.craftedScenes?.length || 0) + portalGates.length + spatialWebObjects.length + (state.paintStrokes?.length || 0) + (state.text3dObjects?.length || 0)
      const sanitizedAgentAvatars = sanitizeAgentAvatarList(state.agentAvatars || [])
      const normalizedAgentWorldState = normalizeSharedAgentAvatarWorldState({
        windows: state.agentWindows || [],
        avatars: sanitizedAgentAvatars.entries,
        transforms: state.transforms || {},
      })
      set({
        // Only allow saves for authenticated open-build worlds, and only with the visit's own version.
        _worldReady: isEditable && Boolean(state.savedAt),
        _loadedObjectCount: viewObjCount,
        _worldLoadedAt: newLine(state.savedAt || null),
        _roomCommandSaveGuards: clearUnreconciledRejectionInGuards(get()._roomCommandSaveGuards, worldId),
        isViewModeEditable: isEditable,
        viewingWorldMeta: meta,
        terrainParams: state.terrain || null,
        terrainHeights: normalizeTerrainHeights(state.terrainHeights),
        groundPresetId: state.groundPresetId || 'none',
        groundTiles: state.groundTiles || {},
        craftedScenes: state.craftedScenes || [],
        worldConjuredAssetIds: state.conjuredAssetIds || [],
        _worldFromRoom: false,
        placedCatalogAssets: state.catalogPlacements || [],
        portalGates,
        spatialWebObjects,
        paintStrokes: state.paintStrokes || [],
        text3dObjects: state.text3dObjects || [],
        paintStrokePlayback: {},
        transforms: normalizedAgentWorldState.transforms,
        behaviors: state.behaviors || {},
        worldLights: lights,
        worldSkyBackground: state.skyBackgroundId || 'night007',
        // The visited world's own ambience, never the one of the world he came from (Merge Kid on 840a3d4e: a save of
        // the visit wrote his own world's ambience into it).
        worldAmbience: state.ambience || '',
        // A previewed world's own spawn (the Forms front door lands him facing its altar); applied by PlayerAvatar.
        worldZoneStarts: readZoneStarts(state.zoneStarts),
        worldSpawn: readWorldSpawn(state.spawn),
        ...slideDeckFields(state),
        customGroundPresets: withGroundPresetsOf(state),
        placedAgentWindows: normalizedAgentWorldState.windows,
        placedAgentAvatars: normalizedAgentWorldState.avatars,
        liveAgentAvatarAudio: {},
        selectedObjectId: null,
        inspectedObjectId: null,
        paintMode: false,
        paintBrushPresetId: null,
        // Clear undo/redo/open batch again once the visited world has loaded so nothing created during loading carries over.
        undoStack: [],
        redoStack: [],
        _undoBatch: null,
      })
      rememberWorldVisit({ id: worldId, preview: true, editable: isEditable })
      if (isEditable) noteVisitAcknowledged()
      console.log(`[ViewMode] Entered: "${meta.name}" by ${meta.creator_name || 'unknown'}`)
    })
  },

  exitViewMode: () => {
    if (isCollabWorldFenced()) return
    if (!get().isViewMode) return
    // An open-build visit with a change still waiting (the store's 100 ms save, a carry set down a moment ago) is saved
    // to the visited world before it is left; the load below would drop it.
    leavingWorldSave()?.()
    terrainBroadcaster.reset()
    // Close the write window in the same update as the visit. The home load may
    // wait for deletion recovery, and leavingWorldSave must never send this visit there.
    set({ isViewMode: false, isViewModeEditable: false, viewingWorldId: null, viewingWorldMeta: null, _worldReady: false, _worldLoadedAt: newLine(null), _worldCommandAuthority: null, _lastRoomSnapshotRevision: 0, undoStack: [], redoStack: [], _undoBatch: null })
    // Reload user's own active world
    get().loadWorldState()
    console.log('[ViewMode] Exited — back to own world')
  },

  // ═══════════════════════════════════════════════════════════════════════════════
  // ░▒▓█ UNDO/REDO — The temporal cortex of world editing █▓▒░
  // Full-snapshot commands: each entry stores world state before + after.
  // Batch mechanism for continuous ops (drag transforms, paint strokes).
  // Ctrl+Z / Ctrl+Shift+Z keyboard bindings in TransformKeyHandler.
  // ═══════════════════════════════════════════════════════════════════════════════

  undo: () => {
    if (!canWriteCurrentWorld()) return
    const { undoStack } = get()
    if (undoStack.length === 0) return
    const command = undoStack[undoStack.length - 1]
    const groundPresetChanged = command.before.groundPresetId !== command.after.groundPresetId
    const transformIds = new Set([...Object.keys(command.before.transforms), ...Object.keys(command.after.transforms)])
    const changedTransformIds = [...transformIds].filter(
      id => JSON.stringify(command.before.transforms[id] ?? null) !== JSON.stringify(command.after.transforms[id] ?? null),
    )
    byHand(() => set(state => {
      const nextTransforms = changedTransformIds.length > 0 ? { ...state.transforms } : state.transforms
      for (const id of changedTransformIds) {
        if (command.before.transforms[id] === undefined) delete nextTransforms[id]
        else nextTransforms[id] = command.before.transforms[id]
      }
      return {
        _isUndoRedoing: true,
        undoStack: state.undoStack.slice(0, -1),
        redoStack: [...state.redoStack, command].slice(-MAX_UNDO_STACK),
        // ░▒▓ Restore world state from before snapshot ▓▒░
        ...command.before,
        transforms: nextTransforms,
        placedCatalogAssets: mergeUndoItems(state.placedCatalogAssets, command.after.placedCatalogAssets, command.before.placedCatalogAssets),
        worldLights: mergeUndoItems(state.worldLights, command.after.worldLights, command.before.worldLights),
        // Keep any peer's remote ground change intact when undoing an unrelated action.
        ...(groundPresetChanged ? {} : { groundPresetId: state.groundPresetId }),
      }
    }))
    set({ _isUndoRedoing: false })
    broadcastSnapshotMutationDelta(command.after, command.before)
    // Persist the restored state (cancelled if we switch worlds or enter/leave a preview before it fires)
    scheduleSave()
  },

  redo: () => {
    if (!canWriteCurrentWorld()) return
    const { redoStack } = get()
    if (redoStack.length === 0) return
    const command = redoStack[redoStack.length - 1]
    const groundPresetChanged = command.before.groundPresetId !== command.after.groundPresetId
    const transformIds = new Set([...Object.keys(command.before.transforms), ...Object.keys(command.after.transforms)])
    const changedTransformIds = [...transformIds].filter(
      id => JSON.stringify(command.before.transforms[id] ?? null) !== JSON.stringify(command.after.transforms[id] ?? null),
    )
    byHand(() => set(state => {
      const nextTransforms = changedTransformIds.length > 0 ? { ...state.transforms } : state.transforms
      for (const id of changedTransformIds) {
        if (command.after.transforms[id] === undefined) delete nextTransforms[id]
        else nextTransforms[id] = command.after.transforms[id]
      }
      return {
        _isUndoRedoing: true,
        redoStack: state.redoStack.slice(0, -1),
        undoStack: [...state.undoStack, command].slice(-MAX_UNDO_STACK),
        // ░▒▓ Re-apply world state from after snapshot ▓▒░
        ...command.after,
        transforms: nextTransforms,
        placedCatalogAssets: mergeUndoItems(state.placedCatalogAssets, command.before.placedCatalogAssets, command.after.placedCatalogAssets),
        worldLights: mergeUndoItems(state.worldLights, command.before.worldLights, command.after.worldLights),
        ...(groundPresetChanged ? {} : { groundPresetId: state.groundPresetId }),
      }
    }))
    set({ _isUndoRedoing: false })
    broadcastSnapshotMutationDelta(command.before, command.after)
    scheduleSave()
  },

  // ─═̷─═̷─ BATCH — for continuous ops (drag transforms, paint strokes) ─═̷─═̷─
  // Call beginUndoBatch on drag start / paint start,
  // commitUndoBatch on drag end / paint end.
  beginUndoBatch: (label, icon) => {
    set({ _undoBatch: { label, icon, before: captureWorldSnapshot(get()) } })
  },

  commitUndoBatch: () => {
    const batch = get()._undoBatch
    if (!batch) return
    const after = captureWorldSnapshot(get())
    set(state => ({
      _undoBatch: null,
      undoStack: [...state.undoStack, {
        label: batch.label,
        icon: batch.icon,
        timestamp: Date.now(),
        before: batch.before,
        after,
      }].slice(-MAX_UNDO_STACK),
      redoStack: [],  // new action clears redo stack
    }))
  },

  clearUndoHistory: () => {
    cancelDelayedWorldSave()
    set({ undoStack: [], redoStack: [], _undoBatch: null })
  },
})})  // }) closes return ({...}), }) closes arrow function + create()

// Closing, removing and traveling away from a focused window can all drop
// the last focus owner. Swapping one owner for another keeps the focus.
useOasisStore.subscribe((now, before) => {
  // Local deletes, peer deletes and snapshots can all remove the picture
  // under a text field. Retire only a picture that belonged to this list.
  const image = now.focusedImageId
  if (image && image === before.focusedImageId && now.placedCatalogAssets !== before.placedCatalogAssets &&
      !now.placedCatalogAssets.some(a => a.id === image) && before.placedCatalogAssets.some(a => a.id === image)) {
    now.focusImage(null)
    return
  }
  if ((before.focusedAgentWindowId || before.focusedImageId) && !now.focusedAgentWindowId && !now.focusedImageId) {
    useInputManager.getState().endInteraction('agent-focus')
  }
})

// Never let undo/redo or an open drag/paint batch cross the border between local worlds and Online Worlds / Collab
// guest rooms (Merge Goat + Hustler finding, 22 Dec). Clears synchronously on every entry, world switch (epoch), or leave.
useCollabSession.subscribe((now, prev) => {
  const crossing = (now.role !== prev.role || now.epoch !== prev.epoch)
    && (now.role === 'online' || now.role === 'guest' || prev.role === 'online' || prev.role === 'guest')
  if (crossing) useOasisStore.getState().clearUndoHistory()
  // Clear any local read-only/preview view-mode flags BEFORE the presence layer opens the Online World socket
  // (Merge Goat HOLD on 281ad876: clearing viewingWorldId at snapshot time restarted the presence effect and threw him out).
  if (now.role === 'online' && prev.role !== 'online') {
    const st = useOasisStore.getState()
    if (st.isViewMode || st.viewingWorldId) {
      // Merge Kid PAGE HOLD 4304: if a caller accidentally stashed the read-only viewingWorldId, repair
      // returnLocalWorldId to the owned activeWorldId before clearing view mode.
      if (now.returnLocalWorldId && now.returnLocalWorldId === st.viewingWorldId && st.activeWorldId && st.activeWorldId !== st.viewingWorldId) {
        useCollabSession.setState({ returnLocalWorldId: st.activeWorldId })
      }
      useOasisStore.setState({ isViewMode: false, isViewModeEditable: false, viewingWorldId: null, viewingWorldMeta: null })
    }
  }
})

// A Collab Room guest page (lib/collab/collab-session.ts, latched before this store is made) only watches the host's
// world: every local world edit is a no-op for the page's whole life, whatever menu, key or spell asks for it, and
// whatever world the page stood in first. The host's world still arrives through applyRoomWorldSnapshot and the
// applyRemote* paths, which stay as they are.
export const COLLAB_GUEST_BLOCKED_ACTIONS = [
  'addAgentWindow', 'addCraftedScene', 'addLocalPortalGate', 'addPaintStroke', 'addText3dObject',
  'addWorldLight', 'assignAvatarToAgentWindow', 'beginUndoBatch', 'clearAllGroundTiles', 'commitUndoBatch', 'deleteWorldById', 'enterPaintMode',
  'enterPlacementMode', 'eraseGroundTile', 'paintGroundArea', 'placeConjuredAssetInWorld',
  'placeLibrarySceneAt', 'placeLightAt', 'placeSpatialWebObjectAt', 'redo', 'undo',
  'removeAgentAvatar', 'removeAgentWindow', 'removeCatalogAsset', 'removeConjuredAssetFromWorld', 'removeCraftedScene',
  'removeLocalPortalGate', 'removePaintStroke', 'removePortalGate', 'removeSpatialWebObject', 'removeText3dObject',
  'removeWorldLight', 'resetTerrainHeights', 'sculptTerrainAt', 'setAgentAvatarTransform',
  'setGroundPreset', 'setObjectBehavior', 'setObjectTransform', 'setTerrainParams', 'setWorldAmbience',
  'setWorldLightTransform', 'setWorldSkyBackground', 'setWorldSpawn', 'updateAgentWindow', 'updateCatalogPlacement', 'updateCraftedScene',
  'updatePaintStroke', 'updatePortalGate', 'updateSpatialWebObject', 'updateText3dObject', 'updateWorldLight',
  'setSpatialWebObjectValue', 'setAgentAvatarAudio', 'setAudioPlaybackBehavior', 'placeImageAt', 'placeVideoAt',
] as const satisfies ReadonlyArray<keyof OasisState>
if (isCollabGuest()) {
  const blocked: Record<string, unknown> = {}
  for (const name of COLLAB_GUEST_BLOCKED_ACTIONS) blocked[name] = () => undefined
  // These hand back a new id or a promise to their callers.
  blocked.createNewWorld = () => ''
  blocked.deleteWorldById = () => Promise.resolve(false)
  blocked.placeCatalogAssetAt = () => ''
  blocked.placePortalGateAt = () => ''
  blocked.importWorldFromJson = () => Promise.resolve(null)
  blocked.interactSpatialWebObject = () => Promise.resolve()
  blocked.setWorldSpawn = () => false
  useOasisStore.setState(blocked as Partial<OasisState>)
}

// ▓▓▓▓【0̸4̸5̸1̸5̸】▓▓▓▓ॐ▓▓▓▓【O̸A̸S̸I̸S̸】▓▓▓▓
