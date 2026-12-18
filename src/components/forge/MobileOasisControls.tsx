'use client'

import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { KitChip, useKitStyle } from '@/components/ui-kit'
import { pushMouseLookDelta, useInputManager } from '@/lib/input-manager'
import { isProbablyMobileDevice, useMobileControls } from '@/lib/mobile-controls'
import { nearbyObjectAction } from '@/lib/object-interactions'
import { getCameraSnapshot } from '@/lib/camera-bridge'
import { getPlayerAvatarPose } from '@/lib/player-avatar-runtime'
import { findNearestSpatialWebObject, SPATIAL_WEB_INTERACTION_RADIUS, type SpatialWebObject } from '@/lib/spatial-web'
import { useOasisStore } from '@/store/oasisStore'
import { canFocusAgentWindowForViewer, type AgentWindow } from '@/lib/agent-window-types'
import { SPELL_DEFS, type SpellId } from '@/lib/spellbook'
import { PLAYER_BASE_STATS } from '@/lib/player-progression'
import { getViewerUserIdClient } from '@/lib/viewer-identity-client'
import { canRequestFullscreen, isFullscreenActive, requestOasisFullscreen } from '@/lib/fullscreen-controls'
import { dispatch } from '@/lib/event-bus'
import { readProfile } from '@/lib/profile-client'
import { FIRST_MINUTE_TAP_MS, firstMinuteEnabled, firstMinuteTapsCast } from '@/lib/first-minute'
import { EmoteDanceButton } from './EmoteDanceButton'
import { isGoogleFormWorldObjects } from '@/lib/spatial-web'

const PAD_RADIUS = 48
const MOBILE_LOOK_MULTIPLIER = 2.1
const LOOK_DEADZONE_PX = 4
const PINCH_ZOOM_SENSITIVITY = 0.0028
type TouchPoint = { x: number; y: number }
type LookPointer = { id: number; start: TouchPoint; last: TouchPoint; dragged: boolean; downAt: number }

function setGunTrigger(down: boolean, pointerId: number) {
  window.dispatchEvent(new CustomEvent('oasis:machine-gun-trigger', { detail: { down, pointerId } }))
}

