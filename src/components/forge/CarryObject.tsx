'use client'

// Since 24 Dec 2026 G alone grabs a thing of any size with a beam (Ultrahand.tsx); Shift+G is this carry. While he
// carries something, G sets it down as before.
//
// Carry a thing from one world to another (the owner, 18 Dec 2026: "imagine I run up to one of these elements, press
// G and run with it in another world to work on it"). Shift+G next to a small crafted thing picks it up: it leaves this world
// and floats in front of him; he walks, takes a portal or the world map, and G again sets it down in front of him in
// whatever world he is in. What he holds is kept in this browser (localStorage), so a page reload does not lose it.
// Only crafted scenes small enough to hold (a card, a sign, a prop) are picked up, never a building.
// Merge Goat's five (19 Dec): no carry while a Collab Room is in view; what storage hands back is rebuilt through the
// craft validator (lib/forge/carried-object.ts); set-down asks the store's own write check; storage is read again on
// every G and a second pick-up is refused; a pick-up writes storage first and leaves the world only once that held.
// Merge Goat on PR 12 (a carry finishes only on its world's acknowledgement): a set-down cleared storage once its save
// was sent, so a refused or lost save lost the thing (gone from his hands, and from the world at its next load); a
// refused pick-up kept it in his hands and in the world. Now each writes a marker first (placing or taking, which
// world, which scene), sends the change at once and waits for that world's answer: saved finishes it, refused undoes
// it, and no answer keeps the marker, so the next G checks that world before it places or takes anything again.

import { Component, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useOasisStore } from '../../store/oasisStore'
import type { CraftedScene } from '../../lib/conjure/types'
import { collabRoomInView } from '../../lib/collab/collab-session'
import {
  beganAsGift, CARRY_REACH, CARRY_STORAGE_KEY, clearCarried, craftedSceneBounds, drawnSceneSize,
  findNearestCarryableScene, giftFromPattern, isGift, isGiftOf, pickedUpId,
  readCarried, sanitizeCarried, scaleFactor, setDownId, withArticle, writeCarried,
  type CarriedObject, type CarryPending, type CarryStorage, type Vec3,
} from '../../lib/forge/carried-object'
import { getPlayerAvatarPose, getPlayerCinematic } from '../../lib/player-avatar-runtime'
import { useInputManager } from '../../lib/input-manager'
import { isWorldTravelActive } from '../../lib/world-travel-exit'
import { watchWorldVisit, type WorldVisit } from '../../lib/forge/place-media-here'
import { mediaWorldNow } from '../../lib/vr/vr-media-controls'
import { savedWorldHasCraftedScene } from '../../lib/forge/world-persistence'
import { keyShort, controlCode, matchesControl } from '../../lib/controls/keybindings'
import { isTypingTarget } from '../village/village-actions'
import { toggleUltrahand } from '../../lib/forge/ultrahand-bridge'
import { setGiftGiver } from '../../lib/forge/gift-bridge'
import { isProbablyMobileDevice } from '../../lib/mobile-controls'
import { useOasisVR } from '../../lib/vr-state'
import { showNotice } from './GlobalNotice'
import { CraftedSceneRenderer } from './CraftedSceneRenderer'

export type { CarriedObject } from '../../lib/forge/carried-object'

/** Held in front of him, shrunk to at most this size. */
const HELD_SIZE = 1.1
/** How long a carry waits for its world's answer; after that it counts as no answer (the marker stays). */
export const ANSWER_WAIT_MS = 15_000
/** Another tab's marker younger than this is still waiting for its own answer: left alone. */
export const PENDING_FRESH_MS = 30_000

// ─── what he holds: in storage only (survives a world switch and a reload, and is shared with his other tabs) ───

const listeners = new Set<() => void>()
const notify = () => listeners.forEach(fn => fn())

