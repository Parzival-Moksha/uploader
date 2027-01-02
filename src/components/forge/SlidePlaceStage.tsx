'use client'

// A deck is a single stage. Only the visitor and camera move between pictures.

import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { addAfterEffect, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'

import { GroundPlane } from './GroundPlane'
import { syncHorizonGround } from '@/lib/forge/horizon-ground'
import { presentationView, type PictureView } from '@/lib/present-frame'
import { applySlideCover, releaseSlideCoverHides, restoreSlideCover, setSlideCoverBoard } from '@/lib/slide-cover-draw'
import { PictureFrame } from './PictureFrame'
import { registerWalkBoard } from '@/lib/slide-walk-camera'
import { SlidePicture } from './SlidePicture'
import { PresetWorldSet } from './PresetWorldSet'
import { CatalogModelRenderer, ImagePlaneRenderer, SlideCompanionModel } from './WorldObjects'
import { CraftedSceneRenderer } from './CraftedSceneRenderer'
import { buildPresetWorldSet, type SetSlidePose } from '@/lib/powerpoint-world-sets'
import { GROUND_PRESETS } from '@/lib/forge/ground-textures'
import { parseGroundPresetId } from '@/lib/forge/painted-ground'
import { restoreLocalBodyAfterFlightFrame, suppressLocalBodyForFlightFrame } from '@/lib/flight-body'
import { getPlayerAvatarPose, LOCAL_PLAYER_OBJECT_NAME, requestPlayerAvatarTeleport, setPlayerCinematic } from '@/lib/player-avatar-runtime'
import { slideDeckSlides, usePresentationState } from '@/lib/presentation-mode'
import { resolveFrameId } from '@/lib/frames/frame-registry'
import { directSlideStep } from '@/lib/slide-step-hook'
import { sampleLineup } from '@/lib/slide-doorway'
import { frameOutsidePicture, placeFor, readStandScale, settleLanding, SLIDE_PICTURE_ASPECT, SLIDE_SETTLE_FRAMES, withStandScale, type SlidePlace, type SlidePose } from '@/lib/slide-place'
import { galleryStrips, notePictureAspect, placedPictureAspect, railBetweenCameraAndVisitor, type BoardSlab, type RailBox } from '@/lib/gallery-rails'
import { lineupBoardIndices, lineupPathCenter, placeOnLineup, presetLook, readDeckLook, skyFor, vaultRingSpecs, type AlignmentId, type PresetLook, type VaultRingSpec } from '@/lib/powerpoint-presets'
import { slideFrameOf } from '@/lib/slide-manage'
import { fitPictureInBoard, SLIDE_BOARD_ASPECT_MAX } from '@/lib/slide-gallery'
import { clearSlideFloor, showSlideFloor, SLIDE_STAGE_GROUND_SIZE } from '@/lib/slide-stand-floor'
import { setSlideMotion, useSlideShow } from '@/lib/slide-show'
import { spawnPose } from '@/lib/world-spawn'
import { isQuestLiteActive, selectQuestLiteLights, useQuestLiteActive } from '@/lib/quest-lite'
import { useOasisStore } from '@/store/oasisStore'
import type { SlideCompanion, WorldLight } from '@/lib/conjure/types'

function pictureStop(place: SlidePlace, readingZoom: number) {
  const aspect = placedPictureAspect(place)
  const [x, y, z] = place.board.position
  const [sx, sy, sz] = place.stand.position
  return {
    readingZoom,
    feet: [sx, sy, sz] as [number, number, number],
    board: {
      position: [x, y, z] as [number, number, number],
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

function PlaceBody({ place, companion, imageUrl, pictureOpacity = 1, frame = '#2a2724', frameStyle, frameThickness, videoUrl, playing = false, sharp = true, order = 0, onMeasured }: { place: SlidePlace; companion?: SlideCompanion; imageUrl?: string; pictureOpacity?: number; frame?: string; frameStyle?: string; frameThickness?: number; videoUrl?: string; playing?: boolean; sharp?: boolean; order?: number; onMeasured?: (slideId: string, aspect: number) => void }) {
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
  const framed = resolveFrameId(frameStyle)
  const fitted = fitPictureInBoard(known != null && known > 0 ? known : SLIDE_PICTURE_ASPECT, undefined, scale)
  const boardRef = useRef<THREE.Group>(null)
  useLayoutEffect(() => {
    if (boardRef.current) return registerWalkBoard(boardRef.current, fitted.fitW, fitted.fitH)
  }, [fitted.fitW, fitted.fitH])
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
      {companion && (
        <group position={[position[0], place.stand.position[1], position[2]]} rotation={[0, rotation[1], 0]}>
          <SlideCompanionModel companion={companion} boardScale={scale} aspect={known ?? SLIDE_PICTURE_ASPECT} floorOffset={0} />
        </group>
      )}
      <group ref={boardRef} position={position} rotation={rotation}>
        {/* The reverse never samples the still or video. A narrow rim also finishes unframed boards. */}
        <mesh name="slide-back" position={[0, fitted.h / 2, -0.006]}>
          <planeGeometry args={[fitted.fitW, fitted.fitH]} />
          <meshBasicMaterial side={THREE.BackSide} color="#332a22" transparent={opacity < 1} opacity={opacity} depthWrite={opacity >= 1} />
        </mesh>
        <mesh name="slide-back-inset" position={[0, fitted.h / 2, -0.012]}>
          <planeGeometry args={[fitted.fitW * 0.97, fitted.fitH * 0.95]} />
          <meshBasicMaterial side={THREE.BackSide} color="#766653" transparent={opacity < 1} opacity={opacity} depthWrite={opacity >= 1} />
        </mesh>
        {imageUrl ? (
          <Suspense fallback={null}>
            <SlidePicture imageUrl={imageUrl} scale={scale} opacity={opacity} sharp={sharp} order={order} videoUrl={videoUrl} playing={playing} onAspect={onAspect} />
          </Suspense>
        ) : (
          <mesh position={[0, scale / 2, 0]}>
            <planeGeometry args={[scale * 1.4, scale]} />
            <meshStandardMaterial color="#d9d3c7" side={THREE.FrontSide} transparent={opacity < 1} opacity={opacity} depthWrite={opacity >= 1} />
          </mesh>
        )}
        {/* A chosen frame takes the place of the plain edge. */}
        {known == null || !(known > 0) ? null : framed ? (
          <group position={[0, fitted.h / 2, 0]}>
            <Suspense fallback={null}>
              <PictureFrame styleId={framed} w={fitted.fitW} h={fitted.fitH} scale={scale} thickness={frameThickness ?? 1} />
            </Suspense>
          </group>
        ) : <BoardEdge height={scale} aspect={known} color={frame} />}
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

/** Architectural world set rendered outside PresetDressing's key={pictureEpoch} so measuring slide pictures never remounts or re-clones scenery. */
function StageWorldSet({ presetId, alignment, places }: {
  presetId: PresetLook['id']
  alignment: AlignmentId
  places: readonly SlidePlace[]
}) {
  const setKey = useMemo(
    () => `${presetId}|${alignment}|${places.map(p => `${p.board.position.join(',')}:${p.stand.position.join(',')}`).join(';')}`,
    [alignment, places, presetId],
  )
  const worldSet = useMemo(() => {
    const poses: SetSlidePose[] = places.map(place => ({
      board: place.board.position,
      boardYaw: place.board.rotation[1] ?? 0,
      boardHeight: place.board.scale,
      stand: place.stand.position,
      standYaw: place.stand.yaw,
    }))
    return buildPresetWorldSet(presetId, alignment, poses)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setKey])
  return <PresetWorldSet presetId={presetId} props={worldSet} />
}

/** Stage lighting and gallery rails for the active PowerPoint look. Drawn here only: the saved place is not rewritten. */
function PresetDressing({ look, rings: _rings, alignment, places, slides }: {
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
  const boards: BoardSlab[] = places.map(place => ({
    position: place.board.position,
    yaw: place.board.rotation[1] ?? 0,
    height: fitPictureInBoard(placedPictureAspect(place), undefined, place.board.scale).h,
    aspect: fitPictureInBoard(placedPictureAspect(place), undefined, place.board.scale).w / fitPictureInBoard(placedPictureAspect(place), undefined, place.board.scale).h,
    rise: 0,
  }))
  const strips = look.dressing === 'gallery-strips' ? galleryStrips(alignment, boards) : []

  const ambientIntensity = look.id === 'halliday-vault' ? 0.68 : look.id === 'cyber-stage' ? 0.52 : 0.42

  return (
    <group>
      <ambientLight color={look.ambient} intensity={ambientIntensity} />
      {!isQuestLiteActive() && <pointLight position={[0, 3.2, 1.2]} color={look.rim} intensity={0.9} distance={18} decay={2} />}
      {strips.length > 0 && <GalleryRails rails={strips} color={look.rim} />}
    </group>
  )
}

function standPose(place: SlidePlace): SlidePose {
  return { position: [place.stand.position[0], place.stand.position[1], place.stand.position[2]], yaw: place.stand.yaw }
}

export function SlidePlaceStage() {
  const placements = useOasisStore(s => s.placedCatalogAssets)
  const places = useOasisStore(s => s.slidePlaces)
  const customGroundPresets = useOasisStore(s => s.customGroundPresets)
  const worldId = useOasisStore(s => s.viewingWorldId ?? s.activeWorldId)
  const deck = useSlideShow(s => s.deck)
  const presetId = useOasisStore(s => s.slidePreset)
  const skyMood = useOasisStore(s => s.slideSky)
  const alignment = readDeckLook({ slideAlignment: useOasisStore(s => s.slideAlignment) }).alignment
  const slides = useMemo(() => slideDeckSlides(placements), [placements])
  const slideIds = useMemo(() => slides.map(slide => slide.id), [slides])
  const look = useMemo(() => presetLook(presetId, slideIds), [presetId, slideIds])
  const deckSky = skyFor(presetId, skyMood, slideIds)
  const standScale = useOasisStore(s => s.slideStandScale)
  const presentingNow = usePresentationState(s => s.phase === 'presenting')
  const homeSaved = slides[deck.index] ? placeFor(slides[deck.index].id, places) : null
  // Zoom moves the feet and the doorway. The saved place, and the board, stay where they were.
  const groundId = useMemo(() => parseGroundPresetId(look.groundId || homeSaved?.groundPresetId || 'none'), [look.groundId, homeSaved?.groundPresetId])
  const groundPreset = useMemo(
    () => GROUND_PRESETS.find(preset => preset.id === groundId.presetId)
      || customGroundPresets.find(preset => preset.id === groundId.presetId)
      || GROUND_PRESETS[0],
    [customGroundPresets, groundId.presetId],
  )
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
    const lined = placeOnLineup(saved, alignment, index, slides.length)
    return withStandScale(lined, drawnScale)
  }
  const home = posed(homeSaved, deck.index)
  const drawnIndices = lineupBoardIndices(alignment, deck, slides.length)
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
      const lined = placeOnLineup(saved, liveAlign, index, liveSlides.length)
      return withStandScale(lined, scaleNow)
    }
    const liveHome = livePlace(show.deck.index)
    const presenting = usePresentationState.getState().phase === 'presenting'
    const view = camera as THREE.PerspectiveCamera
    const baseFov = sceneFov.current ?? view.fov
    // Before the body step. The saved ground is not rewritten. While the stage is up
    // the floor holds everywhere: the drawn ground follows the camera and fades, so
    // a step must not fall through ground that still looks solid. Walk leaves it up.
    if (liveHome) showSlideFloor(presetLook(live.slidePreset, liveSlides.map(slide => slide.id)).groundId, liveHome.stand)
    else clearSlideFloor()
    if (!flight) {
      cameraFrame.current = presenting && liveHome
        ? presentationView(pictureStop(liveHome, scaleNow), null, view.aspect, baseFov)
        : null
      if (wasFlying.current) {
        wasFlying.current = false
        setPlayerCinematic(null)
        // A chip can jump back onto the slide we left. The index matches, and the body is still mid-flight.
        settledKey.current = ''
      }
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
      wasFlying.current = false
      setPlayerCinematic(null)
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
    const t = Math.max(0, Math.min(1, (nowMs - flight.started) / (flight.seconds * 1000)))
    const start = fromPose.current
    const arrive = standPose(there)
    const center = lineupPathCenter(liveAlign)
    const sample = sampleLineup(start, arrive, t, flight.kind, center)
    const source = pictureStop(here, scaleNow)
    const destination = pictureStop(there, scaleNow)
    const frame = presentationView(source, {
      destination, feet: sample.position, progress: t, interrupted: interrupted.current,
      path: (a, b) => sampleLineup({ ...start, position: a }, { ...arrive, position: b }, t, flight.kind, center).position,
    }, view.aspect, baseFov, presenting)
    cameraFrame.current = !presenting && t >= 1 ? null : frame
    if (cameraFrame.current && !gl.xr?.isPresenting && t > 0 && t < 1) {
      cameraFrame.current = directSlideStep(frame,
        interrupted.current ?? presentationView(source, null, view.aspect, baseFov, presenting),
        presentationView(destination, null, view.aspect, baseFov, presenting),
        t, flight.transitionId ?? live.slideTransition, flight.direction ?? (flight.toIndex < flight.fromIndex ? -1 : 1))
    }
    if (t >= 0.7) show.setSky(deckSky)
    if (t >= 1) {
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
      const shown = placeOnLineup(saved, alignment, index, slides.length)
      return [{ position: shown.board.position, yaw: shown.board.rotation?.[1] ?? 0, scale: shown.board.scale, stand: shown.stand.position }]
    }))
    : []
  const focus = deck.flight ? deck.flight.toIndex : deck.index
  const unscaledPlaces = drawnIndices.flatMap(index => {
    const slide = slides[index]
    const saved = slide ? placeFor(slide.id, places) : null
    return saved ? [placeOnLineup(saved, alignment, index, slides.length)] : []
  })
  return (
    <>
      <StageWorldSet presetId={look.id} alignment={alignment} places={unscaledPlaces} />
      <PresetDressing key={pictureEpoch} look={look} rings={rings} alignment={alignment} places={unscaledPlaces} slides={slides} />
      {/* All fixed boards share a stage. Every extra sun would light the entire floor and presenter again. */}
      <PlaceLights lights={home.lights} />
      <GroundPlane preset={groundPreset} groundTiles={{}} paintMode={false} customGroundPresets={customGroundPresets} groundScale={groundId.scale} span={SLIDE_STAGE_GROUND_SIZE} />
      {drawnIndices.map(index => {
        const slide = slides[index]
        const saved = slide ? placeFor(slide.id, places) : null
        if (!slide || !saved) return null
        const place = withStandScale(placeOnLineup(saved, alignment, index, slides.length), drawnScale)
        const raw = Math.abs(index - focus)
        const order = Math.min(raw, slides.length - raw)
        return (
          <group key={place.slideId}>
            <PlaceBody place={place} companion={slide.slideCompanion} imageUrl={slide.imageUrl} videoUrl={slide.videoUrl} playing={presentingNow && !deck.flight && index === deck.index} frame={look.frame} frameStyle={slideFrameOf(slide, true)} frameThickness={slide.imageFrameThickness} sharp={order <= 1} order={order} onMeasured={onMeasured} />
          </group>
        )
      })}
    </>
  )
}