function spatialActionLabel(object: SpatialWebObject): { label: string; disabled: boolean } {
  if (object.visualStyle === 'spellbook-pickup') {
    return { label: object.submittedAt ? 'Open' : 'Take', disabled: false }
  }
  if (object.visualStyle === 'google-form-altar') {
    return { label: object.generatedWorldUrl ? 'Copy text' : 'Create', disabled: false }
  }
  if (object.type === 'button' && object.action?.type === 'submit_form') {
    return { label: object.submittedAt ? 'Sent' : 'Send', disabled: Boolean(object.submittedAt) }
  }
  if (object.type === 'text') return { label: 'Edit', disabled: false }
  if (object.type === 'slider') return { label: 'Adjust', disabled: false }
  return { label: 'Interact', disabled: false }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function firstTwoTouchDistance(points: Map<number, TouchPoint>): number | null {
  const values = Array.from(points.values())
  if (values.length < 2) return null
  const [a, b] = values
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function dispatchTpsZoomDelta(delta: number): void {
  if (!Number.isFinite(delta) || delta === 0) return
  window.dispatchEvent(new CustomEvent('oasis:tps-zoom-delta', { detail: { delta } }))
}

function canFocusAgentWindowOnMobile(window: AgentWindow, viewerUserId: string): boolean {
  return canFocusAgentWindowForViewer(window, viewerUserId)
}

export function useIsMobileOasis(): boolean {
  const [isMobile, setIsMobile] = useState(false)

  useEffect(() => {
    const update = () => setIsMobile(isProbablyMobileDevice())
    update()
    window.addEventListener('resize', update)
    window.addEventListener('orientationchange', update)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('orientationchange', update)
    }
  }, [])

  return isMobile
}

export function MobileOasisControls({
  enabled,
  spellControlsEnabled = false,
}: {
  enabled: boolean
  spellControlsEnabled?: boolean
}) {
  const kitLook = useKitStyle()
  // A tap on an action button restarts its gold rim flash (and a 8 ms buzz where the phone allows it). A capture listener, so it runs before any button's own
  // handler (they stop the event), and one listener serves every button.
  useEffect(() => {
    if (!enabled) return
    // One reset timer per button: a second tap cancels the first tap's timer, or it would strip the new flash 140 ms early.
    const timers = new Map<HTMLElement, number>()
    const flash = (event: PointerEvent) => {
      const button = (event.target as Element | null)?.closest?.('.mab') as HTMLButtonElement | null
      if (!button || button.disabled) return
      const pending = timers.get(button)
      if (pending !== undefined) window.clearTimeout(pending)
      button.removeAttribute('data-flash')
      void button.offsetWidth
      button.setAttribute('data-flash', '1')
      timers.set(button, window.setTimeout(() => { timers.delete(button); button.removeAttribute('data-flash') }, 440))
      try { navigator.vibrate?.(8) } catch {}
    }
    document.addEventListener('pointerdown', flash, true)
    return () => {
      document.removeEventListener('pointerdown', flash, true)
      timers.forEach((id, button) => { window.clearTimeout(id); button.removeAttribute('data-flash') })
      timers.clear()
    }
  }, [enabled])
  const setMove = useMobileControls(s => s.setMove)
  const setSprint = useMobileControls(s => s.setSprint)
  const setJump = useMobileControls(s => s.setJump)
  // Jump only where a walking frame takes it: the third-person body (not noclip, a focused panel, placement or paint).
  const walking = useInputManager(s => s.inputState === 'third-person')
  const setLookActive = useMobileControls(s => s.setLookActive)
  const reset = useMobileControls(s => s.reset)
  const [thumb, setThumb] = useState({ x: 0, y: 0 })
  const [objectAction, setObjectAction] = useState<string | null>(null)
  const [nearbyAction, setNearbyAction] = useState<{ id: string; kind: 'spatial'; label: string; disabled: boolean } | null>(null)
  const movePointerIdRef = useRef<number | null>(null)
  const moveCenterRef = useRef({ x: 0, y: 0 })
  const dashPointerId = useRef<number | null>(null)
  const jumpPointerId = useRef<number | null>(null)
  const shootPointerId = useRef<number | null>(null)
  const lookPointerRef = useRef<LookPointer | null>(null)
  const lookTouchesRef = useRef<Map<number, TouchPoint>>(new Map())
  const pinchRef = useRef<{ distance: number } | null>(null)
  // Draw on the canvas while the wand strip is open.
  const paintHeldActive = useOasisStore(s => s.paintHeldActive)
  const inFormWorld = useOasisStore(s => isGoogleFormWorldObjects(s.spatialWebObjects))
  const setLookSurface = useMobileControls(s => s.setLookSurface)
  const handlePointer = useRef<number | null>(null)
  const selectedSpellId = useOasisStore(s => s.selectedSpellId)
  const combatArmed = spellControlsEnabled && isCombatSpell(selectedSpellId)
  const canvasNeedsTouch = paintHeldActive

  useEffect(() => {
    if (!canvasNeedsTouch) return
    lookPointerRef.current = null
    lookTouchesRef.current.clear()
    pinchRef.current = null
    setLookActive(false)
  }, [canvasNeedsTouch, setLookActive])

  useEffect(() => {
    if (walking) return
    jumpPointerId.current = null
    setJump(false)
    useMobileControls.getState().clearJumpQueue()
  }, [setJump, walking])

  useEffect(() => {
    if (!enabled) {
      movePointerIdRef.current = null
      dashPointerId.current = null
      jumpPointerId.current = null
      reset()
      setThumb({ x: 0, y: 0 })
      setNearbyAction(null)
      setObjectAction(null)
    }
  }, [enabled, reset])

  useEffect(() => {
    if (!enabled) return

    const updateNearbyAction = () => {
      const pose = getPlayerAvatarPose()
      const state = useOasisStore.getState()
      const actorPosition = pose?.position ?? getCameraSnapshot()?.position ?? null
      setObjectAction(nearbyObjectAction(state, actorPosition)?.id ?? null)
      const nearest = findNearestSpatialWebObject(
        state.spatialWebObjects,
        actorPosition,
        state.transforms,
        SPATIAL_WEB_INTERACTION_RADIUS,
      )
      if (!nearest) {
        setNearbyAction(null)
        return
      }
      const action = spatialActionLabel(nearest)
      setNearbyAction({ id: nearest.id, kind: 'spatial', ...action })
    }

    updateNearbyAction()
    const timer = window.setInterval(updateNearbyAction, 160)
    return () => window.clearInterval(timer)
  }, [enabled])

  useEffect(() => {
    if (!enabled) return
    const canvas = document.querySelector('#uploader-canvas') as HTMLElement | null
    if (!canvas) return
    const previousTouchAction = canvas.style.touchAction
    const trackedTouches = lookTouchesRef.current
    canvas.style.touchAction = 'none'
    return () => {
      canvas.style.touchAction = previousTouchAction
      lookPointerRef.current = null
      trackedTouches.clear()
      pinchRef.current = null
      setLookActive(false)
    }
  }, [enabled, setLookActive])

  if (!enabled) return null

  const canLook = () => {
    const state = useInputManager.getState()
    if (state.inputState === 'paint' && state.can().mouseLook) return true
    return state.can().mouseLook && !state.hasActiveUILayer()
  }

  // TransformControls tests its handles on the same DOM surface before React's
  // bubbling handler. Only a hit owns the drag. Keep the tap target mounted so
  // its compatibility click cannot fall through to the background and deselect.
  const beginLook = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.dataset.transforming) {
      handlePointer.current = event.pointerId
      try { event.currentTarget.setPointerCapture(event.pointerId) } catch {}
      return
    }
    if (event.pointerType === 'mouse' || !canLook()) return
    event.preventDefault()
    event.stopPropagation()
    try { event.currentTarget.setPointerCapture(event.pointerId) } catch {}
    if (event.pointerType === 'touch') {
      lookTouchesRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
      const pinchDistance = firstTwoTouchDistance(lookTouchesRef.current)
      if (pinchDistance !== null) {
        pinchRef.current = { distance: pinchDistance }
        lookPointerRef.current = null
        setLookActive(false)
        return
      }
    }
    if (lookPointerRef.current) return
    const point = { x: event.clientX, y: event.clientY }
    lookPointerRef.current = { id: event.pointerId, start: point, last: point, dragged: false, downAt: event.timeStamp }
    setLookActive(true)
  }

  const updateLook = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'touch' && lookTouchesRef.current.has(event.pointerId)) {
      lookTouchesRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
      if (pinchRef.current) {
        event.preventDefault()
        event.stopPropagation()
        const nextDistance = firstTwoTouchDistance(lookTouchesRef.current)
        if (nextDistance !== null) {
          dispatchTpsZoomDelta((pinchRef.current.distance - nextDistance) * PINCH_ZOOM_SENSITIVITY)
          pinchRef.current = { distance: nextDistance }
        }
        return
      }
    }
    const active = lookPointerRef.current
    if (!active || active.id !== event.pointerId) return
    event.preventDefault()
    event.stopPropagation()

    if (!canLook()) {
      lookPointerRef.current = null
      setLookActive(false)
      return
    }

    const point = { x: event.clientX, y: event.clientY }
    active.dragged ||= Math.hypot(point.x - active.start.x, point.y - active.start.y) > LOOK_DEADZONE_PX
    if (active.dragged) {
      pushMouseLookDelta(
        (point.x - active.last.x) * MOBILE_LOOK_MULTIPLIER,
        (point.y - active.last.y) * MOBILE_LOOK_MULTIPLIER,
        event.timeStamp,
      )
      active.last = point
    }
  }

  const endLook = (event: ReactPointerEvent<HTMLDivElement>, tapAllowed: boolean) => {
    const active = lookPointerRef.current
    if (handlePointer.current === event.pointerId) {
      handlePointer.current = null
      return
    }
    const wasTrackedTouch = lookTouchesRef.current.delete(event.pointerId)
    if (lookTouchesRef.current.size < 2) pinchRef.current = null
    if (active?.id !== event.pointerId && !wasTrackedTouch) return
    event.preventDefault()
    event.stopPropagation()
    if (active?.id !== event.pointerId) return
    lookPointerRef.current = null
    setLookActive(false)
    if (!tapAllowed || active.dragged || !canLook() || shootPointerId.current !== null ||
      Math.hypot(event.clientX - active.start.x, event.clientY - active.start.y) > LOOK_DEADZONE_PX) return

    // The first-minute guide casts through the crosshair. Only ordinary taps aim at the finger.
    if (firstMinuteTapsCast() && firstMinuteEnabled()) {
      if (event.timeStamp - active.downAt <= FIRST_MINUTE_TAP_MS) window.dispatchEvent(new CustomEvent('oasis:cast-firebolt'))
      return
    }
    const detail = { clientX: event.clientX, clientY: event.clientY }
    if (combatArmed) {
      fireMobileSpell(selectedSpellId, detail)
    } else if (!spellControlsEnabled) {
      window.dispatchEvent(new CustomEvent('oasis:select-at-crosshair', { detail }))
    }
  }

  const pressMovement = (
    event: ReactPointerEvent<HTMLButtonElement>,
    owner: { current: number | null },
    setHeld: (held: boolean) => void,
  ) => {
    event.preventDefault()
    event.stopPropagation()
    if (owner.current !== null) return
    owner.current = event.pointerId
    event.currentTarget.setPointerCapture(event.pointerId)
    setHeld(true)
  }

  const releaseMovement = (
    event: ReactPointerEvent<HTMLButtonElement>,
    owner: { current: number | null },
    setHeld: (held: boolean) => void,
  ) => {
    if (owner.current !== event.pointerId) return
    owner.current = null
    setHeld(false)
  }

  const updateMove = (clientX: number, clientY: number) => {
    const dx = clientX - moveCenterRef.current.x
    const dy = clientY - moveCenterRef.current.y
    const length = Math.hypot(dx, dy)
    const ratio = length > PAD_RADIUS ? PAD_RADIUS / length : 1
    const x = dx * ratio
    const y = dy * ratio
    setThumb({ x, y })
    setMove(clamp(x / PAD_RADIUS, -1, 1), clamp(-y / PAD_RADIUS, -1, 1))
  }

  const resetMove = () => {
    movePointerIdRef.current = null
    setThumb({ x: 0, y: 0 })
    setMove(0, 0)
  }

  const endMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (movePointerIdRef.current !== event.pointerId) return
    event.preventDefault()
    event.stopPropagation()
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
    } catch {}
    resetMove()
  }

  return (
    <div data-kit-style={kitLook} className="pointer-events-none fixed inset-0 z-[calc(var(--z-hud)_+_10)] touch-none select-none">
      <style>{ACTION_BUTTON_CSS}</style>
      {/* Full-canvas look surface — covers the entire viewport so any finger
          drag rotates the camera (mobile feel). Joystick + action buttons are
          siblings later in DOM order with their own pointer-events-auto, so
          they sit ABOVE this overlay and keep working. Only the drawing wand needs the canvas itself. */}
      <div
        aria-hidden="true"
        ref={setLookSurface}
        data-look-surface=""
        onPointerDownCapture={event => {
          if (handlePointer.current !== null) {
            event.stopPropagation()
          } else if (lookTouchesRef.current.size > 0) {
            // A second camera finger pinches even if it lands on a handle.
            beginLook(event)
          }
        }}
        onClick={event => event.stopPropagation()}
        className={`absolute inset-0 touch-none ${canvasNeedsTouch ? 'pointer-events-none' : 'pointer-events-auto'}`}
        onPointerDown={beginLook}
        onPointerMove={updateLook}
        onPointerUp={event => endLook(event, true)}
        onPointerCancel={event => endLook(event, false)}
        onLostPointerCapture={event => endLook(event, false)}
      />

      <div
        data-mobile-joystick=""
        className="pointer-events-auto absolute bottom-[calc(1.5rem+var(--oasis-dock-h,0px))] left-5 h-28 w-28 touch-none rounded-full border border-cyan-200/24 bg-black/35 shadow-[0_0_30px_rgba(34,211,238,0.16)] backdrop-blur-sm"
        onPointerDown={event => {
          event.preventDefault()
          event.stopPropagation()
          movePointerIdRef.current = event.pointerId
          const rect = event.currentTarget.getBoundingClientRect()
          moveCenterRef.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
          event.currentTarget.setPointerCapture(event.pointerId)
          updateMove(event.clientX, event.clientY)
        }}
        onPointerMove={event => {
          if (movePointerIdRef.current !== event.pointerId) return
          event.preventDefault()
          event.stopPropagation()
          updateMove(event.clientX, event.clientY)
        }}
        onPointerUp={endMove}
        onPointerCancel={endMove}
        // The stick lost its finger some other way (an overlay, the page losing the focus): it stops, not walks on.
        onLostPointerCapture={event => { if (movePointerIdRef.current === event.pointerId) resetMove() }}
      >
        <div className="absolute inset-4 rounded-full border border-white/12" />
        <div
          className="absolute left-1/2 top-1/2 h-11 w-11 -translate-x-1/2 -translate-y-1/2 rounded-full border border-cyan-100/40 bg-cyan-200/18 shadow-[0_0_22px_rgba(125,211,252,0.28)]"
          style={{ transform: `translate(calc(-50% + ${thumb.x}px), calc(-50% + ${thumb.y}px))` }}
        />
      </div>

      <div data-mobile-stack="" className="pointer-events-none absolute bottom-[calc(1.75rem+var(--oasis-dock-h,0px))] right-5 flex flex-col items-end gap-2 [&_button]:pointer-events-auto">
        {/* A slot of the right column just above Jump and Dash is reserved for the Emote/Dance button (Animator), so nothing sits on the Jump/Dash row.
            An empty slot takes no room. (Chat is a rail button now, under Character.) */}
        <MobileFocusAgentButton />
        {spellControlsEnabled && <MobileManaButton />}
        {objectAction && !paintHeldActive && (
          <button type="button" className="mab h-11 min-w-24 touch-none px-4" data-mab="blue" data-mobile-interact="" onClick={() => {
            const state = useOasisStore.getState()
            const position = getPlayerAvatarPose()?.position ?? getCameraSnapshot()?.position ?? null
            if (nearbyObjectAction(state, position)?.id === objectAction) void state.interactObject(objectAction)
          }}>Interact</button>
        )}
        <MobilePrimaryActionButton nearbyAction={nearbyAction} combatArmed={combatArmed} selectedSpellId={selectedSpellId} shootPointerId={shootPointerId} />
        <div data-mobile-emote-slot="" className="flex justify-end empty:hidden">
          {/* No Dance in a form hall: the same gate as the desktop button in Scene.tsx (Merge Kid, 14 Dec). */}
          {!inFormWorld && <EmoteDanceButton variant="mobile" />}
        </div>
        <div className="flex items-end gap-2">
          {walking && (
            <button
              type="button"
              data-mobile-jump=""
              className="mab h-12 min-w-[72px] touch-none px-3" data-mab="green"
              onPointerDown={event => pressMovement(event, jumpPointerId, setJump)}
              onPointerUp={event => releaseMovement(event, jumpPointerId, setJump)}
              onPointerCancel={event => releaseMovement(event, jumpPointerId, setJump)}
              onLostPointerCapture={event => releaseMovement(event, jumpPointerId, setJump)}
            >
              Jump
            </button>
          )}
          <button
            type="button"
            data-mobile-dash=""
            className="mab h-16 min-w-[88px] touch-none px-3" data-mab="ember" data-mab-big=""
            onPointerDown={event => pressMovement(event, dashPointerId, setSprint)}
            onPointerUp={event => releaseMovement(event, dashPointerId, setSprint)}
            onPointerCancel={event => releaseMovement(event, dashPointerId, setSprint)}
            onLostPointerCapture={event => releaseMovement(event, dashPointerId, setSprint)}
          >
            Dash
          </button>
        </div>
      </div>

      {/* ─═̷─ ESC button: bottom-center, just left of the mana cluster.
          Visible ONLY when in a focus-trap (agent-focus / ui-focused).
          Pinned bottom-6 so it sits above the WASD ring but below the
          HUD on mobile — keeps the rest of the UI completely calm
          until it's needed. ─═̷─ */}
      <div className="pointer-events-auto absolute bottom-[calc(1.75rem+var(--oasis-dock-h,0px))] left-1/2 -translate-x-1/2 touch-none">
        <MobileEscButton />
      </div>

      {!spellControlsEnabled && <MobileTransformHotbar />}
      <MobileFullscreenPrompt />
    </div>
  )
}

