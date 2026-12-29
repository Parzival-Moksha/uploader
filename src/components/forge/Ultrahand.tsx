'use client'

// ░▒▓ ULTRAHAND — G grabs a thing of any size with a beam of light (Battlemage, 24 Dec 2026) ▓▒░
// The keys, the wheel and what he sees; how the thing moves is in lib/forge/ultrahand.ts, the looks in
// lib/forge/ultrahand-look.ts. While he holds something, Q, E, G, Esc, Ctrl+Z and the wheel belong to it alone.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { useOasisStore } from '../../store/oasisStore'
import { isCollabOnlineWorld } from '../../lib/collab/collab-session'
import { claimKeys, controlCode, controlCodes, keyShort } from '../../lib/controls/keybindings'
import { ndcFromEvent } from '../../lib/cursor-aim'
import { objectRecord } from '../../lib/forge/object-record'
import { precompileObject } from '../../lib/forge/scene-warmup'
import { countGrab, createUltrahand, HINT_GRABS } from '../../lib/forge/ultrahand'
import { setBeamHolding, setUltrahandToggle } from '../../lib/forge/ultrahand-bridge'
import { beamMaterial, beamShapeOnce, hint, medals, sheet } from '../../lib/forge/ultrahand-look'
import { useInputManager } from '../../lib/input-manager'
import { getPlayerAvatarPose, LOCAL_PLAYER_OBJECT_NAME } from '../../lib/player-avatar-runtime'
import { scheduleIdleWork } from '../../lib/schedule-idle-work'
import { useMenuLook, type MenuStyleId } from '../../lib/ui-kit/menu-look'
import { mediaWorldNow } from '../../lib/vr/vr-media-controls'
import { isTypingTarget } from '../village/village-actions'
import { castOrigin } from './bolts/aim'
import { busyNow } from './CarryObject'
import { showNotice } from './GlobalNotice'

type Store = ReturnType<typeof useOasisStore.getState>
type Hand = ReturnType<typeof createUltrahand>

/** The world on screen, if he may change it and nothing else is being placed, painted or dragged. */
function editableWorld(s: Store): string | null {
  if (!s.canWriteCurrentWorld() || s.placementPending || s.paintHeldActive || s._undoBatch) return null
  if (isCollabOnlineWorld()) return s._worldReady ? s.viewingWorldId || s.activeWorldId || null : null
  return mediaWorldNow(s)
}

const browserStorage = (): Storage | null => { try { return window.localStorage } catch { return null } }
const noRays = () => {}
const unseen = { noPlacementSurface: true }

/** The four plates, two above the thing and two below. */
const hintTexts = () => {
  const g = keyShort(controlCode('carry'))
  return ['[Wheel] farther or nearer', '[Ctrl] + [Wheel] bigger or smaller', '[Shift] onto the ground', `[${g}] let go   [Esc] put it back`]
}

