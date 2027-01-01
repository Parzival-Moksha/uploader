'use client'

// The main menu: Escape (when nothing else is open) lays it over the live world, which is dimmed
// and blurred behind it while the camera drifts (GameMenuCameraDrift, inside the Canvas).
// Six tiles in the middle 60% of the screen, the title above. The rail and the HUD stay above the
// dimming and stay clickable: using one of them closes the menu.
//
// Cost: nothing while closed (this component renders null and only holds three listeners). While
// open, one requestAnimationFrame loop moves the tiles, and it stops whenever they are at rest.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useInputManager } from '@/lib/input-manager'
import { useOasisStore } from '@/store/oasisStore'
import { openMindcraft } from '@/components/village/MindcraftView'
import { openBooks } from '@/components/books/open-books'
import { openCharacter } from '@/components/village/character-store'
import { INTRO_EMBLEM_SIZE, menuEmblemUrl } from '@/components/forge/splash/intro-overlay'
import { useGameMenu } from '@/lib/game-menu/menu-store'
import { getSelectedVillageAgent, selectVillageAgent } from '@/lib/village/agent-selection'
import { menuShouldOpenOnEscape } from '@/lib/game-menu/menu-escape'
import { menuLayout, type MenuRect } from '@/lib/game-menu/menu-layout'
import { playMenuSound } from '@/lib/game-menu/menu-sounds'
import {
  feelStyle,
  followTilt,
  releaseTile,
  restingTile,
  stepSpring,
  stepTile,
  tapTile,
  tileAtRest,
  tileTransform,
  type Spring,
  type TileInput,
  type TileMotion,
} from '@/lib/game-menu/menu-feel'
import { GameMenuTileArt, HOSTED_MENU_TILES, MENU_TILES, menuTilePainting as tilePainting, type MenuTileId } from './GameMenuTileArt'
import { showOwnOasisNote } from '@/components/forge/full-oasis-note'
import { controlCode, keyShort, matchesControl } from '@/lib/controls/keybindings'
import { startFilmMode } from '@/lib/film-mode-start'
import { useIsHostedOasis } from '@/lib/oasis-mode-client'
import { isProbablyMobileDevice } from '@/lib/mobile-controls'
import { GLASS_DISPLAY_STACK, GLASS_FONT_STACK } from '@/components/ui-kit/theme-tokens'
import { PooledImage, keepImagesAfterWalkable } from '@/lib/ui-kit/image-pool'

/** The slabs' depth, a share of their width (the owner, 24 Nov: "like 20% as deep as they are large"). */
const TILE_DEPTH = 0.2
import { ServicesLights } from '@/components/village/ServicesLights'
import { requestConfigTab } from '@/components/forge/config/config-tab-request'
import { useLayer } from '@/lib/ui-kit/layers'
import { usePhoneFullPanel } from '@/lib/phone-panel-lock'
import { KitButton, KitPanel, KitTextField, useKitStyle } from '@/components/ui-kit'
import { openOnlineWorlds, useOnlineUI } from '../online/online-ui'
import { isSlideDeckWorld, worldSettled } from '@/lib/presentation-mode'
import { isPowerpointSite } from '@/lib/powerpoint-host'
import { INVITE_AGENT_LINE, INVITE_LINK } from '@/lib/game-menu/invite-text'
import { sheetFrame } from '@/lib/game-menu/sheet-frame'
import { useKeyboardInset } from '@/lib/keyboard-inset'

export const OPEN_PROFILE_EVENT = 'oasis:open-profile'
export const OPEN_CONFIG_EVENT = 'oasis:open-config'
export const OPEN_HELP_EVENT = 'oasis:open-help'

// ── Escape, and Escape out of mouse-look ──────────────────────────────────────────────────────

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el || !el.tagName) return false
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable
}

const NOT_TEXT = new Set(['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file', 'image'])
/** Somewhere letters go: a text box, a text area, an editable field (sliders and checkboxes are not). */
export function isWritingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el || !el.tagName) return false
  if (el.isContentEditable || el.tagName === 'TEXTAREA') return true
  if (el.tagName === 'INPUT') return !NOT_TEXT.has(((el as HTMLInputElement).type || 'text').toLowerCase())
  return false
}

function useMenuTriggers() {
  useEffect(() => {
    let lastInputChangeAt = 0
    let lastProgrammaticUnlockAt = 0
    let pending: { event: KeyboardEvent; reachedBubble: boolean } | null = null
    // When mouse-look last ended (an Escape right after it is still the one that freed the mouse).
    let lastUnlockAt = -Infinity

    const stopWatching = useInputManager.subscribe((state, prev) => {
      if (state.inputState !== prev.inputState || state._uiLayerStack !== prev._uiLayerStack) lastInputChangeAt = performance.now()
    })

    // Tell an Escape-made pointer unlock (the browser's own, no call) from one the Oasis asked for.
    const originalExit = document.exitPointerLock
    const stampedExit = function (this: Document) {
      lastProgrammaticUnlockAt = performance.now()
      return originalExit.call(document)
    }
    document.exitPointerLock = stampedExit

    const nothingOpen = () => {
      const input = useInputManager.getState()
      const store = useOasisStore.getState()
      return {
        inputState: input.inputState,
        uiLayers: input._uiLayerStack.length,
        selectedObject: Boolean(store.selectedObjectId),
        agentOpen: Boolean(store.agentEngine?.focusedAgentId),
        panels: document.querySelectorAll('[data-ui-panel]').length,
      }
    }

    const onKeyCapture = (event: KeyboardEvent) => {
      if (matchesControl(event.code, 'menu') && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
        if (isWritingTarget(event.target) || isWritingTarget(document.activeElement)) return
        const wasLocked = useInputManager.getState().pointerLocked
        // Honor shortcuts that another panel already handled.
        window.setTimeout(() => {
          if (event.defaultPrevented) return
          const menu = useGameMenu.getState()
          if (menu.phase === 'open') {
            playMenuSound(menu.prefs.sound, 'close')
            menu.closeMenu({ relock: menu.openedFromMouseLook })
          } else if (menu.phase === 'closed') {
            menu.openMenu({ fromMouseLook: wasLocked })
          }
        }, 0)
        return
      }
      if (event.key !== 'Escape' || event.repeat) return
      const menu = useGameMenu.getState()
      if (menu.phase === 'open') {
        event.preventDefault()
        event.stopImmediatePropagation()
        playMenuSound(menu.prefs.sound, 'close')
        menu.closeMenu()
        return
      }
      if (menu.phase === 'returning') {
        // The camera is on its way back: this key must not reach the handlers that change camera mode.
        event.preventDefault()
        event.stopImmediatePropagation()
        return
      }
      const before = nothingOpen()
      const typing = isTypingTarget(event.target)
      const wasLocked = useInputManager.getState().pointerLocked
      // Locked now, or the lock ended a moment ago (browsers that hand the key over after unlocking).
      const mouseLook = wasLocked || performance.now() - lastUnlockAt < 300
      const startedAt = performance.now()
      const entry = { event, reachedBubble: false }
      pending = entry
      window.setTimeout(() => {
        if (pending === entry) pending = null
        const after = nothingOpen()
        const open = menuShouldOpenOnEscape({
          inputState: before.inputState,
          uiLayers: before.uiLayers,
          typing,
          selectedObject: before.selectedObject,
          agentOpen: before.agentOpen,
          panelsBefore: before.panels,
          panelsAfter: after.panels,
          inputStateAfter: after.inputState,
          reachedBubble: entry.reachedBubble,
          defaultPrevented: event.defaultPrevented,
          menuPhase: useGameMenu.getState().phase,
          mouseLook,
        })
        // Something reacted to this key just before it reached here (a panel closing itself).
        if (!open || lastInputChangeAt >= startedAt - 250) return
        // An agent is selected: this Escape lets go of it; the next one opens the menu.
        if (getSelectedVillageAgent()) { selectVillageAgent(null); return }
        useGameMenu.getState().openMenu({ fromMouseLook: wasLocked })
      }, 0)
    }
    const onKeyBubble = (event: KeyboardEvent) => {
      if (pending && pending.event === event) pending.reachedBubble = true
    }

    // Chrome keeps the Escape that ends mouse-look to itself: no keydown arrives. The unlock does.
    let wasLocked = Boolean(document.pointerLockElement)
    const onLockChange = () => {
      const locked = Boolean(document.pointerLockElement)
      const justUnlocked = wasLocked && !locked
      wasLocked = locked
      if (!justUnlocked) return
      lastUnlockAt = performance.now()
      const at = performance.now()
      if (at - lastProgrammaticUnlockAt < 400) return
      window.setTimeout(() => {
        const menu = useGameMenu.getState()
        if (!menu.prefs.openFromMouseLook || menu.phase !== 'closed') return
        if (!document.hasFocus() || document.visibilityState !== 'visible') return // alt-tab, not Escape
        if (document.pointerLockElement || performance.now() - lastProgrammaticUnlockAt < 400) return
        const now = nothingOpen()
        const base = now.inputState === 'third-person' || now.inputState === 'noclip' || now.inputState === 'orbit'
        if (!base || now.uiLayers > 0 || now.selectedObject || now.agentOpen) return
        if (lastInputChangeAt >= at - 250) return
        // An agent is selected: this Escape lets go of it, as it does with the mouse free.
        if (getSelectedVillageAgent()) { selectVillageAgent(null); return }
        menu.openMenu({ fromMouseLook: true })
      }, 60)
    }

    window.addEventListener('keydown', onKeyCapture, { capture: true })
    window.addEventListener('keydown', onKeyBubble)
    document.addEventListener('pointerlockchange', onLockChange)
    return () => {
      stopWatching()
      if (document.exitPointerLock === stampedExit) document.exitPointerLock = originalExit
      window.removeEventListener('keydown', onKeyCapture, { capture: true })
      window.removeEventListener('keydown', onKeyBubble)
      document.removeEventListener('pointerlockchange', onLockChange)
    }
  }, [])

  // Using the rail or the HUD while the menu is open (Spells, Agents, a panel): the menu steps aside.
  useEffect(() => useInputManager.subscribe((state, prev) => {
    if (state._uiLayerStack === prev._uiLayerStack) return
    if (useGameMenu.getState().phase !== 'open') return
    // Only a panel opened while the menu is up makes it step aside; the agent panel or Settings that were
    // already open stay underneath it (the owner, 2026-11-19: "the main menu draws over the agent panel").
    const added = state._uiLayerStack.filter(id => !prev._uiLayerStack.includes(id))
    if (added.some(id => id !== 'game-menu')) useGameMenu.getState().closeMenu()
  }), [])
}