/** The phone's action buttons (Jump, Dash, Place / Fire, Focus, Mana, Esc, Interact) as Forged plates, one family with the rail (Hipster, 14 Dec: Jump,
 *  Dash and Place "look shitty"). A tap squashes the plate and springs it back with an overshoot (the `scale` property, so it composes with Place's pulse) and
 *  throws one gold rim outwards (data-flash, set on pointerdown by the listener in MobileOasisControls). Other kit styles keep a plain dark button in the plate's colour. */
const ACTION_BUTTON_CSS = `
.mab { position: relative; display: inline-flex; align-items: center; justify-content: center; border: 2px solid var(--mab-accent); border-radius: 10px; background: rgba(8,8,12,0.72); color: var(--mab-accent); font-size: 11px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; -webkit-tap-highlight-color: transparent; transition: scale 160ms cubic-bezier(0.2, 0.9, 0.3, 1.5), filter 140ms ease-out; }
.mab:active:not(:disabled) { scale: 0.9; transition-duration: 70ms; }
.mab:disabled { opacity: 0.45; filter: grayscale(0.7); }
.mab::after { content: ''; position: absolute; inset: -3px; border: 2px solid #ffe08a; border-radius: 12px; opacity: 0; pointer-events: none; }
.mab[data-flash]::after { animation: oasisMabRim 420ms ease-out; }
@keyframes oasisMabRim { 0% { opacity: 0.95; transform: scale(0.97); box-shadow: 0 0 12px 2px rgba(255,224,138,0.8); } 100% { opacity: 0; transform: scale(1.32, 1.5); box-shadow: 0 0 0 0 rgba(255,224,138,0); } }
[data-mab="gold"] { --mab-accent: #f5c96a; --mab-plate: url(/ui/rail/plate-gold.png); }
[data-mab="ember"] { --mab-accent: #fb923c; --mab-plate: url(/ui/rail/plate-ember.png); }
[data-mab="green"] { --mab-accent: #6ee7b7; --mab-plate: url(/ui/rail/plate-green.png); }
[data-mab="red"] { --mab-accent: #fda4af; --mab-plate: url(/ui/rail/plate-red.png); }
[data-mab="blue"] { --mab-accent: #7dd3fc; --mab-plate: url(/ui/rail/plate-blue.png); }
[data-mab="violet"] { --mab-accent: #c4b5fd; --mab-plate: url(/ui/rail/plate-violet.png); }
[data-mab="silver"] { --mab-accent: #e2e8f0; --mab-plate: url(/ui/rail/plate-silver.png); }
[data-kit-style="forged"] .mab { border: 0; border-radius: 4px; background: var(--mab-plate) center / 100% 100% no-repeat; color: #f1dca8; font-family: var(--font-cinzel), 'Palatino Linotype', Palatino, Georgia, serif; font-weight: 700; text-shadow: 0 1px 0 rgba(0,0,0,0.95), 0 0 6px rgba(0,0,0,0.8); filter: drop-shadow(0 4px 6px rgba(0,0,0,0.55)); }
[data-kit-style="forged"] .mab::after { border-radius: 6px; }
[data-kit-style="forged"] .mab[data-mab-big] { font-size: 13px; }
@media (max-height: 480px) and (pointer: coarse) { .mab[data-mab-big] { height: 52px; } }
@media (prefers-reduced-motion: reduce) { .mab { transition: none; animation: none !important; } .mab:active:not(:disabled) { scale: none; } .mab[data-flash]::after { animation: none; } }
`

