'use client'

import { matchesControl } from '@/lib/controls/keybindings'

// ░▒▓ BROWSER WINDOW FOCUS — E opens a browser window in the world, Esc leaves it on the first press ▓▒░
// What E means and what a key does while one is focused: lib/browser-window-focus.ts. Here:
// - one keydown listener on window, capture, added when this module loads, so it hears E and Esc before the
//   village's and the menu's (they add theirs when they mount): E on a browser window focuses it (the camera
//   zooms, as Enter on a selected window always did); while one is focused, Esc / E / the paging keys that
//   reach the Oasis are this window's.
// - while one is focused: its page gets the keyboard (Page Up / Down and typing go to it); a page of this Oasis
//   (same origin) also tells us its own Esc, so Esc leaves even after a click into the page; the wheel anywhere
//   but another panel scrolls the page instead of the camera. A page from another site keeps its keys to itself
//   (browsers allow no listening in): the keys come back to the Oasis when the mouse leaves the page.
// Leaving is what Esc out of an agent's screen does (handleEscape: back to walking or flying, mouse-look as it
// was); CameraController puts the camera back where it was.

import { useEffect, useState } from 'react'
import { useOasisStore } from '../../store/oasisStore'
import { useInputManager } from '../../lib/input-manager'
import { dispatch } from '../../lib/event-bus'
import { getCameraSnapshot } from '../../lib/camera-bridge'
import { getPlayerAvatarPose, requestPlayerTurnToSee } from '../../lib/player-avatar-runtime'
import { resolveAgentWindowRenderScale } from '../../lib/agent-avatar-utils'
import { canFocusAgentWindowForViewer, type AgentWindow } from '../../lib/agent-window-types'
import { getViewerUserIdClient } from '../../lib/viewer-identity-client'
import { SPATIAL_WEB_INTERACTION_RADIUS, findNearestSpatialWebObject, resolveSpatialWebObjectPosition } from '../../lib/spatial-web'
import {
  aimedWindow, aimedWindowHit, browserWindowForE, enterLeavesFocus, facedWindow, focusedWindowKey, pageKeyLeaves, nearWindow, scrollFor, setBrowserWindowUnderE, wheelPixels, windowBeatsAgent,
  type BrowserWindowShape, type Vec3,
} from '../../lib/browser-window-focus'
import { addVillageProximityRival, isInVillagePlaza } from '../village/village-actions'
import { getAudioElement } from './WorldObjects'
import { VIDEO_BUTTON_EVENT, arrowsStepVideo, isWalkingKey, mediaSpots, mediaStepDelta, musicYieldsTo, nextPlayState, steppedTime, videoKeyAction, videoKeysHint, videoUnderKeys, type MediaObject, type PlayState, type VideoSpot } from '../../lib/video-keys'
import { findNearestObjectInteraction } from '../../lib/object-interactions'
import { getSelectedVillageAgent } from '../../lib/village/agent-selection'
import { WELCOME_HUB_WORLD_ID } from '../../lib/portal-gates'
import { portalZeroExportInRange } from './PortalZeroCanonicalButton'
import { pickKeysTarget, type Thing } from '../../lib/one-mode/keys-target'
import { getOneMode, getSelection, setKeysTarget, subscribeOneMode } from '../../lib/one-mode/one-mode'
import { useOneMode } from '../../lib/one-mode/use-one-mode'
import { skillNeeds, subscribeSkillNeeds } from '../village/academy-store'
import { STUDIO_PREVIEW_NEAR_M, STUDIO_PREVIEW_PREFIX, STUDIO_STATIONS, previewPlays, previewStation, stationById } from '../../lib/studio/studio-ids'
import { insideButtonReach } from '../../lib/studio/drum'
import { aimedStation, pickStation, setStationAimed, setStationInFocus, stationFit, stationInFocus, stationSpot, STATION_FRONT_MIN_M, type StationSpot } from '../../lib/studio/station-focus'
import { PANEL_LOCAL, panelKindFor } from '../../lib/studio/station-panel'
import { SHOW_SWITCH_ID } from '../../lib/studio/shows'
import { STUDIO_RULES_EDITOR_ID, studioRulesTarget } from '../../lib/studio/studio-editor-target'
import { openStationPanel, playerPress, quickChangePanel, stationPanelOpen, toggleStationPanel } from './station-panel-control'
import { STATION_TURN_MS } from '../../lib/studio/station-turn'
import { setStudioSkillNeeds, type SkillNeeds } from '../../lib/studio/studio-locks'

function frameFor(id: string): HTMLIFrameElement | null {
  if (typeof document === 'undefined') return null
  return document.querySelector(`iframe[data-browser-window="${CSS.escape(id)}"]`)
}

/** The page's window when it is this Oasis's own page (same origin), else null. */
function samePage(frame: HTMLIFrameElement | null): Window | null {
  try {
    const win = frame?.contentWindow
    if (!win) return null
    void win.document.body // throws for another site
    return win
  } catch { return null }
}

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el || typeof el.closest !== 'function') return false
  const tag = el.tagName
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type
    return !['range', 'color', 'checkbox', 'radio', 'file', 'button', 'image', 'reset', 'submit'].includes(type)
  }
  return tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable
}

