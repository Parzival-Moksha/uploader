'use client'

// The place of the slide on screen, and the one next door (Architect, 30 Dec 2026).
// A deck with no places never mounts this. The gallery underneath stays in the store; this only draws.
// Frame: yaw 0 faces +z, forward = (sin yaw, 0, cos yaw). The doorway's rotation.y is that same yaw,
// so the opening's local +z is the flight (Three.js: rotation.y sends local +z to (sin yaw, 0, cos yaw)).

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { addAfterEffect, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'

import { GroundPlane } from './GroundPlane'
import { syncHorizonGround } from '@/lib/forge/horizon-ground'
import { presentationView, type PictureView } from '@/lib/present-frame'
import { applySlideCover, releaseSlideCoverHides, restoreSlideCover, setSlideCoverBoard } from '@/lib/slide-cover-draw'
import { SlidePicture } from './SlidePicture'
import { CatalogModelRenderer, ImagePlaneRenderer } from './WorldObjects'
import { CraftedSceneRenderer } from './CraftedSceneRenderer'
import { GROUND_PRESETS } from '@/lib/forge/ground-textures'
import { parseGroundPresetId } from '@/lib/forge/painted-ground'
import { restoreLocalBodyAfterFlightFrame, suppressLocalBodyForFlightFrame } from '@/lib/flight-body'
import { getPlayerAvatarPose, LOCAL_PLAYER_OBJECT_NAME, requestPlayerAvatarTeleport, setPlayerCinematic } from '@/lib/player-avatar-runtime'
import { slideDeckSlides, usePresentationState } from '@/lib/presentation-mode'
import { sampleFlight, sampleLineup, SLIDE_RISE_LIFT } from '@/lib/slide-doorway'
import { frameOutsidePicture, placeFor, placeMountOrigin, readStandScale, settleLanding, SLIDE_PICTURE_ASPECT, SLIDE_SETTLE_FRAMES, withStandScale, type SlidePlace, type SlidePose } from '@/lib/slide-place'
import { galleryStrips, mountedBoardAt, notePictureAspect, placedPictureAspect, railBetweenCameraAndVisitor, type BoardSlab, type RailBox } from '@/lib/gallery-rails'
import { lineupBoardIndices, lineupPathCenter, placeOnLineup, presetLook, readDeckLook, skyFor, vaultRingSpecs, type AlignmentId, type PresetLook, type VaultRingSpec } from '@/lib/powerpoint-presets'
import { fitPictureInBoard, SLIDE_BOARD_ASPECT_MAX } from '@/lib/slide-gallery'
import { clearSlideFloor, showSlideFloor, SLIDE_STAGE_GROUND_SIZE } from '@/lib/slide-stand-floor'
import { setSlideMotion, useSlideShow } from '@/lib/slide-show'
import { spawnPose } from '@/lib/world-spawn'
import { isQuestLiteActive, selectQuestLiteLights, useQuestLiteActive } from '@/lib/quest-lite'
import { useOasisStore } from '@/store/oasisStore'
import type { WorldLight } from '@/lib/conjure/types'

/** A group that was the next room keeps its offset unless home states a position. Rest is the origin. */
const HOME_REST: [number, number, number] = [0, 0, 0]

function pictureStop(place: SlidePlace, readingZoom?: number, shift = HOME_REST) {
  const aspect = placedPictureAspect(place)
  const [x, y, z] = place.board.position
  const [sx, sy, sz] = place.stand.position
  return {
    readingZoom,
    feet: [sx + shift[0], sy + shift[1], sz + shift[2]] as [number, number, number],
    board: {
      position: [x + shift[0], y + shift[1], z + shift[2]] as [number, number, number],
      yaw: place.board.rotation[1],
      height: place.board.scale,
      aspect: aspect === SLIDE_BOARD_ASPECT_MAX ? SLIDE_PICTURE_ASPECT : aspect,
    },
  }
}

function PlaceLights({ lights }: { lights: WorldLight[] }) {
  const questLite = useQuestLiteActive()
  if (questLite) {
    const plan = selectQuestLiteLights(lights)
    return (
      <>
        <hemisphereLight key={plan.hemisphere.id} args={[plan.hemisphere.color, plan.hemisphere.groundColor, plan.hemisphere.intensity]} />
        {plan.directional && <directionalLight key={plan.directional.id} position={plan.directional.position} color={plan.directional.color} intensity={plan.directional.intensity} />}
      </>
    )
  }
  return (
    <>
      {lights.map(light => {
        if (light.visible === false) return null
        if (light.type === 'ambient') return <ambientLight key={light.id} color={light.color} intensity={light.intensity} />
        if (light.type === 'hemisphere') return <hemisphereLight key={light.id} args={[light.color, light.groundColor || '#3a5f0b', light.intensity]} />
        if (light.type === 'directional') return <directionalLight key={light.id} position={light.position} color={light.color} intensity={light.intensity} />
        if (light.type === 'point' || light.type === 'spot') return <pointLight key={light.id} position={light.position} color={light.color} intensity={light.intensity} distance={14} decay={2} />
        return null
      })}
    </>
  )
}

/** The picture's own edge, outside the image. It stays while the picture opens. */
function BoardEdge({ height, aspect, color = '#2a2724' }: { height: number; aspect: number; color?: string }) {
  const frame = frameOutsidePicture(height, aspect)
  const t = frame.thickness
  return (
    <group position={[0, frame.pictureHeight / 2, 0.03]}>
      <mesh position={[0, frame.topBarY, 0]}><boxGeometry args={[frame.barSpan, t, 0.04]} /><meshStandardMaterial color={color} roughness={0.8} /></mesh>
      <mesh position={[0, -frame.topBarY, 0]}><boxGeometry args={[frame.barSpan, t, 0.04]} /><meshStandardMaterial color={color} roughness={0.8} /></mesh>
      <mesh position={[-frame.sideBarX, 0, 0]}><boxGeometry args={[t, frame.pictureHeight, 0.04]} /><meshStandardMaterial color={color} roughness={0.8} /></mesh>
      <mesh position={[frame.sideBarX, 0, 0]}><boxGeometry args={[t, frame.pictureHeight, 0.04]} /><meshStandardMaterial color={color} roughness={0.8} /></mesh>
    </group>
  )
}

function PlaceBody({ place, imageUrl, pictureOpacity = 1, frame = '#2a2724', sharp = true, order = 0, onMeasured }: { place: SlidePlace; imageUrl?: string; pictureOpacity?: number; frame?: string; sharp?: boolean; order?: number; onMeasured?: (slideId: string, aspect: number) => void }) {
  const { position, rotation, scale } = place.board
  const opacity = Math.min(1, Math.max(0, pictureOpacity))
  // The number belongs to the URL that published it. The reset runs after a cached picture's layout
  // effect, and a measurement for this same URL must survive that reset.
  const [measured, setMeasured] = useState<{ url: string; aspect: number } | null>(null)
  useEffect(() => {
    setMeasured(prev => (prev && prev.url === imageUrl ? prev : null))
  }, [imageUrl])
  const onAspect = useCallback((ratio: number) => {
    if (!imageUrl || !(ratio > 0) || !Number.isFinite(ratio)) return
    setMeasured(prev => (prev?.url === imageUrl && prev.aspect === ratio ? prev : { url: imageUrl, aspect: ratio }))
    onMeasured?.(place.slideId, ratio)
  }, [imageUrl, onMeasured, place.slideId])
  const known = imageUrl ? (measured?.url === imageUrl ? measured.aspect : null) : 1.4
  return (
    <>
      {place.craftedScenes.map(scene => (
        <group key={scene.id} position={scene.position}>
          <Suspense fallback={null}>
            <CraftedSceneRenderer scene={scene} />
          </Suspense>
        </group>
      ))}
      {place.catalogPlacements.map(item => (
        <group key={item.id} position={item.position} rotation={item.rotation ?? [0, 0, 0]}>
          {item.imageUrl ? (
            <Suspense fallback={null}>
              <ImagePlaneRenderer imageUrl={item.imageUrl} scale={item.scale} selfLit={item.imageSelfLit} boardAspect={item.imageBoardAspect} />
            </Suspense>
          ) : item.glbPath ? (
            <Suspense fallback={null}>
              <CatalogModelRenderer path={item.glbPath} scale={item.scale} objectId={item.id} />
            </Suspense>
          ) : null}
        </group>
      ))}
      <group position={position} rotation={rotation}>
        {imageUrl ? (
          <Suspense fallback={null}>
            <SlidePicture imageUrl={imageUrl} scale={scale} opacity={opacity} sharp={sharp} order={order} onAspect={onAspect} />
          </Suspense>
        ) : (
          <mesh position={[0, scale / 2, 0]}>
            <planeGeometry args={[scale * 1.4, scale]} />
            <meshStandardMaterial color="#d9d3c7" side={THREE.DoubleSide} transparent={opacity < 1} opacity={opacity} depthWrite={opacity >= 1} />
          </mesh>
        )}
        {known != null && known > 0 ? <BoardEdge height={scale} aspect={known} color={frame} /> : null}
      </group>
    </>
  )
}

/** Corridor bars that miss every board. A bar between the live camera and the visitor is hidden each frame. */
function GalleryRails({ rails, color }: { rails: readonly RailBox[]; color: string }) {
  const camera = useThree(state => state.camera)
  const meshes = useRef<Array<THREE.Mesh | null>>([])
  useFrame(() => {
    const visitor = getPlayerAvatarPose()?.position
    const eye: [number, number, number] = [camera.position.x, camera.position.y, camera.position.z]
    for (let index = 0; index < rails.length; index += 1) {
      const mesh = meshes.current[index]
      if (!mesh) continue
      mesh.visible = visitor == null || !railBetweenCameraAndVisitor(rails[index], eye, visitor)
    }
  })
  return (
    <>
      {rails.map((rail, index) => (
        <mesh key={rail.position[0]} ref={node => { meshes.current[index] = node }} position={rail.position}>
          <boxGeometry args={rail.size} />
          <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.35} />
        </mesh>
      ))}
    </>
  )
}