function isCombatSpell(id: SpellId | null): boolean {
  // The Sky Leap is armed but is no weapon: the Fire button stays out of it (the Jump button, pressed in the air, leaps).
  return id !== null && id !== 'sky-leap' && SPELL_DEFS[id]?.category === 'combat'
}

// ─═̷─═̷─🖱─═̷─═̷─{ MOBILE PRIMARY-ACTION BUTTON — the touch equivalent of LMB }─═̷─═̷─🖱─═̷─═̷─
//
// The bottom-right button appears only when there is a world action.
// Placement is the exception: it dispatches an explicit crosshair event so
// mobile PLACE cannot be dropped by a missed invisible-plane raycast.
//
// Label morphs based on context (PLACE / FIRE / SELECT / spatial-web
// custom). Spatial-web interactions also fire by proximity rather than aim,
// so when a nearbyAction is present we call the store helper directly.
//
// Pro-studio precedent: Unity/Unreal/Godot input systems all abstract input
// source from action. This is the minimal-refactor equivalent.
// ─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─

function MobileFullscreenPrompt() {
  // A small "Fullscreen" plate in the top-right corner, the exact mirror of the Menu plate (same 8 px from the top and the edge, the same height), whenever the
  // page is not fullscreen (the owner, 14 Dec, real phone: it sat 80-100 px too low, under the quest card, and did not come back after a rotation). Gone while
  // fullscreen; back, with a few gold pulses to invite a tap, when the browser leaves it (also after a rotation, which can leave fullscreen without an event).
  const [canGo, setCanGo] = useState(false)
  const [full, setFull] = useState(false)
  const [failed, setFailed] = useState(false)
  const [shown, setShown] = useState(0)
  const barUp = useOasisStore(s => Boolean(s.selectedObjectId) && !(s.isViewMode && !s.isViewModeEditable))

  useEffect(() => {
    if (!isProbablyMobileDevice() || !canRequestFullscreen()) return
    setCanGo(true)
    const sync = () => setFull(isFullscreenActive())
    sync()
    document.addEventListener('fullscreenchange', sync)
    document.addEventListener('webkitfullscreenchange', sync)
    window.addEventListener('resize', sync)
    window.addEventListener('orientationchange', sync)
    return () => {
      document.removeEventListener('fullscreenchange', sync)
      document.removeEventListener('webkitfullscreenchange', sync)
      window.removeEventListener('resize', sync)
      window.removeEventListener('orientationchange', sync)
    }
  }, [])

  const visible = canGo && !full && !barUp
  // Each time it comes back it pulses again: the key restarts the CSS animation.
  useEffect(() => { if (visible) setShown(n => n + 1) }, [visible])

  if (!visible) return null

  return (
    <>
      <style>{FULLSCREEN_CHIP_CSS}</style>
      <KitChip
        key={shown}
        data-mobile-fullscreen=""
        className="pointer-events-auto absolute touch-none"
        style={{ justifyContent: 'center', minWidth: 58, fontSize: 11.5, padding: '4px 8px' }}
        title={failed ? 'Your browser blocked fullscreen' : 'Fullscreen'}
        // A click, not a pointerdown: a touch gains the page's activation at its release, and fullscreen needs it (the HTML spec's
        // activation-triggering events; Merge Kid, 13 Dec: a first tap could fail). requestOasisFullscreen runs inside this gesture.
        onClick={async () => {
          const ok = await requestOasisFullscreen()
          setFailed(!(ok || isFullscreenActive()))
          setFull(isFullscreenActive())
        }}
      >
        {failed ? 'Blocked' : 'Fullscreen'}
      </KitChip>
    </>
  )
}