export function Ultrahand() {
  const scene = useThree(s => s.scene)
  const camera = useThree(s => s.camera)
  const gl = useThree(s => s.gl)
  const { style } = useMenuLook()
  const [held, setHeld] = useState<{ hints: boolean } | null>(null)
  const hand = useMemo(() => createUltrahand(), [])
  const cursor = useRef(new THREE.Vector2())
  const caster = useMemo(() => new THREE.Raycaster(), [])
  const endRef = useRef<(keep: boolean, leaving?: boolean) => void>(() => {})

  /** Where he aims: the cursor, also while the right button turns the view; the crosshair in mouse-look. */
  const aimRay = useMemo(() => () => {
    camera.updateMatrixWorld()
    const crosshair = document.pointerLockElement && !useInputManager.getState().freeMouse
    caster.setFromCamera(crosshair ? new THREE.Vector2(0, 0) : cursor.current, camera)
    return caster.ray
  }, [camera, caster])

  useEffect(() => {
    let selected: { id: string; world: string } | null = null

    const end = (keep: boolean, leaving = false) => {
      const s = useOasisStore.getState()
      // The hold can be lost before (the thing was deleted or moved by somebody else): the keys and the beam go anyway.
      const saved = hand.held ? hand.release(keep && editableWorld(s) === hand.held.world) : false
      claimKeys([])
      setHeld(null)
      // Its handles come back if they were on it.
      if (selected && !s.selectedObjectId && editableWorld(s) === selected.world && objectRecord(s, selected.id)) s.selectObject(selected.id)
      selected = null
      // Leaving a world drops a save still waiting (see CarryObject): this one goes now.
      if (saved && leaving) void useOasisStore.getState().saveWorldNow()?.catch?.(() => {})
    }
    endRef.current = end

    const toggle = () => {
      if (hand.held) { end(true); return }
      if (gl.xr.isPresenting) return
      const s = useOasisStore.getState()
      if (!s.canWriteCurrentWorld()) { showNotice('This world is read only: nothing in it can be moved.', 'warn', { hint: true }); return }
      const world = editableWorld(s)
      if (!world) return
      const pose = getPlayerAvatarPose()
      const taken = hand.take(scene, { ray: aimRay(), player: pose?.position ?? null, body: scene.getObjectByName(LOCAL_PLAYER_OBJECT_NAME) ?? null }, world)
      if (taken !== 'held') {
        showNotice(taken === 'refused' ? 'That one cannot be moved.' : `Point at a thing and press ${keyShort(controlCode('carry'))} to grab it.`, 'info', { hint: true })
        return
      }
      claimKeys(['KeyQ', 'KeyE', ...controlCodes('carry')])
      // The handles would stand in the way of the beam.
      if (s.selectedObjectId === hand.held!.id) { selected = { id: s.selectedObjectId, world }; s.selectObject(null) }
      setHeld({ hints: countGrab(browserStorage()) })
    }
    setUltrahandToggle(toggle)

    const onKeyDown = (event: KeyboardEvent) => {
      if (!hand.held || isTypingTarget(event.target)) return
      hand.keys.floor = event.shiftKey || event.key === 'Shift'
      const undo = (event.ctrlKey || event.metaKey) && event.code === 'KeyZ'
      const plain = !event.ctrlKey && !event.metaKey && !event.altKey
      if (event.key === 'Escape' || undo) end(false)
      else if (!plain) return
      else if (event.code === 'KeyQ') hand.keys.left = true
      else if (event.code === 'KeyE') hand.keys.right = true
      else if (controlCodes('carry').includes(event.code)) { if (!event.repeat) end(true) }
      else return
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'KeyQ') hand.keys.left = false
      if (event.code === 'KeyE') hand.keys.right = false
      if (event.key === 'Shift') hand.keys.floor = false
    }
    const onBlur = () => { hand.keys.left = hand.keys.right = hand.keys.floor = false }
    const onWheel = (event: WheelEvent) => {
      if (!hand.held || (event.target as HTMLElement | null)?.closest?.('[data-ui-panel]')) return
      event.preventDefault()
      event.stopImmediatePropagation()
      const unit = event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? 400 : 1
      // Shift turns some mice's wheel sideways.
      hand.scroll((event.deltaY || event.deltaX) * unit, event.ctrlKey || event.metaKey)
    }
    const onMove = (event: PointerEvent) => {
      if (document.pointerLockElement || event.target !== gl.domElement) return
      const at = ndcFromEvent(event, gl.domElement.getBoundingClientRect())
      cursor.current.set(at.x, at.y)
    }
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('blur', onBlur)
    window.addEventListener('wheel', onWheel, { capture: true, passive: false })
    window.addEventListener('pointermove', onMove, { capture: true, passive: true })
    return () => {
      end(true)
      setUltrahandToggle(null)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('wheel', onWheel, true)
      window.removeEventListener('pointermove', onMove, true)
    }
  }, [scene, gl, hand, aimRay])

  useEffect(() => prepareLooks(style), [style])
  useEffect(() => {
    setBeamHolding(held !== null)
    return () => setBeamHolding(false)
  }, [held])

  return held ? <Held hand={hand} style={style} hints={held.hints} aimRay={aimRay} endRef={endRef} /> : null
}

