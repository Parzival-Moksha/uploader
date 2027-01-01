'use client'

import { useFrame, useThree } from '@react-three/fiber'
import { useCallback, useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { matchesControl, type ControlId } from '@/lib/controls/keybindings'
import { useGameMenu } from '@/lib/game-menu/menu-store'
import { useInputManager } from '@/lib/input-manager'
import { drawWorldMap, MAP_CLOSE_HIT_ID, PARCHMENT_FRAME_URL, type MapHit, type WorldMapState } from '@/lib/map/map-draw'
import { isPointInMapRect, mapCanvasSize, mapHitOnScreen, mapKeyAction, mapMinTapCanvasPx, mapScreenRect, mapWalkProgress, readMapSafeInsets, type MapDestination, type MapSafeInsets, type MapScreenOptions, type MapWalkProgress } from '@/lib/map/map-controls'
import { getRemoteMapPlayers, MAP_CANCEL_WALK_EVENT, MAP_TOGGLE_EVENT, setWorldMapOpenState } from '@/lib/map/remote-players'
import { isProbablyMobileDevice, useMobileControls } from '@/lib/mobile-controls'
import { usePhoneFullPanel } from '@/lib/phone-panel-lock'
import { questWorldIdOf, questWorldLoaded } from '@/lib/first-quests/quiet-worlds'
import { getPlayerAvatarPose, getPlayerCinematic, setPlayerCinematic, type PlayerCinematic } from '@/lib/player-avatar-runtime'
import { DEFAULT_PORTAL_ACTIVATION_DEPTH, getPortalGateLabel, resolvePortalGateAction } from '@/lib/portal-gates'
import { loadForgedKit } from '@/lib/ui-kit/forged-canvas'
import { getMenuLook, useMenuLook } from '@/lib/ui-kit/menu-look'
import { getAgentAccent } from '@/lib/village/panel-look'
import { readableAccent } from '@/lib/village/village-tags'
import { isWorldTravelActive } from '@/lib/world-travel-exit'
import { TRAVEL } from '@/lib/world-travel'
import { useOasisStore } from '@/store/oasisStore'
import { comesToOwner, selectAttentionQueue } from '@/store/slices/agentEngineSlice'
import { getVillageAnchors, getVillagePlaza, isTypingTarget, VILLAGE_TALK_RADIUS } from '../village/village-actions'
import { showNotice } from './GlobalNotice'
import { isFilmMode, subscribeFilmMode } from '@/lib/film-mode'

const MAP_LAYER = 'world-map'
const WALK_SPEED = TRAVEL.stepSpeed
const MOVE_CONTROLS: ControlId[] = ['walk-forward', 'walk-back', 'walk-left', 'walk-right', 'jump']
const PAINT_INTERVAL_MS = 125
const ZERO_SAFE_INSETS: Required<MapSafeInsets> = { top: 0, bottom: 0, left: 0, right: 0 }

function readMap(viewportWidth = 0, viewportHeight = 0, screenOpts?: MapScreenOptions): { map: WorldMapState; destinations: Map<string, MapDestination> } | null {
  const pose = getPlayerAvatarPose()
  if (!pose) return null
  const world = useOasisStore.getState()
  const engine = world.agentEngine
  const anchors = getVillageAnchors()
  const destinations = new Map<string, MapDestination>()
  const agents: WorldMapState['agents'] = []
  const players: NonNullable<WorldMapState['players']> = []
  const places: WorldMapState['places'] = []

  for (const [id, [x, , z]] of Object.entries(anchors)) {
    const agent = engine.agents[id]
    if (!agent) continue
    const color = readableAccent(getAgentAccent(agent.identity || agent.sessionId || id))
    agents.push({ id, name: agent.name, x, z, color })
    destinations.set('agent:' + id, { x, z, stopWithin: Math.min(1.7, VILLAGE_TALK_RADIUS) })
  }
  for (const peer of getRemoteMapPlayers()) {
    players.push({ id: peer.id, name: peer.name, x: peer.x, z: peer.z, color: peer.color })
    destinations.set('player:' + peer.id, { x: peer.x, z: peer.z, stopWithin: 1.8 })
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
    // Stop outside the entry plane even if it is approached from the side so tapping a portal never auto-travels.
    const scale = transform?.scale ?? gate.scale
    const scaleFactor = typeof scale === 'number' ? scale : scale ? (scale[0] + scale[1] + scale[2]) / 3 : 1
    const stopWithin = Math.hypot(gate.width * Math.abs(scaleFactor) / 2, DEFAULT_PORTAL_ACTIVATION_DEPTH) + 0.7
    destinations.set('place:' + id, { x, z, stopWithin })
  }
  const needsId = selectAttentionQueue(engine).find(id => anchors[id] && comesToOwner(engine.agents[id]))
  const touch = screenOpts?.touch ?? isProbablyMobileDevice()
  const resolvedOpts: MapScreenOptions = { touch, safeInsets: screenOpts?.safeInsets }
  const minTapCanvasPx = viewportWidth > 0 && viewportHeight > 0 ? mapMinTapCanvasPx(viewportWidth, viewportHeight, undefined, resolvedOpts) : 0
  const displayedTitle = world.isViewMode
    ? world.viewingWorldMeta?.name
    : world.worldRegistry.find(candidate => candidate.id === world.activeWorldId)?.name
  return {
    map: {
      title: displayedTitle,
      you: { x: pose.position[0], z: pose.position[2], facing: pose.yaw },
      agents, players, places, needsId, touch, minTapCanvasPx,
      style: getMenuLook().style,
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
  touch: boolean
  safeInsets: Required<MapSafeInsets>
  viewW: number
  viewH: number
}

export function WorldMapLayer({ initialOpen = false }: { initialOpen?: boolean } = {}) {
  const gl = useThree(state => state.gl)
  const worldId = useOasisStore(state => questWorldIdOf(state) ?? '')
  const menuStyle = useMenuLook().style
  const [panel, setPanel] = useState<MapPanel | null>(null)
  const panelRef = useRef<MapPanel | null>(null)
  const walkRef = useRef<MapWalk | null>(null)
  const kitRequested = useRef(false)
  const initialOpenedRef = useRef(false)
  usePhoneFullPanel(Boolean(panel), 'world-map')

  const endWalk = useCallback(() => {
    const walk = walkRef.current
    walkRef.current = null
    if (walk && getPlayerCinematic() === walk.cinematic) setPlayerCinematic(null)
  }, [])

  const closeMap = useCallback(() => {
    if (!panelRef.current) return
    panelRef.current = null
    setPanel(null)
    setWorldMapOpenState(false)
    useInputManager.getState().popUILayer(MAP_LAYER)
  }, [])

  const openMap = useCallback(() => {
    if (isFilmMode()) return // drawn in the world's canvas, so the page's hiding rule does not reach it
    const input = useInputManager.getState()
    const cinematic = getPlayerCinematic()
    if (panelRef.current || gl.xr.isPresenting || !questWorldLoaded(useOasisStore.getState())
      || input.hasActiveUILayer() || !input.can().enterFocuses
      || useGameMenu.getState().phase !== 'closed' || isWorldTravelActive()
      || (cinematic && cinematic !== walkRef.current?.cinematic)) return
    const bounds = gl.domElement.getBoundingClientRect()
    const touch = isProbablyMobileDevice()
    const safeInsets = touch ? readMapSafeInsets() : ZERO_SAFE_INSETS
    const screenOpts: MapScreenOptions = { touch, safeInsets }
    const snapshot = readMap(bounds.width, bounds.height, screenOpts)
    if (!snapshot) return
    const canvasSize = mapCanvasSize(bounds.width, bounds.height, screenOpts)
    const canvas = document.createElement('canvas')
    canvas.width = canvasSize.width
    canvas.height = canvasSize.height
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
      touch, safeInsets, viewW: bounds.width, viewH: bounds.height,
    }
    endWalk()
    panelRef.current = next
    if (!kitRequested.current) {
      kitRequested.current = true
      loadForgedKit([PARCHMENT_FRAME_URL], () => {
        const current = panelRef.current
        if (current) { current.paintKey = ''; current.paintedAt = -Infinity }
      })
    }
    input.pushUILayer(MAP_LAYER)
    setWorldMapOpenState(true)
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
        setWorldMapOpenState(false)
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
    const current = panelRef.current
    if (current) { current.paintKey = ''; current.paintedAt = -Infinity }
  }, [menuStyle])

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
      if (isFilmMode()) return // the map does not open over the picture (a held M still recharges mana)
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
    const idAtPoint = (clientX: number, clientY: number, current: MapPanel) => {
      const bounds = canvas.getBoundingClientRect()
      return mapHitOnScreen(current.hits, bounds.width, bounds.height, clientX - bounds.left, clientY - bounds.top, undefined, { touch: current.touch, safeInsets: current.safeInsets })
    }
    const pointInsideMap = (clientX: number, clientY: number, current: MapPanel) => {
      const bounds = canvas.getBoundingClientRect()
      return isPointInMapRect(bounds.width, bounds.height, clientX - bounds.left, clientY - bounds.top, { touch: current.touch, safeInsets: current.safeInsets })
    }
    const activateAt = (clientX: number, clientY: number, current: MapPanel) => {
      const id = idAtPoint(clientX, clientY, current)
      if (id === MAP_CLOSE_HIT_ID || (!id && !pointInsideMap(clientX, clientY, current))) {
        clearCursor()
        closeMap()
        return
      }
      const destination = id ? current.destinations.get(id) : undefined
      if (destination) {
        clearCursor()
        startWalk(destination)
      }
    }
    const onPointerMove = (event: PointerEvent) => {
      const current = panelRef.current
      if (!current || event.target !== canvas || event.pointerType === 'touch') { clearCursor(); return }
      const hover = idAtPoint(event.clientX, event.clientY, current)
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
    let touchDown: { id: number; x: number; y: number } | null = null
    let lastTouchTapAt = 0
    const onCanvasButton = (event: MouseEvent) => {
      const current = panelRef.current
      if (!current || event.target !== canvas) return
      event.stopImmediatePropagation()
      if (event.type === 'contextmenu') event.preventDefault()
      if (event.type === 'pointerdown' && (event as PointerEvent).pointerType === 'touch') {
        const pe = event as PointerEvent
        touchDown = { id: pe.pointerId, x: pe.clientX, y: pe.clientY }
        event.preventDefault()
        return
      }
      if (event.type === 'pointerup' && (event as PointerEvent).pointerType === 'touch') {
        const pe = event as PointerEvent
        const down = touchDown
        touchDown = null
        event.preventDefault()
        if (down && down.id === pe.pointerId && Math.hypot(pe.clientX - down.x, pe.clientY - down.y) <= 18) {
          lastTouchTapAt = performance.now()
          activateAt(pe.clientX, pe.clientY, current)
        }
        return
      }
      if (event.type !== 'click' || event.button !== 0) return
      if (performance.now() - lastTouchTapAt < 450) { event.preventDefault(); return }
      event.preventDefault()
      activateAt(event.clientX, event.clientY, current)
    }
    const onMapToggle = () => {
      if (panelRef.current) {
        clearCursor()
        closeMap()
      } else {
        openMap()
      }
    }
    const onCancelWalk = () => endWalk()
    const onBlur = () => {
      pendingOpen = null
      touchDown = null
      clearCursor()
      endWalk()
    }
    // Film mode starts: an open map goes, with the keys it holds, and so does a press of M on its way.
    const offFilm = subscribeFilmMode(() => {
      if (!isFilmMode()) return
      pendingOpen = null
      clearCursor()
      closeMap()
    })
    const canvasButtons = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'contextmenu'] as const
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('pointermove', onPointerMove, true)
    window.addEventListener('blur', onBlur)
    window.addEventListener(MAP_TOGGLE_EVENT, onMapToggle)
    window.addEventListener(MAP_CANCEL_WALK_EVENT, onCancelWalk)
    for (const type of canvasButtons) window.addEventListener(type, onCanvasButton, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('pointermove', onPointerMove, true)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener(MAP_TOGGLE_EVENT, onMapToggle)
      window.removeEventListener(MAP_CANCEL_WALK_EVENT, onCancelWalk)
      for (const type of canvasButtons) window.removeEventListener(type, onCanvasButton, true)
      offFilm()
      clearCursor()
    }
  }, [closeMap, endWalk, gl, openMap, startWalk])

  useFrame(({ camera, size }) => {
    const now = performance.now()
    const walk = walkRef.current
    if (walk) {
      const pose = getPlayerAvatarPose()
      const input = useInputManager.getState()
      const mobile = useMobileControls.getState()
      if (!pose || walk.worldId !== (questWorldIdOf(useOasisStore.getState()) ?? '') || gl.xr.isPresenting
        || input.inputState !== 'third-person' || getPlayerCinematic() !== walk.cinematic || isWorldTravelActive()
        || mobile.stickActive || mobile.moveX !== 0 || mobile.moveZ !== 0 || mobile.jump) {
        endWalk()
      } else {
        const outcome = mapWalkProgress(walk.progress, walk.destination, pose.position[0], pose.position[2], now)
        if (outcome !== 'walking') endWalk()
        if (outcome === 'blocked') showNotice('Could not walk to that map marker from here.', 'info', { hint: true })
      }
    }

    const current = panelRef.current
    if (!current) return
    if (gl.xr.isPresenting || !questWorldLoaded(useOasisStore.getState()) || useInputManager.getState()._uiLayerStack.at(-1) !== MAP_LAYER) {
      closeMap()
      return
    }
    if (size.width <= 0 || size.height <= 0) return
    const sizeChanged = size.width !== current.viewW || size.height !== current.viewH
    const paintDue = now - current.paintedAt >= PAINT_INTERVAL_MS
    if (current.touch && (sizeChanged || paintDue)) {
      current.safeInsets = readMapSafeInsets()
    }
    if (sizeChanged) {
      current.viewW = size.width
      current.viewH = size.height
    }
    const screenOpts: MapScreenOptions = { touch: current.touch, safeInsets: current.safeInsets }
    const expectedCanvas = mapCanvasSize(size.width, size.height, screenOpts)
    if (expectedCanvas.width !== current.context.canvas.width || expectedCanvas.height !== current.context.canvas.height) {
      current.context.canvas.width = expectedCanvas.width
      current.context.canvas.height = expectedCanvas.height
      const nextTexture = new THREE.CanvasTexture(current.context.canvas)
      nextTexture.colorSpace = THREE.SRGBColorSpace
      nextTexture.generateMipmaps = false
      nextTexture.minFilter = THREE.LinearFilter
      const prevTexture = current.texture
      current.texture = nextTexture
      current.mesh.material.map = nextTexture
      current.mesh.material.needsUpdate = true
      prevTexture.dispose()
      current.paintKey = ''
      current.paintedAt = -Infinity
    }
    if (paintDue || now - current.paintedAt >= PAINT_INTERVAL_MS) {
      current.paintedAt = now
      const snapshot = readMap(size.width, size.height, screenOpts)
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

    const rect = mapScreenRect(size.width, size.height, screenOpts)
    // Fit the plane at camera-local depth, including asymmetric safe-area offsets and projection offset.
    const perspective = camera instanceof THREE.PerspectiveCamera
    const depth = camera instanceof THREE.PerspectiveCamera || camera instanceof THREE.OrthographicCamera
      ? Math.max(1, camera.near + 0.25) : 1
    const p = camera.projectionMatrix.elements
    const scale = perspective ? depth : 1
    const ndcX = ((rect.left + rect.width / 2) / size.width) * 2 - 1
    const ndcY = 1 - ((rect.top + rect.height / 2) / size.height) * 2
    camera.updateWorldMatrix(true, false)
    current.mesh.position.set(
      ((perspective ? p[8] * depth : -p[12]) + ndcX * scale) / p[0],
      ((perspective ? p[9] * depth : -p[13]) + ndcY * scale) / p[5],
      -depth,
    ).applyMatrix4(camera.matrixWorld)
    camera.getWorldQuaternion(current.mesh.quaternion)
    current.mesh.scale.set(2 * scale * rect.width / (p[0] * size.width), 2 * scale * rect.height / (p[5] * size.height), 1)
  })

  return panel ? <primitive object={panel.mesh} /> : null
}