/** Subscribe to changes in what this browser currently carries (gifts and Shift+G carried scenes). */
export function subscribeCarried(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

/** Snapshot for mobile controls: whether something is in hand, whether it is a gift, and whether it can be set down here. */
export function carriedUiState(): { held: CarriedObject | null; isGift: boolean; canPutDown: boolean } {
  const now = readHeld()
  const held = now?.pending?.kind === 'placing' ? null : now
  return {
    held,
    isGift: Boolean(held && isGift(held)),
    canPutDown: Boolean(held && !cannotPutDownHere()),
  }
}

function carryStorage(): CarryStorage | null {
  if (typeof window === 'undefined') return null
  try { return window.localStorage } catch { return null }
}

const isMobileNow = (): boolean => { try { return isProbablyMobileDevice() } catch { return false } }

/** Read fresh every time: another tab may have picked something up or set it down. */
function readHeld(): CarriedObject | null {
  return readCarried(carryStorage()).held
}

/** What is shown in his hands: read on mount, after his own G, and when another tab changes storage. */
function useHeld(): CarriedObject | null {
  const [held, setHeld] = useState<CarriedObject | null>(null)
  useEffect(() => {
    // A thing being set down already stands in the world: not shown in his hands too.
    const fn = () => { const now = readHeld(); setHeld(now?.pending?.kind === 'placing' ? null : now) }
    // Another tab picked up or set down: show what storage holds now.
    const onStorage = (event: StorageEvent) => { if (event.key === null || event.key === CARRY_STORAGE_KEY) fn() }
    listeners.add(fn)
    window.addEventListener('storage', onStorage)
    fn()
    return () => { listeners.delete(fn); window.removeEventListener('storage', onStorage) }
  }, [])
  return held
}

/** Not while a Collab Room is in view: its world is not this page's to take from or add to. */
function collabRefuses(): boolean {
  if (!collabRoomInView()) return false
  showNotice('Not while a Collab Room is in view: carrying works in your own worlds.', 'warn', { hint: true })
  return true
}

/**
 * Merge Kid's holds (19 Dec): a G while a world loads picked up a stale card the old world had already saved (a copy,
 * marked as from the new world), or set the held one into a list the new world's load then replaced (gone); a G
 * pressed mid-load acted if the load finished before it ran; a G queued in A acted in a later visit to A. So: the
 * world on screen must be loaded and his input free (no trip from the World menu or a portal, no keys held for one,
 * no panel in focus) both when G is pressed and when it acts, and it acts only in the visit it was pressed in
 * (watchWorldVisit: a reload or a trip away and back is a new visit).
 */
type Busy = 'focus' | 'busy' | null

export function busyNow(): Busy {
  const input = useInputManager.getState()
  // With a panel in focus G belongs to the panel (a portal's swallow and tunnel also hold ui focus).
  if (input.inputState === 'ui-focused' || input.inputState === 'agent-focus') return 'focus'
  if (!mediaWorldNow(useOasisStore.getState()) || isWorldTravelActive() || getPlayerCinematic()) return 'busy'
  return null
}

function travelRefuses(busy: Busy, visit?: WorldVisit): boolean {
  if (busy === 'focus') return true
  if (!busy && (!visit || visit.here())) return false
  showNotice('Not while a world is loading or you are travelling. Try again once you have arrived.', 'warn', { hint: true })
  return true
}

/**
 * Merge Goat (19 Dec): the store saves an add or a removal 100 ms later and his own world 1 s after that, and leaving a
 * visit (exitViewMode, a switch) drops a save still waiting. Carry sends its change at once instead (saveWorldNow) and
 * waits for the answer of the world on screen: saved, refused by its version guard (someone else saved it first), or
 * unknown (no answer, an error, or none within ANSWER_WAIT_MS).
 */
type Answer = 'saved' | 'refused' | 'unknown'

function saveAnswer(): Promise<Answer> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<Answer>(resolve => { timer = setTimeout(() => resolve('unknown'), ANSWER_WAIT_MS) })
  let sent: Promise<Answer>
  try {
    sent = useOasisStore.getState().saveWorldNow().then(
      result => (result?.saved ? 'saved' : result?.conflict ? 'refused' : 'unknown') as Answer,
      () => 'unknown' as Answer,
    )
  } catch {
    sent = Promise.resolve('unknown')
  }
  return Promise.race([sent, late]).finally(() => clearTimeout(timer))
}

/** One carry at a time in this page: a G while one waits for its answer only says so. */
let carryInFlight = false
/** Markers this page wrote whose answer has come (or timed out): never mistaken for another tab's fresh one. */
const ownMarkers = new Set<string>()
const markerKey = (p: CarryPending) => `${p.kind}:${p.worldId}:${p.sceneId}:${p.at}`

function withoutMarker(held: CarriedObject): CarriedObject {
  const { pending: _pending, ...rest } = held
  return rest
}