/** Shapes, pictures and shaders of the style, made in quiet moments, so the first grab does not hold the picture up. */
function prepareLooks(style: MenuStyleId): () => void {
  let cancel = () => {}
  const all = new THREE.Group()
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => all.add(new THREE.Mesh(geometry, material))
  const jobs = [
    () => add(beamShapeOnce(), beamMaterial(style)),
    () => { const { Q, E } = medals(style); for (const m of [Q, E]) { add(m.medal, m.metal); add(m.arrow, m.arrowMetal); add(sheet(), m.letter) } },
    ...(Number(browserStorage()?.getItem('oasis-ultrahand-grabs') ?? 0) < HINT_GRABS ? hintTexts().map(text => () => add(sheet(), hint(style, text).material)) : []),
    () => { void precompileObject(all) },
  ]
  const next = () => { jobs.shift()?.(); if (jobs.length) cancel = scheduleIdleWork(next) }
  const timer = setTimeout(() => { cancel = scheduleIdleWork(next) }, 5000)
  return () => { clearTimeout(timer); cancel() }
}

/** How far in front of the eye the medallions hang: they are drawn over everything, so only their size on screen matters. */
const HANG = 2
const clamp = THREE.MathUtils.clamp
const PLATE_HIGH = 0.1

/** Where the menu buttons on the left end, from -1 (left edge of the picture) to 1; -1 without them. The signs are
 *  drawn in the picture, under the page's buttons, so they stay clear of that strip (Citizens, 25 Dec 2026). */
function railEdge(canvas: HTMLCanvasElement): number {
  const rail = document.querySelector('[aria-label="Spells menu"]')?.getBoundingClientRect()
  const view = canvas.getBoundingClientRect()
  if (!rail?.width || !view.width) return -1
  const edge = ((rail.right + 8 - view.left) / view.width) * 2 - 1
  return edge < 0 ? Math.max(-1, edge) : -1
}

