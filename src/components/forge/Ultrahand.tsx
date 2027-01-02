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
import { canHoldSelected, countGrab, createUltrahand, grabHints, HINT_GRABS, selectedHints } from '../../lib/forge/ultrahand'
import {
  clearPeerGrabs,
  getLocalGrabHolder,
  getPeerGrabs,
  LOCAL_GRAB_HOLDER,
  setBeamCanGrab,
  setBeamHolding,
  setLocalGrabRevoker,
  setUltrahandCancel,
  setUltrahandControls,
  setUltrahandToggle,
  subscribePeerGrabs,
  type PeerGrabFinal,
  type UltrahandControl,
} from '../../lib/forge/ultrahand-bridge'
import { PLACE_AGAIN } from '../../lib/forge/object-grab'
import { beamMaterial, beamShapeOnce, hint, medals, sheet } from '../../lib/forge/ultrahand-look'
import { useInputManager } from '../../lib/input-manager'
import { setLiveObjectTransform } from '../../lib/live-object-transforms'
import { isProbablyMobileDevice } from '../../lib/mobile-controls'
import { getPlayerAvatarPose, LOCAL_PLAYER_OBJECT_NAME } from '../../lib/player-avatar-runtime'
import { scheduleIdleWork } from '../../lib/schedule-idle-work'
import { staticMatrixKeeper } from '../../lib/static-matrix'
import { useMenuLook, type MenuStyleId } from '../../lib/ui-kit/menu-look'
import { mediaWorldNow } from '../../lib/vr/vr-media-controls'
import { worldMutationBus } from '../../lib/world-mutation-bus'
import { drawnBounds } from '../../lib/forge/world-ground'
import { useOldHandles } from '../../lib/forge/old-handles'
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

const hintTexts = (all: boolean) => grabHints(keyShort(controlCode('carry')), all)

const selectedTexts = (old: boolean) => {
  const key = (id: 'carry' | 'handle-move' | 'handle-turn' | 'handle-scale') => controlCode(id) ? keyShort(controlCode(id)) : ''
  return selectedHints({ grab: key('carry'), move: key('handle-move'), turn: key('handle-turn'), scale: key('handle-scale') }, old)
}

