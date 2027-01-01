// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// INPUT STATE MACHINE — One source of truth for "what owns input right now"
// ─═̷─═̷─ॐ─═̷─═̷─ The tree, not the haystack ─═̷─═̷─ॐ─═̷─═̷─
//
// Owns: input state, pointer lock lifecycle, capability queries.
// Everyone reads from here. Nobody checks document.pointerLockElement directly.
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import { matchesControl } from '@/lib/controls/keybindings'
import { create } from 'zustand'
import { LOCK_ANSWER_MS, installDragLook, isDesktopFirefox, isDragLookOn, lockFailureCounts, noteLockFailed, noteLockGranted } from './drag-look'
import { useEffect } from 'react'
import { cancelLockRequest, installPointerRelease, keepKeysThroughUnlock, keepLockThroughEscape, lockRequestPending, noteLockRequested, noteLockSettled } from './pointer-release'
import { SPIKE_START, filterLookEvent, isSpaceTap, settleSpike, shouldGiveLookBack, spaceTargetIsWorld, wasLooking, type SpikeState } from './look-keys'
import { baseCameraOf, DEFAULT_CONTROL_MODE, isFreeMouseMode, type ControlMode } from './camera-modes'
import { installFreeMouseTurn } from './free-mouse-turn'
import { beamHolding } from './forge/ultrahand-bridge'

interface MouseLookDebugState {
  droppedSampleCount: number
  droppedMagnitude: number
  queuedSampleCount: number
  queuedDelta: { x: number; y: number }
  lastQueueAgeMs: number
  lastConsumedAt: number
  lastConsumedSampleCount: number
  lastConsumedDelta: { x: number; y: number }
  lastConsumedAgeMs: number
  lastPointerLockChangeAt: number
  activeEventType: 'mousemove' | 'pointerrawupdate'
}

const mouseLookAccumulator = {
  x: 0,
  y: 0,
  sampleCount: 0,
  oldestTime: 0,
}
let lastPointerLockRightClickAt = 0
/** When the pointer lock last ended (look-keys.ts wasLooking: a lock released just before a panel opened counts). */
let lastLockLostAt = -Infinity
// A pointerlockchange has no request ID. Keep the origin until the grant or a fresh request.
let requestedForTurn = false
/** Space held: when it went down, and whether another key was pressed during it (then it is no tap). */
let spaceDownAt = -Infinity
let spaceChord = false
let lastUILayerClosedAt = 0
let skipNextMouseLookSample = false
let uiFocusHoldUntil = 0
let uiFocusHoldTimeout: ReturnType<typeof setTimeout> | null = null
let firefoxVoidRefusal: (() => void) | null = null
let unansweredFirefoxVoidRequests = 0
const MAX_MOUSE_LOOK_EVENT_DELTA = 96
const MAX_MOUSE_LOOK_PENDING_DELTA = 384
const MAX_MOUSE_LOOK_FRAME_DELTA = 160
const mouseLookDebugState: MouseLookDebugState = {
  droppedSampleCount: 0,
  droppedMagnitude: 0,
  queuedSampleCount: 0,
  queuedDelta: { x: 0, y: 0 },
  lastQueueAgeMs: 0,
  lastConsumedAt: 0,
  lastConsumedSampleCount: 0,
  lastConsumedDelta: { x: 0, y: 0 },
  lastConsumedAgeMs: 0,
  lastPointerLockChangeAt: 0,
  activeEventType: 'mousemove',
}

function clampMouseLookDelta(value: number, limit: number): number {
  return Math.max(-limit, Math.min(limit, value))
}

function getMouseLookNow(preferred?: number): number {
  if (typeof preferred === 'number' && Number.isFinite(preferred)) return preferred
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') return performance.now()
  return Date.now()
}

function resolveMouseLookEventType(): 'mousemove' | 'pointerrawupdate' {
  if (typeof window === 'undefined') return 'mousemove'
  const useRawPointer = (window as typeof window & { __OASIS_USE_POINTER_RAW__?: boolean }).__OASIS_USE_POINTER_RAW__ === true
  return useRawPointer && 'onpointerrawupdate' in window
    ? 'pointerrawupdate'
    : 'mousemove'
}

function updateMouseLookQueueDebug(now = getMouseLookNow()) {
  mouseLookDebugState.queuedSampleCount = mouseLookAccumulator.sampleCount
  mouseLookDebugState.queuedDelta = {
    x: mouseLookAccumulator.x,
    y: mouseLookAccumulator.y,
  }
  mouseLookDebugState.lastQueueAgeMs = mouseLookAccumulator.sampleCount > 0 && mouseLookAccumulator.oldestTime > 0
    ? Math.max(0, now - mouseLookAccumulator.oldestTime)
    : 0
}

