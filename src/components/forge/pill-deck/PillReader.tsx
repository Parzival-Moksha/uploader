'use client'
// ░▒▓ THE 3D PILL DECK — R to read (the owner, 12 Dec 21:13, through Anorak) ▓▒░
// Next to a card, a "[R] Read" badge under it (a button too). R or the badge opens the card full screen: the same page,
// laid out to the window and shown as the browser's own text (CSS zoom, no texture), so it is sharp enough to read a
// podcast from. It scrolls, Open original works, the glass colour and opacity change live, ‹ › step through the deck,
// A- / A+ size the text. R again, Esc, ✕ or a click beside the card goes back to walking, the look as it was.
// Not R while typing, with another window open, or when a built object is selected (R moves its handles then).
// Which card and when: lib/pill-deck/pill-read.ts (pure, tested).

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MutableRefObject } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { useOasisStore } from '@/store/oasisStore'
import { getInputCapabilities, useInputManager } from '@/lib/input-manager'
import { deferPillRead } from '@/lib/collab/room-talk-key'
import { controlCode, keyLabel, matchesControl } from '@/lib/controls/keybindings'
import { layerZ, topmostLayer, useLayer } from '@/lib/ui-kit/layers'
import { getPlayerAvatarPose, LOCAL_PLAYER_OBJECT_NAME } from '@/lib/player-avatar-runtime'
import { isTypingTarget } from '../bolts/shared'
import { PILL_CARD_SIZE, type PillCard, type PillDeck, type PillLayout } from '@/lib/pill-deck/deck'
import { isPlainPress, pillReaderBox, pillReadMayOpen, pillReadTarget, PILL_READ_AIM_REACH, scrollShare, type PillReadPlace } from '@/lib/pill-deck/pill-read'
import { HTML_IN_SCENE_PX_PER_M, hitIsDrawn } from '../HtmlInScene'
import { PillCardHtml, type PillGlass } from './PillCardHtml'
import type { PillSettings } from './pill-live'
import { isFilmMode } from '@/lib/film-mode'

const CENTER = new THREE.Vector2(0, 0)
const TEXT_SCALE_KEY = 'oasis-pill-reader-text'
const READER_UI_LAYER = 'pill-read'

function isInside(object: THREE.Object3D, group: THREE.Object3D | null): boolean {
  for (let o: THREE.Object3D | null = object; o; o = o.parent) if (o === group) return true
  return false
}

/**
 * The card under the crosshair (its front: the hit planes are one-sided), within reach, when it is what you actually
 * see there: anything drawn nearer (a wall, a sign, another card) wins, the rule HtmlInScene uses for the pointer.
 */
export function aimedPillCard(raycaster: THREE.Raycaster, camera: THREE.Camera, scene: THREE.Scene, meshes: Array<[string, THREE.Mesh]>, reach: number): string | null {
  if (!meshes.length) return null
  raycaster.setFromCamera(CENTER, camera)
  const hit = raycaster.intersectObjects(meshes.map(([, m]) => m), false)[0]
  if (!hit || hit.distance > reach) return null
  const own = hit.object.parent
  const far = raycaster.far
  raycaster.far = hit.distance
  try {
    const nearer = raycaster.intersectObjects(scene.children, true).find(h =>
      h.distance < hit.distance - 0.01 && hitIsDrawn(h) && !isInside(h.object, own))
    if (nearer) return null
  } finally { raycaster.far = far }
  return meshes.find(([, m]) => m === hit.object)?.[0] ?? null
}

/** Where on a card's face the near check looks (shares of its width / height from the middle). */
const SEE_AT: ReadonlyArray<readonly [number, number]> = [[0, 0], [-0.33, 0], [0.33, 0], [0, 0.33], [0, -0.33]]
const eyeAt = new THREE.Vector3()
const seeAt = new THREE.Vector3()
const seeDir = new THREE.Vector3()

/**
 * Can the camera see this card at all (the near badge, when the crosshair is not on it)? A ray to a few points on its
 * face; seen when one of them gets there with nothing drawn on the way. His own avatar (its group, by name) is not a
 * wall: the camera looks past it. Anything else is, however close to him. A card behind a wall gets no badge (Merge Kid).
 */