/** Storage still holds this very marker (another tab may have settled it, or picked something else up, meanwhile). */
function markerStillThere(marker: CarryPending): CarriedObject | null {
  const now = readHeld()
  return now?.pending && markerKey(now.pending) === markerKey(marker) ? now : null
}

async function answered<T>(marker: CarryPending | null, work: () => Promise<T>): Promise<T> {
  carryInFlight = true
  try {
    return await work()
  } finally {
    carryInFlight = false
    if (marker) ownMarkers.add(markerKey(marker))
  }
}

// ─── size and middle of a crafted scene, in its own space ───

function sceneBounds(scene: CraftedScene): { center: Vec3; size: number } {
  return craftedSceneBounds(scene.objects || [])
}

// ─── pick up and set down ───

function nearestCarryable(): { scene: CraftedScene; distance: number } | null {
  const pose = getPlayerAvatarPose()
  if (!pose) return null
  const state = useOasisStore.getState()
  return findNearestCarryableScene({
    craftedScenes: state.craftedScenes,
    transforms: state.transforms,
    spatialWebObjects: state.spatialWebObjects,
    position: pose.position,
    reach: CARRY_REACH,
  })
}

/** `visit`: the visit G was pressed in (the key handler's); without one, the world on screen now. */
export async function pickUp(visit?: WorldVisit): Promise<void> {
  if (collabRefuses() || travelRefuses(busyNow(), visit)) return
  const storage = carryStorage()
  // One thing at a time, across his tabs too: another tab may have picked something up since this page last looked.
  if (readCarried(storage).occupied) {
    showNotice('You already carry something (maybe from another tab). Set it down first.', 'warn', { hint: true })
    notify()
    return
  }
  const near = nearestCarryable()
  if (!near) {
    showNotice('Nothing small enough to carry here. Walk up to a card or a small thing.', 'info', { hint: true })
    return
  }
  const state = useOasisStore.getState()
  if (!state.canWriteCurrentWorld()) {
    showNotice('This world is read only: nothing can be taken from it.', 'warn', { hint: true })
    return
  }
  const t = state.transforms[near.scene.id]
  const pose = getPlayerAvatarPose()
  const worldId = mediaWorldNow(state)
  const carried = sanitizeCarried({
    scene: { ...near.scene, id: pickedUpId(near.scene.id) },
    rotation: t?.rotation || [0, 0, 0],
    scale: t?.scale ?? 1,
    pickupYaw: pose?.yaw ?? 0,
    fromWorldId: worldId,
  })
  if (!carried || !worldId) {
    showNotice('This thing cannot be carried.', 'warn', { hint: true })
    return
  }
  const marker: CarryPending = { kind: 'taking', sceneId: near.scene.id, worldId, at: Date.now() }
  // Storage first, with the marker: only once it really holds the thing does the thing leave this world (nothing is
  // ever lost), and until the world says it is gone the next G checks there first.
  if (!writeCarried(storage, { ...carried, pending: marker })) {
    showNotice('It could not be picked up: this browser would not keep it (storage full or off).', 'warn', { hint: true })
    return
  }
  state.removeCraftedScene(near.scene.id)
  if (useOasisStore.getState().craftedScenes.some(scene => scene.id === near.scene.id)) {
    clearCarried(storage)
    notify()
    showNotice('This world is read only: nothing can be taken from it.', 'warn', { hint: true })
    return
  }
  notify()
  const own = visit ?? watchWorldVisit()
  try {
    const answer = await answered(marker, saveAnswer)
    const now = markerStillThere(marker)
    if (answer === 'saved') {
      // Taken for good: his own now. If storage will not drop the marker, the next G checks and finishes it.
      if (now && !writeCarried(storage, withoutMarker(now))) {
        showNotice('Picked up, but this browser would not note it. Press ' + keyShort(controlCode('carry')) + ' to finish.', 'warn', { hint: true })
      } else {
        showNotice(`Carrying "${carried.scene.name}". ${keyShort(controlCode('carry'))} sets it down, in this world or another.`, 'info', { hint: true })
      }
    } else if (answer === 'refused') {
      // The world kept it (someone else saved first): it stays there, and not in his hands.
      if (now) clearCarried(storage)
      if (own.here() && !useOasisStore.getState().craftedScenes.some(scene => scene.id === near.scene.id)) {
        useOasisStore.getState().addCraftedScene(near.scene, { library: false, restore: true })
        if (t) useOasisStore.getState().setObjectTransform(near.scene.id, { ...t, position: t.position ?? near.scene.position })
      }
      showNotice('It could not be picked up: someone else changed this world at the same moment. Try again.', 'warn', { hint: true })
    } else {
      showNotice('The world has not answered yet. Press ' + keyShort(controlCode('carry')) + ' again to check whether you hold it.', 'warn', { hint: true })
    }
  } finally {
    if (!visit) own.stop()
    notify()
  }
}