/** The Fullscreen plate: the Menu plate's top (8 px) and height mirrored to the right edge, with a short gold pulse whenever it appears (cheap: one box-shadow). */
const FULLSCREEN_CHIP_CSS = `
[data-mobile-fullscreen] { top: 8px; right: 8px; min-height: 44px !important; animation: oasisFullscreenPulse 1.5s ease-in-out 4; }
/* The rail sits 16 px in from the corner above 700 px wide (8 px below it, and 8 px in a short touch landscape of any width, set after this); the chip mirrors it. */
@media (min-width: 701px) { [data-mobile-fullscreen] { top: 16px; right: 16px; } }
@media (max-height: 480px) and (pointer: coarse) { [data-mobile-fullscreen] { top: 8px; right: 8px; min-height: var(--rail-plate-h, 34px) !important; height: var(--rail-plate-h, 34px) !important; padding-top: 0 !important; padding-bottom: 0 !important; } }
@keyframes oasisFullscreenPulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(245,201,106,0); } 50% { box-shadow: 0 0 14px 3px rgba(245,201,106,0.75); } }
@media (prefers-reduced-motion: reduce) { [data-mobile-fullscreen] { animation: none; } }
`

function fireMobileSpell(spell: SpellId | null, point?: { clientX: number; clientY: number }) {
  if (spell === 'kick' || spell === 'punch') {
    window.dispatchEvent(new CustomEvent('oasis:melee', { detail: { spell } }))
    return
  }
  // A scene tap aims through its own location. The dedicated button uses the crosshair.
  const eventName = spell === 'machine-gun' ? 'oasis:fire-machine-gun' : 'oasis:cast-firebolt'
  window.dispatchEvent(new CustomEvent(eventName, { detail: { point } }))
}