function focusedBrowserWindow(): AgentWindow | null {
  const store = useOasisStore.getState()
  const id = store.focusedAgentWindowId
  if (!id) return null
  return store.placedAgentWindows.find(w => w.id === id && w.agentType === 'browser') || null
}

function browserWindowShapes(): BrowserWindowShape[] {
  const store = useOasisStore.getState()
  const viewer = getViewerUserIdClient()
  return store.placedAgentWindows
    .filter(w => w.agentType === 'browser' && store.behaviors[w.id]?.visible !== false && canFocusAgentWindowForViewer(w, viewer))
    .map(w => {
      const t = store.transforms[w.id]
      return {
        id: w.id,
        position: (t?.position || w.position) as Vec3,
        rotation: (t?.rotation || w.rotation || [0, 0, 0]) as Vec3,
        width: w.width || 800,
        height: w.height || 600,
        scale: resolveAgentWindowRenderScale(w, t),
      }
    })
}

function actorNow(): Vec3 | null {
  const camera = getCameraSnapshot()
  const pose = getPlayerAvatarPose()
  return useInputManager.getState().inputState === 'third-person' && pose ? pose.position : camera ? camera.position : null
}

/** The browser window the view's middle is on (looked at, within reach), with how far it is, or null. */
function aimedBrowserWindowNow(): { id: string; distance: number } | null {
  const windows = browserWindowShapes()
  const camera = getCameraSnapshot()
  const actor = actorNow()
  if (!windows.length || !camera || !actor) return null
  return aimedWindowHit(windows, camera.position, camera.forward, actor)
}

/**
 * The functional object (Spells > Create > Functional: slider, button...) in reach, and how far it is on the ground.
 * The owner, 27 Nov: "I go close to the slider and I hit F and I can adjust it. But if an agent is close to me, then F
 * goes to the agent." One rule now: the nearer of the two takes the keys (the agent's T / E / F step aside, the object
 * shows its E), and E uses an object as it opens everything else (F still does too).
 */
export function nearestFunctionalObject(actor: Vec3 | null = actorNow()): { id: string; distance: number } | null {
  if (!actor) return null
  const store = useOasisStore.getState()
  // Not a Studio station: which one is his is station-focus's one choice (near, in front, facing), never the nearest.
  const objects = store.spatialWebObjects.filter(o => !(o.type === 'select' && stationById(o.id)))
  const nearest = findNearestSpatialWebObject(objects, actor, store.transforms, SPATIAL_WEB_INTERACTION_RADIUS)
  if (!nearest) return null
  const at = resolveSpatialWebObjectPosition(nearest, store.transforms[nearest.id])
  return { id: nearest.id, distance: Math.hypot(at[0] - actor[0], at[2] - actor[2]) }
}

// ── video and music in reach: F plays and pauses, E steps 5 s back, G 15 s forward (lib/video-keys.ts) ──

function mediaSpotsNow(): VideoSpot[] {
  const s = useOasisStore.getState()
  const inWorld = new Set(s.worldConjuredAssetIds)
  const objects: MediaObject[] = []
  for (const placed of s.placedCatalogAssets) {
    objects.push({
      id: placed.id,
      position: (s.transforms[placed.id]?.position ?? placed.position) as Vec3,
      scale: placed.scale,
      videoUrl: placed.videoUrl,
      placedAudioUrl: placed.audioUrl,
      behaviorAudioUrl: s.behaviors[placed.id]?.audioUrl,
      player: true,
    })
  }
  for (const asset of s.conjuredAssets) {
    if (!inWorld.has(asset.id) || asset.status !== 'ready' || !asset.glbPath) continue
    objects.push({
      id: asset.id,
      position: (s.transforms[asset.id]?.position ?? asset.position) as Vec3,
      scale: asset.scale,
      behaviorAudioUrl: s.behaviors[asset.id]?.audioUrl,
      player: true,
    })
  }
  return mediaSpots(objects, STUDIO_PREVIEW_PREFIX)
}

/** Where he stands for an interaction or the Portal Zero export, matching those handlers. */
function bodyNow(): Vec3 | null {
  const pose = getPlayerAvatarPose()
  const camera = getCameraSnapshot()
  if (useInputManager.getState().inputState === 'third-person') return pose?.position ?? camera?.position ?? null
  return camera?.position ?? pose?.position ?? null
}

function interactionHere(): boolean {
  const actorPosition = getPlayerAvatarPose()?.position ?? getCameraSnapshot()?.position ?? null
  if (!actorPosition) return false
  const state = useOasisStore.getState()
  return findNearestObjectInteraction({
    actorPosition,
    behaviors: state.behaviors,
    transforms: state.transforms,
    catalogPlacements: state.placedCatalogAssets,
    craftedScenes: state.craftedScenes,
    conjuredAssets: state.conjuredAssets,
    worldConjuredAssetIds: state.worldConjuredAssetIds,
    portalGates: state.portalGates,
    spatialWebObjects: state.spatialWebObjects,
    text3dObjects: state.text3dObjects,
    agentWindows: state.placedAgentWindows,
    agentAvatars: state.placedAgentAvatars,
    worldLights: state.worldLights,
  }) !== null
}