function recordDroppedMouseLookMagnitude(magnitude: number) {
  if (!Number.isFinite(magnitude) || magnitude <= 0) return
  mouseLookDebugState.droppedSampleCount += 1
  mouseLookDebugState.droppedMagnitude += magnitude
}

/** A lone huge mouse event is held one event, then dropped unless the motion carries on (look-keys.ts). */
let lookSpike: SpikeState = SPIKE_START

function clearMouseLookAccumulator() {
  lookSpike = SPIKE_START
  mouseLookAccumulator.x = 0
  mouseLookAccumulator.y = 0
  mouseLookAccumulator.sampleCount = 0
  mouseLookAccumulator.oldestTime = 0
  updateMouseLookQueueDebug()
}

function queueMouseLookDelta(event: Pick<MouseEvent, 'movementX' | 'movementY' | 'timeStamp'>) {
  if (!Number.isFinite(event.movementX) || !Number.isFinite(event.movementY)) return
  const now = getMouseLookNow(event.timeStamp)
  const filtered = filterLookEvent(lookSpike, event.movementX, event.movementY, now)
  lookSpike = filtered.state
  recordDroppedMouseLookMagnitude(filtered.dropped)
  for (const d of filtered.apply) queueMouseLookStep(d.x, d.y, now)
}

function queueMouseLookStep(movementX: number, movementY: number, now: number) {
  const clampedX = clampMouseLookDelta(movementX, MAX_MOUSE_LOOK_EVENT_DELTA)
  const clampedY = clampMouseLookDelta(movementY, MAX_MOUSE_LOOK_EVENT_DELTA)

  if (mouseLookAccumulator.sampleCount === 0) {
    mouseLookAccumulator.oldestTime = now
  }

  const nextX = mouseLookAccumulator.x + clampedX
  const nextY = mouseLookAccumulator.y + clampedY
  const boundedX = clampMouseLookDelta(nextX, MAX_MOUSE_LOOK_PENDING_DELTA)
  const boundedY = clampMouseLookDelta(nextY, MAX_MOUSE_LOOK_PENDING_DELTA)
  recordDroppedMouseLookMagnitude(Math.abs(nextX - boundedX) + Math.abs(nextY - boundedY))

  mouseLookAccumulator.x = boundedX
  mouseLookAccumulator.y = boundedY
  mouseLookAccumulator.sampleCount += 1

  updateMouseLookQueueDebug()
}

function accumulateMouseLookDelta(event: Pick<MouseEvent, 'movementX' | 'movementY' | 'timeStamp'>) {
  const state = useInputManager.getState()
  if (!state.pointerLocked || !state.can().mouseLook) return
  if (typeof document !== 'undefined' && !document.pointerLockElement) {
    clearMouseLookAccumulator()
    useInputManager.setState({ pointerLocked: false })
    return
  }
  if (skipNextMouseLookSample) {
    skipNextMouseLookSample = false
    return
  }
  queueMouseLookDelta(event)
}

export function wasUILayerClosedRecently(windowMs = 180): boolean {
  return getMouseLookNow() - lastUILayerClosedAt < windowMs
}

function scheduleUIFocusHoldRelease() {
  if (uiFocusHoldTimeout) clearTimeout(uiFocusHoldTimeout)
  const delay = Math.max(0, uiFocusHoldUntil - getMouseLookNow()) + 16
  uiFocusHoldTimeout = setTimeout(() => {
    uiFocusHoldTimeout = null
    const state = useInputManager.getState()
    if (state._uiLayerStack.length > 0) return
    if (state.inputState !== 'ui-focused') return
    if (getMouseLookNow() < uiFocusHoldUntil) {
      scheduleUIFocusHoldRelease()
      return
    }
    lastUILayerClosedAt = getMouseLookNow()
    state.returnToPrevious()
  }, delay)
}

export function holdUIFocusForMenuTransition(windowMs = 260): void {
  const now = getMouseLookNow()
  uiFocusHoldUntil = Math.max(uiFocusHoldUntil, now + windowMs)
  const state = useInputManager.getState()
  const current = state.inputState
  if (current === 'orbit' || current === 'noclip' || current === 'third-person') {
    state.enterUIFocus()
  }
  scheduleUIFocusHoldRelease()
}

export function pushMouseLookDelta(x: number, y: number, timeStamp?: number): void {
  const state = useInputManager.getState()
  if (!state.can().mouseLook) return
  queueMouseLookDelta({
    movementX: x,
    movementY: y,
    timeStamp: timeStamp ?? getMouseLookNow(),
  } as Pick<MouseEvent, 'movementX' | 'movementY' | 'timeStamp'>)
}