function MobilePrimaryActionButton({
  nearbyAction,
  combatArmed,
  selectedSpellId,
  shootPointerId,
}: {
  nearbyAction: { id: string; kind: 'spatial'; label: string; disabled: boolean } | null
  combatArmed: boolean
  selectedSpellId: SpellId | null
  shootPointerId: { current: number | null }
}) {
  const placementPending = useOasisStore(s => s.placementPending)
  const paintMode = useOasisStore(s => s.paintMode)
  const terrainBrushPanelOpen = useOasisStore(s => s.terrainBrushPanelOpen)
  const terrainBrushMode = useOasisStore(s => s.terrainBrushMode)
  const terrainBrushDirection = useOasisStore(s => s.terrainBrushDirection)
  // Village profile: next to an agent the button talks to it (always null outside the village).
  const villageTalkReady = useOasisStore(s => Boolean(s.agentEngine.nearbyAgentId && !s.agentEngine.focusedAgentId))
  const brushStrokeTimerRef = useRef<number | null>(null)

  const stopBrushStroke = useCallback((eventName?: string) => {
    if (brushStrokeTimerRef.current !== null) {
      window.clearInterval(brushStrokeTimerRef.current)
      brushStrokeTimerRef.current = null
    }
    if (eventName) {
      window.dispatchEvent(new CustomEvent(eventName, { detail: { phase: 'end' } }))
    }
  }, [])

  useEffect(() => () => stopBrushStroke(), [stopBrushStroke])

  // Compute label + tone + handler from current context.
  let label: string
  let tone: 'amber-pulse' | 'rose' | 'cyan' | 'emerald'
  let disabled = false
  let onTap: () => void
  let strokeEventName: string | null = null
  const holdTrigger = !placementPending && combatArmed && selectedSpellId === 'machine-gun'
  const releaseTrigger = useCallback((pointerId: number) => {
    if (shootPointerId.current !== pointerId) return
    shootPointerId.current = null
    setGunTrigger(false, pointerId)
  }, [shootPointerId])

  useEffect(() => {
    if (!holdTrigger) return
    return () => {
      if (shootPointerId.current !== null) releaseTrigger(shootPointerId.current)
    }
  }, [holdTrigger, releaseTrigger, shootPointerId])

  if (placementPending) {
    label = 'Place'
    tone = 'amber-pulse'
    onTap = () => {
      window.dispatchEvent(new CustomEvent('oasis:place-at-crosshair'))
    }
  } else if (combatArmed) {
    label = selectedSpellId === 'kick' || selectedSpellId === 'punch' ? SPELL_DEFS[selectedSpellId].name : 'Shoot'
    tone = 'rose'
    onTap = () => fireMobileSpell(selectedSpellId)
  } else if (nearbyAction) {
    label = nearbyAction.label
    tone = 'cyan'
    disabled = nearbyAction.disabled
    onTap = () => {
      if (nearbyAction.disabled) return
      void useOasisStore.getState().interactSpatialWebObject(nearbyAction.id, 'press')
    }
  } else if (villageTalkReady) {
    label = 'Talk'
    tone = 'cyan'
    onTap = () => { window.dispatchEvent(new CustomEvent('oasis:village-talk')) }
  } else if (terrainBrushPanelOpen && terrainBrushMode === 'sculpt') {
    label = terrainBrushDirection === 'down' ? 'Lower' : 'Raise'
    tone = 'emerald'
    strokeEventName = 'oasis:terrain-brush-at-crosshair'
    onTap = () => { window.dispatchEvent(new CustomEvent('oasis:terrain-brush-at-crosshair', { detail: { phase: 'start' } })) }
  } else if (paintMode) {
    label = 'Paint'
    tone = 'emerald'
    strokeEventName = 'oasis:paint-at-crosshair'
    onTap = () => { window.dispatchEvent(new CustomEvent('oasis:paint-at-crosshair', { detail: { phase: 'start' } })) }
  } else {
    return null
  }

  // The one primary button wears a plate by what it does: gold Place (it pulses), red Fire, blue for a world action or Talk, green for the brush.
  const plateOf: Record<typeof tone, string> = { 'amber-pulse': 'gold', rose: 'red', cyan: 'blue', emerald: 'green' }

  return (
    <>
      <style>{`
        @keyframes oasisPrimaryActionPulse {
          0%, 100% { filter: drop-shadow(0 0 5px rgba(251,191,36,0.55)) drop-shadow(0 4px 6px rgba(0,0,0,0.55)); transform: scale(1); }
          50%      { filter: drop-shadow(0 0 15px rgba(251,191,36,0.95)) drop-shadow(0 4px 6px rgba(0,0,0,0.55)) brightness(1.15); transform: scale(1.04); }
        }
      `}</style>
      <button
        type="button"
        disabled={disabled}
        className="mab h-12 min-w-[88px] touch-none px-3"
        data-mab={plateOf[tone]}
        style={tone === 'amber-pulse' ? { animation: 'oasisPrimaryActionPulse 1400ms ease-in-out infinite' } : undefined}
        onPointerDown={event => {
          event.preventDefault()
          event.stopPropagation()
          if (holdTrigger) {
            if (shootPointerId.current !== null) return
            event.currentTarget.setPointerCapture(event.pointerId)
            shootPointerId.current = event.pointerId
            setGunTrigger(true, event.pointerId)
            return
          }
          if (strokeEventName) {
            try { event.currentTarget.setPointerCapture(event.pointerId) } catch {}
            stopBrushStroke()
            window.dispatchEvent(new CustomEvent(strokeEventName, { detail: { phase: 'start' } }))
            brushStrokeTimerRef.current = window.setInterval(() => {
              window.dispatchEvent(new CustomEvent(strokeEventName, { detail: { phase: 'move' } }))
            }, 70)
            return
          }
          onTap()
        }}
        onPointerUp={event => {
          releaseTrigger(event.pointerId)
          if (!strokeEventName) return
          event.preventDefault()
          event.stopPropagation()
          try {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              event.currentTarget.releasePointerCapture(event.pointerId)
            }
          } catch {}
          stopBrushStroke(strokeEventName)
        }}
        onPointerCancel={event => {
          releaseTrigger(event.pointerId)
          if (!strokeEventName) return
          event.preventDefault()
          event.stopPropagation()
          stopBrushStroke(strokeEventName)
        }}
        onLostPointerCapture={event => releaseTrigger(event.pointerId)}
      >
        {label}
      </button>
    </>
  )
}

