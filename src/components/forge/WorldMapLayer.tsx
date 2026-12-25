'use client'

import { useFrame, useThree } from '@react-three/fiber'
import { useCallback, useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { matchesControl, type ControlId } from '@/lib/controls/keybindings'
import { useGameMenu } from '@/lib/game-menu/menu-store'
import { useInputManager } from '@/lib/input-manager'
import { drawWorldMap, MAP_SIZE, type MapHit, type WorldMapState } from '@/lib/map/map-draw'
import { mapHitOnScreen, mapKeyAction, mapScreenRect, mapWalkProgress, type MapDestination, type MapWalkProgress } from '@/lib/map/map-controls'
import { getPlayerAvatarPose, getPlayerCinematic, setPlayerCinematic, type PlayerCinematic } from '@/lib/player-avatar-runtime'
import { DEFAULT_PORTAL_ACTIVATION_DEPTH, getPortalGateLabel, resolvePortalGateAction } from '@/lib/portal-gates'
import { loadForgedKit } from '@/lib/ui-kit/forged-canvas'
import { getAgentAccent } from '@/lib/village/panel-look'
import { readableAccent } from '@/lib/village/village-tags'
import { isWorldTravelActive } from '@/lib/world-travel-exit'
import { TRAVEL } from '@/lib/world-travel'
import { useOasisStore } from '@/store/oasisStore'
import { comesToOwner, selectAttentionQueue } from '@/store/slices/agentEngineSlice'
import { getVillageAnchors, getVillagePlaza, isTypingTarget, VILLAGE_TALK_RADIUS } from '../village/village-actions'
import { showNotice } from './GlobalNotice'

const MAP_LAYER = 'world-map'
const WALK_SPEED = TRAVEL.stepSpeed
const MOVE_CONTROLS: ControlId[] = ['walk-forward', 'walk-back', 'walk-left', 'walk-right', 'jump']
const PAINT_INTERVAL_MS = 125

function readMap(): { map: WorldMapState; destinations: Map<string, MapDestination> } | null {
  const pose = getPlayerAvatarPose()
  if (!pose) return null
  const world = useOasisStore.getState()
  const engine = world.agentEngine
  const anchors = getVillageAnchors()
  const destinations = new Map<string, MapDestination>()
  const agents: WorldMapState['agents'] = []
  const places: WorldMapState['places'] = []

  for (const [id, [x, , z]] of Object.entries(anchors)) {
    const agent = engine.agents[id]
    if (!agent) continue
    const color = readableAccent(getAgentAccent(agent.identity || agent.sessionId || id))
    agents.push({ id, name: agent.name, x, z, color })
    destinations.set('agent:' + id, { x, z, stopWithin: Math.min(1.7, VILLAGE_TALK_RADIUS) })
  }
  const plaza = getVillagePlaza()
  if (plaza) {
    const [x, , z] = plaza
    places.push({ id: 'village-plaza', name: 'Village plaza', x, z, kind: 'place' })
    destinations.set('place:village-plaza', { x, z, stopWithin: 0.6 })
  }
  for (const gate of world.portalGates) {
    if (gate.hidden) continue
    const transform = world.transforms[gate.id]
    const [x, , z] = transform?.position ?? gate.position
    const action = resolvePortalGateAction(gate)
    const name = action.type === 'load_world'
      ? world.worldRegistry.find(candidate => candidate.id === action.worldId)?.name
        || action.worldName || gate.targetWorldName || getPortalGateLabel(gate)
      : getPortalGateLabel(gate)
    const id = 'portal-' + gate.id
    places.push({ id, name, x, z, kind: 'portal' })
    // Stop outside the entry plane even if it is approached from the side.
    const scale = transform?.scale ?? gate.scale
    const scaleFactor = typeof scale === 'number' ? scale : scale ? (scale[0] + scale[1] + scale[2]) / 3 : 1
    const stopWithin = Math.hypot(gate.width * Math.abs(scaleFactor) / 2, DEFAULT_PORTAL_ACTIVATION_DEPTH) + 0.7
    destinations.set('place:' + id, { x, z, stopWithin })
  }
  const needsId = selectAttentionQueue(engine).find(id => anchors[id] && comesToOwner(engine.agents[id]))
  return {
    map: {
      title: world.worldRegistry.find(candidate => candidate.id === world.activeWorldId)?.name,
      you: { x: pose.position[0], z: pose.position[2], facing: pose.yaw },
      agents, places, needsId,
    },
    destinations,
  }
}

interface MapWalk {
  destination: MapDestination
  progress: MapWalkProgress
  cinematic: PlayerCinematic
  worldId: string
}

interface MapPanel {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>
  cursor: string
  context: CanvasRenderingContext2D
  texture: THREE.CanvasTexture
  hits: MapHit[]
  destinations: Map<string, MapDestination>
  hover: string | null
  paintKey: string
  paintedAt: number
}

export function WorldMapLayer({ initialOpen = false }: { initialOpen?: boolean } = {}) {
  const gl = useThree(state => state.gl)
  const worldId = useOasisStore(state => state.activeWorldId)
  const [panel, setPanel] = useState<MapPanel | null>(null)
  const panelRef = useRef<MapPanel | null>(null)
  const walkRef = useRef<MapWalk | null>(null)
  const kitRequested = useRef(false)
  const initialOpenedRef = useRef(false)

  const endWalk = useCallback(() => {
    const walk = walkRef.current
    walkRef.current = null
    if (walk && getPlayerCinematic() === walk.cinematic) setPlayerCinematic(null)
  }, [])

  const closeMap = useCallback(() => {
    if (!panelRef.current) return
    panelRef.current = null
    setPanel(null)
    useInputManager.getState().popUILayer(MAP_LAYER)
  }, [])

  const openMap = useCallback(() => {
    const input = useInputManager.getState()
    const cinematic = getPlayerCinematic()
    if (panelRef.current || gl.xr.isPresenting || !useOasisStore.getState()._worldReady
      || input.hasActiveUILayer() || !input.can().enterFocuses
      || useGameMenu.getState().phase !== 'closed' || isWorldTravelActive()
      || (cinematic && cinematic !== walkRef.current?.cinematic)) return
    const snapshot = readMap()
    if (!snapshot) return
    const canvas = document.createElement('canvas')
    canvas.width = MAP_SIZE.width
    canvas.height = MAP_SIZE.height
    const context = canvas.getContext('2d')
    if (!context) return
    const { hits } = drawWorldMap(context, snapshot.map)
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.generateMipmaps = false
    texture.minFilter = THREE.LinearFilter
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }),
    )
    mesh.name = 'desktop-world-map'
    mesh.renderOrder = 1000
    mesh.frustumCulled = false
    const next: MapPanel = {
      mesh, context, texture, hits, cursor: gl.domElement.style.cursor, destinations: snapshot.destinations,
      hover: null, paintKey: JSON.stringify(snapshot.map), paintedAt: performance.now(),
    }
    endWalk()
    panelRef.current = next
    if (!kitRequested.current) {
      kitRequested.current = true
      loadForgedKit([], () => {
        const current = panelRef.current
        if (current) { current.paintKey = ''; current.paintedAt = -Infinity }
      })
    }
    input.pushUILayer(MAP_LAYER)
    setPanel(next)
  }, [endWalk, gl])

  const startWalk = useCallback((destination: MapDestination) => {
    const pose = getPlayerAvatarPose()
    if (!pose || getPlayerCinematic()) return
    const [x, , z] = pose.position
    const distance = Math.hypot(x - destination.x, z - destination.z)
    closeMap()
    if (distance <= destination.stopWithin) return
    const input = useInputManager.getState()
    if (input.hasActiveUILayer() || !input.can().enterFocuses) return
    if (input.inputState !== 'third-person') input.transition('third-person')
    const cinematic: PlayerCinematic = { target: [destination.x, destination.z], speed: WALK_SPEED }
    const now = performance.now()
    walkRef.current = {
      destination, cinematic, worldId,
      progress: { nearest: distance, lastProgressAt: now, deadline: now + Math.min(120_000, 5000 + 1500 * distance / WALK_SPEED) },
    }
    setPlayerCinematic(cinematic)
  }, [closeMap, worldId])

  useEffect(() => {
    const dispose = () => {
      if (panelRef.current) {
        panelRef.current = null
        useInputManager.getState().popUILayer(MAP_LAYER)
      }
      endWalk()
    }
    return dispose
  }, [endWalk])

  useEffect(() => {
    if (!panel) return
    return () => {
      panel.mesh.geometry.dispose()
      panel.mesh.material.dispose()
      gl.domElement.style.cursor = panel.cursor
      panel.texture.dispose()
    }
  }, [gl, panel])

  useEffect(() => {
    closeMap()
    endWalk()
  }, [closeMap, endWalk, worldId])

  useEffect(() => {
    if (!initialOpen || initialOpenedRef.current) return
    initialOpenedRef.current = true
    openMap()
  }, [initialOpen, openMap])

  useEffect(() => {
    let pendingOpen: KeyboardEvent | null = null
    const canvas = gl.domElement
    let previousCursor: string | null = null
    const clearCursor = () => {
      if (previousCursor !== null) canvas.style.cursor = previousCursor
      previousCursor = null
    }
    const onKeyDown = (event: KeyboardEvent) => {
      const typing = isTypingTarget(event.target) || isTypingTarget(document.activeElement)
      if (!typing && walkRef.current && (event.code === 'Escape' || MOVE_CONTROLS.some(control => matchesControl(event.code, control)))) {
        endWalk()
        if (event.code === 'Escape') {
          event.preventDefault()
          event.stopImmediatePropagation()
          return
        }
      }
      const action = mapKeyAction({
        code: event.code, open: Boolean(panelRef.current), repeat: event.repeat, typing,
        modified: event.ctrlKey || event.altKey || event.metaKey || event.shiftKey, defaultPrevented: event.defaultPrevented,
      })
      if (action === 'close') {
        event.preventDefault()
        event.stopImmediatePropagation()
        clearCursor()
        closeMap()
      } else if (action === 'open' && !useInputManager.getState().hasActiveUILayer()) {
        // Mana recharge may claim a held M before its keyup. A tap opens the map.
        pendingOpen = event
      }
    }
    const onKeyUp = (event: KeyboardEvent) => {
      const down = pendingOpen
      if (!down || down.code !== event.code) return
      pendingOpen = null
      if (!down.defaultPrevented && !isTypingTarget(document.activeElement) && matchesControl(event.code, 'map')) openMap()
    }
    const idAtPointer = (event: MouseEvent, current: MapPanel) => {
      const bounds = canvas.getBoundingClientRect()
      return mapHitOnScreen(current.hits, bounds.width, bounds.height, event.clientX - bounds.left, event.clientY - bounds.top)
    }
    const onPointerMove = (event: PointerEvent) => {
      const current = panelRef.current
      if (!current || event.target !== canvas) { clearCursor(); return }
      const hover = idAtPointer(event, current)
      if (hover !== current.hover) {
        current.hover = hover
        current.paintedAt = -Infinity
      }
      if (hover) {
        previousCursor ??= canvas.style.cursor
        canvas.style.cursor = 'pointer'
      } else {
        clearCursor()
      }
    }
    const onCanvasButton = (event: MouseEvent) => {
      const current = panelRef.current
      if (!current || event.target !== canvas) return
      event.stopImmediatePropagation()
      if (event.type === 'contextmenu') event.preventDefault()
      if (event.type !== 'click' || event.button !== 0) return
      event.preventDefault()
      const id = idAtPointer(event, current)
      const destination = id ? current.destinations.get(id) : undefined
      if (destination) {
        clearCursor()
        startWalk(destination)
      }
    }
    const onBlur = () => {
      pendingOpen = null
      clearCursor()
      endWalk()
    }
    const canvasButtons = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'contextmenu'] as const
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('pointermove', onPointerMove, true)
    window.addEventListener('blur', onBlur)
    for (const type of canvasButtons) window.addEventListener(type, onCanvasButton, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('pointermove', onPointerMove, true)
      window.removeEventListener('blur', onBlur)
      for (const type of canvasButtons) window.removeEventListener(type, onCanvasButton, true)
      clearCursor()
    }
  }, [closeMap, endWalk, gl, openMap, startWalk])

  useFrame(({ camera, size }) => {
    const now = performance.now()
    const walk = walkRef.current
    if (walk) {
      const pose = getPlayerAvatarPose()
      const input = useInputManager.getState()
      if (!pose || walk.worldId !== useOasisStore.getState().activeWorldId || gl.xr.isPresenting
        || input.inputState !== 'third-person' || getPlayerCinematic() !== walk.cinematic || isWorldTravelActive()) {
        endWalk()
      } else {
        const outcome = mapWalkProgress(walk.progress, walk.destination, pose.position[0], pose.position[2], now)
        if (outcome !== 'walking') endWalk()
        if (outcome === 'blocked') showNotice('Could not walk to that map marker from here.', 'info', { hint: true })
      }
    }

    const current = panelRef.current
    if (!current) return
    if (gl.xr.isPresenting || !useOasisStore.getState()._worldReady || useInputManager.getState()._uiLayerStack.at(-1) !== MAP_LAYER) {
      closeMap()
      return
    }
    if (now - current.paintedAt >= PAINT_INTERVAL_MS) {
      current.paintedAt = now
      const snapshot = readMap()
      if (snapshot) {
        // A portal resize changes walking distance without changing the map artwork.
        current.destinations = snapshot.destinations
        snapshot.map.hover = current.hover
        const paintKey = JSON.stringify(snapshot.map)
        if (paintKey !== current.paintKey) {
          current.paintKey = paintKey
          current.hits = drawWorldMap(current.context, snapshot.map).hits
          current.texture.needsUpdate = true
        }
      }
    }

    if (size.width <= 0 || size.height <= 0) return
    const rect = mapScreenRect(size.width, size.height)
    // Fit the plane at camera-local depth, including the camera's projection offset.
    const perspective = camera instanceof THREE.PerspectiveCamera
    const depth = camera instanceof THREE.PerspectiveCamera || camera instanceof THREE.OrthographicCamera
      ? Math.max(1, camera.near + 0.25) : 1
    const p = camera.projectionMatrix.elements
    const scale = perspective ? depth : 1
    camera.updateWorldMatrix(true, false)
    current.mesh.position.set(
      (perspective ? p[8] * depth : -p[12]) / p[0],
      (perspective ? p[9] * depth : -p[13]) / p[5],
      -depth,
    ).applyMatrix4(camera.matrixWorld)
    camera.getWorldQuaternion(current.mesh.quaternion)
    current.mesh.scale.set(2 * scale * rect.width / (p[0] * size.width), 2 * scale * rect.height / (p[5] * size.height), 1)
  })

  return panel ? <primitive object={panel.mesh} /> : null
}