export function consumeMouseLookDelta(): { x: number; y: number } {
  const settled = settleSpike(lookSpike, getMouseLookNow())
  lookSpike = settled.state
  recordDroppedMouseLookMagnitude(settled.dropped)
  if (mouseLookAccumulator.sampleCount === 0) {
    const now = getMouseLookNow()
    mouseLookDebugState.lastConsumedAt = now
    mouseLookDebugState.lastConsumedSampleCount = 0
    mouseLookDebugState.lastConsumedDelta = { x: 0, y: 0 }
    mouseLookDebugState.lastConsumedAgeMs = 0
    updateMouseLookQueueDebug(now)
    return { x: 0, y: 0 }
  }

  const now = getMouseLookNow()
  const x = mouseLookAccumulator.x
  const y = mouseLookAccumulator.y
  const sampleCount = mouseLookAccumulator.sampleCount
  const oldestTime = mouseLookAccumulator.oldestTime || now

  const next = {
    x: clampMouseLookDelta(x, MAX_MOUSE_LOOK_FRAME_DELTA),
    y: clampMouseLookDelta(y, MAX_MOUSE_LOOK_FRAME_DELTA),
  }
  recordDroppedMouseLookMagnitude(
    Math.max(0, Math.abs(x) - Math.abs(next.x)) + Math.max(0, Math.abs(y) - Math.abs(next.y))
  )

  mouseLookAccumulator.x = 0
  mouseLookAccumulator.y = 0
  mouseLookAccumulator.sampleCount = 0
  mouseLookAccumulator.oldestTime = 0

  mouseLookDebugState.lastConsumedAt = now
  mouseLookDebugState.lastConsumedSampleCount = sampleCount
  mouseLookDebugState.lastConsumedDelta = next
  mouseLookDebugState.lastConsumedAgeMs = Math.max(0, now - oldestTime)
  updateMouseLookQueueDebug(now)

  return next
}

export function resetMouseLookDelta(): void {
  clearMouseLookAccumulator()
}