// ─═̷─═̷─🛠─═̷─═̷─{ MOBILE TRANSFORM HOTBAR — R/T/Y on selected objects }─═̷─═̷─🛠─═̷─═̷─
//
// Desktop has R/T/Y keys (`setTransformMode` in WorldObjects). On mobile
// there's no keyboard, so this hotbar appears at top-center whenever
// `selectedObjectId` is set, exposing the same three modes plus a quick
// deselect. Active mode is highlighted; tap to switch.
//
// Hidden on read-only worlds since transforms are write operations.
// ─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─

function MobileFocusAgentButton() {
  const focusableAgentWindowCount = useOasisStore(s => {
    const viewerUserId = getViewerUserIdClient()
    return s.placedAgentWindows.filter(window =>
      s.behaviors[window.id]?.visible !== false
      && canFocusAgentWindowOnMobile(window, viewerUserId)
    ).length
  })
  if (focusableAgentWindowCount === 0) return null

  return (
    <button
      type="button"
      className="mab h-11 min-w-28 touch-none px-4" data-mab="violet"
      onPointerDown={event => {
        event.preventDefault()
        event.stopPropagation()
        useOasisStore.getState().navigateAgentWindow(1)
      }}
      aria-label="Focus next agent window"
    >
      Focus
    </button>
  )
}

/**
 * The top of the top-right corner on a phone: 8 px (or the safe area), or just under the first-quests card and the health and mana
 * while they are up (the card runs from the rail across to the right edge; the vitals sit top centre: Merge Kid, 13 Dec). Watched only while `watch` is true.
 */
function useCornerTop(watch: boolean): string {
  const [under, setUnder] = useState(0)
  useEffect(() => {
    if (!watch) { setUnder(0); return }
    const read = () => {
      // What hangs at the top of the screen: the quest card and, on a phone, the health and mana (bottom of the screen on a wide one).
      let bottom = 0
      for (const selector of ['[data-first-quests]', '[data-vitals-hud]']) {
        const rect = (document.querySelector(selector) as HTMLElement | null)?.getBoundingClientRect()
        if (rect && rect.height > 0 && rect.top < 140) bottom = Math.max(bottom, Math.round(rect.bottom))
      }
      setUnder(prev => prev === bottom ? prev : bottom)
    }
    read()
    const timer = window.setInterval(read, 250)
    return () => window.clearInterval(timer)
  }, [watch])
  return under > 0 ? `${under + 6}px` : 'max(8px, env(safe-area-inset-top))'
}