/**
 * A gift button (Anorakdev, 27 Dec): a copy of the crafted thing `patternId` goes straight into his hands. The world
 * is only read, never changed, so it works where he may not build; what he does with it afterwards is the carry's.
 */
export function takeGift(patternId: string): boolean {
  if (collabRefuses() || travelRefuses(busyNow())) return false
  const refuse = (why: string) => { showNotice(why, 'warn', { hint: true }); return false }
  if (useOasisVR.getState().active) return refuse('This gift needs a keyboard: in VR you could not put it down.')
  if (carryInFlight) return refuse('Still waiting for the world to answer. Try again in a moment.')
  const state = useOasisStore.getState()
  const worldId = mediaWorldNow(state)
  if (!worldId) return false
  const mobile = isMobileNow()
  const g = keyShort(controlCode('carry'))
  const inHand = (name: string) => showNotice(
    mobile
      ? `You have ${withArticle(name)}. Tap Put down${state.canWriteCurrentWorld() ? '' : ' in a world where you may build'}.`
      : `You have ${withArticle(name)}. ${g} puts it down${state.canWriteCurrentWorld() ? '' : ' in a world where you may build'}.`,
    'info',
    { hint: true },
  )
  const storage = carryStorage()
  // Read fresh: another tab may hold something. What he holds is never replaced.
  const { held } = readCarried(storage)
  if (held && isGiftOf(held, patternId, worldId)) { inHand(held.scene.name); return true }
  if (held) return refuse(mobile ? `Your hands are full: you carry "${held.scene.name}". Tap Put down first.` : `Your hands are full: you carry "${held.scene.name}". Put it down with ${g} first.`)
  const pattern = state.craftedScenes.find(scene => scene.id === patternId)
  if (!pattern) return refuse('There is no gift here any more.')
  const gift = giftFromPattern(pattern, state.transforms[patternId], worldId, getPlayerAvatarPose()?.yaw ?? 0)
  if (!gift) return refuse('This gift is too big to carry.')
  if (!writeCarried(storage, gift)) return refuse('You could not take it: this browser would not keep it (storage full or off).')
  notify()
  inHand(gift.scene.name)
  return true
}

/** How long the carry key is held to let a gift go. */
export const LET_GO_MS = 1000
/** The key a press is still holding down, and what ends the wait when it comes up. */
let downKey: string | null = null
let onKeyUp: (() => void) | null = null
/** The carry key came up, or (no event) the window lost the keyboard and will never hear it. */
export function onCarryKeyUp(event?: Pick<KeyboardEvent, 'code'>) {
  if (event && event.code !== downKey) return
  downKey = null
  onKeyUp?.()
}

const cannotPutDownHere = () => collabRoomInView() || !useOasisStore.getState().canWriteCurrentWorld()

/**
 * Whatever a stranger's button put into his hands he can be rid of anywhere (Anorakdev, 27 Dec): where a gift cannot be
 * set down, a tap says so and keeps it, and the key held for LET_GO_MS lets it go for good.
 */
async function holdToLetGo(held: CarriedObject, visit: WorldVisit): Promise<void> {
  const mobile = isMobileNow()
  const g = keyShort(controlCode('carry'))
  showNotice(mobile ? "You can't put it down here. Hold Drop to let it go." : `You can't put it down here. Hold ${g} to let it go.`, 'info', { hint: true })
  if (!downKey) return
  const heldLong = await new Promise<boolean>(resolve => {
    const timer = setTimeout(() => resolve(true), LET_GO_MS)
    onKeyUp = () => { clearTimeout(timer); resolve(false) }
  })
  onKeyUp = null
  if (!heldLong || !visit.here() || !cannotPutDownHere()) return
  // Another tab may have set it down or taken something else meanwhile: only this very gift goes.
  const storage = carryStorage()
  const now = readCarried(storage).held
  if (!now || now.pending || now.scene.id !== held.scene.id || now.fromWorldId !== held.fromWorldId) return
  const gone = clearCarried(storage)
  notify()
  showNotice(gone ? `You let the ${held.scene.name.replace(/^(an?|the)\s+/i, '')} go. It is gone.` : 'This browser would not let go of it (storage off).', gone ? 'info' : 'warn', { hint: true })
}