export function Ultrahand() {
  const scene = useThree(s => s.scene)
  const camera = useThree(s => s.camera)
  const gl = useThree(s => s.gl)
  const { style } = useMenuLook()
  const [held, setHeld] = useState<{ hints: boolean; mobile: boolean; id: string; turns: boolean } | null>(null)
  const hand = useMemo(() => createUltrahand(), [])
  const cursor = useRef(new THREE.Vector2())
  const caster = useMemo(() => new THREE.Raycaster(), [])
  const endRef = useRef<(keep: boolean, leaving?: boolean, skipBroadcast?: boolean) => void>(() => {})
  const activeWorldId = useOasisStore(s => s.activeWorldId)
  const viewingWorldId = useOasisStore(s => s.viewingWorldId)
  const selectedId = useOasisStore(s => s.selectedObjectId)
  const old = useOldHandles()
  const oldRef = useRef(old)
  oldRef.current = old

  /** Where he aims: screen centre on a phone or in mouse-look; the cursor on desktop. */
  const aimRay = useMemo(() => () => {
    camera.updateMatrixWorld()
    const crosshair = isProbablyMobileDevice() || (Boolean(document.pointerLockElement) && !useInputManager.getState().freeMouse)
    caster.setFromCamera(crosshair ? new THREE.Vector2(0, 0) : cursor.current, camera)
    return caster.ray
  }, [camera, caster])

  useEffect(() => {
    clearPeerGrabs()
  }, [activeWorldId, viewingWorldId])

  useEffect(() => {
    let selected: { id: string; world: string } | null = null

    const holderId = () => getLocalGrabHolder() ?? LOCAL_GRAB_HOLDER

    const broadcastGrabRelease = (id: string, final?: PeerGrabFinal | null) => {
      worldMutationBus.broadcast({
        kind: 'object_grab',
        payload: {
          id,
          holder: holderId(),
          active: false,
          ...(final?.position ? { position: final.position } : {}),
          ...(final?.rotation ? { rotation: final.rotation } : {}),
          ...(final?.scale !== undefined ? { scale: final.scale } : {}),
        },
      })
    }

    const end = (keep: boolean, leaving = false, skipBroadcast = false) => {
      const s = useOasisStore.getState()
      const prevId = hand.held?.id ?? null
      const finalLive = keep ? hand.liveTransform() : null
      // The hold can be lost before (the thing was deleted or moved by somebody else): the keys and the beam go anyway.
      const saved = hand.held ? hand.release(keep && editableWorld(s) === hand.held.world) : false
      if (prevId && !skipBroadcast) broadcastGrabRelease(prevId, saved ? finalLive : null)
      hand.keys.left = hand.keys.right = hand.keys.pull = hand.keys.push = hand.keys.floor = false
      claimKeys([])
      setHeld(null)
      // Its arrows come back if they were on it. Without them it is put down and done: the next G takes what he points at.
      if (selected && oldRef.current && !s.selectedObjectId && editableWorld(s) === selected.world && objectRecord(s, selected.id)) s.selectObject(selected.id)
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
      const mobile = isProbablyMobileDevice()
      const pose = getPlayerAvatarPose()
      const taken = hand.take(scene, { ray: aimRay(), player: pose?.position ?? null, body: scene.getObjectByName(LOCAL_PLAYER_OBJECT_NAME) ?? null }, world)
      if (taken !== 'held') {
        showNotice(
          taken === 'refused'
            ? 'Someone else is holding that, or it cannot be moved.'
            : mobile
              ? 'Look at something you can move and tap Grab.'
              : `Point at a thing and press ${keyShort(controlCode('carry'))} to grab it.`,
          'info',
          { hint: true },
        )
        return
      }
      const live = hand.liveTransform()
      if (live) {
        worldMutationBus.broadcast({
          kind: 'object_grab',
          payload: { id: live.id, holder: holderId(), active: true, position: live.position, rotation: live.rotation, scale: live.scale },
        })
      }
      claimKeys(['KeyQ', 'KeyE', ...controlCodes('carry')])
      // The handles would stand in the way of the beam.
      if (s.selectedObjectId === hand.held!.id) { selected = { id: s.selectedObjectId, world }; s.selectObject(null) }
      setBeamCanGrab(false)
      setHeld({ hints: !mobile && countGrab(browserStorage()), mobile, id: hand.held!.id, turns: hand.turns })
    }
    setUltrahandToggle(toggle)
    setUltrahandCancel(() => { if (hand.held) end(false) })
    setLocalGrabRevoker((id: string) => { if (hand.held?.id === id) end(false, false, true) })
    setUltrahandControls(
      (control: UltrahandControl, active: boolean) => {
        if (!hand.held) return
        hand.keys[control] = active
        if (active && (control === 'pull' || control === 'push')) {
          hand.scroll(control === 'push' ? -80 : 80, false)
        }
      },
      () => { hand.keys.left = hand.keys.right = hand.keys.pull = hand.keys.push = hand.keys.floor = false },
    )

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
    const onBlur = () => { hand.keys.left = hand.keys.right = hand.keys.pull = hand.keys.push = hand.keys.floor = false }
    const onWheel = (event: WheelEvent) => {
      if (!hand.held || (event.target as HTMLElement | null)?.closest?.('[data-ui-panel]')) return
      event.preventDefault()
      event.stopImmediatePropagation()
      const unit = event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? 400 : 1
      // Shift turns some mice's wheel sideways.
      hand.scroll((event.deltaY || event.deltaX) * unit, event.ctrlKey || event.metaKey)
    }
    const onMove = (event: PointerEvent) => {
      if (document.pointerLockElement || event.target !== gl.domElement || isProbablyMobileDevice()) return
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
      setUltrahandCancel(null)
      setLocalGrabRevoker(null)
      setUltrahandControls(null, null)
      setBeamCanGrab(false)
      clearPeerGrabs()
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('wheel', onWheel, true)
      window.removeEventListener('pointermove', onMove, true)
    }
  }, [scene, gl, hand, aimRay])

  useEffect(() => prepareLooks(style), [style])
  useEffect(() => {
    setBeamHolding(held !== null, held?.id ?? null, held?.turns ?? false)
    return () => setBeamHolding(false)
  }, [held])

  return (
    <>
      <UltrahandWatcher scene={scene} hand={hand} aimRay={aimRay} />
      {!held && selectedId && !isProbablyMobileDevice() ? <SelectedSigns key={selectedId} id={selectedId} scene={scene} style={style} old={old} /> : null}
      {held ? <Held hand={hand} style={style} hints={held.hints} mobile={held.mobile} aimRay={aimRay} endRef={endRef} /> : null}
    </>
  )
}

