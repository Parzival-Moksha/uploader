'use client'
// ░▒▓ THE 3D PILL DECK — Anorak, 12 Dec 2026 (the owner's go): the world "ASI Pill <date>" shows that day's Daily Pill ▓▒░
// A curved aisle, a sign over it at each section, the cards on both sides facing the walkway. The nearest cards (in
// front of you first) are live pages drawn by HtmlInScene; the rest are light title cards until you walk closer, so
// thirty pages never paint at once. Behind each card, a frosted plate with its headline and section. The cards come
// from /api/pill-deck/<date> (this machine only): the world's own data holds none of the scraped texts.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { useFrame, useThree } from '@react-three/fiber'
import { Text } from '@react-three/drei'
import * as THREE from 'three'
import { useOasisStore } from '@/store/oasisStore'
import { layoutPillDeck, pillDateOfWorldName, PILL_AISLE, PILL_CARD_SIZE, type PillCard, type PillCardPlace, type PillDeck } from '@/lib/pill-deck/deck'
import { HtmlInScene } from '../HtmlInScene'
import { PillCardHtml, glassRgba, type PillGlass } from './PillCardHtml'
import { choosePillLive, readPillSettings, writePillSettings, type PillSettings } from './pill-live'
import { aimedPillCard, holdScrollPlace, PillReadController, type ScrollHold } from './PillReader'

const FONT = '/fonts/inter-latin-700.woff'
// troika Text ignores a `side` prop and its own default material is DoubleSide, so a label seen from behind
// shows mirrored. One shared FrontSide base material makes every label one-sided (troika keeps each Text's
// colour on its own derived material, so sharing the base is safe).
const ONE_SIDED_MATERIAL = new THREE.MeshBasicMaterial({ side: THREE.FrontSide, transparent: true, toneMapped: false })
const ONE_SIDED = { material: ONE_SIDED_MATERIAL } as unknown as Record<string, never>
const GOLD = '#e0a526'