export async function setDown(carried: CarriedObject, visit?: WorldVisit): Promise<void> {
  if (collabRefuses() || travelRefuses(busyNow(), visit)) return
  const pose = getPlayerAvatarPose()
  if (!pose) return
  const state = useOasisStore.getState()
  // addCraftedScene does not ask whether this world may be changed (removeCraftedScene does): the store's own check
  // here (a Collab Room guest never; a hosted world without metadata fails closed), or a thing set down in a
  // read-only world would vanish at its next load.
  const worldId = mediaWorldNow(state)
  if (!state.canWriteCurrentWorld() || !worldId) {
    showNotice('This world is read only: it cannot be set down here. You still hold it.', 'warn', { hint: true })
    return
  }
  const held = withoutMarker(carried)
  const storage = carryStorage()
  const factor = scaleFactor(held.scale)
  const { center, size } = sceneBounds(held.scene)
  const turn = pose.yaw - held.pickupYaw
  // The thing's middle lands in front of him, far enough that it does not stand in him.
  const ahead = 0.9 + (size * factor) / 2
  const fx = Math.sin(pose.yaw)
  const fz = Math.cos(pose.yaw)
  const rotation: Vec3 = [held.rotation[0], held.rotation[1] + turn, held.rotation[2]]
  const offset = new THREE.Vector3(center[0], 0, center[2]).multiplyScalar(factor)
    .applyEuler(new THREE.Euler(rotation[0], rotation[1], rotation[2]))
  const position: Vec3 = [
    pose.position[0] + fx * ahead - offset.x,
    pose.position[1],
    pose.position[2] + fz * ahead - offset.z,
  ]
  // A new id: the old one may come back in the world he took it from (an undo there).
  const id = setDownId(held)
  const gift = beganAsGift(held)
  const marker: CarryPending = { kind: 'placing', sceneId: id, worldId, at: Date.now() }
  // The marker first: without it a lost answer could not be told from a refused one, and the next G would set down a
  // second copy. A browser that will not note it places nothing.
  if (!writeCarried(storage, { ...held, pending: marker })) {
    showNotice('It could not be set down: this browser would not note it (storage full or off). You still hold it.', 'warn', { hint: true })
    return
  }
  const scene: CraftedScene = { ...held.scene, id, position }
  state.addCraftedScene(scene, gift ? { library: false, effect: false } : { library: false })
  if (!useOasisStore.getState().craftedScenes.some(existing => existing.id === id)) {
    writeCarried(storage, held)
    notify()
    showNotice('This world is read only: it cannot be set down here.', 'warn', { hint: true })
    return
  }
  state.setObjectTransform(id, { position, rotation, scale: held.scale })
  notify()
  const own = visit ?? watchWorldVisit()
  try {
    const answer = await answered(marker, saveAnswer)
    const now = markerStillThere(marker)
    if (answer === 'saved') {
      // In the world for good: storage lets go. If it will not, the marker stays and the next G finishes it (the
      // world holds the copy, so that G clears storage rather than placing another).
      if (now && !clearCarried(storage)) {
        showNotice('Set down, but this browser still lists it as held. Press ' + keyShort(controlCode('carry')) + ' to finish.', 'warn', { hint: true })
      } else {
        const mobile = isMobileNow()
        showNotice(`Set down "${held.scene.name}".${gift && !mobile ? ` Shift+${keyShort(controlCode('carry'))} takes it along again.` : ''}`, 'info', { hint: true })
      }
    } else if (answer === 'refused') {
      // Not in the world (someone else saved first): back in his hands, and the copy on screen goes, so no later save
      // of this world writes it while he still holds it.
      if (now) writeCarried(storage, held)
      if (own.here() && useOasisStore.getState().craftedScenes.some(existing => existing.id === id)) {
        useOasisStore.getState().removeCraftedScene(id)
      }
      showNotice('It could not be set down: someone else changed this world at the same moment. You still hold it.', 'warn', { hint: true })
    } else {
      showNotice('The world has not answered yet. Press ' + keyShort(controlCode('carry')) + ' again to check whether it was set down.', 'warn', { hint: true })
    }
  } finally {
    if (!visit) own.stop()
    notify()
  }
}