/** F at the Portal Zero export button. Hosted mode has no button. */
function exportButtonHere(): boolean {
  const state = useOasisStore.getState()
  if (!state._worldReady || state.activeWorldId !== WELCOME_HUB_WORLD_ID) return false
  if (typeof window !== 'undefined' && window.__oasisModeFallback === 'hosted') return false
  return portalZeroExportInRange(bodyNow())
}

/** A click on an agent, or N: E and F open it when nobody is standing near. */
function selectedAgentHere(): boolean {
  const id = getSelectedVillageAgent()
  return Boolean(id && useOasisStore.getState().agentEngine.agents[id])
}

/** The video or piece of music the keys act on now, or null. Music stays inside its reach. */
export function videoUnderKeysNow(actor: Vec3 | null = actorNow()): { id: string; distance: number } | null {
  const spots = mediaSpotsNow()
  const selected = useOasisStore.getState().selectedObjectId
  const video = videoUnderKeys(spots.filter(spot => spot.kind !== 'music'), actor, selected)
  if (video) return video
  return videoUnderKeys(spots.filter(spot => spot.kind === 'music'), actor, selected)
}

/** Its play state as the screen shows it (this viewer's own when he took local control, as VideoPlaneRenderer reads). */
function videoPlayState(id: string): PlayState | undefined {
  const s = useOasisStore.getState()
  const shared = s.behaviors[id]?.audioState as PlayState | undefined
  return (s.audioPlaybackScopes[id] || 'shared') === 'local' ? (s.localAudioBehaviors[id]?.audioState as PlayState | undefined) ?? shared : shared
}

/** The video or music holding the keys. Talk, a station, and a functional object go first for both.
 *  Music also steps aside for an interaction, the Portal Zero export, an aimed browser window, and a selected agent.
 */
function videoForKeys(): { id: string; distance: number } | null {
  const store = useOasisStore.getState()
  if (store.agentEngine.nearbyAgentId || store.agentEngine.focusedAgentId) return null
  const actor = actorNow()
  if (studioStationHere(actor) !== null) return null
  if (nearestFunctionalObject(actor)) return null
  const spots = mediaSpotsNow()
  const selected = store.selectedObjectId
  const video = videoUnderKeys(spots.filter(spot => spot.kind !== 'music'), actor, selected)
  if (video) return video
  if (musicYieldsTo({
    talk: selectedAgentHere(),
    interaction: interactionHere(),
    functional: false,
    browser: browserWindowUnderE() !== null,
    exportButton: exportButtonHere(),
  })) return null
  return videoUnderKeys(spots.filter(spot => spot.kind === 'music'), actor, selected)
}

/** The video he last used with E: the arrows step it while it is the one in reach (lib/video-keys.ts arrowsStepVideo). */
let lastVideoUsed: string | null = null

function arrowsOn(id: string): boolean {
  return arrowsStepVideo(id, useOasisStore.getState().selectedObjectId, lastVideoUsed)
}