/** Watches mobile grabbable target availability (for the context Grab button) and smoothly applies live peer grabs. */
function UltrahandWatcher({ scene, hand, aimRay }: { scene: THREE.Scene; hand: Hand; aimRay: () => THREE.Ray }) {
  const probeAt = useRef(0)
  const peerNodes = useRef(new Map<string, {
    node: THREE.Object3D
    releaseStatic: () => void
    startPos: THREE.Vector3
    startRot: THREE.Euler
    startScale: THREE.Vector3
  }>())

  const releasePeerNode = (id: string, final?: PeerGrabFinal) => {
    const held = peerNodes.current.get(id)
    if (!held) return
    peerNodes.current.delete(id)
    const { node, releaseStatic, startPos, startRot, startScale } = held
    releaseStatic()
    const s = useOasisStore.getState()
    const record = objectRecord(s, id)
    if (!record) return
    const isLight = s.worldLights.some(l => l.id === id)
    const own = (record && typeof record === 'object' ? record : {}) as {
      position?: [number, number, number]
      rotation?: [number, number, number]
      scale?: [number, number, number] | number
    }
    const current = isLight ? undefined : s.transforms[id]
    const position = final?.position ?? current?.position ?? own.position
    const rotation = final?.rotation ?? current?.rotation ?? own.rotation
    const scale = final?.scale ?? current?.scale ?? own.scale
    if (position) node.position.set(...position)
    else node.position.copy(startPos)
    if (rotation) node.rotation.set(...rotation)
    else node.rotation.copy(startRot)
    if (typeof scale === 'number' && Number.isFinite(scale) && scale > 0) node.scale.setScalar(scale)
    else if (Array.isArray(scale) && scale.length === 3) node.scale.set(...scale)
    else node.scale.copy(startScale)
    node.updateMatrixWorld(true)
    setLiveObjectTransform(id, {
      position: [node.position.x, node.position.y, node.position.z],
      rotation: [node.rotation.x, node.rotation.y, node.rotation.z],
      scale: [node.scale.x, node.scale.y, node.scale.z],
    })
    node.dispatchEvent({ type: PLACE_AGAIN } as never)
  }

  useEffect(() => {
    const unsub = subscribePeerGrabs((releasedIds, finals) => {
      for (const id of releasedIds) releasePeerNode(id, finals.get(id))
    })
    return () => {
      unsub()
      for (const id of [...peerNodes.current.keys()]) releasePeerNode(id)
    }
  }, [])

  const findSceneNode = (id: string): THREE.Object3D | null => {
    let found: THREE.Object3D | null = null
    scene.traverseVisible(node => {
      if (!found && node.userData.oasisObjectId === id) found = node
    })
    return found
  }

  useFrame((_state, delta) => {
    const now = performance.now()
    // 1. Mobile context Grab button: poll at ~6 Hz only on mobile when not holding and in a writable world.
    if (now - probeAt.current >= 160) {
      probeAt.current = now
      if (!isProbablyMobileDevice() || hand.held) {
        setBeamCanGrab(false)
      } else {
        const s = useOasisStore.getState()
        const canEdit = !busyNow() && editableWorld(s) !== null
        if (!canEdit) {
          setBeamCanGrab(false)
        } else {
          const pose = getPlayerAvatarPose()
          const targetId = hand.canTake(scene, {
            ray: aimRay(),
            player: pose?.position ?? null,
            body: scene.getObjectByName(LOCAL_PLAYER_OBJECT_NAME) ?? null,
          })
          setBeamCanGrab(targetId !== null)
        }
      }
    }

    // 2. Smoothly follow any objects currently held by remote visitors in this room.
    const activePeers = getPeerGrabs()
    if (activePeers.length === 0) {
      if (peerNodes.current.size > 0) {
        for (const id of [...peerNodes.current.keys()]) releasePeerNode(id)
      }
      return
    }
    const activeIds = new Set(activePeers.map(p => p.id))
    for (const id of [...peerNodes.current.keys()]) {
      if (!activeIds.has(id)) releasePeerNode(id)
    }
    const dt = Math.min(delta, 0.1)
    const alpha = 1 - Math.exp(-18 * dt)
    for (const peer of activePeers) {
      if (hand.held?.id === peer.id) continue
      let tracked = peerNodes.current.get(peer.id)
      if (!tracked || !tracked.node.parent) {
        if (tracked) releasePeerNode(peer.id)
        const node = findSceneNode(peer.id)
        if (!node) continue
        tracked = {
          node,
          releaseStatic: staticMatrixKeeper.hold(node),
          startPos: node.position.clone(),
          startRot: node.rotation.clone(),
          startScale: node.scale.clone(),
        }
        peerNodes.current.set(peer.id, tracked)
      }
      const { node } = tracked
      if (peer.position) {
        node.position.set(
          THREE.MathUtils.lerp(node.position.x, peer.position[0], alpha),
          THREE.MathUtils.lerp(node.position.y, peer.position[1], alpha),
          THREE.MathUtils.lerp(node.position.z, peer.position[2], alpha),
        )
      }
      if (peer.rotation) {
        node.rotation.set(peer.rotation[0], peer.rotation[1], peer.rotation[2])
      }
      if (typeof peer.scale === 'number' && Number.isFinite(peer.scale) && peer.scale > 0) {
        node.scale.setScalar(peer.scale)
      } else if (Array.isArray(peer.scale) && peer.scale.length === 3) {
        node.scale.set(peer.scale[0], peer.scale[1], peer.scale[2])
      }
      node.updateMatrixWorld(true)
      setLiveObjectTransform(peer.id, {
        position: [node.position.x, node.position.y, node.position.z],
        rotation: [node.rotation.x, node.rotation.y, node.rotation.z],
        scale: [node.scale.x, node.scale.y, node.scale.z],
      })
    }
  })

  return null
}