export function pillCardSeen(raycaster: THREE.Raycaster, camera: THREE.Camera, scene: THREE.Scene, mesh: THREE.Mesh): boolean {
  const geo = mesh.geometry as THREE.PlaneGeometry
  const w = geo.parameters?.width ?? 1, h = geo.parameters?.height ?? 1
  const own = mesh.parent
  camera.getWorldPosition(eyeAt)
  const { near, far } = raycaster
  raycaster.camera = camera
  try {
    for (const [sx, sy] of SEE_AT) {
      seeAt.set(sx * w, sy * h, 0)
      mesh.localToWorld(seeAt)
      seeDir.subVectors(seeAt, eyeAt)
      const dist = seeDir.length()
      if (dist < 0.05) return true
      raycaster.set(eyeAt, seeDir.divideScalar(dist))
      raycaster.near = 0
      raycaster.far = dist - 0.02
      const wall = raycaster.intersectObjects(scene.children, true).find(hit =>
        hitIsDrawn(hit) && !isInside(hit.object, own) && !isHisAvatar(hit.object))
      if (!wall) return true
    }
    return false
  } finally { raycaster.near = near; raycaster.far = far }
}

function isHisAvatar(object: THREE.Object3D): boolean {
  for (let o: THREE.Object3D | null = object; o; o = o.parent) if (o.name === LOCAL_PLAYER_OBJECT_NAME) return true
  return false
}

/** A page's scroll kept at a share: put back when pictures load and push the text, until he scrolls it himself. */
export interface ScrollHold {
  /** Go to this share (0 top, 1 bottom) and hold it while the page settles. */
  place(share: number): void
  /** He moved it himself: stop holding (from here on every scroll is reported). */
  settle(): void
  stop(): void
}

/**
 * Holds `el` at `share` until he scrolls it (wheel or a press on it; with `keys`, any key) or 2.5 s pass, then reports
 * every scroll to `onShare`. Nothing is reported while held, so a page that mounts and is gone again before its
 * pictures load never overwrites the place it was asked to keep. Used by the world pages and the reader alike, so
 * each card keeps its place across both (Merge Kid, 12 Dec).
 */
export function holdScrollPlace(el: HTMLElement, share: number, onShare: (share: number) => void, opts: { keys?: boolean; ms?: number } = {}): ScrollHold {
  let want = share
  let settled = true
  let timer = 0
  const put = () => { el.scrollTop = want * Math.max(0, el.scrollHeight - el.clientHeight) }
  const settle = () => { settled = true; window.clearTimeout(timer) }
  const place = (s: number) => {
    want = Math.max(0, Math.min(1, s))
    window.clearTimeout(timer)
    settled = false
    put()
    // the top stays the top whatever loads
    if (want === 0) settled = true
    else timer = window.setTimeout(settle, opts.ms ?? 2500)
  }
  const onScroll = () => { if (settled) onShare(scrollShare(el.scrollTop, el.scrollHeight, el.clientHeight)) }
  const onLoad = () => { if (!settled) put() }
  // a page can mount before its text is laid out: its content growing is a reason to put it back too
  const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onLoad)
  if (ro) for (const child of Array.from(el.children)) ro.observe(child)
  el.addEventListener('scroll', onScroll, { passive: true })
  el.addEventListener('load', onLoad, true)
  el.addEventListener('wheel', settle, { passive: true })
  el.addEventListener('pointerdown', settle)
  if (opts.keys) window.addEventListener('keydown', settle)
  place(share)
  return {
    place,
    settle,
    stop: () => {
      window.clearTimeout(timer)
      ro?.disconnect()
      el.removeEventListener('scroll', onScroll)
      el.removeEventListener('load', onLoad, true)
      el.removeEventListener('wheel', settle)
      el.removeEventListener('pointerdown', settle)
      if (opts.keys) window.removeEventListener('keydown', settle)
    },
  }
}

/** May R act now (the badge shows only then)? */
function mayOpenNow(): boolean {
  const im = useInputManager.getState()
  const st = useOasisStore.getState()
  return pillReadMayOpen({
    inputState: im.inputState,
    uiLayers: im._uiLayerStack,
    topLayer: topmostLayer()?.layer ?? null,
    windowFocused: Boolean(st.focusedAgentWindowId),
    buildHandles: Boolean(st.selectedObjectId) && getInputCapabilities().transformShortcuts,
  })
}