function applyVideoKey(id: string, action: 'toggle' | 'back' | 'forward'): void {
  lastVideoUsed = id
  if (action === 'toggle') {
    // As the Joystick's play / pause writes it (shared with everyone in the world, or his own when he chose that).
    const now = new Date().toISOString()
    const next = nextPlayState(videoPlayState(id))
    useOasisStore.getState().setAudioPlaybackBehavior(id, {
      audioState: next,
      audioUpdatedAt: now,
      ...(next === 'playing' ? { audioPlaybackId: `audio-playback-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, audioStartedAt: now } : {}),
    })
    return
  }
  const el = getAudioElement(id)
  if (el) el.currentTime = steppedTime(el.currentTime, el.duration, mediaStepDelta(action))
}

// ── one mode: what the keys act on, for the action bar (lib/one-mode/keys-target.ts; only with the switch on) ──

function agentThing(id: string): Thing {
  return { kind: 'agent', id, name: useOasisStore.getState().agentEngine.agents[id]?.name || 'Agent' }
}

function mediaThing(id: string): Thing {
  const s = useOasisStore.getState()
  const placed = s.placedCatalogAssets.find(a => a.id === id)
  const conjured = s.conjuredAssets.find(a => a.id === id)
  const name = placed?.name || conjured?.displayName || (placed?.videoUrl ? 'Video' : 'Music')
  return { kind: 'video', id, name, state: videoPlayState(id), arrows: arrowsOn(id) }
}

/** The selected object as the keys see it: a video, a functional object, or any other object.
 *  A selected piece of music stays an object, so Delete stays on the bar. Its keys apply only while it is in reach.
 */
function selectedObjectThing(id: string): Thing {
  const s = useOasisStore.getState()
  const placed = s.placedCatalogAssets.find(a => a.id === id)
  if (placed?.videoUrl) return mediaThing(id)
  const functional = s.spatialWebObjects.find(o => o.id === id)
  if (functional) return { kind: 'functional', id, name: functional.label || 'Control' }
  const name = placed?.name || s.craftedScenes.find(c => c.id === id)?.name || 'Object'
  return { kind: 'object', id, name }
}

/** What the keys act on now, as E acts today (onKeyDown below, then the village's keys). */
function keysTargetNow() {
  const store = useOasisStore.getState()
  const input = useInputManager.getState()
  if (!input.can().enterFocuses || input._uiLayerStack.length > 0) return null
  const selection = getSelection()
  const nearbyAgentId = store.agentEngine.nearbyAgentId
  const video = videoForKeys()
  const functional = nearbyAgentId ? null : nearestFunctionalObject()
  const windowId = browserWindowUnderE()
  const win = windowId ? store.placedAgentWindows.find(w => w.id === windowId) : null
  return pickKeysTarget({
    agentViewOpen: Boolean(store.agentEngine.focusedAgentId),
    selected: selection ? (selection.kind === 'agent' ? agentThing(selection.id) : selectedObjectThing(selection.id)) : null,
    video: video ? mediaThing(video.id) : null,
    functional: functional ? { kind: 'functional', id: functional.id, name: store.spatialWebObjects.find(o => o.id === functional.id)?.label || 'Control' } : null,
    window: windowId ? { kind: 'window', id: windowId, name: win?.label || 'Browser window' } : null,
    nearbyAgent: nearbyAgentId ? agentThing(nearbyAgentId) : null,
  })
}

/** How far in front of the show switch's gate its keys are his. */
const SHOW_SWITCH_REACH_M = 5

/** The Studio's stations as faces on the ground (lib/studio/station-focus.ts). */
function stationSpotsNow(): StationSpot[] {
  const s = useOasisStore.getState()
  const spots: StationSpot[] = []
  for (const o of s.spatialWebObjects) {
    const station = o.type === 'select' ? stationById(o.id) : null
    if (!station && !(o.type === 'select' && o.id === SHOW_SWITCH_ID)) continue
    const t = s.transforms[o.id]
    // A panel station is read from its panel (Architect's place for it); a drum and the show switch from themselves.
    const local: [number, number] = station && panelKindFor(station.key) ? [PANEL_LOCAL.x, PANEL_LOCAL.z] : [0, 0]
    const spot = stationSpot(o.id, (t?.position ?? o.position) as Vec3, (t?.rotation?.[1] ?? o.rotation?.[1] ?? 0) as number, local)
    // The show switch is a gate over the path, read from further off (the owner, 21:30: its keys did nothing for him).
    spots.push(o.id === SHOW_SWITCH_ID ? { ...spot, reach: SHOW_SWITCH_REACH_M } : spot)
  }
  return spots
}

/** Where a station's panel stands (its face's spot, at the panel's height; the show switch at its own). */
function stationPanelPoint(id: string): [number, number, number] {
  const s = useOasisStore.getState()
  if (id === STUDIO_RULES_EDITOR_ID) return studioRulesTarget(s.spatialWebObjects, s.transforms)?.point ?? [0, 0, 0]
  const o = s.spatialWebObjects.find(x => x.id === id)
  const spot = stationSpotsNow().find(x => x.id === id)
  const position = (s.transforms[id]?.position ?? o?.position ?? [0, 0, 0]) as Vec3
  const panel = o && stationById(id) && panelKindFor(stationById(id)?.key) !== null
  return [spot?.x ?? position[0], panel ? PANEL_LOCAL.y : position[1], spot?.z ?? position[2]]
}

/** The Studio station that is his (near, in front, facing: station-focus), or the Studio button within its reach, or null. */
function studioStationHere(actor: Vec3 | null): string | null {
  if (!actor) return null
  const s = useOasisStore.getState()
  const focusedStation = stationInFocus()
  if (focusedStation && (s.spatialWebObjects.some(o => o.id === focusedStation) || focusedStation === STUDIO_RULES_EDITOR_ID && studioRulesTarget(s.spatialWebObjects, s.transforms))) return focusedStation
  let best: { id: string; d: number } | null = null
  // The shrine and Make Video the same way, within their reach (Anorak 22:02): F and E press them, whatever is near.
  for (const o of s.spatialWebObjects) {
    if (o.type !== 'button' || (o.action?.type !== 'pick_clip' && o.action?.type !== 'studio_make_video')) continue
    const position = (s.transforms[o.id]?.position ?? o.position) as Vec3
    if (!insideButtonReach(actor, position)) continue
    const d = Math.hypot(actor[0] - position[0], actor[2] - position[2])
    if (!best || d < best.d) best = { id: o.id, d }
  }
  return best?.id ?? null
}

/** The browser window E means now, or null (then E stays the village's / the world's). */
export function browserWindowUnderE(): string | null {
  const windows = browserWindowShapes()
  if (!windows.length) return null
  const input = useInputManager.getState()
  const camera = getCameraSnapshot()
  const base = input.inputState
  const pose = getPlayerAvatarPose()
  const actor: Vec3 | null = base === 'third-person' && pose ? pose.position : camera ? camera.position : null
  if (!actor) return null
  const aimed = camera ? aimedWindow(windows, camera.position, camera.forward, actor) : null
  // Walking: the window he is turned towards (the camera's direction on the ground). Flying: only the one looked at.
  const faced = base === 'third-person' && camera ? facedWindow(windows, actor, camera.forward) : null
  const agentNear = Boolean(useOasisStore.getState().agentEngine.nearbyAgentId)
  return browserWindowForE(aimed, faced ?? nearWindow(windows, actor), agentNear)
}

export function leaveBrowserWindow(): void {
  const win = focusedBrowserWindow()
  const frame = win ? frameFor(win.id) : null
  // The keys come back to the Oasis (a page that kept them would swallow the next E and Esc).
  try { (samePage(frame)?.document.activeElement as HTMLElement | null)?.blur?.() } catch { /* gone */ }
  if (frame && document.activeElement === frame) frame.blur()
  const input = useInputManager.getState()
  if (input.inputState === 'agent-focus') input.handleEscape()
  dispatch({ type: 'UNFOCUS_AGENT_WINDOW' })
}

function scrollPage(id: string, key: Exclude<ReturnType<typeof focusedWindowKey>, 'leave' | null>): void {
  const page = samePage(frameFor(id))
  if (!page) return
  const s = scrollFor(key, page.innerHeight, page.document.documentElement.scrollHeight)
  if (typeof s.to === 'number') page.scrollTo({ top: s.to })
  else page.scrollBy({ top: s.by || 0 })
  // Hand the page the keyboard, so the next keys go straight in.
  page.focus()
}

/** Leave a picture or a (non-browser) agent window: what Esc does (camera and mouse-look back). */
function leaveWorldFocus(): void {
  const input = useInputManager.getState()
  if (input.inputState === 'agent-focus') input.handleEscape()
  dispatch({ type: 'UNFOCUS_AGENT_WINDOW' })
  dispatch({ type: 'UNFOCUS_IMAGE' })
}

function onKeyDown(event: KeyboardEvent): void {
  // The key that zoomed in zooms out: Enter on a picture or an agent window (Enter zoomed into it).
  const store = useOasisStore.getState()
  const focusedWindow = store.focusedAgentWindowId ? store.placedAgentWindows.find(w => w.id === store.focusedAgentWindowId) : null
  if (enterLeavesFocus(
    { code: event.code, typing: isTypingTarget(event.target), ctrl: event.ctrlKey, alt: event.altKey, meta: event.metaKey, shift: event.shiftKey, repeat: event.repeat },
    { image: Boolean(store.focusedImageId), agentWindow: Boolean(focusedWindow), browser: focusedWindow?.agentType === 'browser' },
  )) {
    event.preventDefault()
    event.stopImmediatePropagation()
    leaveWorldFocus()
    return
  }
  const win = focusedBrowserWindow()
  if (win) {
    const action = focusedWindowKey({
      code: event.code, typing: isTypingTarget(event.target), ctrl: event.ctrlKey, alt: event.altKey, meta: event.metaKey,
      shift: event.shiftKey, repeat: event.repeat,
    })
    if (!action) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (action === 'leave') leaveBrowserWindow()
    else scrollPage(win.id, action)
    return
  }
  // A Studio station he stands at (inside its floor ring) takes F, E (walking) and I before any villager, video or
  // window (the owner, 1 Dec 15:13: "if I hit E or F, it brings you [Anorak] into focus instead of flipping the board").
  const stationAction = matchesControl(event.code, 'focus') || matchesControl(event.code, 'use') ? 'turn' : event.code === 'KeyI' ? 'info' : null
  if (stationAction && !event.repeat && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey && !isTypingTarget(event.target)) {
    const inputNow = useInputManager.getState()
    const flyingE = matchesControl(event.code, 'use') && inputNow.inputState === 'noclip'
    if (!flyingE && inputNow.can().enterFocuses && inputNow._uiLayerStack.length === 0 && !useOasisStore.getState().agentEngine.focusedAgentId) {
      const stationId = studioStationHere(actorNow())
      if (stationId) {
        event.preventDefault()
        event.stopImmediatePropagation()
        const skill = stationById(stationId)?.skill
        // A panel (Shorts, Captions, Sound effects) or the show switch: E frees the mouse for it, F is the quick change.
        const panel = stationId === STUDIO_RULES_EDITOR_ID || stationId === SHOW_SWITCH_ID || panelKindFor(stationById(stationId)?.key) !== null
        if (stationAction === 'info') { if (skill) window.dispatchEvent(new CustomEvent('oasis:open-skill-sheet', { detail: { skillId: skill } })) }
        else if (panel && matchesControl(event.code, 'use')) {
          // Its panel off his screen (facing away in its ring): he and the view turn to it first, then it opens
          // (station-turn.ts; the camera holds still once a panel has the mouse, so the turn comes before).
          const turnMs = stationPanelOpen() !== stationId && requestPlayerTurnToSee(stationPanelPoint(stationId), STATION_TURN_MS) ? STATION_TURN_MS : 0
          if (turnMs) window.setTimeout(() => { if (stationPanelOpen() !== stationId) openStationPanel(stationId) }, turnMs)
          else toggleStationPanel(stationId)
        }
        else if (stationId === STUDIO_RULES_EDITOR_ID) toggleStationPanel(stationId)
        else if (panel && stationId === SHOW_SWITCH_ID) { void useOasisStore.getState().interactSpatialWebObject(stationId, 'press'); playerPress() }
        else if (panel) quickChangePanel(stationId)
        else { void useOasisStore.getState().interactSpatialWebObject(stationId, 'press'); playerPress() }
        return
      }
    }
  }
  // A video in reach (or selected, wherever it is) holds F, E, G and the arrows while no agent, station, or
  // functional object takes them first. Music holds them only inside its reach, and steps aside for talk, an
  // interaction, the Portal Zero export, and the browser window he aims at. F plays and pauses, E steps five
  // seconds back, G fifteen seconds forward. The arrows step instead of walking only once it is selected or used.
  const videoAction = videoKeyAction({ code: event.code, repeat: event.repeat, ctrl: event.ctrlKey, alt: event.altKey, meta: event.metaKey, shift: event.shiftKey, typing: isTypingTarget(event.target) })
  if (videoAction) {
    const free = useInputManager.getState()
    const flyingDown = free.inputState === 'noclip' && matchesControl(event.code, 'fly-down')
    const video = !flyingDown && free.can().enterFocuses && free._uiLayerStack.length === 0 ? videoForKeys() : null
    if (video && (!isWalkingKey(event.code) || arrowsOn(video.id))) {
      event.preventDefault()
      event.stopImmediatePropagation()
      applyVideoKey(video.id, videoAction)
      return
    }
  }
  if (!matchesControl(event.code, 'use') || event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return
  if (isTypingTarget(event.target)) return
  const input = useInputManager.getState()
  if (!input.can().enterFocuses || input._uiLayerStack.length > 0) return
  if (useOasisStore.getState().agentEngine.focusedAgentId) return // an agent's view is open: E is its
  // A functional object in reach that is nearer than any agent (no agent holds the keys then): E uses it.
  // Not while flying: E is 'down' there (the owner, 1 Dec: "E is going up or down in noclip"); F presses it.
  const thing = useOasisStore.getState().agentEngine.nearbyAgentId || input.inputState === 'noclip' ? null : nearestFunctionalObject()
  if (thing) {
    event.preventDefault()
    event.stopImmediatePropagation()
    void useOasisStore.getState().interactSpatialWebObject(thing.id, 'press')
    return
  }
  const id = browserWindowUnderE()
  if (!id) return
  event.preventDefault()
  event.stopImmediatePropagation()
  dispatch({ type: 'FOCUS_AGENT_WINDOW', payload: { id } })
}

// Added once per page, at module load (before the village's and the menu's capture listeners); a hot update swaps it.
const HOOK_KEY = '__oasisBrowserWindowKeys'
if (typeof window !== 'undefined') {
  const holder = window as unknown as Record<string, ((event: KeyboardEvent) => void) | undefined>
  const previous = holder[HOOK_KEY]
  if (previous) window.removeEventListener('keydown', previous, { capture: true })
  holder[HOOK_KEY] = onKeyDown
  window.addEventListener('keydown', onKeyDown, { capture: true })
}

/** While a browser window is focused: its page gets the keyboard, its own Esc, and the wheel. */
/**
 * The button of a Studio page panel under the crosshair (the screen's middle), or null. While the mouse is locked a
 * click can't reach a page element, so the crosshair presses it (the owner, 2 Dec 21:30: "mouse clicks don't change
 * it"; '+ NEW SHOW' could not be selected).
 */
function panelButtonUnderCrosshair(): HTMLElement | null {
  if (typeof document === 'undefined' || !document.pointerLockElement) return null
  const x = window.innerWidth / 2, y = window.innerHeight / 2
  for (const el of document.elementsFromPoint(x, y)) {
    if (!(el instanceof HTMLElement) || !el.closest('[data-studio-panel]')) continue
    const button = el.closest('button')
    return button instanceof HTMLElement ? button : null
  }
  return null
}

export function BrowserWindowFocus() {
  // A click with the crosshair on a Studio page panel's button presses it (and nothing else: no cast, no turn).
  useEffect(() => {
    let swallowUntil = 0
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return
      const button = panelButtonUnderCrosshair()
      if (!button) return
      event.preventDefault()
      event.stopImmediatePropagation()
      swallowUntil = performance.now() + 600
      button.click()
    }
    // The mouse events that follow the press belong to it.
    const swallow = (event: Event) => { if (performance.now() < swallowUntil) { event.preventDefault(); event.stopImmediatePropagation() } }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('mousedown', swallow, true)
    window.addEventListener('mouseup', swallow, true)
    window.addEventListener('pointerup', swallow, true)
    window.addEventListener('click', swallow, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('mousedown', swallow, true)
      window.removeEventListener('mouseup', swallow, true)
      window.removeEventListener('pointerup', swallow, true)
      window.removeEventListener('click', swallow, true)
    }
  }, [])

  // Which Studio station is his, ten times a second (station-focus.ts): the plates' key and glow and F all read it.
  useEffect(() => {
    const tick = () => {
      const s = useOasisStore.getState()
      const rules = studioRulesTarget(s.spatialWebObjects, s.transforms)
      if (!rules && !s.spatialWebObjects.some(o => o.type === 'select' && (stationById(o.id) || o.id === SHOW_SWITCH_ID))) { setStationInFocus(null); setStationAimed(null); return }
      const camera = getCameraSnapshot()
      // In the summoning circle no station is his: E summons, as the circle says (the owner's install film, 4 Dec 08:50:
      // standing in it, E opened a station's quest, 'it doesn't do what it says on E'; a fresh Studio's circle overlaps
      // Video effects' and Hook's reach). No plate lights there, so no second E prompt.
      // The one under the crosshair first (it beats any agent near: village-keys stands back for it), in front of its face.
      const actor = actorNow()
      const spots = stationSpotsNow()
      // Rules is a real crosshair target, not a second proximity ring that steals the shrine's key.
      const targets = spots.filter(spot => actor && stationFit(actor, null, spot).front >= STATION_FRONT_MIN_M).map(spot => ({ id: spot.id, point: stationPanelPoint(spot.id) }))
      if (rules && actor && stationFit(actor, null, rules.spot).front >= STATION_FRONT_MIN_M) targets.push(rules)
      const aim = isInVillagePlaza() || !camera || !actor ? null : aimedStation(camera.position, camera.forward,
        targets)
      setStationAimed(aim)
      setStationInFocus(isInVillagePlaza() ? null : aim ?? pickStation(actor, camera ? camera.forward : null, spots, stationInFocus()))
    }
    tick()
    const timer = setInterval(tick, 100)
    return () => { clearInterval(timer); setStationInFocus(null); setStationAimed(null) }
  }, [])

  // The prompt: four times a second, which window E would open (none while something holds focus).
  useEffect(() => {
    const tick = () => {
      const input = useInputManager.getState()
      const free = input.can().enterFocuses && input._uiLayerStack.length === 0 && !useOasisStore.getState().agentEngine.focusedAgentId
      setBrowserWindowUnderE(free ? browserWindowUnderE() : null)
    }
    tick()
    const timer = setInterval(tick, 250)
    return () => { clearInterval(timer); setBrowserWindowUnderE(null) }
  }, [])

  // The three buttons under a review video's frame (WorldObjects VideoReviewControls): a click does what its key does.
  useEffect(() => {
    const onButton = (event: Event) => {
      const detail = (event as CustomEvent<{ id?: string; action?: string }>).detail
      if (!detail?.id || (detail.action !== 'toggle' && detail.action !== 'back' && detail.action !== 'forward')) return
      applyVideoKey(detail.id, detail.action)
    }
    window.addEventListener(VIDEO_BUTTON_EVENT, onButton)
    return () => window.removeEventListener(VIDEO_BUTTON_EVENT, onButton)
  }, [])

  // Looking straight at a window takes the village's E and prompt from an agent standing near (a proximity rival,
  // like the mission wall): one E prompt on screen, the one E opens.
  // Only when the window is the nearer of the two: an agent beside him keeps its keys while he looks past it.
  // A functional object nearer than the agent takes them too (its E plate shows instead of the agent's keys).
  // The Studio's preview screens (videos placed as studio-preview-<station>): muted, they play only while he is within
  // 6 m or their station is on, so a room of stations is not a wall of moving pictures (the owner, 1 Dec).
  useEffect(() => {
    const tick = () => {
      const s = useOasisStore.getState()
      const previews = s.placedCatalogAssets.filter(p => p.videoUrl && p.id.startsWith(STUDIO_PREVIEW_PREFIX))
      if (!previews.length) return
      const actor = actorNow()
      for (const p of previews) {
        const el = getAudioElement(p.id)
        if (!el) continue
        const at = (s.transforms[p.id]?.position ?? p.position) as Vec3
        const near = actor ? Math.hypot(at[0] - actor[0], at[2] - actor[2]) <= STUDIO_PREVIEW_NEAR_M : false
        const station = previewStation(p.id)
        const value = station ? s.spatialWebObjects.find(o => o.id === station.id)?.value : undefined
        el.muted = true
        if (previewPlays(near, value)) { if (el.paused) void el.play().catch(() => {}) }
        else if (!el.paused) el.pause()
      }
    }
    const timer = setInterval(tick, 400)
    return () => clearInterval(timer)
  }, [])

  // The Studio's stations: whether this machine has what each skill needs (the Academy's machine check, skillNeeds: a
  // key, ffmpeg, the transcriber; Anorak, 1 Dec 13:41), so a station whose needs are not met is one to learn, with the
  // Academy's plain line (lib/studio/studio-locks.ts). Prof's pass is never a gate. Not known yet: usable.
  useEffect(() => {
    const feed = () => {
      const map: Record<string, SkillNeeds> = {}
      for (const station of STUDIO_STATIONS) {
        if (!station.skill) continue
        const answer = skillNeeds(station.skill)
        if (answer) map[station.skill] = { met: answer.met, ...(answer.missing ? { why: answer.missing } : {}), ...(answer.setup ? { setup: answer.setup } : {}) }
      }
      setStudioSkillNeeds(map)
    }
    feed()
    const stop = subscribeSkillNeeds(feed)
    return () => { stop(); setStudioSkillNeeds(null) }
  }, [])

  useEffect(() => addVillageProximityRival((actor, agentDistance) => actor !== null && (
    // A Studio station he stands at always beats a villager, whatever the distances (the owner, 15:13).
    studioStationHere(actor as Vec3) !== null ||
    windowBeatsAgent(aimedBrowserWindowNow()?.distance ?? null, agentDistance)
    || windowBeatsAgent(nearestFunctionalObject(actor as Vec3)?.distance ?? null, agentDistance)
    // A video nearer than the agent takes E too. Music does not: talk stays his while he stands by an agent.
    || windowBeatsAgent(videoUnderKeys(mediaSpotsNow().filter(spot => spot.kind !== 'music'), actor as Vec3, useOasisStore.getState().selectedObjectId)?.distance ?? null, agentDistance)
  )), [])

  // The hint while a video or a piece of music holds the keys: four times a second, like the browser window's prompt.
  const [videoHint, setVideoHint] = useState('')
  const oneMode = useOneMode()
  useEffect(() => {
    const tick = () => {
      const input = useInputManager.getState()
      const free = input.can().enterFocuses && input._uiLayerStack.length === 0
      const video = free ? videoForKeys() : null
      const next = video ? videoKeysHint(videoPlayState(video.id)) : ''
      setVideoHint(current => (current === next ? current : next))
    }
    tick()
    const timer = setInterval(tick, 250)
    return () => clearInterval(timer)
  }, [])

  // One mode (off by default): what the keys act on, four times a second, for the action bar. Nothing runs while off.
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null
    const follow = () => {
      if (getOneMode() && !timer) {
        const tick = () => setKeysTarget(keysTargetNow())
        tick()
        timer = setInterval(tick, 250)
      } else if (!getOneMode() && timer) {
        clearInterval(timer)
        timer = null
        setKeysTarget(null)
      }
    }
    follow()
    const stop = subscribeOneMode(follow)
    return () => { stop(); if (timer) clearInterval(timer); setKeysTarget(null) }
  }, [])

  const focusedId = useOasisStore(s => {
    const id = s.focusedAgentWindowId
    return id && s.placedAgentWindows.some(w => w.id === id && w.agentType === 'browser') ? id : null
  })

  useEffect(() => {
    if (!focusedId) return
    let stopped = false
    let frame: HTMLIFrameElement | null = null
    let page: Window | null = null
    const onPageKey = (event: KeyboardEvent) => {
      if (!pageKeyLeaves({ code: event.code, typing: isTypingTarget(event.target), ctrl: event.ctrlKey, alt: event.altKey, meta: event.metaKey, repeat: event.repeat })) return
      event.preventDefault()
      event.stopPropagation()
      leaveBrowserWindow()
    }
    // A page of this Oasis: hear its Esc, give it the keyboard. Again after every navigation inside it.
    const attach = () => {
      page?.removeEventListener('keydown', onPageKey, true)
      page = samePage(frame)
      if (!page) return
      page.addEventListener('keydown', onPageKey, true)
      page.focus()
    }
    const onLoad = () => attach()
    // Another site's page keeps its keys while it has focus: the mouse off the page gives them back to the Oasis.
    const onParentMove = () => {
      if (frame && !page && document.activeElement === frame) frame.blur()
    }
    // The wheel anywhere but another panel scrolls the page (not the camera).
    const onWheel = (event: WheelEvent) => {
      const target = event.target as HTMLElement | null
      const own = frame?.closest('[data-ui-panel]') || null
      const panel = target?.closest?.('[data-ui-panel]') || null
      if (panel && panel !== own) return
      event.preventDefault()
      event.stopPropagation()
      const p = samePage(frame)
      if (p) p.scrollBy({ top: wheelPixels(event.deltaY, event.deltaMode, p.innerHeight) })
    }
    const find = () => {
      if (stopped) return
      frame = frameFor(focusedId)
      if (!frame) { timer = setTimeout(find, 100); return }
      frame.addEventListener('load', onLoad)
      if (frame.contentDocument?.readyState === 'complete' || samePage(frame)?.document.readyState === 'complete') attach()
    }
    let timer: ReturnType<typeof setTimeout> = setTimeout(find, 0)
    window.addEventListener('wheel', onWheel, { capture: true, passive: false })
    document.addEventListener('mousemove', onParentMove)
    return () => {
      stopped = true
      clearTimeout(timer)
      frame?.removeEventListener('load', onLoad)
      page?.removeEventListener('keydown', onPageKey, true)
      window.removeEventListener('wheel', onWheel, { capture: true })
      document.removeEventListener('mousemove', onParentMove)
    }
  }, [focusedId])

  // With one mode on, the action bar shows these keys (Hipster's OneModeActionBar).
  if (!videoHint || oneMode) return null
  return (
    <div data-video-keys-hint className="pointer-events-none fixed bottom-24 left-1/2 z-[var(--z-hud)] -translate-x-1/2 rounded-full border border-white/20 bg-black/65 px-3 py-1 text-[12px] font-bold tracking-wide text-white/90 shadow">
      {videoHint}
    </div>
  )
}