/**
 * A G while a marker waits. A pick-up with no answer is settled in his hands, without asking the world (Merge Kid's
 * hold on 71c7129b, Merge Goat): its removal may still be on its way and commit after any look, so the thing still
 * showing in its world proves nothing, and letting go of it then lost the only copy. Held, the worst is a copy.
 * A set-down asks: the world on screen is saved as it stands and asked (what it shows is what it keeps from now on);
 * another world is read from the server. There: not held. Not there (or not yet): held, so again the worst is a copy.
 */
export async function checkPending(held: CarriedObject, visit?: WorldVisit): Promise<void> {
  const marker = held.pending
  if (!marker) return
  if (Date.now() - marker.at < PENDING_FRESH_MS && !ownMarkers.has(markerKey(marker))) {
    showNotice('Another tab is still waiting for the world to answer. Try again in a moment.', 'info', { hint: true })
    return
  }
  if (collabRefuses()) return
  if (marker.kind === 'taking') {
    const now = markerStillThere(marker)
    if (now && !writeCarried(carryStorage(), withoutMarker(now))) {
      showNotice('This browser would not note it (storage full or off).', 'warn', { hint: true })
    } else if (now) {
      showNotice(`Carrying "${now.scene.name}". If its world kept it as well, it is there too.`, 'info', { hint: true })
    }
    notify()
    return
  }
  const own = visit ?? watchWorldVisit()
  try {
    const state = useOasisStore.getState()
    const onScreen = mediaWorldNow(state) === marker.worldId && state.canWriteCurrentWorld()
    if (onScreen && travelRefuses(busyNow(), visit)) return
    const inWorld = await answered(null, async (): Promise<boolean | null> => {
      if (!onScreen) return savedWorldHasCraftedScene(marker.worldId, marker.sceneId)
      const answer = await saveAnswer()
      if (answer !== 'saved' || !own.here()) return null
      return useOasisStore.getState().craftedScenes.some(scene => scene.id === marker.sceneId)
    })
    if (inWorld === null) {
      showNotice('Could not check with that world yet. Press ' + keyShort(controlCode('carry')) + ' again in a moment.', 'warn', { hint: true })
      return
    }
    const now = markerStillThere(marker)
    if (!now) return
    const storage = carryStorage()
    if (inWorld) {
      // In its world: not in his hands.
      if (!clearCarried(storage)) {
        showNotice('This browser would not let go of it (storage off).', 'warn', { hint: true })
        return
      }
      showNotice(`"${now.scene.name}" was set down.`, 'info', { hint: true })
    } else {
      if (!writeCarried(storage, withoutMarker(now))) {
        showNotice('This browser would not note it (storage full or off).', 'warn', { hint: true })
        return
      }
      showNotice(`It was not set down: you still hold "${now.scene.name}".`, 'info', { hint: true })
    }
  } finally {
    if (!visit) own.stop()
    notify()
  }
}

// ─── the key, and the thing in his hands ───

function HeldThing({ carried }: { carried: CarriedObject }) {
  const group = useRef<THREE.Group>(null)
  const center = useMemo(() => sceneBounds(carried.scene).center, [carried.scene])
  // As drawn, letters and movement too: whatever it is, in the hand it is at most HELD_SIZE.
  const size = useMemo(() => drawnSceneSize(carried.scene.objects), [carried.scene])
  const factor = scaleFactor(carried.scale)
  const shrink = Math.min(1, HELD_SIZE / Math.max(0.001, size * factor)) * factor
  const scene = useMemo(() => ({ ...carried.scene, position: [0, 0, 0] as Vec3 }), [carried.scene])

  useFrame(({ clock }) => {
    const g = group.current
    const pose = getPlayerAvatarPose()
    if (!g || !pose) {
      if (g) g.visible = false
      return
    }
    g.visible = true
    const fx = Math.sin(pose.yaw)
    const fz = Math.cos(pose.yaw)
    const bob = Math.sin(clock.elapsedTime * 2.2) * 0.04
    g.position.set(pose.position[0] + fx * 0.75, pose.position[1] + 1.25 + bob, pose.position[2] + fz * 0.75)
    g.rotation.set(0, carried.rotation[1] + pose.yaw - carried.pickupYaw, 0)
  })

  return (
    <group ref={group}>
      <group scale={shrink}>
        <group rotation={[carried.rotation[0], 0, carried.rotation[2]]} position={[-center[0], -center[1], -center[2]]}>
          <CraftedSceneRenderer scene={scene} />
        </group>
      </group>
    </group>
  )
}