function readTextScale(): number {
  try { const v = Number(localStorage.getItem(TEXT_SCALE_KEY)); return Number.isFinite(v) && v >= 0.6 && v <= 2 ? v : 1 } catch { return 1 }
}

/** The badge, the R key and the reader for one deck (inside the canvas: it follows the camera every frame). */
export function PillReadController({ deck, layout, settings, onSettings, hitMeshes, progress, holds }: {
  deck: PillDeck
  layout: PillLayout
  settings: PillSettings
  onSettings: (s: PillSettings) => void
  hitMeshes: MutableRefObject<Map<string, THREE.Mesh>>
  /** Each card's reading place (share scrolled), kept across the world page and the reader. */
  progress: MutableRefObject<Map<string, number>>
  /** The world pages mounted now (live cards). */
  holds: MutableRefObject<Map<string, ScrollHold>>
}) {
  const camera = useThree(s => s.camera)
  const scene = useThree(s => s.scene)
  const byId = useMemo(() => new Map(deck.cards.map(c => [c.id, c])), [deck])
  const places = useMemo<Array<PillReadPlace & { h: number }>>(() => layout.cards.flatMap(p => {
    const c = byId.get(p.id)
    return c ? [{ id: p.id, position: p.position, yaw: p.yaw, w: PILL_CARD_SIZE[c.shape].w, h: PILL_CARD_SIZE[c.shape].h }] : []
  }), [layout, byId])

  const [reading, setReading] = useState<{ id: string; share: number } | null>(null)
  const readingRef = useRef(reading)
  readingRef.current = reading
  const target = useRef<string | null>(null)

  // Every card keeps its place (`progress`): the reader opens there, and where the reading stopped goes back to the
  // world page now if it is live, or when it next mounts (PillDeckLayer restores it).
  const placeOf = (id: string) => progress.current.get(id) ?? 0
  const backToWorld = (id: string) => holds.current.get(id)?.place(placeOf(id))
  const open = (id: string) => setReading({ id, share: placeOf(id) })
  const close = () => {
    const now = readingRef.current
    if (!now) return
    backToWorld(now.id)
    setReading(null)
  }
  const step = (dir: -1 | 1) => {
    const now = readingRef.current
    if (!now) return
    const at = deck.cards.findIndex(c => c.id === now.id)
    const next = deck.cards[at + dir]
    if (!next) return
    backToWorld(now.id)
    setReading({ id: next.id, share: placeOf(next.id) })
  }
  const actions = useRef({ open, close, step })
  actions.current = { open, close, step }

  // ── the badge: a real button over the canvas, under the card it reads ──
  const badge = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    const b = document.createElement('button')
    b.type = 'button'
    b.setAttribute('data-ui-panel', '')
    b.setAttribute('data-pill-read-badge', '')
    Object.assign(b.style, {
      position: 'fixed', left: '0', top: '0', zIndex: String(layerZ('hud', 40)), display: 'none',
      alignItems: 'center', gap: '8px', padding: '6px 13px 6px 7px', borderRadius: '999px', cursor: 'pointer',
      background: 'rgba(10,12,18,0.88)', color: '#f2f4f8', border: '1px solid rgba(224,165,38,0.75)',
      font: '700 14px "Segoe UI", system-ui, sans-serif', letterSpacing: '.02em', whiteSpace: 'nowrap',
      boxShadow: '0 4px 18px rgba(0,0,0,0.45)', pointerEvents: 'auto', willChange: 'transform',
    } as Partial<CSSStyleDeclaration>)
    const key = document.createElement('span')
    Object.assign(key.style, { background: '#e0a526', color: '#141a26', borderRadius: '6px', padding: '1px 7px', font: '800 13px "Segoe UI", system-ui, sans-serif' } as Partial<CSSStyleDeclaration>)
    const word = document.createElement('span')
    word.textContent = 'Read'
    b.append(key, word)
    b.addEventListener('pointerdown', e => { e.stopPropagation(); e.preventDefault() })
    b.addEventListener('click', e => {
      e.stopPropagation(); e.preventDefault()
      const id = target.current
      if (id && !readingRef.current && mayOpenNow()) actions.current.open(id)
    })
    document.body.appendChild(b)
    badge.current = b
    return () => { badge.current = null; b.remove() }
  }, [])

  // ── which card, ten times a second; the badge follows it every frame ──
  const raycaster = useMemo(() => new THREE.Raycaster(), [])
  const look = useMemo(() => new THREE.Vector3(), [])
  const at = useMemo(() => new THREE.Vector3(), [])
  const shown = useRef<{ id: string | null; key: string }>({ id: null, key: '' })
  const tick = useRef(1)
  useFrame((state, dt) => {
    const b = badge.current
    if (!b) return
    tick.current += dt
    if (tick.current >= 0.1) {
      tick.current = 0
      let id: string | null = null
      if (!readingRef.current && mayOpenNow()) {
        camera.getWorldDirection(look)
        const pose = useInputManager.getState().inputState === 'third-person' ? getPlayerAvatarPose() : null
        const actor: [number, number] = pose ? [pose.position[0], pose.position[2]] : [camera.position.x, camera.position.z]
        const aimed = aimedPillCard(raycaster, camera, scene, [...hitMeshes.current.entries()], PILL_READ_AIM_REACH)
        const canSee = (cardId: string) => {
          const m = hitMeshes.current.get(cardId)
          return Boolean(m) && pillCardSeen(raycaster, camera, scene, m!)
        }
        id = pillReadTarget(places, actor, [camera.position.x, camera.position.z], [look.x, look.z], { aimed, current: target.current, canSee })
      }
      target.current = id
      const label = keyLabel(controlCode('read'))
      if (id !== shown.current.id || label !== shown.current.key) {
        shown.current = { id, key: label }
        const keyEl = b.firstChild as HTMLSpanElement
        keyEl.textContent = label === '—' ? '' : label
        keyEl.style.display = label === '—' ? 'none' : ''
        const card = id ? byId.get(id) : null
        b.title = card ? `Read "${card.title || card.story}" full screen` : ''
      }
    }
    const id = target.current
    const place = id ? places.find(p => p.id === id) : null
    if (!place) { if (b.style.display !== 'none') b.style.display = 'none'; return }
    // under the card's bottom edge, a hair in front of its face
    at.set(place.position[0] + Math.sin(place.yaw) * 0.06, place.position[1] - place.h / 2 - 0.16, place.position[2] + Math.cos(place.yaw) * 0.06)
    at.project(state.camera)
    if (at.z > 1 || Math.abs(at.x) > 1.05 || Math.abs(at.y) > 1.1) { if (b.style.display !== 'none') b.style.display = 'none'; return }
    const { left, top, width, height } = state.size
    const x = Math.round(left + (at.x + 1) / 2 * width), y = Math.round(top + (1 - at.y) / 2 * height)
    b.style.transform = `translate(${x}px, ${Math.min(y, top + height - 44)}px) translate(-50%, 0)`
    if (b.style.display !== 'inline-flex') b.style.display = 'inline-flex'
  })

  // ── the keys: R opens / closes, and in the reader Esc, ← → ──
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const now = readingRef.current
      if (!now && isFilmMode()) return // the page would open unseen
      const typing = isTypingTarget(e.target) || isTypingTarget(document.activeElement)
      if (matchesControl(e.code, 'read')) {
        if (!isPlainPress(e, typing)) return
        if (now) { e.preventDefault(); e.stopImmediatePropagation(); actions.current.close(); return }
        const id = target.current
        if (!id || !mayOpenNow()) return
        e.preventDefault(); e.stopImmediatePropagation()
        if (!deferPillRead(e.code, () => {
          if (target.current === id && mayOpenNow()) actions.current.open(id)
        })) actions.current.open(id)
        return
      }
      if (!now) return
      // Esc from a slider or the colour field (the kit's Esc leaves fields alone): still back to walking
      if (e.key === 'Escape' && !e.repeat && !typing) { e.preventDefault(); e.stopImmediatePropagation(); actions.current.close(); return }
      const field = (e.target as HTMLElement | null)?.tagName === 'INPUT'
      if ((e.code === 'ArrowLeft' || e.code === 'ArrowRight') && !field && isPlainPress(e, typing)) {
        e.preventDefault(); e.stopImmediatePropagation()
        actions.current.step(e.code === 'ArrowLeft' ? -1 : 1)
      }
    }
    window.addEventListener('keydown', onKey, { capture: true })
    return () => window.removeEventListener('keydown', onKey, { capture: true })
  }, [])

  // ── the reader: its own root over the page (outside the canvas) ──
  const root = useRef<Root | null>(null)
  useEffect(() => {
    const el = document.createElement('div')
    el.setAttribute('data-pill-reader-host', '')
    document.body.appendChild(el)
    root.current = createRoot(el)
    return () => { const r = root.current; root.current = null; setTimeout(() => r?.unmount()); el.remove() }
  }, [])
  const card = reading ? byId.get(reading.id) ?? null : null
  useEffect(() => {
    root.current?.render(card && reading ? (
      <PillReader
        deck={deck}
        card={card}
        share={reading.share}
        settings={settings}
        onSettings={onSettings}
        onShare={s => { progress.current.set(card.id, s) }}
        onClose={() => actions.current.close()}
        onStep={d => actions.current.step(d)}
      />
    ) : null)
  })
  // a world switch or a deck reload while reading: the layer is let go by the reader's own unmount
  useEffect(() => { if (reading && !byId.has(reading.id)) setReading(null) }, [reading, byId])
  return null
}

