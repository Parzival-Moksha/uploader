// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// PAINT CURSOR ░▒▓█ The wand-tip raycaster + stroke writer █▓▒░
// ─═̷─═̷─ॐ─═̷─═̷─ Hold to paint. Strokes ride the multiplayer mutation channel ─═̷─═̷─ॐ─═̷─═̷─
//
// Sampling lives in useFrame, NOT pointermove — that way WASD/QE camera motion
// (and pointer-locked mouselook) records points even when no pointer event
// fires. The pointer event handlers now just bracket the stroke (down=start,
// up=end) and cache the latest cursor for the unlocked case.
//
// In pointer-locked modes (noclip, third-person, paint) the OS cursor freezes
// at the moment of lock and clientX/Y go stale. We force NDC (0,0) — strokes
// always land on the crosshair, matching the existing PointerLockRaycaster
// fix in Scene.tsx.
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

'use client'

import { brushStrokeEnded, brushStrokeMoved, brushStrokeStarted } from '../../lib/sound-moments'
import { useFrame, useThree } from '@react-three/fiber'
import { useCallback, useEffect, useRef, useState } from 'react'
import * as THREE from 'three'

import {
  PAINT_MAX_POINTS,
  PAINT_MIN_POINT_DISTANCE,
  distanceBetween,
  fitStrokePoints,
  makeStrokeId,
  type PaintStroke,
} from '@/lib/forge/paint-stroke'
import {
  appendLiveStrokePoint,
  endLiveStroke,
  startLiveStroke,
} from '@/lib/forge/live-strokes'
import { worldMutationBus } from '@/lib/world-mutation-bus'
import { useOasisStore } from '@/store/oasisStore'
import { Sparkler } from './Sparkler'

const SAMPLE_INTERVAL_MS = 33
/** The others see the stroke grow at most this often. Every sample went to the room before (30-140 a second), past its
 *  30 a second for one player: the room refused the rest, and each refusal loaded the world again (16 Dec). */
const LIVE_POINT_SEND_INTERVAL_MS = 80

interface PaintCursorProps {
  /** When false, the cursor is dormant — no events captured, no sparkler. */
  active: boolean
  /** Stable id for this client (paired with author color tint on the sparkler). */
  authorId: string
  /** Author color used to tint the wand-tip sparkler. */
  authorColor: string
}