function Held({ hand, style, hints, aimRay, endRef }: { hand: Hand; style: MenuStyleId; hints: boolean; aimRay: () => THREE.Ray; endRef: { current: (keep: boolean, leaving?: boolean) => void } }) {
  const board = useRef<THREE.Group>(null)
  const left = useRef<THREE.Group>(null)
  const right = useRef<THREE.Group>(null)
  const plateRefs = useRef<Array<THREE.Mesh | null>>([])
  const canvas = useThree(s => s.gl.domElement)
  const size = useThree(s => s.size)
  const edge = useMemo(() => railEdge(canvas), [canvas, size]) // eslint-disable-line react-hooks/exhaustive-deps
  const age = useRef(0)
  const lit = useRef([0, 0])
  const { Q, E } = medals(style)
  const beam = beamMaterial(style)
  const plates = useMemo(() => hints ? hintTexts().map(text => hint(style, text)) : [], [hints, style])
  const thing = useMemo(() => new THREE.Vector3(), [])
  const view = useMemo(() => new THREE.Vector3(), [])

  useFrame(({ camera }, delta) => {
    const s = useOasisStore.getState()
    const busy = busyNow()
    // A menu, a trip or another world: he lets go of it where it is.
    if (busy) { endRef.current(true, busy === 'busy'); return }
    if (!hand.held || editableWorld(s) !== hand.held.world) { endRef.current(false); return }
    const ray = aimRay()
    if (!hand.step(ray, delta)) { endRef.current(false); return }
    const dt = Math.min(delta, 0.1)
    age.current += dt

    // The beam: from his hand, leaving the way he looks, bending to the thing as it trails behind.
    const u = beam.uniforms
    hand.gripPoint(thing)
    // From the hand whatever the distance (a cast at something close leaves from the eye instead).
    const from = castOrigin(camera, 1000).origin
    const length = Math.max(0.05, from.distanceTo(thing))
    u.uHand.value.copy(from)
    u.uThing.value.copy(thing)
    u.uBend.value.copy(from).addScaledVector(ray.direction, length * 0.55).lerp(view.copy(from).lerp(thing, 0.5), 0.35)
    u.uBend.value.y += length * 0.03
    u.uTime.value = age.current
    u.uLength.value = length
    u.uGrow.value = 1 - Math.pow(1 - Math.min(1, age.current / 0.18), 3)
    u.uWidth.value = clamp(0.026 + length * 0.0032, 0.03, 0.1) * (1 + 1.3 * Math.exp(-age.current * 7))
    u.uTurn.value += hand.turning * dt * 6

    // The medallions stand left and right of the thing, always inside the picture, always the same size to the eye.
    const group = board.current
    if (!group || !(camera as THREE.PerspectiveCamera).isPerspectiveCamera) return
    const lens = camera as THREE.PerspectiveCamera
    group.position.setFromMatrixPosition(camera.matrixWorld)
    group.quaternion.setFromRotationMatrix(camera.matrixWorld)
    const tall = Math.tan(THREE.MathUtils.degToRad(lens.getEffectiveFOV()) / 2)
    const broad = tall * lens.aspect
    view.copy(hand.centre).applyMatrix4(camera.matrixWorldInverse)
    const far = Math.max(0.3, -view.z)
    const { wide, high } = hand.extent
    const [x, y] = [clamp(view.x / far / broad, -0.7, 0.7), clamp(view.y / far / tall, -0.45, 0.5)]
    const medal = 0.088
    const aside = wide / far / broad + (medal * 2.3) / lens.aspect
    const place = (at: THREE.Object3D | null, px: number, py: number) => at?.position.set(px * broad * HANG, py * tall * HANG, -HANG)
    const rise = high / far / tall
    const above = clamp(y + rise + 0.2, 0, 0.62)
    const under = clamp(y - rise - 0.24, -0.52, -0.1)
    // Between the plates also where the menu pushes sign and plates over each other.
    const beside = clamp(y, under + 0.16, above - 0.16)
    place(left.current, clamp(x - aside, Math.max(-0.88, edge + (medal * 2.2) / lens.aspect), 0.5), beside)
    place(right.current, clamp(x + aside, -0.5, 0.88), beside)
    ;[[left.current, Q, -1], [right.current, E, 1]].forEach((row, i) => {
      const [at, sign, way] = row as [THREE.Group | null, typeof Q, number]
      if (!at) return
      const pressed = hand.turning === way
      const glow = lit.current[i] = THREE.MathUtils.damp(lit.current[i], pressed ? 1 : 0, 14, dt)
      const pop = 1 - Math.pow(1 - Math.min(1, age.current / 0.22), 3)
      at.scale.setScalar(medal * tall * HANG * pop * (1 + 0.14 * glow))
      at.visible = hand.turns
      sign.metal.color.setScalar(0.62 + 0.3 * glow)
      sign.arrowMetal.color.setScalar(0.62 + 0.75 * glow)
      const arrow = at.children[at.children.length - 1].children[0]
      if (pressed) arrow.rotation.y += way * dt * (1 + 5 * glow)
      else arrow.rotation.y = THREE.MathUtils.damp(Math.atan2(Math.sin(arrow.rotation.y), Math.cos(arrow.rotation.y)), Math.sin(age.current * 2) * 0.1, 10, dt)
    })
    ;[above + 0.115, above, under, under - 0.115].forEach((py, i) => {
      if (!plates[i]) return
      const half = (plates[i].aspect * PLATE_HIGH) / 2 / broad / HANG
      place(plateRefs.current[i], clamp(x, Math.min(0.55, Math.max(-0.55, edge + half)), 0.55), py)
    })
  })

  return (
    <>
      <mesh geometry={beamShapeOnce()} material={beam} frustumCulled={false} raycast={noRays} userData={unseen} renderOrder={5} dispose={null} />
      <group ref={board} userData={unseen}>
        {([[left, Q, 0.42], [right, E, -0.42]] as const).map(([ref, medal, turn], i) => (
          <group key={i} ref={ref} scale={0}>
            <group rotation={[0, turn, 0]}>
              <mesh geometry={medal.medal} material={medal.metal} frustumCulled={false} raycast={noRays} renderOrder={1e6} dispose={null} />
              <mesh geometry={sheet()} material={medal.letter} position={[0, 0.06, 0.09]} scale={1.5} frustumCulled={false} raycast={noRays} renderOrder={1e6 + 1} dispose={null} />
            </group>
            <group rotation={[0.55, 0, 0]}>
              <mesh geometry={medal.arrow} material={medal.arrowMetal} frustumCulled={false} raycast={noRays} renderOrder={1e6 + 2} dispose={null} />
            </group>
          </group>
        ))}
        {plates.map((plate, i) => (
          <mesh key={i} ref={mesh => { plateRefs.current[i] = mesh }} geometry={sheet()} material={plate.material} scale={[PLATE_HIGH * plate.aspect * 1.5, PLATE_HIGH * 1.5, 1]} position={[0, 0, -HANG]} frustumCulled={false} raycast={noRays} renderOrder={1e6 + 3} dispose={null} />
        ))}
      </group>
    </>
  )
}