export function PillDeckLayer({ enabled }: { enabled: boolean }) {
  const worldName = useOasisStore(s => s.worldRegistry.find(w => w.id === s.activeWorldId)?.name)
  const roomWorld = useOasisStore(s => s._worldFromRoom)
  const date = enabled && !roomWorld ? pillDateOfWorldName(worldName) : null
  // Keyed by the date it was asked for: on the render where the world (and so the date) changes, the old issue is
  // already not shown, before any effect runs; a late answer for an old date is dropped (Merge Kid, 12 Dec).
  const [loaded, setLoaded] = useState<{ date: string; deck: PillDeck } | null>(null)
  useEffect(() => {
    if (!date) return
    const ctl = new AbortController()
    fetch(`${process.env.NEXT_PUBLIC_BASE_PATH || ''}/api/pill-deck/${date}`, { signal: ctl.signal, cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then((d: PillDeck | null) => { if (!ctl.signal.aborted && d && Array.isArray(d.cards) && d.date === date) setLoaded({ date, deck: d }) })
      .catch(() => {})
    return () => ctl.abort()
  }, [date])
  if (!date || !loaded || loaded.date !== date) return null
  return <PillDeckScene key={date} deck={loaded.deck} />
}

function PillDeckScene({ deck }: { deck: PillDeck }) {
  const layout = useMemo(() => layoutPillDeck(deck.cards), [deck])
  const [settings, setSettings] = useState<PillSettings>(() => readPillSettings())
  useEffect(() => writePillSettings(settings), [settings])
  const glass: PillGlass = { color: settings.color, opacity: settings.opacity }

  // Which cards are live: re-chosen four times a second from where the camera is and where it looks.
  const camera = useThree(s => s.camera)
  const scene = useThree(s => s.scene)
  const [live, setLive] = useState<Set<string>>(() => new Set())
  const tick = useRef(0)
  const look = useMemo(() => new THREE.Vector3(), [])
  useFrame((_, dt) => {
    tick.current += dt
    if (tick.current < 0.25) return
    tick.current = 0
    camera.getWorldDirection(look)
    const next = choosePillLive(layout.cards, [camera.position.x, camera.position.z], [look.x, look.z], settings.liveCount, live)
    if (next.size !== live.size || [...next].some(id => !live.has(id))) setLive(next)
  })

  // Wheel under the crosshair while the mouse is locked: scrolls the live card you look at, not the camera zoom.
  const scrollers = useRef(new Map<string, HTMLDivElement>())
  // each card's reading place, kept while its page comes and goes (live set) and across the R reader (Merge Kid, 12 Dec)
  const progress = useRef(new Map<string, number>())
  const holds = useRef(new Map<string, ScrollHold>())
  const hitMeshes = useRef(new Map<string, THREE.Mesh>())
  const raycaster = useMemo(() => new THREE.Raycaster(), [])
  useEffect(() => {
    const onWheel = (event: WheelEvent) => {
      if (!document.pointerLockElement) return
      // the live card you actually see under the crosshair (its front, nothing drawn nearer); otherwise the wheel
      // stays the camera's
      const id = aimedPillCard(raycaster, camera, scene, [...hitMeshes.current.entries()].filter(([k]) => live.has(k)), 9)
      const el = id ? scrollers.current.get(id) : null
      if (!el) return
      holds.current.get(id!)?.settle()
      el.scrollBy({ top: event.deltaY * (event.deltaMode === 1 ? 16 : 1) })
      event.preventDefault(); event.stopPropagation()
    }
    window.addEventListener('wheel', onWheel, { capture: true, passive: false })
    return () => window.removeEventListener('wheel', onWheel, { capture: true })
  }, [camera, scene, raycaster, live])

  const byId = useMemo(() => new Map(deck.cards.map(c => [c.id, c])), [deck])
  return (
    <group name="pill-deck">
      <AisleFloor path={layout.path} />
      {layout.sections.map(sec => (
        <group key={`${sec.desk}-${sec.s}`} position={sec.position} rotation={[0, sec.yaw, 0]}>
          <mesh position={[0, 0, -0.02]}>
            <planeGeometry args={[Math.max(3.2, sec.section.length * 0.27 + 0.8), 0.9]} />
            <meshBasicMaterial color="#0b0d14" transparent opacity={0.72} side={THREE.FrontSide} />
          </mesh>
          <Text font={FONT} {...ONE_SIDED} fontSize={0.42} letterSpacing={0.06} color={GOLD} anchorX="center" anchorY="middle">{sec.section.toUpperCase()}</Text>
          <Text font={FONT} {...ONE_SIDED} position={[0, -0.36, 0]} fontSize={0.12} color="#9fb0c8" anchorX="center" anchorY="middle">{`${sec.count} ${sec.count === 1 ? 'story' : 'stories'}`}</Text>
        </group>
      ))}
      {layout.cards.map(place => {
        const card = byId.get(place.id)
        if (!card) return null
        return (
          <PillCard3D
            key={card.id}
            card={card}
            place={place}
            date={deck.date}
            total={deck.cards.length}
            glass={glass}
            live={live.has(card.id)}
            onScroller={el => {
              holds.current.get(card.id)?.stop()
              holds.current.delete(card.id)
              if (!el) { scrollers.current.delete(card.id); return }
              scrollers.current.set(card.id, el)
              // back where he left it (here or in the reader), held while its pictures load
              holds.current.set(card.id, holdScrollPlace(el, progress.current.get(card.id) ?? 0, s => progress.current.set(card.id, s)))
            }}
            onHitMesh={m => { if (m) hitMeshes.current.set(card.id, m); else hitMeshes.current.delete(card.id) }}
          />
        )
      })}
      <PillDeckControls deck={deck} settings={settings} onChange={setSettings} liveNow={live.size} />
      <PillReadController deck={deck} layout={layout} settings={settings} onSettings={setSettings} hitMeshes={hitMeshes} progress={progress} holds={holds} />
    </group>
  )
}

function PillCard3D({ card, place, date, total, glass, live, onScroller, onHitMesh }: {
  card: PillCard; place: PillCardPlace; date: string; total: number; glass: PillGlass; live: boolean
  onScroller: (el: HTMLDivElement | null) => void; onHitMesh: (m: THREE.Mesh | null) => void
}) {
  const { w, h } = PILL_CARD_SIZE[card.shape]
  const preview = useRef<THREE.Group>(null)
  const previewMat = useRef<THREE.MeshBasicMaterial>(null)
  const liveSince = useRef<number | null>(null)
  useEffect(() => { liveSince.current = live ? performance.now() : null }, [live])
  // The title card fades out once the live page has had time to paint, and is back at once when it goes.
  useFrame((_, dt) => {
    const g = preview.current, m = previewMat.current
    if (!g || !m) return
    const target = live && liveSince.current !== null && performance.now() - liveSince.current > 450 ? 0 : 1
    const base = Math.max(0.35, glass.opacity)
    const now = m.userData.k ?? 1
    const k = target === 1 ? 1 : Math.max(0, now - dt * 3)
    m.userData.k = k
    m.opacity = base * k
    g.visible = k > 0.01
  })
  const color = useMemo(() => new THREE.Color(glass.color), [glass.color])
  // The live page shows only from the front, checked every frame (the live set is re-chosen only four times a
  // second): drei's Html fallback has no back face and would draw the page over the frosted plate (Merge Kid, 12 Dec).
  const group = useRef<THREE.Group>(null)
  const pageRoot = useRef<HTMLElement | null>(null)
  const front = useRef(true)
  const at = useMemo(() => new THREE.Vector3(), [])
  const normal = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ camera }) => {
    const g = group.current, el = pageRoot.current
    if (!g || !el) return
    g.getWorldPosition(at); g.getWorldDirection(normal)
    const e = camera.matrixWorld.elements
    const isFront = normal.x * (e[12] - at.x) + normal.y * (e[13] - at.y) + normal.z * (e[14] - at.z) > 0
    if (isFront !== front.current) { front.current = isFront; el.style.visibility = isFront ? '' : 'hidden' }
  })
  // stable, so React attaches it once per page element (an inline callback re-runs every render)
  const onScrollerNow = useRef(onScroller)
  onScrollerNow.current = onScroller
  const onPage = useCallback((el: HTMLDivElement | null) => {
    const root = el?.parentElement ?? null
    if (root) root.style.visibility = ''
    pageRoot.current = root
    front.current = true
    onScrollerNow.current(el)
  }, [])
  return (
    <group ref={group} position={place.position} rotation={[0, place.yaw, 0]} name={`pill-card-${card.id}`}>
      {/* Above: its section and the issue's headline for it. */}
      <Text font={FONT} {...ONE_SIDED} position={[0, h / 2 + 0.62, 0]} fontSize={0.1} letterSpacing={0.08} color={GOLD} anchorX="center" anchorY="bottom">
        {card.section.toUpperCase() + (card.lead ? '  ·  LEAD' : '')}
      </Text>
      <Text font={FONT} {...ONE_SIDED} position={[0, h / 2 + 0.1, 0]} fontSize={card.shape === 'wide' ? 0.12 : 0.085} lineHeight={1.15} maxWidth={w + 0.2} textAlign="center" color="#f2f4f8" anchorX="center" anchorY="bottom" outlineWidth={0.004} outlineColor="#000">
        {card.story}
      </Text>
      {/* Hit plane for the crosshair wheel (never drawn). */}
      <mesh ref={onHitMesh} visible={false}><planeGeometry args={[w, h]} /></mesh>
      {/* Behind: a frosted plate with the headline and section, readable from the back. */}
      <group rotation={[0, Math.PI, 0]} position={[0, 0, -0.03]}>
        <mesh>
          <planeGeometry args={[w + 0.08, h + 0.08]} />
          <meshStandardMaterial color="#d9e2ef" roughness={0.92} metalness={0} transparent opacity={0.62} side={THREE.FrontSide} />
        </mesh>
        <Text font={FONT} {...ONE_SIDED} position={[0, h / 2 - 0.16, 0.004]} fontSize={0.075} letterSpacing={0.08} color="#7a5a10" anchorX="center" anchorY="top">{card.section.toUpperCase()}</Text>
        <Text font={FONT} {...ONE_SIDED} position={[0, 0.05, 0.004]} fontSize={card.shape === 'wide' ? 0.13 : 0.095} lineHeight={1.18} maxWidth={w - 0.24} textAlign="center" color="#141a26" anchorX="center" anchorY="middle">{card.story}</Text>
        <Text font={FONT} {...ONE_SIDED} position={[0, -h / 2 + 0.14, 0.004]} fontSize={0.06} color="#3d4a60" anchorX="center" anchorY="bottom">{card.label || card.site}</Text>
      </group>
      {/* The light title card (always there underneath; faded while the live page shows). */}
      <group ref={preview} position={[0, 0, -0.008]}>
        <mesh>
          <planeGeometry args={[w, h]} />
          <meshBasicMaterial ref={previewMat} color={color} transparent opacity={Math.max(0.35, glass.opacity)} side={THREE.FrontSide} />
        </mesh>
        <Text font={FONT} {...ONE_SIDED} position={[-w / 2 + 0.1, h / 2 - 0.1, 0.002]} fontSize={0.055} letterSpacing={0.06} color={GOLD} anchorX="left" anchorY="top">{(card.label || card.site).toUpperCase()}</Text>
        <Text font={FONT} {...ONE_SIDED} position={[-w / 2 + 0.1, h / 2 - 0.22, 0.002]} fontSize={card.shape === 'wide' ? 0.12 : 0.085} lineHeight={1.2} maxWidth={w - 0.2} color="#eef1f7" anchorX="left" anchorY="top">{card.title || card.story}</Text>
        <Text font={FONT} {...ONE_SIDED} position={[0, -h / 2 + 0.1, 0.002]} fontSize={0.05} color="#8d97a8" anchorX="center" anchorY="bottom">walk closer to read</Text>
      </group>
      {live && (
        <HtmlInScene>
          <PillCardHtml ref={onPage} card={card} date={date} glass={glass} total={total} />
        </HtmlInScene>
      )}
    </group>
  )
}