// ── The title: the intro's forged runes (04515, D3BU9 Y0UR531F), tilting with the pointer ──────────

function MenuTitle({ rect, tiltRef }: { rect: MenuRect; tiltRef: React.RefObject<HTMLDivElement> }) {
  const [url] = useState(menuEmblemUrl)
  // The version a packaged Oasis is (baked in by its start script), so a person can tell an update took.
  const version = process.env.NEXT_PUBLIC_OASIS_VERSION
  const { width, height } = INTRO_EMBLEM_SIZE
  const w = Math.min(rect.w, Math.max(0, rect.h - (version ? 22 : 0)) * width / height)
  return (
    <div className="ogm-title" style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}>
      <div ref={tiltRef} className="ogm-title-tilt">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt="04515 D3BU9 Y0UR531F" width={Math.round(w)} height={Math.round(w * height / width)} draggable={false} data-menu-emblem="" />
      </div>
      {version ? <div className="ogm-version">v{version}</div> : null}
    </div>
  )
}

// ── The screen ─────────────────────────────────────────────────────────────────────────────────

export function readViewMetrics(): { w: number; h: number; safeTop: number; safeBottom: number; safeLeft: number; safeRight: number } {
  const w = Math.round(window.innerWidth)
  const h = Math.round(window.innerHeight)
  let safeTop = 0
  let safeBottom = 0
  let safeLeft = 0
  let safeRight = 0
  const root = document.querySelector('.ogm-root') as HTMLElement | null
  if (root) {
    const cs = getComputedStyle(root)
    safeTop = Math.max(0, Math.round(parseFloat(cs.getPropertyValue('--ogm-sat')) || 0))
    safeBottom = Math.max(0, Math.round(parseFloat(cs.getPropertyValue('--ogm-sab')) || 0))
    safeLeft = Math.max(0, Math.round(parseFloat(cs.getPropertyValue('--ogm-sal')) || 0))
    safeRight = Math.max(0, Math.round(parseFloat(cs.getPropertyValue('--ogm-sar')) || 0))
  }
  return { w, h, safeTop, safeBottom, safeLeft, safeRight }
}

function useViewSize() {
  const [size, setSize] = useState(readViewMetrics)
  useEffect(() => {
    const onResize = () => setSize(readViewMetrics())
    onResize()
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
    }
  }, [])
  return size
}