export function PaintCursor({ active, authorId, authorColor }: PaintCursorProps) {
  const { gl, camera, scene } = useThree()
  const settings = useOasisStore(s => s.paintBrushSettings)
  const addPaintStroke = useOasisStore(s => s.addPaintStroke)
  const selectObject = useOasisStore(s => s.selectObject)
  const setInspectedObject = useOasisStore(s => s.setInspectedObject)

  // Sparkler position — only set during active painting, cleared on finish.
  const [cursorWorldPos, setCursorWorldPos] = useState<[number, number, number] | null>(null)

  // Mutable per-stroke state — refs so we don't trigger re-renders mid-drag.
  const strokeIdRef = useRef<string | null>(null)
  const owner = useRef<number | null>(null)
  const lastSampleAtRef = useRef(0)
  const lastPointSentAtRef = useRef(0)
  const lastSampleRef = useRef<[number, number, number] | null>(null)
  const pointCountRef = useRef(0)
  const allPointsRef = useRef<number[]>([])
  // Latest cursor position from pointer events — only used in non-pointer-lock
  // mode (when we actually have a meaningful clientX/Y). In pointer-lock we
  // ignore it and use NDC (0,0).
  const lastPointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 })
  // Pinned style for the current drag — locked at pointerdown so panel wiggles
  // mid-stroke don't change thickness/color halfway through.
  const styleRef = useRef(settings)
  // Live settings ref — read inside event handlers + useFrame so the effect
  // can keep its dep array short.
  const liveSettingsRef = useRef(settings)
  const raycasterRef = useRef(new THREE.Raycaster())
  useEffect(() => { liveSettingsRef.current = settings }, [settings])

  const pointerToNdc = useCallback((clientX: number, clientY: number): THREE.Vector2 => {
    if (typeof document !== 'undefined' && document.pointerLockElement) {
      return new THREE.Vector2(0, 0)
    }
    const rect = gl.domElement.getBoundingClientRect()
    return new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -(((clientY - rect.top) / rect.height) * 2 - 1),
    )
  }, [gl])

  const findPaintStrokeHit = useCallback((clientX: number, clientY: number): string | null => {
    const raycaster = raycasterRef.current
    raycaster.setFromCamera(pointerToNdc(clientX, clientY), camera)
    const hits = raycaster.intersectObjects(scene.children, true)
    for (const hit of hits) {
      let object: THREE.Object3D | null = hit.object
      while (object) {
        const strokeId = object.userData?.paintStrokeId
        if (typeof strokeId === 'string') return strokeId
        object = object.parent
      }
    }
    return null
  }, [camera, pointerToNdc, scene])

  const projectPointerToWorld = useCallback((clientX: number, clientY: number): [number, number, number] | null => {
    const ndc2 = pointerToNdc(clientX, clientY)
    const ndc = new THREE.Vector3(ndc2.x, ndc2.y, 0.5)
    ndc.unproject(camera)
    const dir = ndc.sub(camera.position).normalize()
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion)
    const planeOrigin = camera.position.clone().addScaledVector(fwd, styleRef.current.distance)
    const denom = dir.dot(fwd)
    if (Math.abs(denom) < 1e-5) return null
    const t = planeOrigin.clone().sub(camera.position).dot(fwd) / denom
    if (t <= 0) return null
    const point = camera.position.clone().addScaledVector(dir, t)
    return [point.x, point.y, point.z]
  }, [camera, pointerToNdc])

  const sampleIfDue = useCallback((point: [number, number, number]): boolean => {
    const now = performance.now()
    const dueByTime = now - lastSampleAtRef.current >= SAMPLE_INTERVAL_MS
    const last = lastSampleRef.current
    const dueByDistance = !last || distanceBetween(point, last) >= PAINT_MIN_POINT_DISTANCE
    if (!dueByTime && !dueByDistance) return false
    if (pointCountRef.current >= PAINT_MAX_POINTS) return false
    if (last && distanceBetween(point, last) < 1e-4) return false
    lastSampleAtRef.current = now
    lastSampleRef.current = point
    pointCountRef.current += 1
    allPointsRef.current.push(point[0], point[1], point[2])
    return true
  }, [])

  // Per-frame sampler — runs ONLY while a stroke is in progress. Decoupling
  // from pointer events lets the user drag a continuous stroke while moving
  // with WASD/QE (no mouse motion needed) and lets pointer-locked mouselook
  // record strokes even though clientX/Y are stale.
  useFrame(() => {
    const id = strokeIdRef.current
    if (!id || !active) return
    const point = projectPointerToWorld(lastPointerRef.current.x, lastPointerRef.current.y)
    if (!point) return
    const from = lastSampleRef.current
    const sampled = sampleIfDue(point)
    if (sampled) {
      // The sound follows real movement, not the tiny drift of a still hand and an idle camera.
      if (from && distanceBetween(point, from) > 0.004) brushStrokeMoved()
      setCursorWorldPos(point)
      appendLiveStrokePoint(id, point)
      const now = performance.now()
      if (now - lastPointSentAtRef.current >= LIVE_POINT_SEND_INTERVAL_MS) {
        lastPointSentAtRef.current = now
        worldMutationBus.broadcast({ kind: 'stroke_pointed', payload: { strokeId: id, point } })
      }
    }
  })

  useEffect(() => {
    if (!active) {
      // Deactivating mid-stroke: finalize gracefully + clear sparkler.
      if (strokeIdRef.current) finishStroke()
      setCursorWorldPos(null)
    }
  }, [active])

  useEffect(() => {
    if (!active) return
    const dom = gl.domElement

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || owner.current !== null) return
      const hitStrokeId = event.pointerType === 'touch' ? null : findPaintStrokeHit(event.clientX, event.clientY)
      if (hitStrokeId) {
        event.preventDefault()
        event.stopPropagation()
        selectObject(hitStrokeId)
        setInspectedObject(hitStrokeId)
        return
      }
      // Lock in style for this stroke (panel wiggles mid-stroke don't apply).
      styleRef.current = liveSettingsRef.current
      lastPointerRef.current = { x: event.clientX, y: event.clientY }
      const startPoint = projectPointerToWorld(event.clientX, event.clientY)
      if (!startPoint) return
      event.preventDefault()
      event.stopPropagation()
      owner.current = event.pointerId
      try { dom.setPointerCapture(event.pointerId) } catch { /* not all platforms */ }

      const strokeId = makeStrokeId()
      strokeIdRef.current = strokeId
      brushStrokeStarted()
      lastSampleAtRef.current = performance.now()
      lastSampleRef.current = startPoint
      pointCountRef.current = 1
      allPointsRef.current = [startPoint[0], startPoint[1], startPoint[2]]

      startLiveStroke({
        id: strokeId,
        authorId,
        authorColor,
        style: styleRef.current,
        firstPoint: startPoint,
      })
      worldMutationBus.broadcast({
        kind: 'stroke_started',
        payload: { strokeId, authorId, authorColor, style: styleRef.current },
      })
      worldMutationBus.broadcast({
        kind: 'stroke_pointed',
        payload: { strokeId, point: startPoint },
      })
      lastPointSentAtRef.current = performance.now()
      setCursorWorldPos(startPoint)
    }

    const onPointerMove = (event: PointerEvent) => {
      if (owner.current !== event.pointerId) return
      lastPointerRef.current = { x: event.clientX, y: event.clientY }
      event.preventDefault()
      event.stopPropagation()
    }

    const onEnd = (event: PointerEvent) => {
      if (owner.current !== event.pointerId) return
      if (event.type === 'pointerup') {
        // A fast swipe can finish before the next animation frame.
        lastPointerRef.current = { x: event.clientX, y: event.clientY }
      }
      finishStroke()
    }
    const onBlur = () => finishStroke()
    const blockPick = (event: MouseEvent) => {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    // Own the actual canvas, including on landscape phones that otherwise
    // start a page pan and cancel the pointer after a few centimetres.
    const previousTouchAction = dom.style.touchAction
    dom.style.touchAction = 'none'
    dom.addEventListener('pointerdown', onPointerDown, true)
    dom.addEventListener('pointermove', onPointerMove, true)
    dom.addEventListener('lostpointercapture', onEnd, true)
    dom.addEventListener('click', blockPick, true)
    dom.addEventListener('dblclick', blockPick, true)
    window.addEventListener('pointerup', onEnd, true)
    window.addEventListener('pointercancel', onEnd, true)
    window.addEventListener('blur', onBlur)

    return () => {
      finishStroke()
      dom.style.touchAction = previousTouchAction
      dom.removeEventListener('pointerdown', onPointerDown, true)
      dom.removeEventListener('pointermove', onPointerMove, true)
      dom.removeEventListener('lostpointercapture', onEnd, true)
      dom.removeEventListener('click', blockPick, true)
      dom.removeEventListener('dblclick', blockPick, true)
      window.removeEventListener('pointerup', onEnd, true)
      window.removeEventListener('pointercancel', onEnd, true)
      window.removeEventListener('blur', onBlur)
    }
    // `settings` is intentionally NOT in the dep array — read via the
    // liveSettingsRef inside handlers. Otherwise we'd retear down every
    // listener on every panel slider change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, authorId, authorColor, gl, camera, findPaintStrokeHit, selectObject, setInspectedObject])

  function finishStroke() {
    const strokeId = strokeIdRef.current
    if (!strokeId) return
    owner.current = null
    strokeIdRef.current = null
    endLiveStroke(strokeId)
    setCursorWorldPos(null)
    brushStrokeEnded()
    const finalPoint = projectPointerToWorld(lastPointerRef.current.x, lastPointerRef.current.y)
    if (finalPoint) sampleIfDue(finalPoint)
    // As the room can take it (lib/forge/paint-stroke.ts fitStrokePoints): the stroke kept here is the one the others get.
    const points = fitStrokePoints(allPointsRef.current)
    const style = styleRef.current
    const finalStroke: PaintStroke = {
      id: strokeId,
      type: 'paint_stroke',
      points,
      color: style.color,
      thickness: style.thickness,
      shininess: style.shininess,
      mode: style.mode,
      varyByVelocity: style.varyByVelocity,
      authorId,
      authorColor,
      createdAt: Date.now(),
    }
    if (points.length >= 6) {
      addPaintStroke(finalStroke)
      window.dispatchEvent(new CustomEvent('oasis:own-stroke', { detail: { id: strokeId } }))
    }
    worldMutationBus.broadcast({ kind: 'stroke_ended', payload: { strokeId, finalStroke } })
    allPointsRef.current = []
    pointCountRef.current = 0
    lastSampleRef.current = null
  }

  if (!active) return null
  return cursorWorldPos ? (
    <Sparkler position={cursorWorldPos} color={authorColor} active intensity={1} />
  ) : null
}
