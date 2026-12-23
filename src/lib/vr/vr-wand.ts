import * as THREE from 'three'
import { useOasisStore } from '@/store/oasisStore'
import { colorForPlayerId } from '@/lib/multiplayer-color'
import { startLiveStroke, appendLiveStrokePoint, endLiveStroke } from '@/lib/forge/live-strokes'
import { PAINT_MAX_POINTS, distanceBetween, makeStrokeId, type PaintStroke } from '@/lib/forge/paint-stroke'
import { worldMutationBus } from '@/lib/world-mutation-bus'
import { brushStrokeStarted, brushStrokeMoved, brushStrokeEnded } from '@/lib/sound-moments'
import { collabOnlineWorldCanEdit, isCollabGuest, isCollabOnlineWorld } from '@/lib/collab/collab-session'

type Point = [number, number, number]
type State = ReturnType<typeof useOasisStore.getState>

/** Check the loaded world, including editable borrowed worlds, before any VR edit. */
export function vrEditWorld(s: State): string | null {
  // A Collab Room guest only watches the host's world: no VR edit (wand, shelves, grab) whatever its registry says.
  if (isCollabGuest()) return null
  // Online World: allow VR edits only when the server granted edit rights, returning the runtime world id that
  // OasisVR / vr-object-grab / vr-spell-shelf compare against (local oasis.db saves remain fenced).
  if (isCollabOnlineWorld()) {
    if (!collabOnlineWorldCanEdit() || !s._worldReady) return null
    return s.viewingWorldId || s.activeWorldId || null
  }
  if (!s._worldReady) return null
  if (s.isViewMode) return s.isViewModeEditable ? s.viewingWorldId : null
  return s.worldRegistry.some(w => w.id === s.activeWorldId && w.canWrite === true) ? s.activeWorldId : null
}

// The ink is at the coloured tip, in world space, even with a rotated or moving rig.
export const VR_WAND_REACH = 0.32
export function makeVrWand() {
  const tip = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicMaterial({ toneMapped: false }))
  tip.name = 'VR brush tip'
  tip.visible = false
  tip.position.z = -VR_WAND_REACH
  tip.raycast = () => {}
  let active: { hand: THREE.Group; world: string; stroke: PaintStroke; last: Point; time: number } | null = null
  const mine = new Set<string>()
  let scope: string | null = null
  const atTip = (hand: THREE.Group): Point => hand.localToWorld(new THREE.Vector3(0, 0, -VR_WAND_REACH)).toArray()
  function written(s: State) {
    return s.paintStrokes.filter(stroke => mine.has(stroke.id))
  }
  function finish() {
    if (!active) return
    const { world, stroke } = active
    active = null
    const s = useOasisStore.getState()
    try {
      if (world !== vrEditWorld(s) || stroke.points.length < 6) return
      s.addPaintStroke(stroke)
      const now = useOasisStore.getState()
      if (vrEditWorld(now) !== world || !now.paintStrokes.some(row => row.id === stroke.id)) return
      mine.add(stroke.id)
      // The local preview never leaves this client. Peers receive one complete,
      // accepted stroke so an interruption cannot strand a live tube in their world.
      worldMutationBus.broadcast({ kind: 'stroke_ended', payload: { strokeId: stroke.id, finalStroke: stroke } })
    } finally {
      endLiveStroke(stroke.id)
      brushStrokeEnded()
    }
  }
  function reset() {
    finish()
    mine.clear()
    scope = null
    tip.visible = false
    tip.removeFromParent()
  }
  function begin(hand: THREE.Group, world: string | null) {
    const s = useOasisStore.getState()
    if (!world || active || world !== vrEditWorld(s) || s.selectedSpellId !== 'brush-wand') return
    if (scope !== world) { reset(); scope = world }
    const p = atTip(hand)
    if (!p.every(Number.isFinite)) return
    const { color, thickness, shininess } = s.paintBrushSettings
    let authorId = 'local'
    try { authorId = window.sessionStorage.getItem('oasis-presence-player-id') || authorId } catch {}
    const id = makeStrokeId(), authorColor = colorForPlayerId(authorId)
    const style = { color, thickness, shininess, mode: '3d' as const, varyByVelocity: false }
    active = { hand, world, last: p, time: performance.now(), stroke: {
      id, type: 'paint_stroke', points: [...p], ...style, authorId, authorColor, createdAt: Date.now(),
    } }
    startLiveStroke({ id, authorId, authorColor, style, firstPoint: p })
    brushStrokeStarted()
  }
  function sample(hand: THREE.Group, final = false) {
    if (active?.hand !== hand) return
    const { stroke, last, time, world } = active
    const s = useOasisStore.getState()
    if (world !== vrEditWorld(s) || s.selectedSpellId !== 'brush-wand') { finish(); return }
    const point = atTip(hand), now = performance.now()
    const distance = distanceBetween(point, last)
    if (!Number.isFinite(distance) || distance < 0.001 || (!final && distance < 0.012 && now - time < 32)) return
    stroke.points.push(...point)
    active.last = point
    active.time = now
    appendLiveStrokePoint(stroke.id, point)
    if (distance > 0.004) brushStrokeMoved()
    if (stroke.points.length >= PAINT_MAX_POINTS * 3) finish()
  }
  function erase(all: boolean) {
    const s = useOasisStore.getState()
    if (!scope || scope !== vrEditWorld(s) || active) return
    const strokes = written(s)
    const targets = all ? strokes : strokes.slice(-1)
    if (targets.length > 1) s.beginUndoBatch('Clear my strokes', 'paint')
    try { for (const stroke of targets) s.removePaintStroke(stroke.id) }
    finally { if (targets.length > 1) s.commitUndoBatch() }
  }
  function showTip(hand: THREE.Group) {
    if (tip.parent !== hand) hand.add(tip)
    const settings = useOasisStore.getState().paintBrushSettings
    tip.visible = true
    tip.scale.setScalar(Math.max(0.008, settings.thickness / 2))
    tip.material.color.set(settings.color)
  }
  return {
    begin, finish, reset, erase, sample, showTip, tip,
    owns: (hand: THREE.Group) => active?.hand === hand,
    count: () => { const s = useOasisStore.getState(); return scope && scope === vrEditWorld(s) ? written(s).length : 0 },
    dispose() { reset(); tip.geometry.dispose(); tip.material.dispose() },
  }
}