export function GameMenuScreen({ closing, initialView = 'tiles' }: { closing: boolean; initialView?: 'tiles' | 'invite' | 'feedback' }) {
  const kit = useKitStyle()
  const prefs = useGameMenu(s => s.prefs)
  const size = useViewSize()
  // The deployed Oasis: Feedback first, no Mindcraft, no Continue (HOSTED_MENU_TILES); local keeps its six.
  // On powerpoint.04515.xyz omit Character (RPG level/skills/credits) so the menu stays presentation-clean.
  const hosted = useIsHostedOasis()
  const powerpointSite = isPowerpointSite()
  const baseTiles = hosted ? HOSTED_MENU_TILES : MENU_TILES
  const tiles = powerpointSite ? baseTiles.filter(t => t.id !== 'character') : baseTiles
  const online = useOnlineUI()
  // Scene omits the World Menu entirely on a slide deck.
  const slideDeck = useOasisStore(s => worldSettled(s) && isSlideDeckWorld(s.placedCatalogAssets))
  const [view, setView] = useState<'tiles' | 'invite' | 'feedback'>(initialView)
  // Which line of the invite was copied last ('agent' or 'link'), for the one-tap Copy buttons.
  const [copied, setCopied] = useState<'agent' | 'link' | null>(null)
  // A phone: narrow, or short on a touch screen. Its Feedback and Invite sheets are 80% wide, hang from the top and stay above the keyboard (sheet-frame.ts).
  const [touch, setTouch] = useState(() => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches)
  useEffect(() => { setTouch(window.matchMedia('(pointer: coarse)').matches) }, [])
  // A phone held upright: Multiplayer goes under the cards, clear of the logo and the X (Anorakdev, 28 Dec).
  const uprightView = size.w <= 700 && size.h > size.w
  const upright = touch && uprightView
  const short = touch && size.h <= 480
  const sideways = short && size.w > size.h
  const multiplayer = !hosted && !slideDeck && online
  const below = upright && multiplayer ? 44 : 0
  const layout = useMemo(
    () => menuLayout(size.w, size.h, tiles.length, below, {
      top: size.safeTop,
      bottom: size.safeBottom,
      left: size.safeLeft,
      right: size.safeRight,
      sidewaysPhone: sideways,
    }),
    [size.w, size.h, size.safeTop, size.safeBottom, size.safeLeft, size.safeRight, sideways, tiles.length, below],
  )
  const compact = size.w <= 700 || short
  const keyboard = useKeyboardInset(compact && view !== 'tiles')
  const sheetInput = { viewW: size.w, viewH: size.h, region: layout.region, compact, short, keyboardOpen: keyboard.open, visibleHeight: keyboard.visibleHeight, offsetTop: keyboard.offsetTop }
  const frame = sheetFrame(sheetInput)
  const inviteFrame = sheetFrame({ ...sheetInput, full: true })

  const tileEls = useRef<Array<HTMLButtonElement | null>>([])
  /** The visible slabs, which the motion turns (the buttons over them stay flat: a <button> flattens 3D children). */
  const slabEls = useRef<Array<HTMLDivElement | null>>([])
  const motions = useRef<TileMotion[]>(MENU_TILES.map(() => restingTile()))
  const inputs = useRef<TileInput[]>(MENU_TILES.map(() => ({ hovered: false, pressed: false, tiltX: 0, tiltY: 0 })))
  const stageRef = useRef<HTMLDivElement>(null)
  const titleTiltRef = useRef<HTMLDivElement>(null)
  const pointer = useRef({ x: 0, y: 0 })
  const sway = useRef<{ x: Spring; y: Spring }>({ x: { x: 0, v: 0 }, y: { x: 0, v: 0 } })
  const loop = useRef<{ raf: number; last: number }>({ raf: 0, last: 0 })
  const prefsRef = useRef(prefs)
  prefsRef.current = prefs
  const closingRef = useRef(closing)
  closingRef.current = closing

  // One loop for everything that moves; it ends when everything is at rest.
  const kick = useCallback(() => {
    if (loop.current.raf) return
    loop.current.last = performance.now()
    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - loop.current.last) / 1000))
      loop.current.last = now
      const style = feelStyle(prefsRef.current.feel)
      let moving = false
      for (let i = 0; i < motions.current.length; i++) {
        const input = inputs.current[i]
        const motion = stepTile(motions.current[i], input, style, dt)
        motions.current[i] = motion
        const el = slabEls.current[i]
        if (el) el.style.transform = tileTransform(motion)
        if (!tileAtRest(motion, input, style)) moving = true
      }
      const tilt = prefsRef.current.tilt
      const tx = tilt ? pointer.current.x : 0
      const ty = tilt ? pointer.current.y : 0
      sway.current.x = stepSpring(sway.current.x, tx, 60, 14, dt)
      sway.current.y = stepSpring(sway.current.y, ty, 60, 14, dt)
      const sx = sway.current.x.x
      const sy = sway.current.y.x
      const k = prefsRef.current.tiltAmount
      if (stageRef.current) stageRef.current.style.transform = `translate3d(${(-sx * 10 * k).toFixed(2)}px, ${(-sy * 7 * k).toFixed(2)}px, 0)`
      if (titleTiltRef.current) titleTiltRef.current.style.transform = `rotateX(${(-sy * 9 * Math.min(k, 3) + 6).toFixed(2)}deg) rotateY(${(sx * 16 * Math.min(k, 3)).toFixed(2)}deg)`
      if (Math.abs(sx - tx) > 0.002 || Math.abs(sy - ty) > 0.002 || Math.abs(sway.current.x.v) + Math.abs(sway.current.y.v) > 0.01) moving = true
      loop.current.raf = moving && !closingRef.current ? requestAnimationFrame(frame) : 0
    }
    loop.current.raf = requestAnimationFrame(frame)
  }, [])

  useEffect(() => {
    kick()
    const raf = loop.current
    return () => { if (raf.raf) cancelAnimationFrame(raf.raf); raf.raf = 0 }
  }, [kick])

  const rootRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    playMenuSound(prefsRef.current.sound, 'open')
    // Take the keyboard so the arrow keys reach the tiles without tabbing through the rail first.
    rootRef.current?.focus({ preventScroll: true })
  }, [])

  const onStageMove = (event: React.PointerEvent) => {
    pointer.current.x = (event.clientX / Math.max(1, size.w)) * 2 - 1
    pointer.current.y = (event.clientY / Math.max(1, size.h)) * 2 - 1
    if (prefsRef.current.tilt) kick()
  }

  const localPoint = (event: React.PointerEvent | React.MouseEvent, el: HTMLElement) => {
    const r = el.getBoundingClientRect()
    return {
      px: Math.max(-1, Math.min(1, ((event.clientX - r.left) / Math.max(1, r.width)) * 2 - 1)),
      py: Math.max(-1, Math.min(1, ((event.clientY - r.top) / Math.max(1, r.height)) * 2 - 1)),
    }
  }

  const close = useCallback((sound = true) => {
    const menu = useGameMenu.getState()
    if (sound) playMenuSound(menu.prefs.sound, 'close')
    menu.closeMenu()
  }, [])

  const run = useCallback((id: MenuTileId) => {
    const menu = useGameMenu.getState()
    if (id === 'invite') { setView('invite'); setCopied(null); return }
    if (id === 'feedback') { setView('feedback'); return }
    // Continue from mouse-look gives the mouse back to the camera once the menu is gone.
    menu.closeMenu({ relock: id === 'continue' && menu.openedFromMouseLook })
    if (id === 'mindcraft') openMindcraft()
    if (id === 'books') openBooks()
    // The player menu: Character, Skills (K) and Keys (CharacterMenu.tsx).
    if (id === 'character') openCharacter()
    if (id === 'config') window.dispatchEvent(new CustomEvent(OPEN_CONFIG_EVENT))
    if (id === 'own') void showOwnOasisNote()
    if (id === 'help') window.dispatchEvent(new CustomEvent(OPEN_HELP_EVENT))
  }, [])

  const pressedBy = useRef<number | null>(null)
  const clickTimer = useRef<number | null>(null)
  useEffect(() => () => { if (clickTimer.current) window.clearTimeout(clickTimer.current) }, [])

  const tileHandlers = (index: number, id: MenuTileId) => ({
    onPointerEnter: () => {
      inputs.current[index].hovered = true
      playMenuSound(prefsRef.current.sound, 'hover')
      kick()
    },
    onPointerLeave: () => {
      const input = inputs.current[index]
      input.hovered = false
      input.pressed = false
      input.tiltX = 0
      input.tiltY = 0
      kick()
    },
    onPointerMove: (event: React.PointerEvent<HTMLButtonElement>) => {
      if (!prefsRef.current.tilt) return
      const { px, py } = localPoint(event, event.currentTarget.parentElement ?? event.currentTarget)
      Object.assign(inputs.current[index], followTilt(px, py, 9 * prefsRef.current.tiltAmount))
      kick()
    },
    onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => {
      if (event.button !== 0) return
      inputs.current[index].pressed = true
      pressedBy.current = index
      kick()
    },
    onPointerUp: (event: React.PointerEvent<HTMLButtonElement>) => {
      if (!inputs.current[index].pressed) return
      inputs.current[index].pressed = false
      const { px, py } = localPoint(event, event.currentTarget.parentElement ?? event.currentTarget)
      motions.current[index] = releaseTile(motions.current[index], feelStyle(prefsRef.current.feel), px, py)
      kick()
    },
    onFocus: (event: React.FocusEvent<HTMLButtonElement>) => {
      if (!event.currentTarget.matches(':focus-visible')) return
      inputs.current[index].hovered = true
      kick()
    },
    onBlur: () => {
      inputs.current[index].hovered = false
      kick()
    },
    onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
      // A keyboard click never showed the press: show it now.
      if (pressedBy.current !== index) motions.current[index] = tapTile(motions.current[index], feelStyle(prefsRef.current.feel))
      pressedBy.current = null
      event.currentTarget.blur()
      playMenuSound(prefsRef.current.sound, 'click')
      kick()
      // Let the push and the first of the wobble be seen before the menu gives way.
      if (clickTimer.current) window.clearTimeout(clickTimer.current)
      clickTimer.current = window.setTimeout(() => run(id), 170)
    },
  })

  const onKeyDown = (event: React.KeyboardEvent) => {
    const keys: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: layout.cols, ArrowUp: -layout.cols }
    const step = keys[event.key]
    if (step === undefined || view !== 'tiles') return
    event.preventDefault()
    const at = tileEls.current.findIndex(el => el === document.activeElement)
    const next = at < 0 ? (step > 0 ? 0 : tiles.length - 1) : Math.max(0, Math.min(tiles.length - 1, at + step))
    tileEls.current[next]?.focus()
  }

  const copyInvite = async (which: 'agent' | 'link') => {
    const text = which === 'agent' ? INVITE_AGENT_LINE : INVITE_LINK
    let ok = false
    try { await navigator.clipboard.writeText(text); ok = true } catch { /* fall through */ }
    if (!ok) {
      const area = document.createElement('textarea')
      area.value = text
      area.style.cssText = 'position:fixed;left:-9999px;top:0'
      document.body.appendChild(area)
      area.select()
      try { ok = document.execCommand('copy') } catch { ok = false }
      area.remove()
    }
    setCopied(ok ? which : null)
    playMenuSound(prefsRef.current.sound, 'click')
  }

  const first = layout.tiles[0]
  const labelSize = uprightView
    ? Math.max(14, Math.min(19.5, Math.min(first.w * 0.092, first.h * 0.085)))
    : sideways
      ? Math.max(14.5, Math.min(18.5, Math.min(first.w * 0.068, first.h * 0.11)))
      : Math.max(11, Math.min(21, first.w * 0.075))

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      className="ogm-root"
      data-closing={closing ? '1' : '0'}
      data-game-menu="open"
      data-kit-style={kit}
      data-upright={uprightView ? '' : undefined}
      data-sideways={sideways ? '' : undefined}
      onPointerMove={onStageMove}
      onKeyDown={onKeyDown}
      onContextMenu={event => event.preventDefault()}
    >
      <style dangerouslySetInnerHTML={{ __html: MENU_CSS }} />
      <div className="ogm-backdrop" onClick={() => close()} />
      <div ref={stageRef} className="ogm-stage">
        <MenuTitle rect={layout.title} tiltRef={titleTiltRef} />
        {/* The agent engine and the page server, green or red; a click opens Settings > Misc (since when, Restart). */}
        <ServicesLights
          style={{ position: 'absolute', left: sideways ? 12 + size.safeLeft : 16, top: sideways ? 10 + size.safeTop : 16, zIndex: 5, pointerEvents: 'auto' }}
          onOpen={() => { useGameMenu.getState().closeMenu(); requestConfigTab('misc'); window.dispatchEvent(new CustomEvent(OPEN_CONFIG_EVENT)) }}
        />
        {view === 'tiles' && multiplayer && (
          <KitButton // A touch screen has the X in that corner: beside it (Citizens, 28 Dec). Upright, under the cards instead.
            className={`pointer-events-auto absolute z-[5] ${layout.under || sideways ? '' : `top-4 max-[700px]:right-2 ${touch ? 'right-[68px] max-[700px]:top-[66px]' : 'right-4 max-[700px]:top-2'}`}`}
            style={layout.under
              ? { left: layout.under.x, top: layout.under.y, width: layout.under.w, height: layout.under.h }
              : sideways
                ? { top: 6 + size.safeTop, right: 62 + size.safeRight }
                : undefined}
            data-menu-action="multiplayer" disabled={closing} title="Open Online Worlds"
            onClick={() => {
              if (clickTimer.current) window.clearTimeout(clickTimer.current)
              close()
              openOnlineWorlds()
            }}>Multiplayer</KitButton>
        )}
        {view === 'tiles' && (hosted || touch) && (
          <button
            type="button"
            data-menu-action="close"
            aria-label="Close menu"
            title="Close menu"
            disabled={closing}
            onClick={() => {
              if (clickTimer.current) window.clearTimeout(clickTimer.current)
              close()
            }}
            className="ogm-close"
          >
            ✕
          </button>
        )}
        {view === 'tiles' && tiles.map((tile, i) => {
          const r = layout.tiles[i]
          return (
            <div
              key={tile.id}
              className="ogm-slot"
              // Seen from the screen's centre, like a real grid of slabs: tiles off-centre show the sides that face
              // the middle, even at rest (with the vanishing point at each tile's own centre, the sides hid behind it).
              style={{ left: r.x, top: r.y, width: r.w, height: r.h, animationDelay: `${60 + i * 45}ms`, perspectiveOrigin: `${Math.round(size.w / 2 - r.x)}px ${Math.round(size.h / 2 - r.y)}px` }}
            >
              {/* A slab, not a card (the owner, 24 Nov: "they are flat now but turn in 3d which is lame, ideally they
                  would be like 20% as deep as they are large"): the painted face, its back and four sides folded back.
                  It is a div the motion turns; the button over it takes the clicks and keys (Chrome flattens a
                  button's 3D children, so the sides would not show inside one). */}
              <div
                ref={el => { slabEls.current[i] = el }}
                className="ogm-slab"
                aria-hidden
                style={{ ['--ogm-accent' as string]: tile.accent, ['--ogm-depth' as string]: `${Math.round(r.w * TILE_DEPTH)}px`, fontSize: labelSize }}
              >
                <span className="ogm-face">
                  <span className="ogm-art">
                    <PooledImage url={tilePainting(tile.id)} alt="" className="ogm-paint" fallback={<GameMenuTileArt id={tile.id} />} />
                  </span>
                  <span className="ogm-shade" />
                  <span className="ogm-text">
                    <span className="ogm-label">{tile.label}</span>
                    <span className="ogm-sub">{tile.sub}</span>
                  </span>
                </span>
                <span className="ogm-back" />
                <span className="ogm-side ogm-side-t" />
                <span className="ogm-side ogm-side-b" />
                <span className="ogm-side ogm-side-l" />
                <span className="ogm-side ogm-side-r" />
              </div>
              <button
                ref={el => { tileEls.current[i] = el }}
                type="button"
                className="ogm-tile"
                data-menu-tile={tile.id}
                aria-label={`${tile.label}: ${tile.sub}`}
                {...tileHandlers(i, tile.id)}
              />
            </div>
          )
        })}
        {view === 'invite' && (
          <div
            className="ogm-invite"
            data-ui-panel="game-menu-invite"
            data-compact={compact ? '' : undefined}
            style={{ left: inviteFrame.left, top: inviteFrame.top, width: inviteFrame.width, maxHeight: inviteFrame.maxHeight }}
          >
            <div className="ogm-invite-title">Invite a friend</div>
            <p className="ogm-invite-hint">Tap one, then paste it to them.</p>
            {/* Two one-tap copies: the line for a friend's agent, and the address. Nothing to scroll in a phone held sideways. */}
            <div className="ogm-copy-row">
              <span className="ogm-copy-text" data-invite-line="agent">{INVITE_AGENT_LINE}</span>
              <button type="button" className="ogm-btn ogm-btn-main" data-menu-action="copy-invite-agent" aria-label="Copy the line for their agent" onClick={() => void copyInvite('agent')}>
                {copied === 'agent' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <div className="ogm-copy-row">
              <span className="ogm-copy-text" data-invite-line="link">{INVITE_LINK}</span>
              <button type="button" className="ogm-btn ogm-btn-main" data-menu-action="copy-invite-link" aria-label="Copy the address" onClick={() => void copyInvite('link')}>
                {copied === 'link' ? 'Copied' : 'Copy'}
              </button>
            </div>
            <div className="ogm-invite-row">
              <button type="button" className="ogm-btn" data-menu-action="invite-back" onClick={() => { playMenuSound(prefsRef.current.sound, 'hover'); setView('tiles') }}>
                Back
              </button>
            </div>
          </div>
        )}
        {view === 'feedback' && <FeedbackView frame={frame} compact={compact} short={short} keyboardOpen={keyboard.open} onBack={() => setView('tiles')} />}
        {/* The keys line is for a keyboard: not on the deployed Oasis or a touch screen. (The visit-counting sentence is gone: the owner, 14 Dec.) */}
        {/* Film mode (lib/film-mode.ts) needs a keyboard to come back from, so never on a touch screen. */}
        {!touch && (
          <div className="ogm-foot" style={{ top: size.h * 0.94 }}>
            {!hosted && <><kbd>M</kbd> or <kbd>Esc</kbd> back to the world</>}
            {view === 'tiles' && (
              <button type="button" className="ogm-film" data-menu-action="film-mode" disabled={closing} title="Only the world on screen, for filming. The same key brings everything back." onClick={() => { startFilmMode() }}>
                {controlCode('film-mode') && <kbd>{keyShort(controlCode('film-mode'))}</kbd>}Film mode
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * Feedback from the deployed Oasis (the owner, 28 Nov: "if it breaks... tell me what's wrong... let the feedback
 * tsunami reach us"). One box, one Send. It posts to the doorman's /api/demo/feedback (the Innkeeper's: a file per
 * message, no address or agent string, 6 per visitor per 10 min, 2000 characters). No sound before the request.
 */
export function FeedbackView({ frame, compact, short, keyboardOpen, onBack }: { frame: { left: number; top: number; width: number; maxHeight: number }; compact: boolean; short: boolean; keyboardOpen: boolean; onBack: () => void }) {
  const kit = useKitStyle()
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [line, setLine] = useState<{ ok: boolean; text: string } | null>(null)
  const worldId = useOasisStore(s => s.activeWorldId)
  const send = async () => {
    const trimmed = text.trim()
    if (!trimmed || sending) return
    setSending(true)
    setLine(null)
    try {
      const response = await fetch('/api/demo/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: trimmed.slice(0, 2000), device: isProbablyMobileDevice() ? 'phone' : 'desktop', worldId: worldId || undefined }),
      })
      if (response.ok) {
        setText('')
        setLine({ ok: true, text: 'Thank you: it reached us.' })
      } else if (response.status === 429 || response.status === 400) {
        const body = await response.json().catch(() => ({})) as { error?: string }
        setLine({ ok: false, text: body.error || 'Could not send; try again in a minute.' })
      } else {
        setLine({ ok: false, text: 'Could not send; try again in a minute.' })
      }
    } catch {
      setLine({ ok: false, text: 'Could not send; try again in a minute.' })
    } finally {
      setSending(false)
    }
  }
  // A kit panel (the Forged frame), narrower than the menu's region and centred in it (the owner, 13 Dec: the old glass box was too wide
  // and its ✕ off centre). Send is the primary plate, Back the plain one, both 44 px.
  return (
    <div data-ui-panel="game-menu-feedback" className="ogm-feedback-wrap" data-compact={compact ? '' : undefined} data-keyboard={short && keyboardOpen ? '' : undefined} style={{ left: frame.left, top: frame.top, width: frame.width, maxHeight: frame.maxHeight }}>
      <KitPanel title="Feedback" onClose={onBack} style={{ maxHeight: frame.maxHeight }}>
        <p className="kit-hint" style={{ marginTop: 0, marginBottom: 8, display: compact && keyboardOpen ? 'none' : undefined }}>What broke, what you loved, anything. It goes straight to the people building this.</p>
        <KitTextField
          multiline
          rows={keyboardOpen ? 2 : short ? 3 : 5}
          value={text}
          maxLength={2000}
          autoFocus={!compact}
          placeholder="What broke, what you loved, anything"
          // 16 px so iPhone Safari does not zoom on focus; selectable inside the menu's user-select: none
          style={{ fontSize: 16, userSelect: 'text', WebkitUserSelect: 'text' }}
          onChange={event => setText(event.target.value)}
          onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) void send() }}
        />
        <div className="ogm-invite-row">
          <KitButton variant="primary" data-menu-action="send-feedback" disabled={!text.trim() || sending} onClick={() => void send()} style={{ flex: 1, minHeight: 44 }}>
            {sending ? 'Sending…' : 'Send'}
          </KitButton>
          <KitButton data-menu-action="feedback-back" onClick={onBack} style={{ minHeight: 44 }}>Back</KitButton>
        </div>
        {line && <p className="kit-hint" role="status" style={{ marginTop: 10, fontSize: 12.5, opacity: 1, color: kit === 'parchment' ? (line.ok ? '#065f46' : '#9f1239') : (line.ok ? '#9ef0b8' : '#ffb4a4') }}>{line.text}</p>}
      </KitPanel>
    </div>
  )
}

/** Esc on the open main menu (through the layer order): its close sound, then close. */
function closeMainMenuWithSound() {
  const menu = useGameMenu.getState()
  if (menu.phase !== 'open') return
  playMenuSound(menu.prefs.sound, 'close')
  menu.closeMenu()
}

export function GameMenu() {
  const hosted = useIsHostedOasis()
  // The tiles' paintings, loaded at page start and kept (image-pool.ts): the menu never opens on empty tiles.
  // Once the world is walkable (image-pool.ts; Perf, 4 Dec: they were among 46 pictures ahead of a stranger's world).
  useEffect(() => {
    const baseTiles = hosted ? HOSTED_MENU_TILES : MENU_TILES
    const tiles = isPowerpointSite() ? baseTiles.filter(t => t.id !== 'character') : baseTiles
    keepImagesAfterWalkable(tiles.map(tile => tilePainting(tile.id)))
  }, [hosted])
  useMenuTriggers()
  const phase = useGameMenu(s => s.phase)
  const openCount = useGameMenu(s => s.openCount)
  // The menu layer (src/lib/ui-kit/layers.ts): above Mindcraft, Settings and the panels, below dialogs. Esc closes it
  // when it is the topmost thing (a dialog over it closes first); with nothing open, Esc opens it (useMenuTriggers).
  useLayer('main-menu', 'menu', phase !== 'closed', phase === 'open' ? closeMainMenuWithSound : undefined)
  usePhoneFullPanel(phase === 'open', 'game-menu')
  // Keep the screen for the short fade while the camera comes back.
  const [shown, setShown] = useState(false)
  useLayoutEffect(() => {
    if (phase === 'open') { setShown(true); return }
    const timer = window.setTimeout(() => setShown(false), 260)
    return () => window.clearTimeout(timer)
  }, [phase])
  if (!shown && phase !== 'open') return null
  return <GameMenuScreen key={openCount} closing={phase !== 'open'} />
}

const MENU_CSS = `
.ogm-root { position: fixed; inset: 0; z-index: var(--z-menu); outline: none; font-family: var(--font-cinzel), 'Palatino Linotype', Palatino, Georgia, serif; color: #fff; user-select: none; --ogm-sat: env(safe-area-inset-top, 0px); --ogm-sab: env(safe-area-inset-bottom, 0px); --ogm-sal: env(safe-area-inset-left, 0px); --ogm-sar: env(safe-area-inset-right, 0px); }
.ogm-root .ogm-sub, .ogm-root .ogm-invite-hint, .ogm-root .ogm-invite-text, .ogm-root .ogm-copy-text { font-family: var(--font-cormorant), 'Palatino Linotype', Palatino, Georgia, serif; }
.ogm-root[data-closing="1"] { pointer-events: none; }
.ogm-backdrop {
  position: absolute; inset: 0;
  background: radial-gradient(ellipse 75% 70% at 50% 52%, rgba(6,10,22,0.38) 0%, rgba(4,6,14,0.74) 100%);
  -webkit-backdrop-filter: blur(7px) saturate(0.85);
  backdrop-filter: blur(7px) saturate(0.85);
  animation: ogmFade 260ms ease-out both;
  transition: opacity 240ms ease-in;
}
.ogm-root[data-closing="1"] .ogm-backdrop { opacity: 0; }
.ogm-stage { position: absolute; inset: 0; pointer-events: none; transition: opacity 180ms ease-in; }
.ogm-root[data-closing="1"] .ogm-stage { opacity: 0; }
@keyframes ogmFade { from { opacity: 0; } to { opacity: 1; } }

.ogm-title { position: absolute; display: flex; flex-direction: column; align-items: center; justify-content: center; perspective: 900px; animation: ogmTitleIn 420ms cubic-bezier(0.2, 0.9, 0.25, 1) both; }
.ogm-title-tilt { position: relative; transform-style: preserve-3d; transform: rotateX(6deg); filter: drop-shadow(0 10px 18px rgba(0, 0, 0, 0.55)); }
.ogm-title-tilt img { display: block; }
.ogm-version { margin-top: 4px; font-size: 13px; line-height: 18px; font-weight: 700; letter-spacing: 0.12em; color: rgba(190, 240, 255, 0.82); text-shadow: 0 1px 6px rgba(0, 0, 0, 0.8); white-space: nowrap; }
@keyframes ogmTitleIn { from { opacity: 0; transform: translateY(-14px); } to { opacity: 1; transform: none; } }

.ogm-slot { position: absolute; perspective: 1100px; pointer-events: auto; animation: ogmTileIn 380ms cubic-bezier(0.2, 0.9, 0.25, 1.1) both; }
.ogm-slot:hover, .ogm-slot:focus-within { z-index: 2; }
@keyframes ogmTileIn { from { opacity: 0; transform: translateY(22px) scale(0.94); } to { opacity: 1; transform: none; } }
.ogm-slab {
  position: absolute; inset: 0; display: block; color: #fff; text-align: left; pointer-events: none;
  transform-style: preserve-3d; transform-origin: 50% 50%;
}
/* The button: flat, transparent, over the slab; it takes the pointer, focus and keys. */
.ogm-tile {
  position: absolute; inset: 0; display: block; padding: 0; margin: 0; cursor: pointer;
  border: 0; background: transparent; outline: none; -webkit-tap-highlight-color: transparent;
}
/* The front: the painting and the title. */
.ogm-face {
  position: absolute; inset: 0; display: block; overflow: hidden; border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.2); background: #0b0f1a;
  transition: border-color 140ms ease-out, box-shadow 140ms ease-out;
}
.ogm-slot:hover .ogm-face, .ogm-slot:has(.ogm-tile:focus-visible) .ogm-face {
  border-color: var(--ogm-accent);
  box-shadow: 0 0 0 1px var(--ogm-accent), 0 0 16px -4px var(--ogm-accent);
}
/* The slab's back, with its shadow: a shadow on the face would be painted over the sides and hide them. */
.ogm-back { position: absolute; inset: 0; display: block; pointer-events: none; border-radius: 6px; background: #07080b;
  transform: translateZ(calc(-1 * var(--ogm-depth))); box-shadow: 0 16px 34px rgba(0, 0, 0, 0.6); }
.ogm-slot:hover .ogm-back, .ogm-slot:has(.ogm-tile:focus-visible) .ogm-back { box-shadow: 0 24px 48px rgba(0, 0, 0, 0.65), 0 0 30px -8px var(--ogm-accent); }
/* The four sides, folded back from the face's edges, as deep as --ogm-depth: a slab that shows its thickness when it turns. */
.ogm-side { position: absolute; display: block; pointer-events: none; backface-visibility: visible;
  background: linear-gradient(180deg, #555b69, #333743); box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.08); }
.ogm-side-t { left: 0; top: 0; width: 100%; height: var(--ogm-depth); transform-origin: 50% 0; transform: rotateX(-90deg);
  background: linear-gradient(180deg, #8a90a0, #555a68); border-top: 1px solid color-mix(in srgb, var(--ogm-accent) 55%, transparent); }
/* Upright on a phone the lower row is seen well from above, and its pale top face read as a strip over the card. */
.ogm-root[data-upright] .ogm-side-t { background: linear-gradient(180deg, #333743, #23262f); }
.ogm-side-b { left: 0; bottom: 0; width: 100%; height: var(--ogm-depth); transform-origin: 50% 100%; transform: rotateX(90deg);
  background: linear-gradient(0deg, #2a2d36, #1a1c22); border-bottom: 1px solid color-mix(in srgb, var(--ogm-accent) 35%, transparent); }
.ogm-side-l { left: 0; top: 0; width: var(--ogm-depth); height: 100%; transform-origin: 0 50%; transform: rotateY(90deg);
  background: linear-gradient(90deg, #6a7080, #444956); border-left: 1px solid color-mix(in srgb, var(--ogm-accent) 45%, transparent); }
.ogm-side-r { right: 0; top: 0; width: var(--ogm-depth); height: 100%; transform-origin: 100% 50%; transform: rotateY(-90deg);
  background: linear-gradient(270deg, #6a7080, #444956); border-right: 1px solid color-mix(in srgb, var(--ogm-accent) 45%, transparent); }
.ogm-art { position: absolute; inset: 0; display: block; }
.ogm-art svg { display: block; }
.ogm-paint { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; }
/* Darkens the painting's lower part under the title. */
.ogm-shade { position: absolute; inset: 0; pointer-events: none; background: linear-gradient(180deg, rgba(0,0,0,0) 38%, rgba(0,0,0,0.6) 72%, rgba(0,0,0,0.86) 100%); }
.ogm-text { position: absolute; left: 0.9em; right: 0.9em; bottom: 0.7em; display: flex; flex-direction: column; gap: 0.15em; pointer-events: none; }
.ogm-label { font-weight: 900; letter-spacing: 0.14em; text-transform: uppercase; line-height: 1.1; text-shadow: 0 2px 8px rgba(0, 0, 0, 0.85); }
.ogm-label::after { content: ''; display: block; width: 2.2em; height: 0.16em; margin-top: 0.35em; border-radius: 1em; background: var(--ogm-accent); transition: width 180ms ease-out; }
.ogm-slot:hover .ogm-label::after, .ogm-slot:has(.ogm-tile:focus-visible) .ogm-label::after { width: 4.6em; }
.ogm-sub { font-size: 0.62em; font-weight: 600; line-height: 1.25; letter-spacing: 0.03em; color: rgba(255, 255, 255, 0.78); text-shadow: 0 1px 6px rgba(0, 0, 0, 0.9); white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.ogm-root[data-upright] .ogm-text { left: 0.72em; right: 0.72em; bottom: 0.65em; gap: 0.22em; }
.ogm-root[data-upright] .ogm-label { letter-spacing: 0.08em; line-height: 1.12; }
.ogm-root[data-upright] .ogm-sub { font-size: 0.72em; line-height: 1.25; color: rgba(255, 255, 255, 0.86); }
.ogm-root[data-sideways] .ogm-text { left: 0.7em; right: 0.7em; bottom: 0.58em; gap: 0.2em; }
.ogm-root[data-sideways] .ogm-label { letter-spacing: 0.08em; line-height: 1.12; }
.ogm-root[data-sideways] .ogm-sub { font-size: max(11px, 0.72em); line-height: 1.25; color: rgba(255, 255, 255, 0.86); }

.ogm-invite { position: absolute; pointer-events: auto; overflow: auto; box-sizing: border-box; padding: 22px 24px; border-radius: 14px; border: 1px solid rgba(255, 157, 122, 0.5); background: rgba(20, 10, 16, 0.92); box-shadow: 0 18px 50px rgba(0, 0, 0, 0.6); animation: ogmTileIn 300ms ease-out both; user-select: text; }
.ogm-invite-title { font-weight: 900; letter-spacing: 0.14em; text-transform: uppercase; font-size: 16px; color: #ffc9ae; }
.ogm-invite-hint { margin: 6px 0 12px; font-size: 12.5px; color: rgba(255, 255, 255, 0.65); }
.ogm-invite-text { margin: 0; padding: 14px 16px; white-space: pre-wrap; font-family: inherit; font-size: 14px; line-height: 1.55; color: rgba(255, 255, 255, 0.92); background: rgba(0, 0, 0, 0.35); border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 10px; }
.ogm-invite-row { display: flex; gap: 10px; margin-top: 14px; }
.ogm-copy-row { display: flex; align-items: center; gap: 10px; margin-top: 10px; padding: 10px 12px; border-radius: 10px; background: rgba(0, 0, 0, 0.35); border: 1px solid rgba(255, 255, 255, 0.1); }
.ogm-copy-text { flex: 1; min-width: 0; font-size: 14px; line-height: 1.4; color: rgba(255, 255, 255, 0.92); overflow-wrap: anywhere; }
.ogm-copy-row .ogm-btn { flex: none; min-height: 44px; }
.ogm-invite[data-compact] { padding: 14px 16px; overflow: auto; }
.ogm-invite[data-compact] .ogm-invite-hint { margin: 4px 0 4px; }
.ogm-invite[data-compact] .ogm-invite-row { margin-top: 10px; }
.ogm-feedback-wrap[data-compact] .ogm-invite-row { margin-top: 8px; }
/* A phone held sideways with the keyboard up: the title row gives way (Back is on the row below) so Send stays in the little height left. */
.ogm-feedback-wrap[data-keyboard] .kit-panel-head { display: none; }
/* Feedback (the deployed Oasis): a kit panel, centred; Send and Back at least 44 px, a ✕ always on screen. */
.ogm-feedback-wrap { position: absolute; pointer-events: auto; box-sizing: border-box; overflow: auto; animation: ogmTileIn 300ms ease-out both; }
.ogm-btn { cursor: pointer; padding: 9px 20px; border-radius: 9px; border: 1px solid rgba(255, 255, 255, 0.22); background: rgba(255, 255, 255, 0.06); color: #fff; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; font-size: 12px; transition: transform 120ms ease-out, background 120ms ease-out; }
.ogm-btn:hover { background: rgba(255, 255, 255, 0.14); transform: scale(1.05); }
.ogm-btn:active { transform: scale(0.96); }
.ogm-btn-main { border-color: #ff9d7a; background: rgba(255, 157, 122, 0.2); }

.ogm-close {
  position: absolute; right: 14px; top: 14px; z-index: 6; pointer-events: auto;
  display: inline-flex; align-items: center; justify-content: center;
  width: 44px; height: 44px; border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.28); background: rgba(10, 14, 24, 0.72);
  color: rgba(255, 255, 255, 0.92); font-size: 18px; font-weight: 700; line-height: 1;
  cursor: pointer; backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.45);
  transition: transform 120ms ease-out, border-color 120ms ease-out, background 120ms ease-out;
}
.ogm-close:hover { border-color: rgba(255, 214, 130, 0.75); background: rgba(24, 28, 42, 0.88); transform: scale(1.06); }
.ogm-close:active { transform: scale(0.95); }
@media (max-width: 700px) { .ogm-close { right: max(10px, env(safe-area-inset-right, 0px)); top: calc(10px + env(safe-area-inset-top, 0px)); } }
.ogm-root[data-sideways] .ogm-close { right: calc(10px + var(--ogm-sar, 0px)); top: calc(6px + var(--ogm-sat, 0px)); }

.ogm-foot { position: absolute; left: 0; right: 0; text-align: center; font-size: 11.5px; letter-spacing: 0.16em; text-transform: uppercase; color: rgba(255, 255, 255, 0.55); text-shadow: 0 1px 6px rgba(0, 0, 0, 0.9); }
.ogm-foot kbd { display: inline-block; margin-right: 0.6em; padding: 2px 7px; border-radius: 5px; border: 1px solid rgba(255, 255, 255, 0.35); background: rgba(0, 0, 0, 0.45); font: inherit; color: #fff; }

.ogm-film { pointer-events: auto; margin-left: 1.6em; padding: 2px 6px; border: 0; border-radius: 5px; background: transparent; font: inherit; letter-spacing: inherit; text-transform: inherit; text-shadow: inherit; color: inherit; cursor: pointer; }
.ogm-film:hover { background: rgba(255, 255, 255, 0.12); }
.ogm-root .ogm-film:focus-visible { outline: 2px solid #f0d78a; outline-offset: 2px; }

/* Visible keyboard focus across all 4 themes inside Main Game Menu. */
.ogm-root .ogm-btn:focus-visible, .ogm-root .ogm-close:focus-visible { outline: 2px solid #f0d78a; outline-offset: 2px; }
.ogm-root .ogm-feedback-wrap :is(textarea, input):is(:focus, :focus-visible) { border-color: #f0d78a !important; box-shadow: 0 0 0 2px rgba(240, 215, 138, 0.34) !important; outline: none; }

/* ── Terminal theme ────────────────────────────────────────────────────────────────────────── */
.ogm-root[data-kit-style="terminal"] { font-family: var(--font-jetbrains-mono), ui-monospace, 'Cascadia Mono', Consolas, monospace; }
.ogm-root[data-kit-style="terminal"] .ogm-backdrop { background: radial-gradient(ellipse 75% 70% at 50% 52%, rgba(4, 16, 9, 0.56) 0%, rgba(2, 6, 4, 0.88) 100%); }
.ogm-root[data-kit-style="terminal"] .ogm-face { border-radius: 0; border-color: #22c55e; background: #050b07; box-shadow: inset 0 0 0 1px rgba(34, 197, 94, 0.24); }
.ogm-root[data-kit-style="terminal"] .ogm-side-t { background: linear-gradient(180deg, #166534, #052e16); }
.ogm-root[data-kit-style="terminal"][data-upright] .ogm-side-t { background: linear-gradient(180deg, #0b3a1e, #051c0e); }
.ogm-root[data-kit-style="terminal"] .ogm-side-b { background: linear-gradient(0deg, #072613, #031109); }
.ogm-root[data-kit-style="terminal"] .ogm-side-l { background: linear-gradient(90deg, #14532d, #052e16); }
.ogm-root[data-kit-style="terminal"] .ogm-side-r { background: linear-gradient(270deg, #14532d, #052e16); }
.ogm-root[data-kit-style="terminal"] .ogm-label { color: #dcfce7; font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace; }
.ogm-root[data-kit-style="terminal"] .ogm-sub { color: #86efac; }
.ogm-root[data-kit-style="terminal"] .ogm-close { border-radius: 0; border-color: #22c55e; background: rgba(5, 11, 7, 0.92); color: #4ade80; }
.ogm-root[data-kit-style="terminal"] .ogm-close:hover { border-color: #fbbf24; color: #fbbf24; background: #191406; }
.ogm-root[data-kit-style="terminal"] .ogm-foot { color: rgba(184, 248, 200, 0.85); }
.ogm-root[data-kit-style="terminal"] .ogm-foot kbd { border-radius: 0; border-color: #22c55e; background: #050b07; color: #4ade80; }
.ogm-root[data-kit-style="terminal"] .ogm-invite { border-radius: 0; border-color: #22c55e; background: rgba(5, 11, 7, 0.96); }
.ogm-root[data-kit-style="terminal"] .ogm-invite-title { color: #4ade80; }
.ogm-root[data-kit-style="terminal"] .ogm-invite-hint { color: #86efac; }
.ogm-root[data-kit-style="terminal"] .ogm-copy-row { border-radius: 0; border-color: rgba(34, 197, 94, 0.42); background: #030805; }
.ogm-root[data-kit-style="terminal"] .ogm-copy-text { color: #dcfce7; }
.ogm-root[data-kit-style="terminal"] .ogm-btn { border-radius: 0; border-color: #22c55e; background: #07140c; color: #b8f8c8; }
.ogm-root[data-kit-style="terminal"] .ogm-btn-main { border-color: #86efac; background: #22c55e; color: #041108; font-weight: 800; }
.ogm-root[data-kit-style="terminal"] .ogm-btn:focus-visible, .ogm-root[data-kit-style="terminal"] .ogm-close:focus-visible { outline-color: #fbbf24; }
.ogm-root[data-kit-style="terminal"] .ogm-feedback-wrap :is(textarea, input):is(:focus, :focus-visible) { border-color: #fbbf24 !important; box-shadow: 0 0 0 2px rgba(251, 191, 36, 0.36) !important; }

/* ── Parchment theme ───────────────────────────────────────────────────────────────────────── */
.ogm-root[data-kit-style="parchment"] { font-family: var(--font-cinzel), 'Palatino Linotype', Palatino, Georgia, serif; }
.ogm-root[data-kit-style="parchment"] .ogm-backdrop { background: radial-gradient(ellipse 75% 70% at 50% 52%, rgba(44, 30, 14, 0.36) 0%, rgba(24, 16, 8, 0.7) 100%); }
.ogm-root[data-kit-style="parchment"] .ogm-face { border-color: #8a5e2b; background: #26180b; box-shadow: inset 0 0 0 1px rgba(246, 232, 198, 0.48); }
.ogm-root[data-kit-style="parchment"] .ogm-side-t { background: linear-gradient(180deg, #b88d55, #7a5428); }
.ogm-root[data-kit-style="parchment"][data-upright] .ogm-side-t { background: linear-gradient(180deg, #5e3f1d, #3a250e); }
.ogm-root[data-kit-style="parchment"] .ogm-side-b { background: linear-gradient(0deg, #4f3417, #2b1a09); }
.ogm-root[data-kit-style="parchment"] .ogm-side-l { background: linear-gradient(90deg, #9b713d, #5c3d1b); }
.ogm-root[data-kit-style="parchment"] .ogm-side-r { background: linear-gradient(270deg, #9b713d, #5c3d1b); }
.ogm-root[data-kit-style="parchment"] .ogm-label { color: #fbf3df; }
.ogm-root[data-kit-style="parchment"] .ogm-sub { color: rgba(251, 243, 223, 0.88); }
.ogm-root[data-kit-style="parchment"] .ogm-close { border-color: #6e4a22; background: rgba(242, 230, 202, 0.94); color: #241608; box-shadow: 0 6px 20px rgba(24, 14, 5, 0.35); }
.ogm-root[data-kit-style="parchment"] .ogm-close:hover { border-color: #9a3412; background: #faf1db; }
.ogm-root[data-kit-style="parchment"] .ogm-foot { color: rgba(251, 243, 223, 0.86); }
.ogm-root[data-kit-style="parchment"] .ogm-foot kbd { border-color: #6e4a22; background: rgba(242, 230, 202, 0.94); color: #241608; text-shadow: none; }
.ogm-root[data-kit-style="parchment"] .ogm-invite { border: 1px solid rgba(107, 68, 35, 0.45); border-top: 5px solid #5c3818; border-bottom: 5px solid #5c3818; border-radius: 4px; background: linear-gradient(180deg, rgba(250, 238, 210, 0.96) 0%, rgba(232, 212, 172, 0.98) 100%); color: #241608; box-shadow: inset 0 2px 0 rgba(218, 178, 96, 0.72), inset 0 -2px 0 rgba(218, 178, 96, 0.72), 0 18px 46px rgba(20, 12, 4, 0.52); }
.ogm-root[data-kit-style="parchment"] .ogm-invite-title { color: #5c2d0c; }
.ogm-root[data-kit-style="parchment"] .ogm-invite-hint { color: #4a3216; }
.ogm-root[data-kit-style="parchment"] .ogm-copy-row { border-color: rgba(110, 74, 34, 0.38); background: rgba(110, 74, 34, 0.09); }
.ogm-root[data-kit-style="parchment"] .ogm-copy-text { color: #241608; }
.ogm-root[data-kit-style="parchment"] .ogm-btn { border-color: #6e4a22; background: #f2e5c6; color: #241608; }
.ogm-root[data-kit-style="parchment"] .ogm-btn:hover { background: #faf1db; }
.ogm-root[data-kit-style="parchment"] .ogm-btn-main { border-color: #7c2d12; background: #8a3412; color: #fff8ec; }
.ogm-root[data-kit-style="parchment"] .ogm-btn-main:hover { background: #9a3412; }
.ogm-root[data-kit-style="parchment"] .ogm-btn:focus-visible, .ogm-root[data-kit-style="parchment"] .ogm-close:focus-visible { outline-color: #9a3412; }
.ogm-root[data-kit-style="parchment"] .ogm-feedback-wrap :is(textarea, input):is(:focus, :focus-visible) { border-color: #9a3412 !important; box-shadow: 0 0 0 2px rgba(154, 52, 18, 0.34) !important; }

/* ── Glass theme ───────────────────────────────────────────────────────────────────────────── */
.ogm-root[data-kit-style="glass"], .ogm-root[data-kit-style="glass"] :is(.ogm-sub, .ogm-invite-hint, .ogm-invite-text, .ogm-copy-text) { font-family: ${GLASS_FONT_STACK}; }
.ogm-root[data-kit-style="glass"] :is(.ogm-title, .ogm-invite-title, .ogm-btn) { font-family: ${GLASS_DISPLAY_STACK}; letter-spacing: 0.06em; text-transform: uppercase; }
.ogm-root[data-kit-style="glass"] .ogm-backdrop { background: radial-gradient(ellipse 75% 70% at 50% 52%, rgba(8, 16, 30, 0.42) 0%, rgba(4, 9, 18, 0.74) 100%); }
.ogm-root[data-kit-style="glass"] .ogm-face { border-color: rgba(165, 220, 255, 0.44); background: #091220; box-shadow: inset 0 0 0 1px rgba(200, 234, 255, 0.14); }
.ogm-root[data-kit-style="glass"] .ogm-side-t { background: linear-gradient(180deg, #6888aa, #38506b); }
.ogm-root[data-kit-style="glass"][data-upright] .ogm-side-t { background: linear-gradient(180deg, #2b3e54, #1b2838); }
.ogm-root[data-kit-style="glass"] .ogm-side-b { background: linear-gradient(0deg, #1f3042, #121c29); }
.ogm-root[data-kit-style="glass"] .ogm-side-l { background: linear-gradient(90deg, #527090, #2b3e54); }
.ogm-root[data-kit-style="glass"] .ogm-side-r { background: linear-gradient(270deg, #527090, #2b3e54); }
.ogm-root[data-kit-style="glass"] .ogm-close { border-color: rgba(165, 220, 255, 0.44); background: rgba(12, 20, 32, 0.82); color: #eef7ff; }
.ogm-root[data-kit-style="glass"] .ogm-foot { color: rgba(226, 242, 255, 0.8); }
.ogm-root[data-kit-style="glass"] .ogm-foot kbd { border-color: rgba(165, 220, 255, 0.46); background: rgba(12, 20, 32, 0.82); color: #eef7ff; }
.ogm-root[data-kit-style="glass"] .ogm-invite { border-color: rgba(165, 220, 255, 0.42); background: rgba(12, 20, 32, 0.88); backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px); }
.ogm-root[data-kit-style="glass"] .ogm-invite-title { color: #b8e3ff; }
.ogm-root[data-kit-style="glass"] .ogm-invite-hint { color: rgba(226, 242, 255, 0.8); }
.ogm-root[data-kit-style="glass"] .ogm-copy-row { border-color: rgba(165, 220, 255, 0.24); background: rgba(6, 12, 22, 0.56); }
.ogm-root[data-kit-style="glass"] .ogm-copy-text { color: #eef7ff; }
.ogm-root[data-kit-style="glass"] .ogm-btn { border-color: rgba(165, 220, 255, 0.36); background: rgba(18, 30, 46, 0.72); color: #eef7ff; }
.ogm-root[data-kit-style="glass"] .ogm-btn-main { border-color: rgba(143, 211, 255, 0.72); background: rgba(56, 132, 196, 0.34); color: #f5fbff; }
.ogm-root[data-kit-style="glass"] .ogm-btn:focus-visible, .ogm-root[data-kit-style="glass"] .ogm-close:focus-visible { outline-color: #8fd3ff; }
.ogm-root[data-kit-style="glass"] .ogm-feedback-wrap :is(textarea, input):is(:focus, :focus-visible) { border-color: rgba(143, 211, 255, 0.92) !important; box-shadow: 0 0 0 2px rgba(143, 211, 255, 0.36) !important; }

@media (prefers-reduced-motion: reduce) {
  .ogm-slot, .ogm-title, .ogm-invite, .ogm-backdrop { animation: none; }
}
`