let keyframesAdded = false
function addKeyframes() {
  if (keyframesAdded || typeof document === 'undefined') return
  keyframesAdded = true
  const style = document.createElement('style')
  style.textContent = '@keyframes pill-reader-in{from{opacity:0;transform:scale(.94)}to{opacity:1;transform:none}}@keyframes pill-reader-fade{from{opacity:0}to{opacity:1}}'
  document.head.appendChild(style)
}

function PillReader({ deck, card, share, settings, onSettings, onShare, onClose, onStep }: {
  deck: PillDeck; card: PillCard; share: number; settings: PillSettings
  onSettings: (s: PillSettings) => void; onShare: (share: number) => void; onClose: () => void; onStep: (dir: -1 | 1) => void
}) {
  // A window over the world: the mouse is free, walking stops; closing gives the look back as it was.
  useEffect(() => {
    useInputManager.getState().pushUILayer(READER_UI_LAYER)
    return () => useInputManager.getState().popUILayer(READER_UI_LAYER)
  }, [])
  const z = useLayer('pill-reader', 'place', true, onClose)
  useEffect(addKeyframes, [])

  const [view, setView] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }))
  useEffect(() => {
    const onResize = () => setView({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  const [textScale, setTextScale] = useState(readTextScale)
  useEffect(() => { try { localStorage.setItem(TEXT_SCALE_KEY, String(textScale)) } catch { /* private mode */ } }, [textScale])

  // The toolbar as it really is (it wraps on a narrow window): the card gets the height that is left (Merge Kid, 360 x 300).
  const toolbar = useRef<HTMLDivElement | null>(null)
  const [toolbarH, setToolbarH] = useState(44)
  useLayoutEffect(() => {
    const el = toolbar.current
    if (!el) return
    const measure = () => setToolbarH(Math.ceil(el.getBoundingClientRect().height))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const native = PILL_CARD_SIZE[card.shape]
  const box = pillReaderBox(view, { w: native.w * HTML_IN_SCENE_PX_PER_M, h: native.h * HTML_IN_SCENE_PX_PER_M }, textScale, toolbarH + 10)
  // as wide as the window allows, whatever the card's box: its height then never depends on the card's (no loop)
  const toolbarW = Math.min(view.w - 32, Math.max(box.w, 760))
  const narrow = view.w < 520
  const glass: PillGlass = { color: settings.color, opacity: settings.opacity }

  const scroller = useRef<HTMLDivElement | null>(null)
  const onShareNow = useRef(onShare)
  onShareNow.current = onShare
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    // Pictures load after the text and push it down: keep the place until he scrolls himself (or a moment passes).
    const hold = holdScrollPlace(el, share, s => onShareNow.current(s), { keys: true })
    return hold.stop
  }, [card.id, share])

  const at = deck.cards.findIndex(c => c.id === card.id)
  const downOnBackdrop = useRef(false)
  const bar = { background: 'rgba(10,12,18,0.9)', color: '#e8ecf4', border: '1px solid rgba(255,255,255,0.16)', borderRadius: 12, font: '600 13px "Segoe UI", system-ui, sans-serif' } as const
  const chip = { background: 'rgba(255,255,255,0.08)', color: '#e8ecf4', border: '1px solid rgba(255,255,255,0.18)', borderRadius: 8, padding: '4px 10px', font: 'inherit', cursor: 'pointer' } as const
  const keyHint = keyLabel(controlCode('read'))
  return (
    <div
      data-ui-panel=""
      data-pill-reader={card.id}
      style={{ position: 'fixed', inset: 0, zIndex: z, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, padding: '12px 16px', boxSizing: 'border-box', background: 'rgba(3,5,9,0.22)', animation: 'pill-reader-fade 160ms ease-out', overflowY: 'auto', overscrollBehavior: 'contain' }}
      onPointerDown={e => { downOnBackdrop.current = e.target === e.currentTarget; e.stopPropagation() }}
      onClick={e => { if (e.target === e.currentTarget && downOnBackdrop.current) onClose(); downOnBackdrop.current = false }}
      onWheel={e => e.stopPropagation()}
      onContextMenu={e => e.stopPropagation()}
    >
      <div ref={toolbar} data-pill-reader-bar="" style={{ ...bar, display: 'flex', alignItems: 'center', gap: narrow ? 6 : 10, padding: '7px 10px', width: toolbarW, boxSizing: 'border-box', flexWrap: 'wrap', flexShrink: 0 }}>
        <span style={{ color: '#e0a526', whiteSpace: 'nowrap' }}>💊 {at + 1} / {deck.cards.length}</span>
        <span style={{ color: '#9fb0c8', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0, flex: '1 1 120px' }}>{card.section}</span>
        <button type="button" style={chip} disabled={at <= 0} onClick={() => onStep(-1)} title="Previous card (Left arrow)">‹</button>
        <button type="button" style={chip} disabled={at >= deck.cards.length - 1} onClick={() => onStep(1)} title="Next card (Right arrow)">›</button>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6 }} title="Card glass colour">Glass
          <input type="color" value={settings.color} onChange={e => onSettings({ ...settings, color: e.target.value })} style={{ width: 32, height: 22, border: 0, padding: 0, background: 'none' }} />
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }} title="Card glass opacity">
          <input type="range" min={0} max={1} step={0.01} value={settings.opacity} onChange={e => onSettings({ ...settings, opacity: Number(e.target.value) })} style={{ width: narrow ? 72 : 110 }} />
          <span style={{ width: 34, textAlign: 'right' }}>{Math.round(settings.opacity * 100)}%</span>
        </label>
        <button type="button" style={chip} onClick={() => setTextScale(s => Math.max(0.6, Math.round((s - 0.1) * 10) / 10))} title="Smaller text">A−</button>
        <button type="button" style={chip} onClick={() => setTextScale(s => Math.min(2, Math.round((s + 0.1) * 10) / 10))} title="Bigger text">A+</button>
        <button type="button" style={{ ...chip, background: 'rgba(224,165,38,0.16)', borderColor: 'rgba(224,165,38,0.6)' }} onClick={onClose} title="Back to walking">
          ✕ {keyHint !== '—' ? `${keyHint} / ` : ''}Esc
        </button>
      </div>
      <div style={{ width: box.w, height: box.h, flexShrink: 0, animation: 'pill-reader-in 180ms cubic-bezier(.2,.8,.2,1)', boxShadow: '0 18px 60px rgba(0,0,0,0.55)', borderRadius: 18 * box.zoom }}>
        <div style={{ zoom: box.zoom, width: box.layoutW, height: box.layoutH } as CSSProperties}>
          <PillCardHtml key={card.id} ref={scroller} card={card} date={deck.date} glass={glass} total={deck.cards.length} size={{ w: box.layoutW, h: box.layoutH }} />
        </div>
      </div>
    </div>
  )
}
