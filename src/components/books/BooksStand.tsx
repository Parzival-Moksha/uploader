'use client'

// The big screen itself (BooksScreen3D says where it stands). Walk up and it is the same page as in the menu, live. From afar and
// in VR it shows the large figures. In front of it the last six months stand as stacks of coins, and from the brass slot hangs
// the long receipt: a new one feeds it on.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { Text, useTexture } from '@react-three/drei'
import * as THREE from 'three'
import { KitPanel, useKitStyle } from '@/components/ui-kit'
import { useOasisVR } from '@/lib/vr-state'
import { addMonths, axisMoney, byDay, byMonth, localDay, periodOf, totalsOf } from '@/lib/books/books'
import type { Vec3 } from '@/lib/village/village-layout'
import { HtmlInScene } from '../forge/HtmlInScene'
import { sampleBook, useBooks } from './books-client'
import { coinEdge, columnGeometry, drawPoster, drawRibbon, frameGeometry, IN_COLOR, OUT_COLOR, pictureOf, ribbonGeometry, ribbonPath, ROW, SCREEN, SCREEN_LOOKS, slabGeometry, wornTexture } from './books-3d'
import { BooksView } from './BooksView'

const NO_RAY = () => null
const FONT = '/fonts/inter-latin-700.woff'
const BASE = process.env.NEXT_PUBLIC_BASE_PATH || ''
/** Live from here on, and a little further away until it is a picture again. */
const NEAR = 9, FAR = 11

export interface Place { position: Vec3; rotationY: number }