export function getMouseLookDebugState(): MouseLookDebugState {
  return {
    ...mouseLookDebugState,
    queuedDelta: { ...mouseLookDebugState.queuedDelta },
    lastConsumedDelta: { ...mouseLookDebugState.lastConsumedDelta },
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// INPUT STATES
// ═══════════════════════════════════════════════════════════════════════════

export type InputState =
  | 'orbit'          // Orbit camera. Mouse free. Click = select.
  | 'noclip'         // Fly mode. WASD moves. Mouse look when pointer locked.
  | 'third-person'   // Avatar mode. WASD moves avatar. Mouse look when pointer locked.
  | 'agent-focus'    // Camera locked to agent window. Mouse = DOM. Type = textarea.
  | 'placement'      // Placing object. Click = confirm. Escape = cancel.
  | 'paint'          // Painting tiles. Click = paint. Escape = exit.
  | 'ui-focused'     // Typing in panel. Keys → DOM. Escape exits.

// ═══════════════════════════════════════════════════════════════════════════
// CAPABILITIES — what each state allows
// ═══════════════════════════════════════════════════════════════════════════

export interface StateCapabilities {
  movement: boolean
  mouseLook: boolean
  objectSelection: boolean
  transformShortcuts: boolean
  clipboardShortcuts: boolean
  deleteShortcut: boolean
  enterFocuses: boolean
  /** Whether pointer lock CAN be requested in this state */
  canLockPointer: boolean
  /** Whether hover labels should show on objects */
  showHoverLabels: boolean
}

const STATE_CAPABILITIES: Record<InputState, StateCapabilities> = {
  'orbit':        { movement: false, mouseLook: false, objectSelection: true,  transformShortcuts: true,  clipboardShortcuts: true,  deleteShortcut: true,  enterFocuses: true,  canLockPointer: false, showHoverLabels: true  },
  'noclip':       { movement: true,  mouseLook: true,  objectSelection: true,  transformShortcuts: true,  clipboardShortcuts: true,  deleteShortcut: true,  enterFocuses: true,  canLockPointer: true,  showHoverLabels: false },
  'third-person': { movement: true,  mouseLook: true,  objectSelection: true,  transformShortcuts: true,  clipboardShortcuts: true,  deleteShortcut: true,  enterFocuses: true,  canLockPointer: true,  showHoverLabels: false },
  'agent-focus':  { movement: false, mouseLook: false, objectSelection: false, transformShortcuts: false, clipboardShortcuts: false, deleteShortcut: false, enterFocuses: false, canLockPointer: false, showHoverLabels: false },
  'placement':    { movement: true,  mouseLook: true,  objectSelection: false, transformShortcuts: false, clipboardShortcuts: false, deleteShortcut: false, enterFocuses: false, canLockPointer: true,  showHoverLabels: false },
  'paint':        { movement: true,  mouseLook: true,  objectSelection: false, transformShortcuts: false, clipboardShortcuts: false, deleteShortcut: false, enterFocuses: false, canLockPointer: true,  showHoverLabels: false },
  'ui-focused':   { movement: false, mouseLook: false, objectSelection: false, transformShortcuts: false, clipboardShortcuts: false, deleteShortcut: true,  enterFocuses: false, canLockPointer: false, showHoverLabels: false },
}

// ═══════════════════════════════════════════════════════════════════════════
// ESCAPE TRANSITIONS
// ═══════════════════════════════════════════════════════════════════════════

function escapeTransition(current: InputState): InputState | null {
  switch (current) {
    case 'agent-focus': return 'orbit'  // overridden by _previousCameraState
    case 'ui-focused':  return 'orbit'
    case 'paint':       return 'orbit'
    case 'placement':   return 'orbit'
    default:            return null     // base camera states: not consumed
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// STORE
// ═══════════════════════════════════════════════════════════════════════════

interface InputManagerState {
  inputState: InputState
  pointerLocked: boolean
  _previousCameraState: InputState | null
  // A text field can temporarily cover an interaction that already saved the camera.
  _underUI: 'agent-focus' | 'placement' | 'paint' | null
  _uiLayerStack: string[]
  /** The mouse steered the camera when the current panel / menu / focus began: leaving it gives the look back. */
  _lookBeforeFocus: boolean
  /** Third person, free mouse (lib/camera-modes.ts; the owner, 3 Dec): the pointer is never locked, except for a
   *  right-button turn (lib/free-mouse-turn.ts). */
  freeMouse: boolean
  /** A right-button turn holds the lock now (the one lock the free mouse lets through). */
  _turnLock: boolean

  // Queries
  can: () => StateCapabilities
  isPointerLocked: () => boolean
  hasActiveUILayer: () => boolean

  // State transitions
  transition: (to: InputState) => void
  enterAgentFocus: () => void
  enterUIFocus: () => void
  endInteraction: (mode: 'agent-focus' | 'placement' | 'paint') => void
  returnToPrevious: () => void
  handleEscape: () => boolean
  syncFromControlMode: (mode: ControlMode) => void

  // UI Layer Stack
  pushUILayer: (id: string) => void
  popUILayer: (id: string) => void

  // Pointer lock lifecycle
  requestPointerLock: (trustedCanvasClick?: boolean) => void
  releasePointerLock: () => void
  /** Called by the global pointerlockchange listener — do NOT call manually */
  _syncPointerLockState: () => void

  // Global event setup (call once on mount)
  initGlobalListeners: () => (() => void)
}

function previousInteraction(state: InputManagerState, fallback: InputState) {
  const layer = state.inputState === 'ui-focused' ? state._underUI : null
  return {
    inputState: layer || state._previousCameraState || fallback,
    _underUI: null,
    _previousCameraState: layer ? state._previousCameraState : null,
    _lookBeforeFocus: layer === 'agent-focus' && state._lookBeforeFocus,
  }
}

export const useInputManager = create<InputManagerState>((set, get) => ({
  inputState: baseCameraOf(DEFAULT_CONTROL_MODE),
  pointerLocked: false,
  _previousCameraState: null,
  _underUI: null,
  _uiLayerStack: [],
  _lookBeforeFocus: false,
  freeMouse: isFreeMouseMode(DEFAULT_CONTROL_MODE),
  _turnLock: false,

  can: () => STATE_CAPABILITIES[get().inputState],
  isPointerLocked: () => get().pointerLocked,
  hasActiveUILayer: () => get()._uiLayerStack.length > 0,

  // ── STATE TRANSITIONS ──────────────────────────────────────────

  transition: (to) => {
    const current = get().inputState
    if (current === to) return
    clearMouseLookAccumulator()
    // Release pointer lock when transitioning to a state that doesn't use it
    if (get().pointerLocked && !STATE_CAPABILITIES[to].canLockPointer) {
      document.exitPointerLock()
    }
    // Save previous camera state when entering temporary modes (paint/placement)
    // so returnToPrevious() can restore the correct camera mode.
    // ░▒▓ FIX: When entering placement/paint from ui-focused or agent-focus,
    // walk back to the REAL base camera via _previousCameraState. ▓▒░
    const isTemporary = to === 'paint' || to === 'placement'
    if (isTemporary) {
      const isBaseCamera = current === 'orbit' || current === 'noclip' || current === 'third-person'
      const baseCamera = isBaseCamera
        ? current
        : get()._previousCameraState || 'orbit'
      set({ _underUI: null, inputState: to, _previousCameraState: baseCamera })
    } else {
      set({ _underUI: null, inputState: to })
    }
  },

  enterAgentFocus: () => {
    const current = get().inputState
    const fromFocus = current === 'agent-focus' || current === 'ui-focused'
    const cameraState = fromFocus ? get()._previousCameraState : current
    // Remember whether the mouse was steering the camera: closing the panel gives that back (the owner asked ~5x).
    const lookBefore = fromFocus ? get()._lookBeforeFocus : wasLooking(get().pointerLocked, lastLockLostAt, getMouseLookNow())
    // Release pointer lock for DOM interaction
    if (get().pointerLocked) document.exitPointerLock()
    set({ _underUI: null, inputState: 'agent-focus', _previousCameraState: cameraState, _lookBeforeFocus: lookBefore })
  },

  enterUIFocus: () => {
    const current = get().inputState
    const lookBefore = wasLooking(get().pointerLocked, lastLockLostAt, getMouseLookNow())
    // Release pointer lock so user can interact with UI
    if (get().pointerLocked) document.exitPointerLock()
    if (current === 'ui-focused') return
    if (current === 'agent-focus' || current === 'placement' || current === 'paint') {
      set({ inputState: 'ui-focused', _underUI: current,
        _lookBeforeFocus: current === 'agent-focus' ? get()._lookBeforeFocus : lookBefore })
    } else {
      set({ inputState: 'ui-focused', _underUI: null, _previousCameraState: current, _lookBeforeFocus: lookBefore })
    }
  },

  endInteraction: mode => {
    // The owner disappeared while its field was focused. A later blur must
    // not restore a closed window, canceled placement or disabled brush.
    if (get().inputState === 'ui-focused' && get()._underUI === mode) {
      set({ _underUI: null })
    } else if (get().inputState !== mode) return
    get().returnToPrevious()
  },

  returnToPrevious: () => {
    // If UI layers still active, stay in ui-focused
    if (get()._uiLayerStack.length > 0) {
      if (get().inputState !== 'ui-focused') set({ inputState: 'ui-focused' })
      return
    }
    clearMouseLookAccumulator()
    const lookBefore = get()._lookBeforeFocus
    const next = previousInteraction(get(), 'orbit')
    set(next)
    // Blur DOM so keyboard goes back to game
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur()
    }
    // The look the owner had when the panel / menu opened comes back (look-keys.ts shouldGiveLookBack).
    if (next.inputState !== 'agent-focus') giveLookBack(lookBefore, next.inputState)
  },

  handleEscape: () => {
    const current = get().inputState
    const fallback = escapeTransition(current)
    if (!fallback) return false
    clearMouseLookAccumulator()
    const lookBefore = get()._lookBeforeFocus
    const next = previousInteraction(get(), fallback)
    set(next)
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur()
    }
    // Escape out of a panel gives back the look the owner had when it opened (asked ~5x, 24 Nov). The re-lock of
    // 14-16 Nov that confined his cursor was a Chromium leftover clip; the engine's clip watchdog releases those.
    if (next.inputState !== 'agent-focus') giveLookBack(lookBefore, next.inputState)
    return true
  },

  syncFromControlMode: (requested) => {
    // The free-mouse mode runs in the third-person state with the free-mouse rule (lib/camera-modes.ts).
    const mode = baseCameraOf(requested)
    const freeMouse = isFreeMouseMode(requested)
    if (freeMouse !== get().freeMouse) set({ freeMouse })
    if (freeMouse && !get()._turnLock && get().pointerLocked) document.exitPointerLock()
    const current = get().inputState
    const isBaseCamera = current === 'orbit' || current === 'noclip' || current === 'third-person'
    const isTemporary = current === 'placement' || current === 'paint'
    const isFocusedUi = current === 'ui-focused' || current === 'agent-focus'
    clearMouseLookAccumulator()

    if (isBaseCamera) {
      // Direct switch between base camera modes
      if (mode === 'orbit' && get().pointerLocked) {
        document.exitPointerLock()
      }
      set({ inputState: mode })
      // Switching modes changes capabilities only. Mouse-look starts after an
      // explicit canvas click, so menus and settings never steal the pointer.
    } else if (isTemporary) {
      // In placement/paint: update the _previousCameraState so when the
      // temporary mode ends, it returns to the newly selected camera mode
      if (mode === 'orbit' && get().pointerLocked) {
        document.exitPointerLock()
      }
      set({ _previousCameraState: mode })
    } else if (isFocusedUi) {
      // Panels and focus mode should still respect camera-mode changes so
      // returning from UI/focus lands in the newly chosen base mode.
      if (mode === 'orbit' && get().pointerLocked) {
        document.exitPointerLock()
      }
      set({ _previousCameraState: mode })
    }
  },

  // ── UI LAYER STACK ────────────────────────────────────────────

  pushUILayer: (id) => {
    const stack = get()._uiLayerStack
    if (stack.includes(id)) return
    set({ _uiLayerStack: [...stack, id] })
    const current = get().inputState
    if (current === 'orbit' || current === 'noclip' || current === 'third-person') {
      get().enterUIFocus()
    }
  },

  popUILayer: (id) => {
    const next = get()._uiLayerStack.filter(x => x !== id)
    set({ _uiLayerStack: next })
    if (next.length === 0 && get().inputState === 'ui-focused') {
      lastUILayerClosedAt = getMouseLookNow()
      if (getMouseLookNow() < uiFocusHoldUntil) {
        scheduleUIFocusHoldRelease()
        return
      }
      get().returnToPrevious()
    }
  },

  // ── POINTER LOCK LIFECYCLE ─────────────────────────────────────

  requestPointerLock: (trustedCanvasClick) => {
    if (typeof document === 'undefined') return
    // Third person, free mouse: nothing locks the pointer (a click on the world, Space, a closed menu, placement, a
    // reload, the look given back after a panel), except a right-button turn (website/docs/developer/free-mouse-camera.md).
    if (get().freeMouse && !get()._turnLock) return
    if (get()._uiLayerStack.length > 0) return
    if (!STATE_CAPABILITIES[get().inputState].canLockPointer) return
    if (get().pointerLocked) return
    // On a touch device, only CameraController's trusted mouse click can lock.
    // Direct requests from tools or panel transitions must leave touch look free.
    if (!trustedCanvasClick && typeof navigator !== 'undefined' && /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)) return

    const wrapper = document.querySelector('#uploader-canvas')
    const canvas = (wrapper?.querySelector('canvas') || wrapper) as HTMLElement | null
    if (!canvas) return

    const stillNeedsLock = () => {
      if (get().freeMouse && !get()._turnLock) return false
      if (get().pointerLocked) return false
      if (get()._uiLayerStack.length > 0) return false
      const state = get().inputState
      if (!STATE_CAPABILITIES[state].canLockPointer) return false
      return true
    }

    if (!stillNeedsLock()) return
    // A failure counts only when the window had focus and a click asked (lib/drag-look.ts lockFailureCounts).
    const firefox = isDesktopFirefox()
    const activation = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation
    const fair = (firefox && trustedCanvasClick) ||
      lockFailureCounts({ focused: document.hasFocus(), userActivated: activation ? activation.isActive : true })
    if ((firefox || isDragLookOn()) && !fair) return
    // One request at a time: a second one while the first is on its way made the browser lock twice in a row.
    if (lockRequestPending()) return
    // A refusal, or no answer at all (some embedded panes neither lock nor say no), counts once per request
    // (lib/drag-look.ts decides when the camera turns by dragging instead).
    const listeners = firefox ? new AbortController() : null
    let failed = false
    const fail = (reason: string) => {
      if (failed || !isCurrentRequest() || listeners?.signal.aborted) return
      failed = true
      clearTimeout(timer)
      listeners?.abort()
      noteLockSettled()
      if (fair && (!firefox || stillNeedsLock())) noteLockFailed(reason, firefox)
    }
    const timer = setTimeout(() => {
      if (!document.pointerLockElement && stillNeedsLock()) fail('no answer')
      listeners?.abort()
    }, LOCK_ANSWER_MS)
    if (listeners) {
      listeners.signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
      document.addEventListener('pointerlockchange', () => {
        if (document.pointerLockElement !== canvas) return
        firefoxVoidRefusal = null
        listeners.abort()
      }, { signal: listeners.signal })
    }
    requestedForTurn = get()._turnLock
    const isCurrentRequest = noteLockRequested(undefined, listeners)
    try {
      const result = (canvas as HTMLElement).requestPointerLock() as unknown
      if (result && typeof (result as Promise<void>).then === 'function') {
        // A Promise belongs to this request. A late document event may belong to a canceled one.
        ;(result as Promise<void>).catch(() => fail('refused'))
      } else if (listeners) {
        const refuse = () => {
          firefoxVoidRefusal = null
          fail('refused')
        }
        firefoxVoidRefusal = refuse
        listeners.signal.addEventListener('abort', () => {
          if (firefoxVoidRefusal !== refuse) return
          firefoxVoidRefusal = null
          unansweredFirefoxVoidRequests += 1
        }, { once: true })
      }
    } catch { fail('refused') }
  },

  releasePointerLock: () => {
    if (typeof document !== 'undefined' && document.pointerLockElement) {
      document.exitPointerLock()
    }
  },

  _syncPointerLockState: () => {
    const locked = !!document.pointerLockElement
    // The browser may grant the request after the right button has already come up.
    const staleTurn = requestedForTurn && !get()._turnLock
    if (locked) requestedForTurn = false
    if (locked && (staleTurn || !get().can().canLockPointer || (get().freeMouse && !get()._turnLock))) {
      keepKeysThroughUnlock()
      document.exitPointerLock()
      return
    }
    if (locked) noteLockGranted()
    else if (get().pointerLocked) lastLockLostAt = getMouseLookNow()
    clearMouseLookAccumulator()
    skipNextMouseLookSample = locked
    mouseLookDebugState.lastPointerLockChangeAt = getMouseLookNow()
    set({ pointerLocked: locked })
  },

  // ── GLOBAL LISTENERS (call once from Scene.tsx mount) ──────────

  initGlobalListeners: () => {
    const firefox = isDesktopFirefox()
    const mouseLookEvent = resolveMouseLookEventType()
    mouseLookDebugState.activeEventType = mouseLookEvent

    const onPointerLockChange = () => {
      get()._syncPointerLockState()
    }

    const onPointerLockError = () => {
      if (firefox) {
        // The void API's error has no request ID. While an older reply is missing,
        // the current request can still fail through its own timer or another error.
        if (unansweredFirefoxVoidRequests > 0) unansweredFirefoxVoidRequests -= 1
        else firefoxVoidRefusal?.()
        if (document.pointerLockElement) return
      }
      clearMouseLookAccumulator()
      set({ pointerLocked: false })
    }

    const onMouseLookMove = (event: Event) => {
      accumulateMouseLookDelta(event as MouseEvent)
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && get().pointerLocked) {
        document.exitPointerLock()
      }
      // Space: note the press; any other key during it makes it a chord (Space + W walks slowly), not a tap.
      if (matchesControl(e.code, 'walk-slow')) {
        // Pressed with Ctrl, Meta or Alt held (Ctrl+Z, undo, since walk-slow moved to Z): a chord even if they are let go first.
        if (!e.repeat) { spaceDownAt = getMouseLookNow(); spaceChord = e.ctrlKey || e.metaKey || e.altKey }
      } else if (spaceDownAt > -Infinity) {
        spaceChord = true
      }
    }

    // A tap of Space turns mouse-look on or off (clicking is for selecting; the owner, 24 Nov). Holding Space still
    // walks slowly. Not in a text field or on a focused button, and only where the camera can be mouse-steered.
    const onKeyUp = (e: KeyboardEvent) => {
      if (!matchesControl(e.code, 'walk-slow')) return
      const held = getMouseLookNow() - spaceDownAt
      const chord = spaceChord
      spaceDownAt = -Infinity
      spaceChord = false
      if (!isSpaceTap(held, chord) || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return
      const target = e.target as HTMLElement | null
      if (!spaceTargetIsWorld(target?.tagName, Boolean(target?.isContentEditable))) return
      const state = get()
      if (state._uiLayerStack.length > 0 || !STATE_CAPABILITIES[state.inputState].canLockPointer) return
      if (state.pointerLocked) document.exitPointerLock()
      else state.requestPointerLock()
    }

    const onContextMenu = (e: MouseEvent) => {
      // Firefox can open the menu before a right-button press has moved far enough to turn.
      // Cancel it on the world canvas even when a scene listener stops the event bubbling.
      if (firefox) {
        if (e.target === document.querySelector('#uploader-canvas canvas')) e.preventDefault()
        return
      }
      const target = e.target as HTMLElement
      if (target?.closest('#uploader-canvas') || target?.tagName === 'CANVAS') {
        e.preventDefault()
      }
    }

    // Non-text input types that don't consume keyboard — sliders, color pickers, checkboxes
    const NON_TEXT_INPUT_TYPES = new Set(['range', 'color', 'checkbox', 'radio', 'file', 'button', 'image', 'reset', 'submit'])

    // Auto-enter ui-focused when any text input gains focus, return on blur
    const onFocusIn = (e: FocusEvent) => {
      const el = e.target as HTMLElement
      if (!el) return
      const tag = el.tagName
      if (tag === 'INPUT') {
        // Range sliders, color pickers etc. don't need keyboard capture
        if (NON_TEXT_INPUT_TYPES.has((el as HTMLInputElement).type)) return
        if (el.closest('#uploader-canvas')) return
        get().enterUIFocus()
      } else if (tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable) {
        if (el.closest('#uploader-canvas')) return
        get().enterUIFocus()
      }
    }

    const onFocusOut = (e: FocusEvent) => {
      const el = e.target as HTMLElement
      if (!el) return
      const tag = el.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable) {
        if (get().inputState !== 'ui-focused') return
        // If UI panels are registered, NEVER auto-exit
        if (get()._uiLayerStack.length > 0) return
        // If focus moved to element inside a UI panel, stay
        const related = e.relatedTarget as HTMLElement | null
        if (related?.closest('[data-ui-panel]')) return
        get().returnToPrevious()
      }
    }

    // Escape (key up) always gives the mouse back: lock, a lock on its way, pointer captures and their drags.
    const uninstallPointerRelease = installPointerRelease()
    // No pointer lock in this browser: drag to look (lib/drag-look.ts), through the touch-look queue.
    const uninstallDragLook = installDragLook(pushMouseLookDelta, () =>
      !get().freeMouse && (!firefox || !get().pointerLocked) && get().can().mouseLook, firefox)
    // A right-button drag on the world turns; a left-button drag on empty ground also turns (Mac trackpad friendly)
    // while clicks on agents, objects, and gizmo handles still select/drag normally.
    const uninstallFreeMouseTurn = installFreeMouseTurn({
      dragOnly: firefox,
      onModeChange: check => useInputManager.subscribe((state, before) => {
        if (state.freeMouse !== before.freeMouse || state.inputState !== before.inputState ||
          state._uiLayerStack !== before._uiLayerStack) check()
      }),
      active: () => {
        const s = get()
        if (!s.freeMouse || s._uiLayerStack.length > 0) return false
        return s.inputState === 'third-person' || s.inputState === 'placement'
      },
      leftActive: () => {
        const s = get()
        if (!s.freeMouse || s._uiLayerStack.length > 0) return false
        if (s.inputState !== 'third-person') return false
        return !beamHolding()
      },
      onWorld: target => {
        const canvas = document.querySelector('#uploader-canvas canvas')
        return Boolean(canvas && target === canvas)
      },
      beginTurn: () => { set({ _turnLock: true }); get().requestPointerLock() },
      // The turn's own unlock: the keys he still holds (W, Shift...) keep walking (lib/pointer-release.ts).
      endTurn: () => {
        if (requestedForTurn) cancelLockRequest()
        set({ _turnLock: false })
        if (document.pointerLockElement) { keepKeysThroughUnlock(); document.exitPointerLock() }
      },
      locked: () => Boolean(document.pointerLockElement),
      pushDelta: (dx, dy) => pushMouseLookDelta(dx, dy),
    })
    document.addEventListener('pointerlockchange', onPointerLockChange)
    document.addEventListener('pointerlockerror', onPointerLockError)
    document.addEventListener(mouseLookEvent, onMouseLookMove)
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('keyup', onKeyUp)
    document.addEventListener('contextmenu', onContextMenu, firefox)
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('focusout', onFocusOut)

    return () => {
      uninstallPointerRelease()
      uninstallDragLook()
      uninstallFreeMouseTurn()
      document.removeEventListener('pointerlockchange', onPointerLockChange)
      document.removeEventListener('pointerlockerror', onPointerLockError)
      document.removeEventListener(mouseLookEvent, onMouseLookMove)
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('keyup', onKeyUp)
      document.removeEventListener('contextmenu', onContextMenu, firefox)
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('focusout', onFocusOut)
    }
  },
}))