/** Rings, the courtyard channel, and the stage lights. Drawn here only: the saved place is not rewritten. */
function PresetDressing({ look, rings, alignment, places, slides }: {
  look: PresetLook
  rings: readonly VaultRingSpec[]
  alignment: AlignmentId
  places: readonly SlidePlace[]
  slides: readonly { id: string; imageUrl?: string; imageBoardAspect?: number }[]
}) {
  for (const slide of slides) {
    if (typeof slide.imageBoardAspect === 'number') notePictureAspect(slide.id, slide.imageBoardAspect, false, slide.imageUrl)
  }
  // Same fit ImagePlaneRenderer uses when the board has no separate shape: width = height × picture aspect.
  // The frame then grows outside that rectangle, which railMeetsBoard includes.
  // places is the home room, then the incoming room. The incoming board is drawn in the away group.
  // Rise starts that group SLIDE_RISE_LIFT above the mount and lowers it.
  // The animation rises only when the departing room is not still, same as `here.step === 'still' ? 'fade' : flight.kind`.
  const boards: BoardSlab[] = places.map(place => ({
    position: alignment === 'places' ? mountedBoardAt(places, place) : place.board.position,
    yaw: place.board.rotation[1] ?? 0,
    height: fitPictureInBoard(placedPictureAspect(place), undefined, place.board.scale).h,
    aspect: fitPictureInBoard(placedPictureAspect(place), undefined, place.board.scale).w / fitPictureInBoard(placedPictureAspect(place), undefined, place.board.scale).h,
    rise: alignment === 'places' && places[1] === place && places[0].step !== 'still' ? SLIDE_RISE_LIFT : 0,
  }))
  const strips = look.dressing === 'gallery-strips' ? galleryStrips(alignment, boards) : []
  return (
    <group>
      <ambientLight color={look.ambient} intensity={0.35} />
      {!isQuestLiteActive() && <pointLight position={[0, 3.2, 1.2]} color={look.rim} intensity={0.9} distance={18} decay={2} />}
      {look.dressing === 'rings' && rings.map(ring => (
        <mesh key={`${ring.radius}:${ring.tube}`} rotation={[Math.PI / 2, 0, 0]} position={[0, ring.y, 0]}>
          <torusGeometry args={[ring.radius, ring.tube, 12, 64]} />
          <meshStandardMaterial color={ring.tube > 0.04 ? look.frame : look.accent} metalness={0.85} roughness={0.25} />
        </mesh>
      ))}
      {look.dressing === 'water' && (
        <mesh position={[0, 0.04, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[1.4, 28]} />
          <meshStandardMaterial color={look.accent} transparent opacity={0.72} roughness={0.15} metalness={0.1} side={THREE.DoubleSide} />
        </mesh>
      )}
      {strips.length > 0 && <GalleryRails rails={strips} color={look.rim} />}
      {look.dressing === 'neon-strips' && (
        <>
          <mesh position={[0, 0.02, 2]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[2.2, 2.28, 40]} />
            <meshBasicMaterial color={look.frame} side={THREE.DoubleSide} />
          </mesh>
          <mesh position={[0, 0.02, 2]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[4.4, 4.48, 48]} />
            <meshBasicMaterial color={look.accent} side={THREE.DoubleSide} />
          </mesh>
        </>
      )}
    </group>
  )
}

function standPose(place: SlidePlace): SlidePose {
  return { position: [place.stand.position[0], place.stand.position[1], place.stand.position[2]], yaw: place.stand.yaw }
}

/**
 * Places keeps the doorway flight: the current room sits at the origin, the next one waits past the picture,
 * and both move to the origin together when the flight lands.
 * Every other line-up leaves every board where the line-up put it. Only the visitor moves, stand to stand.
 */
export function SlidePlaceStage() {
  const placements = useOasisStore(s => s.placedCatalogAssets)
  const places = useOasisStore(s => s.slidePlaces)
  const customGroundPresets = useOasisStore(s => s.customGroundPresets)
  const worldId = useOasisStore(s => s.viewingWorldId ?? s.activeWorldId)
  const deck = useSlideShow(s => s.deck)
  const presetId = useOasisStore(s => s.slidePreset)
  const skyMood = useOasisStore(s => s.slideSky)
  const alignment = readDeckLook({ slideAlignment: useOasisStore(s => s.slideAlignment) }).alignment
  const fixed = alignment !== 'places'
  const slides = useMemo(() => slideDeckSlides(placements), [placements])
  const slideIds = useMemo(() => slides.map(slide => slide.id), [slides])
  const look = useMemo(() => presetLook(presetId, slideIds), [presetId, slideIds])
  const deckSky = skyFor(presetId, skyMood, slideIds)
  const standScale = useOasisStore(s => s.slideStandScale)
  const homeSaved = slides[deck.index] ? placeFor(slides[deck.index].id, places) : null
  const awayIndex = lineupBoardIndices('places', deck, slides.length).find(index => index !== deck.index) ?? null
  const awaySaved = awayIndex != null && slides[awayIndex] ? placeFor(slides[awayIndex].id, places) : null
  // Zoom moves the feet and the doorway. The saved place, and the board, stay where they were.
  const groundId = useMemo(() => parseGroundPresetId(look.groundId || homeSaved?.groundPresetId || 'none'), [look.groundId, homeSaved?.groundPresetId])
  const groundPreset = useMemo(
    () => GROUND_PRESETS.find(preset => preset.id === groundId.presetId)
      || customGroundPresets.find(preset => preset.id === groundId.presetId)
      || GROUND_PRESETS[0],
    [customGroundPresets, groundId.presetId],
  )
  const imageOf = (slideId: string) => slides.find(slide => slide.id === slideId)?.imageUrl

  const homeGroup = useRef<THREE.Group>(null)
  const awayGroup = useRef<THREE.Group>(null)
  const veilMesh = useRef<THREE.Mesh>(null)
  const open = useRef(0)
  const cameraFrame = useRef<PictureView | null>(null)
  const interrupted = useRef<PictureView | null>(null)
  // The scene camera's vertical fov, read when Present takes the camera.
  // Walk and a headset do not write it. Letting go writes it back once.
  // Unmount writes it back too: the frame callback is already gone.
  const sceneFov = useRef<number | null>(null)
  const fovOwned = useRef(false)
  const wasFlying = useRef(false)
  const fromPose = useRef<SlidePose | null>(null)
  const genSeen = useRef(0)
  const settledKey = useRef('')
  const settleTries = useRef(0)
  // Which world this generation ref belongs to. A new deck starts again at generation 1.
  const deckScope = useRef('')
  // Where the next room sat before a Rise lifted it. Cleared when that flight stops or changes step.
  const riseRest = useRef<[number, number, number] | null>(null)
  // The scale this flight opened with. A slider move waits until the flight has landed, then eases.
  const flightZoom = useRef<{ gen: number; scale: number } | null>(null)
  const appliedScale = useRef<number | null>(null)
  const easeClock = useRef(0)
  if (appliedScale.current == null) appliedScale.current = readStandScale(standScale)
  const activeFlight = deck.flight
  if (activeFlight) {
    if (!flightZoom.current || flightZoom.current.gen !== activeFlight.gen) flightZoom.current = { gen: activeFlight.gen, scale: appliedScale.current }
  } else if (flightZoom.current) {
    appliedScale.current = flightZoom.current.scale
    flightZoom.current = null
  }
  const drawnScale = flightZoom.current ? flightZoom.current.scale : (appliedScale.current ?? readStandScale(standScale))
  const posed = (saved: SlidePlace | null, index: number) => {
    if (!saved) return null
    const lined = fixed ? placeOnLineup(saved, alignment, index, slides.length) : saved
    return withStandScale(lined, drawnScale)
  }
  const home = posed(homeSaved, deck.index)
  const away = posed(awaySaved, awayIndex ?? deck.index)
  const awayAt = !fixed && home && away ? placeMountOrigin(home, away) : HOME_REST
  const drawnIndices = lineupBoardIndices(alignment, deck, slides.length)
  const [pictureOpacity, setPictureOpacity] = useState(1)
  const [pictureEpoch, setPictureEpoch] = useState(0)
  const onMeasured = useCallback((slideId: string, aspect: number) => {
    const slide = slideDeckSlides(useOasisStore.getState().placedCatalogAssets).find(row => row.id === slideId)
    if (notePictureAspect(slideId, aspect, true, slide?.imageUrl)) setPictureEpoch(epoch => epoch + 1)
  }, [])
  const { camera, gl, scene } = useThree()

  useEffect(() => {
    const show = useSlideShow.getState()
    if (show.worldKey !== (worldId ?? '')) show.reset(worldId ?? '')
  }, [worldId])

  useEffect(() => {
    if (!home) return
    useSlideShow.getState().setSky(deckSky)
  }, [home?.slideId, deckSky])

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const apply = () => setSlideMotion({ reduced: media.matches })
    apply()
    media.addEventListener('change', apply)
    return () => {
      media.removeEventListener('change', apply)
      restoreLocalBodyAfterFlightFrame()
      restoreSlideCover()
      setPlayerCinematic(null)
      useSlideShow.getState().setSky(null)
      useSlideShow.getState().setVeil(0)
      clearSlideFloor()
    }
  }, [])

  // Present writes fov only while this stage is mounted. Leaving the deck unmounts it,
  // and the next world keeps this camera, so the scene setting has to come back here.
  useEffect(() => {
    const view = camera as THREE.PerspectiveCamera
    return () => {
      if (!fovOwned.current) return
      fovOwned.current = false
      const release = sceneFov.current
      sceneFov.current = null
      if (release != null && Number.isFinite(release) && view.fov !== release) {
        view.fov = release
        view.updateProjectionMatrix()
      }
    }
  }, [camera])

  // The post stack draws after this camera (priority 1). The body stays hidden until that draw is done.
  useEffect(() => addAfterEffect(() => restoreLocalBodyAfterFlightFrame()), [])

  useFrame(() => {
    setSlideMotion({ vr: gl.xr?.isPresenting === true })
    const mesh = veilMesh.current
    const show = useSlideShow.getState()
    const flight = show.deck.flight
    const scope = `${worldId ?? ''}\n${show.worldKey}`
    if (deckScope.current !== scope) {
      deckScope.current = scope
      genSeen.current = 0
    } else if (!flight && (show.deck.gen ?? 0) < genSeen.current) {
      // A deck reset in the same world drops the generation. The next flight must capture the live pose.
      genSeen.current = show.deck.gen ?? 0
    }
    if (mesh) {
      const mat = mesh.material as THREE.MeshBasicMaterial
      mat.opacity = show.veil
      mesh.visible = show.veil > 0.01
    }
    const live = useOasisStore.getState()
    const nowMs = performance.now()
    const dt = easeClock.current === 0 ? 0.016 : Math.min(0.05, Math.max(0, (nowMs - easeClock.current) / 1000))
    easeClock.current = nowMs
    if (!flight && !flightZoom.current) {
      const target = readStandScale(live.slideStandScale)
      const from = appliedScale.current ?? target
      const step = 1 - Math.exp(-dt / 0.18)
      appliedScale.current = Math.abs(target - from) < 0.005 ? target : from + (target - from) * step
    }
    const scaleNow = flightZoom.current ? flightZoom.current.scale : (appliedScale.current ?? readStandScale(live.slideStandScale))
    const liveSlides = slideDeckSlides(live.placedCatalogAssets)
    const liveAlign = readDeckLook({ slideAlignment: live.slideAlignment }).alignment
    const livePlace = (index: number) => {
      const slide = liveSlides[index]
      const saved = slide && placeFor(slide.id, live.slidePlaces)
      if (!saved) return null
      const lined = liveAlign === 'places' ? saved : placeOnLineup(saved, liveAlign, index, liveSlides.length)
      return withStandScale(lined, scaleNow)
    }
    const liveHome = livePlace(show.deck.index)
    const readingZoom = liveAlign === 'places' || liveAlign === 'carousel' ? scaleNow : undefined
    const presenting = usePresentationState.getState().phase === 'presenting'
    const view = camera as THREE.PerspectiveCamera
    const baseFov = sceneFov.current ?? view.fov
    // Before the body step. The saved ground is not rewritten. While the stage is up
    // the floor holds everywhere: the drawn ground follows the camera and fades, so
    // a step must not fall through ground that still looks solid. Walk leaves it up.
    if (liveHome) showSlideFloor(presetLook(live.slidePreset, liveSlides.map(slide => slide.id)).groundId, liveHome.stand)
    else clearSlideFloor()
    if (!flight) {
      open.current = 0
      cameraFrame.current = presenting && liveHome
        ? presentationView(pictureStop(liveHome, readingZoom), null, view.aspect, baseFov)
        : null
      // The mounted room may already be the one after this slide. Put that group on its own rest, not on the room Rise lifted.
      if (riseRest.current) {
        if (awayGroup.current && away) awayGroup.current.position.set(awayAt[0], awayAt[1], awayAt[2])
        riseRest.current = null
      }
      if (wasFlying.current) {
        wasFlying.current = false
        setPlayerCinematic(null)
        show.setVeil(0)
        setPictureOpacity(1)
        // A chip can jump back onto the slide we left. The index matches, and the body is still mid-flight.
        settledKey.current = ''
      }
      if (homeGroup.current) homeGroup.current.visible = true
      if (awayGroup.current) awayGroup.current.visible = liveHome?.step !== 'still'
      if (!liveHome) return
      // The stand is part of the key, so a new line-up opens the window again. The same stand does not restart it.
      const [sx, sy, sz] = liveHome.stand.position
      const key = `${worldId}:${show.deck.index}:${sx},${sy},${sz},${liveHome.stand.yaw}`
      if (settledKey.current !== key) {
        settledKey.current = key
        settleTries.current = 0
      }
      // A Cut never flies, so this is the only landing. Keep the authored stand yaw.
      // Arrival ends it. Walk / Exit cancels it, so a held step is not pulled back onto the stand.
      const decision = settleLanding(
        getPlayerAvatarPose(),
        liveHome.stand,
        settleTries.current,
        SLIDE_SETTLE_FRAMES,
        usePresentationState.getState().phase === 'walking',
      )
      settleTries.current = decision.frames
      if (decision.teleport) requestPlayerAvatarTeleport(spawnPose(liveHome.stand))
      return
    }
    // Walk / Exit sets walking and leaves the flight in the store. Drop it here, or the
    // next draw still hides the body and the flight camera still owns the frame.
    // The deck stays on the slide the flight left. The visitor keeps the place they reached.
    if (usePresentationState.getState().phase === 'walking') {
      cameraFrame.current = null
      open.current = 0
      if (riseRest.current) {
        if (awayGroup.current && away) awayGroup.current.position.set(awayAt[0], awayAt[1], awayAt[2])
        riseRest.current = null
      }
      wasFlying.current = false
      setPlayerCinematic(null)
      setPictureOpacity(1)
      show.cancel(flight.gen)
      return
    }
    // Resolve the named endpoints from the same deck snapshot, even on the first
    // tick after Prev, when React may still have the old incoming room mounted.
    const here = liveHome
    const there = livePlace(flight.toIndex)
    if (!here || !there) {
      cameraFrame.current = null
      setPlayerCinematic(null)
      show.finish(flight.gen)
      return
    }
    if (flight.gen !== genSeen.current || !fromPose.current) {
      genSeen.current = flight.gen
      interrupted.current = wasFlying.current ? cameraFrame.current : null
      const pose = getPlayerAvatarPose()
      const feet = interrupted.current?.feet
      if (feet) fromPose.current = { position: [...feet], yaw: pose?.yaw ?? here.stand.yaw }
      else if (!presenting && pose) fromPose.current = { position: [...pose.position], yaw: pose.yaw }
      else fromPose.current = standPose(here)
      setPlayerCinematic({ target: null, speed: 0 })
    }
    wasFlying.current = true
    const doorway = liveAlign === 'places'
    const offset = doorway ? placeMountOrigin(here, there) : HOME_REST
    const t = (nowMs - flight.started) / (flight.seconds * 1000)
    const kind = here.step === 'still' ? 'fade' : flight.kind
    // The incoming room and its eye rebase together on the landing draw.
    const destination = pictureStop(there, readingZoom, t >= 1 ? HOME_REST : offset)
    const arrive = { position: destination.feet, yaw: there.stand.yaw }
    const start = fromPose.current
    const path = (a: SlidePose, b: SlidePose) => doorway
      ? sampleFlight(a, here.doorway, b, t, kind)
      : sampleLineup(a, b, t, kind, lineupPathCenter(liveAlign))
    const sample = path(start, arrive)
    cameraFrame.current = presenting || (kind !== 'fade' && t < 1)
      ? presentationView(pictureStop(here, readingZoom), {
        path: (a, b) => path({ ...start, position: a }, { ...arrive, position: b }).position,
        destination, feet: sample.position, progress: t, fade: kind === 'fade', interrupted: interrupted.current,
      }, view.aspect, baseFov, presenting)
      : null
    if (doorway) {
      // A still crossfade swaps the room on one stand. The old room goes while the veil is shut, so it is not still there as the veil opens.
      if (here.step === 'still') {
        if (homeGroup.current) homeGroup.current.visible = t < 0.5
        if (awayGroup.current) awayGroup.current.visible = t >= 0.5
      } else if (awayGroup.current) awayGroup.current.visible = true
      open.current = sample.tunnel
      if (awayGroup.current && kind === 'rise') {
        riseRest.current = [awayAt[0], awayAt[1], awayAt[2]]
        const lift = (1 - Math.min(1, Math.max(0, t))) * SLIDE_RISE_LIFT
        awayGroup.current.position.set(awayAt[0], awayAt[1] + lift, awayAt[2])
      } else if (riseRest.current && awayGroup.current) {
        awayGroup.current.position.set(awayAt[0], awayAt[1], awayAt[2])
        riseRest.current = null
      }
      const nextOpacity = 1 - open.current
      setPictureOpacity(prev => (Math.abs(prev - nextOpacity) < 0.02 ? prev : nextOpacity))
    }
    show.setVeil(sample.veil)
    if (mesh) {
      const mat = mesh.material as THREE.MeshBasicMaterial
      mat.opacity = sample.veil
      mesh.visible = sample.veil > 0.01
    }
    const skyAt = kind === 'fade' ? 0.5 : 0.7
    if (t >= skyAt) show.setSky(deckSky)
    if (t >= 1) {
      if (doorway && homeGroup.current) homeGroup.current.visible = false
      if (doorway && awayGroup.current) {
        awayGroup.current.visible = true
        awayGroup.current.position.set(0, 0, 0)
      }
      // The room is at the origin now. A later rest frame must not put the Rise lift back.
      riseRest.current = null
      open.current = 0
      setPictureOpacity(1)
      show.setVeil(0)
      show.setSky(deckSky)
      requestPlayerAvatarTeleport(spawnPose(there.stand))
      setPlayerCinematic(null)
      show.finish(flight.gen)
      return
    }
    requestPlayerAvatarTeleport(spawnPose({ position: sample.position, yaw: sample.yaw }))
  }, -1)

  // Above the ordinary camera (priority 0), so a flight's eye wins over the chase camera.
  // A positive priority stops the automatic draw. When this is the only one, this frame draws.
  // When the post stack is on it draws afterwards (priority 1), with this camera already set.
  // A headset keeps its own view, and does not run the flat cover mask.
  useFrame(state => {
    const pose = cameraFrame.current
    setSlideCoverBoard(usePresentationState.getState().phase === 'presenting' ? pose?.board ?? null : null)
    const xr = gl.xr?.isPresenting === true
    const view = camera as THREE.PerspectiveCamera
    const owns = pose != null && !xr
    if (owns) {
      // The camera still has the scene's fov until this branch writes.
      if (!fovOwned.current && Number.isFinite(view.fov)) {
        sceneFov.current = view.fov
        fovOwned.current = true
      }
      view.position.set(...pose.eye)
      view.lookAt(...pose.look)
      view.fov = pose.fov
      view.updateProjectionMatrix()
    } else if (fovOwned.current) {
      fovOwned.current = false
      const release = sceneFov.current
      sceneFov.current = null
      if (release != null && Number.isFinite(release) && view.fov !== release) {
        view.fov = release
        view.updateProjectionMatrix()
      }
    } else if (Number.isFinite(view.fov)) {
      sceneFov.current = view.fov
    }
    // On the dark frame the eye can move across the entire room. Centre the
    // veil on the camera being drawn, otherwise it stays behind at the old eye.
    if (veilMesh.current?.visible) veilMesh.current.position.copy(view.position)
    // Hide before this frame's draw. A later post stack (priority 1) still sees the body gone.
    // The after-effect puts the body's own visibility back, so a landing, an interruption, and
    // leaving the stage do not leave it hidden. A headset does not take this camera.
    if (owns) {
      suppressLocalBodyForFlightFrame(scene.getObjectByName(LOCAL_PLAYER_OBJECT_NAME) ?? null, true)
    }
    // The camera above is the one this frame draws. The ground follows it.
    // The flat mask is the desktop camera's. A headset leaves every avatar up.
    syncHorizonGround(camera)
    if (xr) releaseSlideCoverHides()
    else applySlideCover(camera)
    if (state.internal.priority === 1) gl.render(scene, camera)
  }, 0.5)

  if (!home) return null
  const rings = look.dressing === 'rings'
    ? vaultRingSpecs(slides.flatMap((slide, index) => {
      const saved = placeFor(slide.id, places)
      if (!saved) return []
      const shown = fixed ? placeOnLineup(saved, alignment, index, slides.length) : saved
      return [{ position: shown.board.position, yaw: shown.board.rotation?.[1] ?? 0, scale: shown.board.scale, stand: shown.stand.position }]
    }))
    : []
  const focus = deck.flight ? deck.flight.toIndex : deck.index
  if (fixed) {
    const lineupPlaces = drawnIndices.flatMap(index => {
      const slide = slides[index]
      const saved = slide ? placeFor(slide.id, places) : null
      return saved ? [withStandScale(placeOnLineup(saved, alignment, index, slides.length), drawnScale)] : []
    })
    return (
      <>
        <PresetDressing key={pictureEpoch} look={look} rings={rings} alignment={alignment} places={lineupPlaces} slides={slides} />
        {/* All fixed boards share a stage. Every extra sun would light the entire floor and presenter again. */}
        <PlaceLights lights={home.lights} />
        <GroundPlane preset={groundPreset} groundTiles={{}} paintMode={false} customGroundPresets={customGroundPresets} groundScale={groundId.scale} span={SLIDE_STAGE_GROUND_SIZE} />
        <group ref={homeGroup} />
        {drawnIndices.map(index => {
          const slide = slides[index]
          const saved = slide ? placeFor(slide.id, places) : null
          if (!slide || !saved) return null
          const place = withStandScale(placeOnLineup(saved, alignment, index, slides.length), drawnScale)
          const raw = Math.abs(index - focus)
          const order = Math.min(raw, slides.length - raw)
          return (
            <group key={place.slideId}>
              <PlaceBody place={place} imageUrl={slide.imageUrl} pictureOpacity={index === deck.index ? pictureOpacity : 1} frame={look.frame} sharp={order <= 1} order={order} onMeasured={onMeasured} />
            </group>
          )
        })}
        <mesh ref={veilMesh} renderOrder={1000} visible={false}>
          <sphereGeometry args={[0.35, 12, 10]} />
          <meshBasicMaterial color="#07080c" transparent opacity={0} side={THREE.BackSide} depthTest={false} depthWrite={false} />
        </mesh>
      </>
    )
  }
  return (
    <>
      <PresetDressing key={pictureEpoch} look={look} rings={rings} alignment={alignment} places={away ? [home, away] : [home]} slides={slides} />
      <GroundPlane preset={groundPreset} groundTiles={{}} paintMode={false} customGroundPresets={customGroundPresets} groundScale={groundId.scale} span={SLIDE_STAGE_GROUND_SIZE} />
      <group key={home.slideId} ref={homeGroup} position={HOME_REST}>
        <PlaceLights lights={home.lights} />
        <PlaceBody place={home} imageUrl={imageOf(home.slideId)} pictureOpacity={pictureOpacity} frame={look.frame} onMeasured={onMeasured} />
      </group>
      {away && (
        <group key={away.slideId} ref={awayGroup} position={awayAt}>
          <PlaceLights lights={away.lights} />
          <PlaceBody place={away} imageUrl={imageOf(away.slideId)} frame={look.frame} onMeasured={onMeasured} />
        </group>
      )}
      <mesh ref={veilMesh} renderOrder={1000} visible={false}>
        <sphereGeometry args={[0.35, 12, 10]} />
        <meshBasicMaterial color="#07080c" transparent opacity={0} side={THREE.BackSide} depthTest={false} depthWrite={false} />
      </mesh>
    </>
  )
}