export function BooksStand({ place }: { place: Place }) {
  const kit = useKitStyle(), look = SCREEN_LOOKS[kit], book = useBooks(), vr = useOasisVR(s => s.active)
  const entries = book.sample ? sampleBook() : book.entries
  const root = useRef<THREE.Group>(null)
  const [near, setNear] = useState(false)
  const tick = useRef(1), here = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ camera }, dt) => {
    tick.current += dt
    if (tick.current < 0.3 || !root.current) return
    tick.current = 0
    root.current.worldToLocal(here.copy(camera.position))
    const away = Math.hypot(here.x, here.z), next = here.z > 0.1 && away < (near ? FAR : NEAR)
    if (next !== near) setNear(next)
  })

  const made = useMemo(() => {
    const top = SCREEN.bottom + SCREEN.h, path = ribbonPath(top - 0.3, 0.24)
    return {
      top, path, length: path[path.length - 1].at,
      frame: frameGeometry(SCREEN.w, SCREEN.h, 0.24, 0.2, 0.06), trim: frameGeometry(SCREEN.w - 0.02, SCREEN.h - 0.02, 0.05, 0.3, 0.02), back: new THREE.BoxGeometry(SCREEN.w + 0.2, SCREEN.h + 0.2, 0.08),
      column: columnGeometry(SCREEN.bottom - 0.36),
      step1: slabGeometry(SCREEN.w + 2.5, 2.2, 0.12, 0.3, 0.035), step2: slabGeometry(SCREEN.w + 2.1, 1.8, 0.12, 0.26, 0.035),
      tower: slabGeometry(SCREEN.tower, top + 0.2, 0.22, 0.1, 0.05), ribbon: ribbonGeometry(path, SCREEN.ribbon),
    }
  }, [])
  const worn = useMemo(wornTexture, [])
  const mats = useMemo(() => ({
    frame: new THREE.MeshStandardMaterial({ color: look.frame, metalness: look.metal, roughness: look.rough, roughnessMap: worn, bumpMap: worn, bumpScale: 0.6, emissive: look.frame, emissiveIntensity: 0.16 }),
    trim: new THREE.MeshStandardMaterial({ color: look.trim, metalness: 0.9, roughness: 0.28, roughnessMap: worn, emissive: look.trim, emissiveIntensity: 0.24 }),
    glow: new THREE.MeshBasicMaterial({ color: look.glow, toneMapped: false }),
  }), [look, worn])
  useEffect(() => () => { Object.values(mats).forEach(m => m.dispose()) }, [mats])
  useEffect(() => () => { worn.dispose(); Object.values(made).forEach(g => { if (g instanceof THREE.BufferGeometry) g.dispose() }) }, [made, worn])

  const top = made.top, sideX = SCREEN.w / 2 + 0.34 + SCREEN.tower / 2
  return (
    <group ref={root} name="books-screen" position={place.position} rotation-y={place.rotationY}>
      <mesh geometry={made.step1} material={mats.frame} rotation-x={-Math.PI / 2} position={[0.55, 0.07, 0.35]} raycast={NO_RAY} receiveShadow />
      <mesh geometry={made.step2} material={mats.frame} rotation-x={-Math.PI / 2} position={[0.55, 0.18, 0.35]} raycast={NO_RAY} receiveShadow />
      <mesh material={mats.glow} position={[0.55, 0.07, 1.455]} raycast={NO_RAY}><boxGeometry args={[SCREEN.w + 1.7, 0.016, 0.02]} /></mesh>
      {[-1, 1].map(s => <mesh key={s} geometry={made.column} material={mats.trim} position={[s * (SCREEN.w / 2 - 0.25), 0.24, -0.12]} raycast={NO_RAY} castShadow />)}
      <group position={[0, SCREEN.bottom + SCREEN.h / 2, 0]}>
        <mesh geometry={made.back} material={mats.frame} position-z={-0.1} raycast={NO_RAY} castShadow />
        <mesh geometry={made.frame} material={mats.frame} raycast={NO_RAY} castShadow />
        <mesh geometry={made.trim} material={mats.trim} raycast={NO_RAY} />
        {[-1, 1].map(x => [-1, 1].map(y => <Ornament key={`${x}${y}`} name="corner" w={1.26} at={[x * (SCREEN.w / 2 + 0.31), y * (SCREEN.h / 2 + 0.31), 0.15]} flipX={x > 0} flipY={y < 0} tint={look.ornament} />))}
        <Ornament name="crest" w={4.1} at={[0, SCREEN.h / 2 + 0.2, 0.06]} tint={look.ornament} />
        <Poster entries={entries} currency={book.currency} look={look} covered={near && !vr} />
        {near && !vr && (
          <group position-z={0.05}>
            <HtmlInScene distanceFactor={400 * SCREEN.w / SCREEN.px} style={{ pointerEvents: 'auto' }}>
              <div style={{ width: SCREEN.px, height: Math.round(SCREEN.px * SCREEN.h / SCREEN.w), boxSizing: 'border-box' }} data-books-screen="">
                <KitPanel title="Receipts & Books" className="bk-window" style={{ width: '100%', height: '100%', boxSizing: 'border-box' }}><BooksView start="books" /></KitPanel>
              </div>
            </HtmlInScene>
          </group>
        )}
      </group>
      <group position={[sideX, 0, 0]}>
        <mesh geometry={made.tower} material={mats.frame} position={[0, (top + 0.2) / 2 + 0.2, -0.12]} raycast={NO_RAY} castShadow />
        <Ornament name="slot" w={SCREEN.tower + 0.34} at={[0, top - 0.16, 0.085]} tint={look.ornament} />
        <LongReceipt geometry={made.ribbon} length={made.length} entries={entries} currency={book.currency} look={look} />
      </group>
      <Months entries={entries} currency={book.currency} trim={mats.trim} />
    </group>
  )
}

/** What the screen shows from afar. Up close it is only the dark behind the page: a see-through page would show both. */
function Poster({ entries, currency, look, covered }: { entries: Parameters<typeof totalsOf>[0]; currency: string; look: (typeof SCREEN_LOOKS)['glass']; covered: boolean }) {
  const pic = useMemo(() => pictureOf(1024, Math.round(1024 * SCREEN.h / SCREEN.w)), [])
  useEffect(() => () => pic.texture.dispose(), [pic])
  useEffect(() => {
    if (covered) return
    const p = periodOf('days', { back: 0, month: '' }, localDay()), mine = entries.filter(e => e.date >= p.from && e.date <= p.to)
    drawPoster(pic.ctx, look, totalsOf(mine), byDay(mine, p.from, p.to), currency)
    pic.texture.needsUpdate = true
  }, [pic, entries, currency, look, covered])
  return <mesh position-z={0.03} raycast={NO_RAY}><planeGeometry args={[SCREEN.w, SCREEN.h]} />{covered ? <meshBasicMaterial key="plain" color={look.back} toneMapped={false} /> : <meshBasicMaterial key="poster" map={pic.texture} toneMapped={false} />}</mesh>
}