/** Shapes, pictures and shaders of the style, made in quiet moments, so the first grab does not hold the picture up. */
function prepareLooks(style: MenuStyleId): () => void {
  let cancel = () => {}
  const all = new THREE.Group()
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => all.add(new THREE.Mesh(geometry, material))
  const jobs = [
    () => add(beamShapeOnce(), beamMaterial(style)),
    () => { const { Q, E } = medals(style); for (const m of [Q, E]) { add(m.medal, m.metal); add(m.arrow, m.arrowMetal); add(sheet(), m.letter) } },
    ...hintTexts(Number(browserStorage()?.getItem('oasis-ultrahand-grabs') ?? 0) < HINT_GRABS).flatMap(text => text ? [() => add(sheet(), hint(style, text).material)] : []),
    ...selectedTexts(false).map(text => () => add(sheet(), hint(style, text).material)),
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

/** What to press, at the thing he selected: under it, always inside the picture, in front of everything. */
function SelectedSigns({ id, scene, style, old }: { id: string; scene: THREE.Scene; style: MenuStyleId; old: boolean }) {
  const board = useRef<THREE.Group>(null)
  const plateRefs = useRef<Array<THREE.Mesh | null>>([])
  const [holds, setHolds] = useState(() => canHoldSelected(scene))
  const plates = useMemo(() => holds ? selectedTexts(old).map(text => hint(style, text)) : [], [holds, old, style])
  const seen = useRef({ node: null as THREE.Object3D | null, at: -Infinity, matrix: new THREE.Matrix4(), centre: new THREE.Vector3(), wide: 0, high: 0 })
  const view = useMemo(() => new THREE.Vector3(), [])

  useFrame(({ camera, gl }) => {
    const group = board.current
    if (!group) return
    const s = useOasisStore.getState()
    const lens = camera as THREE.PerspectiveCamera
    group.visible = lens.isPerspectiveCamera && !gl.xr.isPresenting && !busyNow() && editableWorld(s) !== null
    if (!group.visible) return
    // Where it is and how big: looked up again only when it moved, four times a second at most.
    const now = performance.now()
    const own = seen.current
    if (now - own.at > 250 && (!own.node?.parent || !own.matrix.equals(own.node.matrixWorld))) {
      own.at = now
      if (!own.node?.parent) {
        own.node = null
        scene.traverseVisible(node => { if (!own.node && node.userData.oasisObjectId === id) own.node = node })
      }
      if (own.node) {
        own.matrix.copy(own.node.matrixWorld)
        const box = drawnBounds(own.node)
        if (box.isEmpty()) { own.centre.setFromMatrixPosition(own.matrix); own.wide = own.high = 0.15 }
        else { box.getCenter(own.centre); own.wide = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2; own.high = (box.max.y - box.min.y) / 2 }
        setHolds(canHoldSelected(scene))
      }
    }
    if (!own.node) { group.visible = false; return }
    group.position.setFromMatrixPosition(camera.matrixWorld)
    group.quaternion.setFromRotationMatrix(camera.matrixWorld)
    const tall = Math.tan(THREE.MathUtils.degToRad(lens.getEffectiveFOV()) / 2)
    const broad = tall * lens.aspect
    view.copy(own.centre).applyMatrix4(camera.matrixWorldInverse)
    const far = Math.max(0.3, -view.z)
    const ahead = view.z < -0.3
    const x = ahead ? clamp(view.x / far / broad, -0.55, 0.55) : 0
    const under = ahead ? clamp((view.y - own.high) / far / tall - 0.12, -0.52, 0.5) : -0.52
    plates.forEach((plate, i) => {
      const half = (plate.aspect * PLATE_HIGH) / 2 / broad / HANG
      const room = Math.max(0, 0.96 - half)
      plateRefs.current[i]?.position.set(clamp(x, -room, room) * broad * HANG, (under - i * 0.115) * tall * HANG, -HANG)
    })
  })

  return (
    <group ref={board} userData={unseen} visible={false}>
      {plates.map((plate, i) => (
        <mesh key={i} ref={mesh => { plateRefs.current[i] = mesh }} geometry={sheet()} material={plate.material} scale={[PLATE_HIGH * plate.aspect * 1.5, PLATE_HIGH * 1.5, 1]} position={[0, 0, -HANG]} frustumCulled={false} raycast={noRays} renderOrder={1e6 + 3} dispose={null} />
      ))}
    </group>
  )
}

function Held({ hand, style, hints, mobile, aimRay, endRef }: { hand: Hand; style: MenuStyleId; hints: boolean; mobile: boolean; aimRay: () => THREE.Ray; endRef: { current: (keep: boolean, leaving?: boolean, skipBroadcast?: boolean) => void } }) {
  const board = useRef<THREE.Group>(null)
  const left = useRef<THREE.Group>(null)
  const right = useRef<THREE.Group>(null)
  const plateRefs = useRef<Array<THREE.Mesh | null>>([])
  const canvas = useThree(s => s.gl.domElement)
  const size = useThree(s => s.size)
  const edge = useMemo(() => railEdge(canvas), [canvas, size]) // eslint-disable-line react-hooks/exhaustive-deps
  const age = useRef(0)
  const lit = useRef([0, 0])
  const lastSync = useRef({ at: 0, sig: '' })
  const { Q, E } = medals(style)
  const beam = beamMaterial(style)
  // A light has no size.
  const sizes = hand.turns
  const plates = useMemo(() => mobile ? [] : hintTexts(hints).map((text, i) => text && (sizes || i !== 1) ? hint(style, text) : null), [hints, mobile, sizes, style])
  const thing = useMemo(() => new THREE.Vector3(), [])
  const view = useMemo(() => new THREE.Vector3(), [])

  useFrame(({ camera }, delta) => {
    const s = useOasisStore.getState()
    const busy = busyNow()
    // A menu, a trip or another world: he lets go of it where it is.
    if (busy) { endRef.current(true, busy === 'busy'); return }
    if (!hand.held || editableWorld(s) !== hand.held.world) { endRef.current(false); return }
    const ray = aimRay()
    if (!hand.step(ray, delta)) { endRef.current(false, false, true); return }
    const dt = Math.min(delta, 0.1)
    age.current += dt

    // Broadcast live transform to peers (throttled ~12 Hz on motion, 600 ms keepalive while still).
    const live = hand.liveTransform()
    if (live) {
      const now = performance.now()
      const sig = `${live.position.map(n => n.toFixed(3)).join(',')}|${live.rotation.map(n => n.toFixed(3)).join(',')}|${Array.isArray(live.scale) ? live.scale.map(n => n.toFixed(3)).join(',') : live.scale.toFixed(3)}`
      const elapsed = now - lastSync.current.at
      if ((sig !== lastSync.current.sig && elapsed >= 80) || elapsed >= 600) {
        lastSync.current = { at: now, sig }
        worldMutationBus.broadcast({
          kind: 'object_grab',
          payload: { id: live.id, holder: getLocalGrabHolder() ?? LOCAL_GRAB_HOLDER, active: true, position: live.position, rotation: live.rotation, scale: live.scale },
        })
      }
    }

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
      at.visible = !mobile && hand.turns
      sign.metal.color.setScalar(0.62 + 0.3 * glow)
      sign.arrowMetal.color.setScalar(0.62 + 0.75 * glow)
      const arrow = at.children[at.children.length - 1].children[0]
      if (pressed) arrow.rotation.y += way * dt * (1 + 5 * glow)
      else arrow.rotation.y = THREE.MathUtils.damp(Math.atan2(Math.sin(arrow.rotation.y), Math.cos(arrow.rotation.y)), Math.sin(age.current * 2) * 0.1, 10, dt)
    })
    ;[above + 0.115, above, under, under - 0.115].forEach((py, i) => {
      const plate = plates[i]
      if (!plate) return
      const half = (plate.aspect * PLATE_HIGH) / 2 / broad / HANG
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
        {plates.map((plate, i) => plate && (
          <mesh key={i} ref={mesh => { plateRefs.current[i] = mesh }} geometry={sheet()} material={plate.material} scale={[PLATE_HIGH * plate.aspect * 1.5, PLATE_HIGH * 1.5, 1]} position={[0, 0, -HANG]} frustumCulled={false} raycast={noRays} renderOrder={1e6 + 3} dispose={null} />
        ))}
      </group>
    </>
  )
}