function MobileTransformHotbar() {
  const selectedObjectId = useOasisStore(s => s.selectedObjectId)
  const transformMode = useOasisStore(s => s.transformMode)
  const setTransformMode = useOasisStore(s => s.setTransformMode)
  const selectObject = useOasisStore(s => s.selectObject)
  const setInspectedObject = useOasisStore(s => s.setInspectedObject)
  const isReadOnly = useOasisStore(s => s.isViewMode && !s.isViewModeEditable)
  const cornerTop = useCornerTop(Boolean(selectedObjectId) && !isReadOnly)

  if (!selectedObjectId || isReadOnly) return null

  // The selected object's tools: two rows of three kit plates (Move / Rotate / Scale, Inspect / Delete / Done), hung from
  // the top-right corner (left of the Dash column on a short landscape screen) so a short landscape phone (or a tall address bar) never pushes Done off the screen. The old column
  // of six 44 px glass buttons was 300 px tall (Hipster, 13 Dec: "huge and unstyled", Drop out of reach in landscape).
  const modes: { mode: 'translate' | 'rotate' | 'scale'; label: string }[] = [
    { mode: 'translate', label: 'Move' },
    { mode: 'rotate',    label: 'Rotate' },
    { mode: 'scale',     label: 'Scale' },
  ]
  const press = (action: () => void) => (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault()
    event.stopPropagation()
    action()
  }

  return (
    <div
      data-mobile-transform-bar=""
      className="pointer-events-auto absolute right-2 [@media(max-height:480px)_and_(pointer:coarse)]:right-[148px] grid touch-none grid-cols-3 gap-1"
      style={{ top: cornerTop }}
    >
      {modes.map(({ mode, label }) => (
        <KitChip
          key={mode}
          pressed={transformMode === mode}
          className="mtb-chip"
          style={MOBILE_BAR_CHIP}
          onPointerDown={press(() => setTransformMode(mode))}
        >
          {label}
        </KitChip>
      ))}
      <KitChip
        className="mtb-chip"
        style={MOBILE_BAR_CHIP}
        aria-label="Open selected object inspector"
        onPointerDown={press(() => setInspectedObject(selectedObjectId))}
      >
        Inspect
      </KitChip>
      <KitChip
        tone="danger"
        className="mtb-chip"
        style={MOBILE_BAR_CHIP}
        aria-label="Delete selected object"
        onPointerDown={press(() => dispatch({ type: 'DELETE_OBJECT', payload: { id: selectedObjectId } }))}
      >
        Delete
      </KitChip>
      <KitChip
        className="mtb-chip"
        style={MOBILE_BAR_CHIP}
        aria-label="Done"
        onPointerDown={press(() => selectObject(null))}
      >
        Done
      </KitChip>
    </div>
  )
}

/** A kit chip made finger-sized: 36 px tall, 58 px wide, the word centred. */
const MOBILE_BAR_CHIP: CSSProperties = { minHeight: 36, minWidth: 58, justifyContent: 'center', fontSize: 11.5, padding: '4px 8px' }

// ─═̷─🚪─═̷─{ MOBILE ESC BUTTON — the only way out of focus-traps on phone }─═̷─🚪─═̷─
//
// Desktop has Escape. Mobile has nothing — when a player hits F to talk to
// Merlin or wanders into pointer-locked agent-focus, there's literally no
// way back to the world. This button appears ONLY when input is in a
// trap state (`agent-focus` or `ui-focused`), pinned to the bottom-center
// column where thumbs can find it instantly. Tap → handleEscape() →
// restored to whichever camera mode you came from. Hidden otherwise so it
// doesn't clutter the normal control rail.
// ─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─═̷─

function MobileEscButton() {
  const inputState = useInputManager(s => s.inputState)
  const paintMode = useOasisStore(s => s.paintMode)
  const placementPending = useOasisStore(s => s.placementPending)
  const isTrapped = inputState === 'agent-focus' || inputState === 'ui-focused' || inputState === 'paint' || inputState === 'placement' || paintMode || Boolean(placementPending)

  if (!isTrapped) return null

  return (
    <button
      type="button"
      className="mab h-11 min-w-24 touch-none px-4" data-mab="red"
      onPointerDown={event => {
        event.preventDefault()
        event.stopPropagation()
        const store = useOasisStore.getState()
        if (store.paintMode) {
          store.exitPaintMode()
          store.setTerrainBrushPanelOpen(false)
          return
        }
        if (useInputManager.getState().inputState === 'paint') {
          store.setTerrainBrushPanelOpen(false)
          useInputManager.getState().handleEscape()
          return
        }
        if (store.placementPending) {
          store.cancelPlacement()
          return
        }
        useInputManager.getState().handleEscape()
      }}
      aria-label="Escape focus / agent lock"
    >
      Esc
    </button>
  )
}

type MobileManaSource = {
  mana?: unknown
  maxMana?: unknown
  stats?: { maxMana?: unknown } | null
  playerStats?: { maxMana?: unknown } | null
}

function canRechargeMana(source: MobileManaSource | null | undefined): boolean {
  const stats = source?.stats || source?.playerStats || {}
  const maxMana = Math.max(1, finiteNumber(source?.maxMana ?? stats.maxMana, PLAYER_BASE_STATS.mana))
  const mana = Math.max(0, Math.min(maxMana, finiteNumber(source?.mana, maxMana)))
  return mana < maxMana
}

function MobileManaButton() {
  const [visible, setVisible] = useState(false)
  const stop = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('oasis:mana-recharge-stop'))
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    const apply = (source: MobileManaSource | null | undefined) => {
      if (!cancelled) setVisible(canRechargeMana(source))
    }
    readProfile<MobileManaSource>()
      .then(apply)
      .catch(() => {})
    const onVitals = (event: Event) => apply((event as CustomEvent<MobileManaSource>).detail)
    window.addEventListener('oasis:player-vitals', onVitals)
    return () => {
      cancelled = true
      window.removeEventListener('oasis:player-vitals', onVitals)
      stop()
    }
  }, [stop])

  useEffect(() => {
    if (!visible) stop()
  }, [stop, visible])

  if (!visible) return null

  return (
    <button
      type="button"
      className="mab h-11 min-w-24 touch-none px-4" data-mab="blue"
      onPointerDown={event => {
        event.preventDefault()
        event.stopPropagation()
        try { event.currentTarget.setPointerCapture(event.pointerId) } catch {}
        window.dispatchEvent(new CustomEvent('oasis:mana-recharge-start'))
      }}
      onPointerUp={event => {
        event.preventDefault()
        event.stopPropagation()
        try {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId)
          }
        } catch {}
        stop()
      }}
      onPointerCancel={event => {
        event.preventDefault()
        event.stopPropagation()
        stop()
      }}
    >
      Mana
    </button>
  )
}