/** A painted ornament whose light and dark lift it out of the plane. `w` in metres; brass, or the pale one in the style's colour. */
function Ornament({ name, w, at, flipX, flipY, tint }: { name: 'slot' | 'crest' | 'corner'; w: number; /** Its left upper corner when it is a corner, else the middle of its lower edge (crest) or its middle (slot). */ at: Vec3; flipX?: boolean; flipY?: boolean; tint: string | null }) {
  const map = useTexture(`${BASE}/ui/books/${name}${tint ? '-pale' : ''}.webp`)
  useEffect(() => { map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; map.needsUpdate = true }, [map])
  const image = map.image as { width: number; height: number }, h = w * image.height / image.width
  const shift: Vec3 = name === 'corner' ? [w / 2, -h / 2, 0] : name === 'crest' ? [0, h / 2, 0] : [0, 0, 0]
  return (
    <group position={at} scale={[flipX ? -1 : 1, flipY ? -1 : 1, 1]}>
      <mesh position={shift} raycast={NO_RAY}>
        <planeGeometry args={[w, h, 110, Math.round(110 * h / w)]} />
        <meshStandardMaterial map={map} color={tint ?? '#ffffff'} transparent alphaTest={0.4} displacementMap={map} displacementScale={0.07} metalness={0.4} roughness={0.42} emissiveMap={map} emissive={tint ?? '#ffffff'} emissiveIntensity={0.34} />
      </mesh>
    </group>
  )
}

function LongReceipt({ geometry, length, entries, currency, look }: { geometry: THREE.BufferGeometry; length: number; entries: Parameters<typeof totalsOf>[0]; currency: string; look: (typeof SCREEN_LOOKS)['glass'] }) {
  const pic = useMemo(() => pictureOf(420, Math.round(420 * length / SCREEN.ribbon)), [length])
  useEffect(() => () => pic.texture.dispose(), [pic])
  const list = useMemo(() => [...entries].sort((a, b) => (a.addedAt < b.addedAt ? 1 : a.addedAt > b.addedAt ? -1 : a.date < b.date ? 1 : -1)).slice(0, 24), [entries])
  const first = useRef<string | null>(null), feed = useRef(0)
  useEffect(() => {
    // A new one at the top: the paper moves on by one receipt, in the printer's small steps.
    feed.current = first.current && list[0] && list[0].id !== first.current ? 1 : 0
    first.current = list[0]?.id ?? null
    drawRibbon(pic.ctx, list, currency, look, feed.current * ROW); pic.texture.needsUpdate = true
  }, [pic, list, currency, look])
  const step = useRef(0)
  useFrame((_, dt) => {
    if (feed.current <= 0) return
    step.current += dt
    if (step.current < 0.07) return
    step.current = 0
    feed.current = Math.max(0, feed.current - 1 / 15)
    drawRibbon(pic.ctx, list, currency, look, feed.current * ROW); pic.texture.needsUpdate = true
  })
  return (
    <group position-z={0.19}>
      <mesh geometry={geometry} raycast={NO_RAY} castShadow><meshStandardMaterial map={pic.texture} roughness={0.9} emissiveMap={pic.texture} emissive="#ffffff" emissiveIntensity={0.34} /></mesh>
      <mesh geometry={geometry} raycast={NO_RAY}><meshStandardMaterial color={look.paper} side={THREE.BackSide} roughness={0.9} emissive={look.paper} emissiveIntensity={0.2} /></mesh>
    </group>
  )
}

const COIN = { r: 0.135, h: 0.036, most: 30 }, MONTHS_SHOWN = 6