function AisleFloor({ path }: { path: Array<[number, number]> }) {
  const geometry = useMemo(() => {
    const half = PILL_AISLE.side - 0.9
    const pos: number[] = [], idx: number[] = []
    for (let k = 0; k < path.length; k++) {
      const [x, z] = path[k]
      const [nx2, nz2] = path[Math.min(path.length - 1, k + 1)]
      const [px, pz] = path[Math.max(0, k - 1)]
      const tx = nx2 - px, tz = nz2 - pz, l = Math.hypot(tx, tz) || 1
      const rx = -tz / l, rz = tx / l
      pos.push(x - rx * half, 0.012, z - rz * half, x + rx * half, 0.012, z + rz * half)
      if (k > 0) { const a = (k - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setIndex(idx); g.computeVertexNormals()
    return g
  }, [path])
  useEffect(() => () => geometry.dispose(), [geometry])
  return (
    <mesh geometry={geometry} receiveShadow name="pill-aisle">
      <meshStandardMaterial color="#141823" roughness={0.6} metalness={0.2} side={THREE.DoubleSide} />
    </mesh>
  )
}

/** The deck's own little panel (bottom left, outside the canvas): card glass colour + opacity and how many pages are live. */
function PillDeckControls({ deck, settings, onChange, liveNow }: { deck: PillDeck; settings: PillSettings; onChange: (s: PillSettings) => void; liveNow: number }) {
  const root = useRef<Root | null>(null)
  const host = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const el = document.createElement('div')
    el.setAttribute('data-ui-panel', '')
    el.setAttribute('data-pill-deck-controls', '')
    Object.assign(el.style, { position: 'fixed', left: '12px', bottom: '12px', zIndex: '40' })
    document.body.appendChild(el)
    host.current = el
    root.current = createRoot(el)
    return () => { const r = root.current; root.current = null; setTimeout(() => r?.unmount()); el.remove() }
  }, [])
  useEffect(() => {
    root.current?.render(<PillControlsPanel deck={deck} settings={settings} onChange={onChange} liveNow={liveNow} />)
  })
  return null
}

function PillControlsPanel({ deck, settings, onChange, liveNow }: { deck: PillDeck; settings: PillSettings; onChange: (s: PillSettings) => void; liveNow: number }) {
  const [open, setOpen] = useState(false)
  const box = { background: 'rgba(10,12,18,0.86)', color: '#e8ecf4', border: '1px solid rgba(255,255,255,0.15)', borderRadius: 10, font: '600 12px "Segoe UI", system-ui, sans-serif' } as const
  if (!open) return <button type="button" style={{ ...box, padding: '7px 11px', cursor: 'pointer' }} onClick={() => setOpen(true)}>💊 Pill Deck · {deck.cards.length} cards</button>
  return (
    <div style={{ ...box, padding: 12, width: 230, display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center' }}>
        <span>💊 {deck.name}</span>
        <button type="button" onClick={() => setOpen(false)} style={{ marginLeft: 'auto', background: 'none', border: 0, color: '#9aa', cursor: 'pointer' }}>✕</button>
      </div>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>Card glass
        <input type="color" value={settings.color} onChange={e => onChange({ ...settings, color: e.target.value })} style={{ marginLeft: 'auto', width: 40, height: 22, border: 0, background: 'none' }} />
      </label>
      <label style={{ display: 'grid', gap: 3 }}>Glass opacity {Math.round(settings.opacity * 100)}%
        <input type="range" min={0} max={1} step={0.01} value={settings.opacity} onChange={e => onChange({ ...settings, opacity: Number(e.target.value) })} />
      </label>
      <label style={{ display: 'grid', gap: 3 }}>Live pages nearby: {settings.liveCount} (now {liveNow})
        <input type="range" min={1} max={Math.max(1, deck.cards.length)} step={1} value={Math.min(settings.liveCount, deck.cards.length)} onChange={e => onChange({ ...settings, liveCount: Number(e.target.value) })} />
      </label>
      <div style={{ height: 14, borderRadius: 4, background: glassRgba(settings), border: '1px solid rgba(255,255,255,0.2)' }} />
    </div>
  )
}