/**
 * Leaving a panel / menu / focus: if the mouse steered the camera when it opened, it steers again at once (no
 * cursor, no click). The Escape key-up of the same press must not free it again (pointer-release.ts).
 */
function giveLookBack(lookBefore: boolean, returningTo: InputState): void {
  const state = useInputManager.getState()
  if (!shouldGiveLookBack(lookBefore, STATE_CAPABILITIES[returningTo].canLockPointer, state._uiLayerStack.length)) return
  keepLockThroughEscape()
  // After this tick: the panel finishes closing, focus leaves its fields.
  setTimeout(() => {
    const now = useInputManager.getState()
    if (now._uiLayerStack.length > 0 || !STATE_CAPABILITIES[now.inputState].canLockPointer) return
    now.requestPointerLock()
  }, 0)
}

// ═══════════════════════════════════════════════════════════════════════════
// CONVENIENCE — non-hook access for event handlers + R3F useFrame
// ═══════════════════════════════════════════════════════════════════════════

export function getInputCapabilities(): StateCapabilities {
  return STATE_CAPABILITIES[useInputManager.getState().inputState]
}

export function hasActiveUILayer(): boolean {
  return useInputManager.getState()._uiLayerStack.length > 0
}

// ═══════════════════════════════════════════════════════════════════════════
// useUILayer — register a panel as an active UI layer
// ═══════════════════════════════════════════════════════════════════════════

export function useUILayer(id: string, active: boolean = true) {
  useEffect(() => {
    if (active) {
      useInputManager.getState().pushUILayer(id)
    } else {
      // Panel hidden (e.g. WizCon closed via state, not unmount) — pop immediately
      useInputManager.getState().popUILayer(id)
    }
    return () => useInputManager.getState().popUILayer(id)
  }, [id, active])
}

export function getInputState(): InputState {
  return useInputManager.getState().inputState
}

export function isPointerLocked(): boolean {
  return useInputManager.getState().pointerLocked
}

export function consumeRecentPointerLockRightClick(maxAgeMs = 400): boolean {
  const now = getMouseLookNow()
  const isRecent = lastPointerLockRightClickAt > 0 && now - lastPointerLockRightClickAt <= maxAgeMs
  lastPointerLockRightClickAt = 0
  return isRecent
}