/** The last six months: a blue-banded stack for what came in, an orange-banded one for what went out. They drop in, coin by coin. */
function Months({ entries, currency, trim }: { entries: Parameters<typeof totalsOf>[0]; currency: string; trim: THREE.Material }) {
  const now = localDay().slice(0, 7)
  const plate = useMemo(() => slabGeometry(0.62, 0.265, 0.02, 0.03, 0.012), [])
  useEffect(() => () => plate.dispose(), [plate])
  const months = useMemo(() => byMonth(entries, addMonths(now, 1 - MONTHS_SHOWN), now), [entries, now])
  const top = Math.max(1, ...months.map(m => Math.max(m.inCents, m.outCents)))
  const coins = (cents: number) => (cents ? Math.max(1, Math.round(cents / top * COIN.most)) : 0)
  const gap = (SCREEN.w - 0.5) / MONTHS_SHOWN, x = (i: number) => -SCREEN.w / 2 + 0.25 + gap * (i + 0.5)
  return (
    <group position={[0, 0.25, 0.72]}>
      <Coins color={IN_COLOR} trim={trim} stacks={months.map((m, i) => ({ x: x(i) - 0.16, n: coins(m.inCents) }))} />
      <Coins color={OUT_COLOR} trim={trim} stacks={months.map((m, i) => ({ x: x(i) + 0.16, n: coins(m.outCents) }))} />
      {months.map((m, i) => {
        const net = m.inCents - m.outCents
        return (
          <group key={m.key} position={[x(i), 0.1, 0.45]} rotation-x={-0.95}>
            <mesh geometry={plate} material={trim} position-z={-0.022} raycast={NO_RAY} castShadow />
            <mesh raycast={NO_RAY} position-z={0.006}><planeGeometry args={[0.56, 0.205]} /><meshStandardMaterial color="#17130d" roughness={0.6} /></mesh>
            <Text font={FONT} position={[0, -0.006, 0.012]} fontSize={0.076} color="#fff3d6" anchorX="center" anchorY="bottom" raycast={NO_RAY}>{m.label}</Text>
            <Text font={FONT} position={[0, -0.008, 0.012]} fontSize={0.072} color="#f0cd7c" anchorX="center" anchorY="top" raycast={NO_RAY}>{m.count ? `${net < 0 ? '−' : '+'}${axisMoney(Math.round(Math.abs(net) / 100) * 100, currency)}` : '–'}</Text>
          </group>
        )
      })}
    </group>
  )
}

function Coins({ stacks, color, trim }: { stacks: Array<{ x: number; n: number }>; color: string; trim: THREE.Material }) {
  const mesh = useRef<THREE.InstancedMesh>(null), since = useRef(0), busy = useRef(true)
  const geometry = useMemo(() => new THREE.CylinderGeometry(COIN.r, COIN.r, COIN.h * 0.9, 30), [])
  const edge = useMemo(() => coinEdge(color), [color])
  const side = useMemo(() => new THREE.MeshStandardMaterial({ map: edge, metalness: 0.5, roughness: 0.34, emissiveMap: edge, emissive: '#ffffff', emissiveIntensity: 0.32 }), [edge])
  const face = useMemo(() => new THREE.MeshStandardMaterial({ color, metalness: 0.35, roughness: 0.3, emissive: color, emissiveIntensity: 0.3 }), [color])
  useEffect(() => () => { geometry.dispose(); edge.dispose(); side.dispose(); face.dispose() }, [geometry, edge, side, face])
  const shape = stacks.map(s => s.n).join()
  useEffect(() => { since.current = 0; busy.current = true }, [shape])
  const at = useMemo(() => new THREE.Object3D(), [])
  useFrame((_, dt) => {
    const m = mesh.current
    if (!m || !busy.current) return
    since.current += Math.min(dt, 0.05)
    let i = 0, falling = false
    stacks.forEach((s, k) => {
      for (let n = 0; n < s.n; n++) {
        const t = Math.max(0, Math.min(1, (since.current - k * 0.07 - n * 0.045) / 0.3)), y = COIN.h * (n + 0.5)
        if (t < 1) falling = true
        // A stack by hand is never quite straight.
        at.position.set(s.x + Math.sin(n * 2.7 + k) * 0.006, y + (1 - t * t) * 0.9, Math.cos(n * 1.9 + k) * 0.006); at.rotation.y = n * 1.3; at.scale.setScalar(t > 0 ? 1 : 0); at.updateMatrix()
        m.setMatrixAt(i++, at.matrix)
      }
    })
    m.count = i; m.instanceMatrix.needsUpdate = true
    busy.current = falling
  })
  return (
    <>
      <instancedMesh ref={mesh} args={[geometry, [side, face, face], MONTHS_SHOWN * COIN.most]} raycast={NO_RAY} frustumCulled={false} castShadow />
      {stacks.map((s, i) => <mesh key={i} material={trim} position={[s.x, -0.004, 0]} raycast={NO_RAY}><cylinderGeometry args={[COIN.r + 0.018, COIN.r + 0.026, 0.014, 30]} /></mesh>)}
    </>
  )
}