/** Touch equivalent of pressing G while carrying a gift or object on a phone. */
export function pressCarryButton(): void {
  const pressed = busyNow()
  if (pressed) { travelRefuses(pressed); return }
  if (carryInFlight) {
    showNotice('Still waiting for the world to answer. Try again in a moment.', 'info', { hint: true })
    return
  }
  const visit = watchWorldVisit()
  downKey = 'TouchCarry'
  const act = (): Promise<void> => {
    const now = readHeld()
    if (!now) return Promise.resolve()
    if (now.pending) return checkPending(now, visit)
    if (isGift(now) && cannotPutDownHere()) return holdToLetGo(now, visit)
    return setDown(now, visit)
  }
  let run: Promise<void>
  try { run = act() } catch (err) { run = Promise.reject(err) }
  void run.catch(err => console.error('[Carry]', err)).finally(() => visit.stop())
}

/** Touch release for the phone Put down / Hold drop button. */
export function releaseCarryButton(): void {
  onCarryKeyUp({ code: 'TouchCarry' })
}

/** The G key (exported for the tests, which replay this exact listener). */
export function onCarryKey(event: KeyboardEvent) {
  if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) return
  if (!matchesControl(event.code, 'carry') || isTypingTarget(event.target)) return
  // Judged now, told later: a video or music in reach takes G first (15 s forward), so every other key handler runs
  // before this one acts, and a G another handler took says nothing.
  const pressed = busyNow()
  const visit = watchWorldVisit()
  const along = event.shiftKey
  downKey = event.code
  window.setTimeout(() => {
    const act = (): Promise<void> => {
      if (event.defaultPrevented) return Promise.resolve()
      if (pressed) { travelRefuses(pressed); return Promise.resolve() }
      if (carryInFlight) {
        showNotice('Still waiting for the world to answer. Try again in a moment.', 'info', { hint: true })
        return Promise.resolve()
      }
      // Storage is read again on every G: another tab may have set it down or picked something up meanwhile.
      const now = readHeld()
      if (now?.pending) return checkPending(now, visit)
      if (now && isGift(now) && cannotPutDownHere()) return holdToLetGo(now, visit)
      if (now) return setDown(now, visit)
      if (along) return pickUp(visit)
      // Only in the visit it was pressed in, as above.
      if (!travelRefuses(busyNow(), visit)) toggleUltrahand()
      return Promise.resolve()
    }
    let run: Promise<void>
    try { run = act() } catch (err) { run = Promise.reject(err) }
    // The visit is watched until the carry has its answer: what it puts right after a refusal it puts only there.
    void run.catch(err => console.error('[Carry]', err)).finally(() => visit.stop())
  }, 0)
}

/** A held thing that cannot be drawn hides only itself: it comes back with every reload, and must not take the world along. */
class HeldGuard extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false }
  static getDerivedStateFromError() { return { broken: true } }
  componentDidCatch(error: Error) { console.warn('[Carry] cannot draw what is held:', error.message) }
  render() { return this.state.broken ? null : this.props.children }
}

export function CarryObject() {
  const carried = useHeld()

  useEffect(() => {
    const onBlur = () => onCarryKeyUp()
    window.addEventListener('keydown', onCarryKey)
    // Capture: a text field that keeps its keys to itself (a browser window's address, a call) must not hide the release.
    window.addEventListener('keyup', onCarryKeyUp, true)
    window.addEventListener('blur', onBlur)
    setGiftGiver(takeGift)
    return () => {
      window.removeEventListener('keydown', onCarryKey)
      window.removeEventListener('keyup', onCarryKeyUp, true)
      window.removeEventListener('blur', onBlur)
      onBlur()
      setGiftGiver(null)
    }
  }, [])

  if (!carried) return null
  return (
    <HeldGuard key={carried.scene.id}>
      <Suspense fallback={null}><HeldThing carried={carried} /></Suspense>
    </HeldGuard>
  )
}
