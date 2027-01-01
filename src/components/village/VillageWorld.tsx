'use client'

// ░▒▓ VILLAGE WORLD — engine agents as characters at desks around the spawn point ▓▒░
// Mounted inside the R3F <Canvas> when the village profile is on. Nothing here is saved to the
// world: the roster comes from the agent engine, positions from village-layout.ts.

import { Suspense, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { storedChoicesKey } from '../../lib/village/village-identity-client'
import { useFrame, useThree, type RootState, type ThreeEvent } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import { HtmlInScene } from '../forge/HtmlInScene'
import * as THREE from 'three'
import { useOasisStore } from '../../store/oasisStore'
import { useCollabSession } from '../../lib/collab/collab-session'
import { useInputManager } from '../../lib/input-manager'
import { sampleTerrainHeightAt } from '../../lib/forge/terrain-brush'
import { hasCarryingBaseTerrain, standingClear, supportFloorAt, type SolidIndex } from '../../lib/forge/solids'
import {
  AGENT_RETURN_PIN_S,
  AGENT_SPOT_MIN_GAP,
  AGENT_WALL_PIN_SETTLE_S,
  VillageSolidsContext,
  createAgentFloorLandingState,
  evaluateStandingFloor,
  findFreeStandingSpot,
  initialAgentHintY,
  queryAgentWorldSolids,
  requiresGroundlessSolidFloor,
  resolveAgentSurfaceY,
  setVillageSolidsSnapshot,
  stepAgentWithSolids,
  takeAgentFloorLanding,
  useVillageSolids,
  type OccupiedSpot,
} from '../../lib/village/agent-solids'
import { MENU_RAIL_PX, lensMoved, talkView } from '../../lib/village/talk-view'
import {
  STATION,
  assignVillageAvatars,
  assignVillageSeats,
  DESK_WINDOW_PX,
  BOTTOM_LEFT_HUD_PX,
  DESK_WINDOW_TILT,
  DESK_WINDOW_WORLD,
  type FocusPose,
  faceScreenLayout,
  deskWindowDistanceFactor,
  screenScaleOf,
  plazaCenter,
  rememberVillageAgents,
  resolveVillageOrigin,
  stationLocalToWorld,
  villageSeatStation,
  type Vec3,
  type VillageOrigin,
  type VillageRosterAgent,
} from '../../lib/village/village-layout'
import { getVillageMemory, getVillageMemoryVersion, saveVillageMemory, subscribeVillageMemory } from '../../lib/village/village-memory'
import { VRMCatalogRenderer } from '../forge/WorldObjects'
import { bodyTurns, type BodySpot } from '../../lib/village/body-turns'
import { refreshVrmView, vrmViewOf } from '../../lib/forge/vrm-update-budget'
import { BodyLoadBoundary } from './BodyLoadBoundary'
import { VILLAGE_GROUP } from '../../lib/forge/opening-view'
import { useWorldWalkable } from '../../lib/ui-kit/image-pool'
import { useIsMobileOasis } from '../forge/MobileOasisControls'
import { attentionRank, comesToOwner, effectiveStatus, finishedQuietly, hasOpenDecision } from '../../store/slices/agentEngineSlice'
import { AgentSessionView, SessionWindowHeader } from './AgentSessionView'
import { AgentUnbuiltNote } from './AgentUnbuiltNote'
import { VillageComposer } from './VillageComposer'
import { GAME_HUD_TEXT, GameKeycap } from '../forge/GameKeycap'
import { useFilmMode } from '../../lib/film-mode'
import { VillageCorpseDrop, VillageHpBar, useVillageCombatPose } from './VillageCombatHud'
import { VillageGore } from './VillageGore'
import { usePanelLook } from './PanelLook'
import {
  focusVillageAgent,
  getSessionPanelGeometry,
  getVillageScreen,
  subscribeVillageScreen,
  getVillageStation,
  isFocusInputState,
  isVillageFocusBlocked,
  openVillagePicker,
  villageEscape,
  registerVillageCamera,
  setVillageLiveStation,
  setVillagePlaza,
  getVillageAnchors,
  setVillageStations,
  clearVillageStations,
  setVillageAvatars,
  type VillageStationPlacement,
} from './village-actions'
import { summonGuideOrShowHow } from './summon-guide'
import { PlazaSign3D } from './PlazaSign3D'
import { getFirstQuests, subscribeFirstQuests } from '../../lib/first-quests/state'
import { startFreePlay } from '../../lib/first-quests/free-play'
import { allowsPlazaSign } from './plaza-sign'
import { GUIDE_INVITE_LINE } from '../../lib/village/guide'
import { showNotice } from '../forge/GlobalNotice'
import { openedOnAnotherDevice, OTHER_DEVICE_LINE, OTHER_DEVICE_TITLE, START_PACKAGED } from '../../lib/connection-watch'
import { VILLAGE_OBSERVED_COLOR, agentDisplayName, canTalkTo, statusColor, villageAgentLook } from './village-status'
import { VillageSubagentMinis } from './VillageSubagentMinis'
import { VillageShow } from './VillageShow'
import { VillageEyes } from './VillageEyes'
import { VillagePresence } from './VillagePresence'
import { AcademyLevelTag, AcademyVillageBody, useAcademyStone, useAcademyTrainee } from './VillageAcademyTrainee'
import { VillageVoice } from './VillageVoice'
import { VillageTag, VillageTagDriver, deskScreenHeight, useVillageTagReach, villageTagReach } from './VillageTags'
import { villageBodyPool } from './village-body-heights'
import { villagePick } from './village-pick'
import { VillageLeaveEffect } from './VillageLeaveEffect'
import { ClearView, useInTheWay } from './ClearView'
import { useVillageArriving } from './summon-cast'
import { bodiesInTheWay, getInTheWay, OWN_BODY, setInTheWay } from '@/lib/village/clear-view'
import { registerSlideCoverSubject } from '@/lib/slide-cover-draw'
import { SummonCastCircles } from './SummonCastCircles'
import { ThreadFontScale, useAgentPanelTab } from './AgentPanelTabs'
import { AgentMissionsPage } from './AgentMissionsPage'
import { isComeToMeOn, subscribeComeToMe } from './come-to-me'
import { AgentControls } from './AgentSessionPanel'
import { MazedSettings, MazedThread } from './MazedVillage'
import { AgentBuildView, hasBuildView } from './AgentBuildView'
import { isWatchFollowing } from '../../lib/village/watch-video'
import { useVillageLeaving } from './village-leave'
import { isStageWorldName, stationAtAnchor } from '../../lib/village/village-stage'
import { getTagSettings } from '../../lib/village/tag-style'
import {
  clearTemporaryCallSpot,
  getTemporaryCallSpot,
  getVillageHome,
  getVillageHomesFile,
  getVillageHomesVersion,
  getWorldTemporaryCallSpots,
  hasPendingVillageCall,
  hasVillageHomesLoaded,
  subscribeVillageHomes,
  currentVillageWorld,
  useVillageHomesSync,
} from './village-homes'
import { spotInFront } from '../../lib/village/summon-defaults'
import { isFollowerArrived } from '../../lib/village/voice-autoplay'
import { isVillageAgentHere, resolveOnlineAgentsForWorld, useVillageWorldsVersion } from './village-worlds'
import { formatStayedHomeLine, onlineVillageWorldId } from '../../lib/village/online-agents'
import { readableAccent, tagMarker, tagText } from '../../lib/village/village-tags'
import { greetOnArrival } from '../../lib/village/home-greeting'
import { getAgentAccent, getPanelLookVersion, subscribePanelLook } from '../../lib/village/panel-look'
import { getVillageCombatVersion, getVillageVitals, subscribeVillageCombat } from '../../lib/village/village-combat'
import { useFrameWhen } from '../../lib/use-frame-when'
import { getOnlineVisitArrivalPose, getPlayerAvatarPose, subscribeOnlineVisitArrival, subscribePlayerAvatarTeleport } from '../../lib/player-avatar-runtime'
import { getTrackedOwnerStand, ownerStand, ownerWalks } from '../../lib/village/owner-stand'
import { claimLeftPointer } from '../../lib/free-mouse-turn'
import { chooseLanding, createBlockedWalk, landingHints, noteBlocked, resetBlockedWalk, stepRound, unseen, walksTo } from '../../lib/village/follow-blocked'
import { BODY_GAP, chooseVisitPlace, crowdStep, deckNeighbors, deckVisitTarget, FollowFormation, holdLanding, sharesFloor, SQUEEZE_GAP, stepFormation } from '../../lib/village/follow-formation'
import { setAgentHeading } from '../../lib/village/agent-gaze'
import { createStepWeight, resetStepWeight, stepWeight } from '../../lib/village/step-weight'
import { FOLLOW, SPACE, createFollowState, landFollower, pickVisitSpot, resetFollower, stepApart, stepFollow, stepStage, stepVisit, type FollowState, type FollowTarget, type VisitSpot } from '../../lib/village/village-follow'
import { ICE_CHILL_SPEED } from '../../lib/forge/move-speeds'
import { endIceChill, iceChillActive } from '../../lib/forge/ice-chill'
import { IceFeet } from '../forge/bolts/ice-bolt/frozen-flame'
import { COUNCIL } from '../../lib/village/village-council'
import { getCouncilGoal, getCouncilVersion, getStageCast, isCouncilMember, isCouncilOn, reportCouncilSettled, subscribeCouncil } from './village-council'
import { clickVillageAgent, expireSentGoal, getSentGoal, getSentGoalSeq, noteSentArrived, subscribeAgentSelection } from '@/lib/village/agent-selection'
import {
  getVillageFaceHeight,
  getVillageFollowVersion,
  getVillageSpeech,
  isVillageComeOn,
  isVillageFollowOn,
  measureVillageFace,
  otherVillageAwaySpots,
  registerVillageHead,
  isVillageArrived,
  setVillageArrived,
  setVillageAwaySpot,
  setVillageVisitLine,
  subscribeVillageVisitLine,
  villageVisitLine,
  subscribeVillageFollow,
  subscribeVillageSpeech,
  villageLipSyncId,
} from './village-companion'
import { SettingsContext } from '../scene-lib/contexts'
import { CHAIR_SIT, clipForPose, GROUND_SIT, holdSeconds, type AgentPose } from '../../lib/village/agent-idles'
import { chairOnForBody, playedBodyClip, sitPhaseAfterClip, stepSitPhase, typingOnForBody, type SitPhase } from '../../lib/village/sit-chair'
import { SitChair } from './SitChair'
import { freeUalClips } from '../../lib/forge/ual-catalog'
import { CAST_CLIPS, castLoops } from '../../lib/village/agent-cast'
import { claimCompanionExit, claimCompanionReturn, companionRollAt, getCompanionsVersion, isCompanionRolling, subscribeCompanions } from '../../lib/village/travel-companions'
import { isVillageComing, subscribeVillageCome, villageComingTrip } from './village-come'
import { blockedSince, blockedWalk, pickQueueSpot, queueIndex } from '../../lib/village/blocked-walk'
import { useOwnerPresent } from './owner-presence'
import { useCastPhase, useVillageCastWatcher } from './village-cast'
import { TypingHologram } from './TypingHologram'
import { DESK_SCREENS_DEFAULT, DESK_SCREEN_LIMIT, isDeskScreensMode, pickDeskScreens, type DeskDistance } from '../../lib/village/desk-screens'
import { useKitStyle } from '@/components/ui-kit'
import { WORLD_Z_RANGE, layerZ, useLayer } from '@/lib/ui-kit/layers'
import { isAcpRuntime, RUNTIME_LABEL } from '../../lib/agent-engine-types'
import { useOasisVR } from '../../lib/vr-state'
import { registerVrBody } from '../../lib/vr-perf'

/** An agent's desk window and its F-view screen drawn in the scene (HtmlInScene) where the browser can; false keeps drei's overlay. */
export const DESK_WINDOW_IN_SCENE = true

/** Helper labels show for the agents near the camera (the rule desk screens had before the setting). */
const NEAR_AGENTS_MAX = 6
/** Village overlays stay in the world layer, under the HUD and panels (drei's default z-range is ~16M). */
const OVERLAY_Z: [number, number] = WORLD_Z_RANGE
/**
 * Phone desk windows and the plaza sign sit above the mobile controls and below the rail.
 */
const OVERLAY_Z_MOBILE: [number, number] = [layerZ('hud', 16), layerZ('hud', 11)]

// The UAL packs' clips that the library doesn't name (ualpro-1-GroundSit_Enter...): listed once, so they load by id.
freeUalClips()

/**
 * What this agent's body plays while it stands (src/lib/village/agent-idles.ts): talking when it talks to the owner,
 * its waiting idles in turn (every 18 to 36 s) when it needs him, tired once it has waited a few minutes, its own
 * working clip while it works, its own rest (look around, fold arms, a ground sit...) with nothing to do.
 * Settings > Agents "Idle variety" off: one clip per state.
 */
function useAgentPoseClip(agentId: string, pose: AgentPose, waitingSince: number | null): string | null {
  const { settings } = useContext(SettingsContext)
  const variety = settings.agentIdleVariety !== false
  const [round, setRound] = useState(0)
  const cycles = variety && pose === 'waiting'
  useEffect(() => {
    if (!cycles) return
    const timer = window.setInterval(() => setRound(r => r + 1), holdSeconds(agentId) * 1000)
    return () => window.clearInterval(timer)
  }, [agentId, cycles])
  // Dev only: localStorage 'oasis-dev-agent-pose' = a clip id makes every agent that isn't talking play it (to look at
  // one clip on many bodies). Ignored in a production build.
  if (process.env.NODE_ENV !== 'production' && pose !== 'talking' && typeof window !== 'undefined') {
    const forced = window.localStorage.getItem('oasis-dev-agent-pose')
    if (forced) return forced
  }
  const waitedS = pose === 'waiting' && waitingSince ? (Date.now() - waitingSince) / 1000 : 0
  return clipForPose(agentId, pose, round, variety, waitedS)
}

/**
 * Getting down and up, for a ground sit or a chair sit. While it should sit, the sit-down plays once, then the
 * seated loop; when it should stand (you face it, it walks, it casts, it works), the stand-up plays once. The
 * kind is remembered through the stand-up, so a chair sitter stands with the chair clip, not the ground one.
 * Null while it simply stands.
 */
function useBodySit(kind: 'ground' | 'chair' | null): { clip: string; once: boolean; chair: boolean } | null {
  const [phase, setPhase] = useState<SitPhase>('standing')
  const kindRef = useRef<'ground' | 'chair'>('ground')
  if (kind) kindRef.current = kind
  const spec = kindRef.current === 'chair' ? CHAIR_SIT : GROUND_SIT
  useEffect(() => {
    setPhase(now => stepSitPhase(now, kind !== null))
  }, [kind])
  useEffect(() => {
    if (phase !== 'down' && phase !== 'up') return
    const timer = window.setTimeout(() => setPhase(now => sitPhaseAfterClip(now)), (phase === 'down' ? spec.enterS : spec.exitS) * 1000)
    return () => window.clearTimeout(timer)
  }, [phase, spec])
  if (phase === 'down') return { clip: spec.enter, once: true, chair: kindRef.current === 'chair' }
  if (phase === 'seated') return { clip: spec.loop, once: false, chair: kindRef.current === 'chair' }
  if (phase === 'up') return { clip: spec.exit, once: true, chair: kindRef.current === 'chair' }
  return null
}

function useBodyPool(): string[] {
  return useMemo(villageBodyPool, [])
}

// ─── station pieces ─────────────────────────────────────────────────────────

function AvatarPlaceholder({ color, failed = false }: { color: string; failed?: boolean }) {
  return (
    <group userData={{ oasisBodyFailed: failed }}>
      <mesh position={[0, 0.85, 0]}>
        <capsuleGeometry args={[0.26, 0.9, 6, 14]} />
        <meshStandardMaterial color={color} transparent opacity={0.55} />
      </mesh>
      <mesh position={[0, 1.62, 0]}>
        <sphereGeometry args={[0.2, 18, 12]} />
        <meshStandardMaterial color="#e5e7eb" transparent opacity={0.55} />
      </mesh>
    </group>
  )
}

function stopDomEvent(event: { stopPropagation: () => void; nativeEvent?: Event }) {
  event.stopPropagation()
  const native = event.nativeEvent as (Event & { stopImmediatePropagation?: () => void }) | undefined
  native?.stopImmediatePropagation?.()
}

/** Label fields only, as one string, so streaming text doesn't re-render every label. */
function useLabelInfo(agentId: string): { name: string; status: string; label: string; readOnly: boolean; decision: boolean; missions: number; finished: boolean } | null {
  // The quiet tick goes after an hour by itself: look again each minute.
  const minute = useMinute()
  const key = useOasisStore(s => {
    const agent = s.agentEngine.agents[agentId]
    if (!agent) return ''
    // Helpers: violet "helpers working (3)" once its own turn is over, "×3" next to its status while it works too.
    const look = villageAgentLook(agent)
    const helpers = look.helpers && look.status !== 'helpers' ? ` ×${look.helpers}` : ''
    const label = agent.readOnly ? (look.status === 'helpers' ? `observing · ${look.label}` : `observing${helpers}`) : `${look.label}${helpers}`
    const finished = finishedQuietly(agent, minute)
    return [agentDisplayName(agent), look.status, label, agent.readOnly ? '1' : '', hasOpenDecision(agent) ? '1' : '', String(agent.openMissions || 0), finished ? '1' : ''].join('\u0001')
  })
  return useMemo(() => {
    if (!key) return null
    const [name, status, label, readOnly, decision, missions, finished] = key.split('\u0001')
    return { name, status, label, readOnly: readOnly === '1', decision: decision === '1', missions: Number(missions) || 0, finished: finished === '1' }
  }, [key])
}

/** The time, a new value each minute (for what fades by the clock, like the finished tick). */
function useMinute(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  return now
}

/**
 * What is left of the HTML label: the HP bar (once the agent was shot) and a trainee's level. The name, the
 * status word and the marker are 3D now (VillageTags.tsx), and the T / E / F keys are in the banner below.
 */
function StationExtras({ agentId }: { agentId: string }) {
  return (
    <div className="pointer-events-none flex select-none flex-col items-center gap-1" style={{ transform: 'translateY(-50%)' }}>
      <VillageHpBar agentId={agentId} />
      <AcademyLevelTag agentId={agentId} />
    </div>
  )
}

/** True while the HTML extras have something to show: the agent was shot, or it trains at the Academy. */
function useStationExtras(agentId: string): boolean {
  useSyncExternalStore(subscribeVillageCombat, getVillageCombatVersion, () => 0)
  const trainee = useAcademyTrainee(agentId)
  return getVillageVitals(agentId).lastHitAt !== null || Boolean(trainee?.training)
}

/** Over the head, in the picture itself: the name in the agent's own colour, its status word, "!" or "?". */
function StationTag({ agentId, colorKey, avatarKey, keys, greeting, nameRef }: { agentId: string; colorKey: string; avatarKey: string; keys: boolean; greeting?: string; nameRef: React.RefObject<THREE.Mesh> }) {
  const info = useLabelInfo(agentId)
  // Codex, Hermes and the other non-Claude runtimes say so on the tag: told apart at a glance whatever body they wear.
  const runtime = useOasisStore(s => s.agentEngine.agents[agentId]?.runtime)
  useSyncExternalStore(subscribePanelLook, getPanelLookVersion, () => 0)
  if (!info) return null
  const runtimeWord = isAcpRuntime(runtime) && runtime ? RUNTIME_LABEL[runtime] : ''
  return (
    <VillageTag
      nameRef={nameRef}
      agentId={agentId}
      name={runtimeWord && !info.name.toLowerCase().includes(runtimeWord.toLowerCase()) ? `${info.name} · ${runtimeWord}` : info.name}
      color={readableAccent(getAgentAccent(colorKey))}
      rim={getAgentAccent(colorKey)}
      status={info.label}
      statusColor={info.readOnly ? VILLAGE_OBSERVED_COLOR : statusColor(info.status)}
      marker={tagMarker(info.status, { decision: info.decision, missions: info.missions, finished: info.finished })}
      avatarKey={avatarKey}
      greeting={greeting}
      x={STATION.avatar[0]}
      z={STATION.avatar[2]}
      keys={keys}
    />
  )
}

/**
 * The glass screen above an agent's desk, the same kind of see-through HTML-in-3D as Anorak Pro's
 * windows. "desk": the recent conversation, readable as you walk by. "screen" (F while talking to the
 * agent): the camera fills the view with it, and the whole conversation and the text box live on it.
 */
function DeskWindow({ agentId, nearby, mode, size: sizeFor }: { agentId: string; nearby: boolean; mode: 'desk' | 'screen'; size?: { width: number; height: number } }) {
  const agent = useOasisStore(s => s.agentEngine.agents[agentId])
  // The full screen (F) follows the chat look: transparency + blur for all, this agent's colour (PanelLook.tsx).
  const look = usePanelLook(storedChoicesKey(agent, agentId))
  // The page shown on the full screen (thread or settings): a hook, so above the early return.
  const panelTab = useAgentPanelTab()
  // The one menu style (ui-kit): Glass keeps this agent's own look; a textured style dresses the screen like every menu.
  const menuStyle = useKitStyle()
  const textured = menuStyle !== 'glass'
  // The full screen (F) is drawn in the 3D view, but counts on the panel layer for Esc (src/lib/ui-kit/layers.ts):
  // a dialog, the main menu or Mindcraft over it closes first.
  useLayer(`village-screen-${agentId}`, 'panel', mode === 'screen' && Boolean(agent), () => villageEscape())
  if (!agent) return null
  const color = agent.readOnly ? VILLAGE_OBSERVED_COLOR : statusColor(effectiveStatus(agent))
  // The full screen's height follows the view (village-layout.ts fullScreenWindow); the desk's is fixed.
  const size = sizeFor ?? DESK_WINDOW_PX[mode]
  const screen = mode === 'screen'
  return (
    <div
      data-ui-panel="village-desk-window"
      data-desk-mode={mode}
      data-kit-style={textured ? menuStyle : undefined}
      className={textured ? 'kit-panel relative flex flex-col overflow-hidden text-white' : 'relative flex flex-col overflow-hidden rounded-2xl text-white'}
      // willChange: its own compositing layer. Inside drei's CSS-3D transform the wheel does not scroll the thread
      // without one (Glass gets one from its backdrop blur); measured by Companion, 2026-11-20.
      style={textured ? { width: size.width, height: size.height, padding: screen ? 18 : 14, willChange: 'transform' } : {
        width: size.width,
        height: size.height,
        padding: screen ? 18 : 14,
        // See-through at the desk; nearly solid when it fills the view, so a bright world behind can't drown the text.
        background: screen
          ? look.background
          : 'linear-gradient(160deg, rgba(10,16,30,0.72) 0%, rgba(4,8,18,0.84) 100%)',
        border: `1px solid ${color}aa`,
        boxShadow: `inset 0 3px 0 ${look.accent}, 0 0 0 1px rgba(255,255,255,0.04) inset, 0 0 46px ${color}38, 0 0 120px rgba(0,0,0,0.35)`,
        backdropFilter: screen ? look.backdropFilter : 'blur(8px)',
      }}
      onPointerDown={stopDomEvent}
      onPointerUp={stopDomEvent}
      onWheel={stopDomEvent}
      onDoubleClick={stopDomEvent}
      onClick={(event) => {
        stopDomEvent(event)
        if (screen) return
        const target = event.target as HTMLElement
        if (target.closest('button, input, textarea, select, a')) return
        focusVillageAgent(agentId)
      }}
    >
      {/* the status color as a thin light along the top edge */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[3px]" style={{ background: `linear-gradient(90deg, transparent, ${color}, transparent)` }} />
      <div className="flex min-h-0 flex-1 flex-col gap-2">
        {/* On the full screen, the same three pages as the side panel, chosen in its header (AgentPanelTabs.tsx). */}
        {screen && panelTab !== 'thread' && (panelTab !== 'build' || hasBuildView(agent)) ? (
          <>
            <SessionWindowHeader agent={agent} nearby={nearby} screen={screen} />
            {panelTab === 'settings' ? (agent.runtime === 'mazed' ? <MazedSettings agent={agent} /> : <AgentControls agent={agent} />) : panelTab === 'build' ? <AgentBuildView agent={agent} /> : <AgentMissionsPage agentId={agent.id} name={agent.name} />}
          </>
        ) : agent.runtime === 'mazed' ? (
          <>
            <SessionWindowHeader agent={agent} nearby={nearby} screen={screen} />
            <MazedThread agentId={agentId} composer={screen} />
          </>
        ) : (
          <ThreadFontScale>
            <AgentSessionView
              agentId={agentId}
              variant={screen ? 'screen' : '3d'}
              header={<SessionWindowHeader agent={agent} nearby={nearby} screen={screen} />}
            />
          </ThreadFontScale>
        )}
      </div>
      {screen && panelTab !== 'mindcraft' && agent.runtime !== 'mazed' && !(panelTab === 'build' && hasBuildView(agent)) && (agent.unbuilt
        ? <AgentUnbuiltNote agent={agent} large />
        : canTalkTo(agent)
        ? <VillageComposer key={agentId} agentId={agentId} large />
        : <div className="shrink-0 border-t border-white/10 pt-2 text-[12px] opacity-90">One of your Claude Code sessions, as it was last. Press F to go back, then &ldquo;Talk to it here&rdquo; to carry it on.</div>)}
    </div>
  )
}

/** Its body comes in when it is its turn (body-turns.ts); until then the Suspense around shows the stand-in. */
function BodyInTurn({ turn, at, children }: { turn: string; at: React.RefObject<THREE.Object3D>; children: ReactNode }) {
  const walkable = useWorldWalkable()
  const getThree = useThree(s => s.get)
  const wait = walkable ? bodyTurns.wait(turn, () => bodySpot(at.current, getThree())) : null
  if (wait) throw wait
  // Runs once the body beside it is there too: a Suspense shows its children together.
  useEffect(() => { if (walkable) bodyTurns.arrived(turn) }, [turn, walkable])
  return <>{children}</>
}

const bodyAt = new THREE.Vector3()
/** How far from the player this body will stand, and whether the camera looks at that place right now. */
function bodySpot(body: THREE.Object3D | null, { camera, clock }: Pick<RootState, 'camera' | 'clock'>): BodySpot {
  const player = getPlayerAvatarPose()?.position
  if (!body || !player) return { metres: Infinity, seen: false }
  body.getWorldPosition(bodyAt)
  const metres = Math.hypot(bodyAt.x - player[0], bodyAt.y - player[1], bodyAt.z - player[2])
  refreshVrmView(camera, clock.elapsedTime)
  bodyAt.y += 0.9
  return { metres, seen: vrmViewOf(bodyAt, 1.2).inView }
}

const NO_RAYCAST = () => {}

/**
 * Where everyone else is, for an agent choosing where to stand: the spots the other walking agents hold or are
 * headed for, where every other agent stands right now (at its desk or away), and the owner.
 */
function otherAvatars(agentId: string, owner: VisitSpot | null, y?: number): VisitSpot[] {
  const out = deckNeighbors(agentId, y, getVillageAnchors(), otherVillageAwaySpots(agentId))
  if (owner) out.push({ x: owner.x, z: owner.z })
  return out
}

/** A closer visit must still clear every other body, including in the tiny-platform search. */
function arrivalClearance(peers: VisitSpot[], owner: VisitSpot | null, ownerGap: number) {
  const occupied: OccupiedSpot[] = peers.map(o => ({ x: o.x, z: o.z, minGap: BODY_GAP, hard: true }))
  if (owner) occupied.push({ x: owner.x, z: owner.z, minGap: ownerGap, hard: true })
  return occupied
}

function landingClearance(agentId: string, mode: FollowState['mode'], owner: VisitSpot | null, ownerGap: number = FOLLOW.stopDistance, y?: number) {
  return mode === 'visit' || mode === 'follow'
    ? arrivalClearance(otherAvatars(agentId, null, y), owner, ownerGap)
    : otherAvatars(agentId, owner)
}

/** How every agent that is away from its desk moves right now (useVillageFollower keeps it). */
const followStates = new Map<string, FollowState>()

const followerFormation = new FollowFormation()

/**
 * Who an agent that stands has to keep its distance from: everyone else who stands (at a desk or away), and the
 * owner. Not the ones walking: they pass, and whoever stands should not jump aside for a passer-by.
 * `held`: with the followers that are on their way and only held up right now.
 */
function standingAvatars(agentId: string, owner: VisitSpot | null, y: number, held = true): VisitSpot[] {
  const out: VisitSpot[] = []
  const anchors = getVillageAnchors()
  for (const id in anchors) {
    if (id === agentId || !sharesFloor(y, anchors[id][1])) continue
    const moving = followStates.get(id)
    if (moving && moving.mode !== 'home' && moving.act !== 'stand') continue
    if (!held && moving?.mode === 'follow' && moving.going) continue
    out.push({ x: anchors[id][0], z: anchors[id][2] })
  }
  if (owner) out.push({ x: owner.x, z: owner.z })
  return out
}

function agentSeed(agentId: string): number {
  let sum = 0
  for (let i = 0; i < agentId.length; i += 1) sum += agentId.charCodeAt(i)
  return sum
}

/** Where the avatar's voice comes from, above the ground it stands on. */
const HEAD_HEIGHT = 1.5
/** The HP bar and the trainee's level (HTML, shown only when there is one): over the 3D tag and its marker. */
const EXTRAS_AT: [number, number, number] = [STATION.label[0], 2.95, STATION.label[2]]
/** A homed agent's screen (no desk under it): beside it on its right and a step back, so it hides nothing of the agent. */
function homeWindowAt(size: number): [number, number, number] {
  // Further out the bigger the tag (Settings > Agents > Name tags): its widest row is about 1.7 m at size 1.
  return [DESK_WINDOW_WORLD.width / 2 + 0.2 + 0.85 * size, 2.6, STATION.window[2] - 0.4]
}

/**
 * The part of a station that can leave its desk: the body, its label, its helpers. `mover` is that group.
 * At home it sits exactly on the station. With "Follow me" on it walks beside the owner (village-follow.ts)
 * and its live place is published (setVillageLiveStation), so the T/E/F prompts, the camera for E and F,
 * the eyes picture and the helpers go with it. Off again, it walks back and sits down.
 * With "Come to me when you need me" it walks up to the owner when it needs them (`visiting`), takes a free
 * spot in front of them beside the others, and goes home when it is no longer needed; `hold` (the owner is
 * busy with another agent) keeps it a few metres back meanwhile.
 * In a Council (`staged`, village-council.ts) it stands where the scene puts it: its place on the circle, or in front.
 * Cost: one small callback per frame while it is away from its desk, none while it is home.
 */
function useVillageFollower(agentId: string, placement: VillageStationPlacement, wanted: boolean, visiting: boolean, frozen: boolean, hold: boolean, staged = false) {
  const mover = useRef<THREE.Group>(null)
  const home = useMemo(() => ({ x: placement.anchor[0], z: placement.anchor[2], yaw: placement.rotationY }), [placement])
  const state = useRef<FollowState | null>(null)
  if (!state.current) state.current = createFollowState(home)
  const live = useRef<VillageStationPlacement | null>(null)
  const target = useRef<FollowTarget>({ x: 0, z: 0, forwardX: 0, forwardZ: 1 })
  const frozenRef = useRef(frozen)
  frozenRef.current = frozen
  const holdRef = useRef(hold)
  holdRef.current = hold
  /** Where it stands (following) or is headed (visiting), for the others' choice of spot. One object, changed in place. */
  const spot = useRef({ x: home.x, y: placement.anchor[1], z: home.z })
  const landedAt = useRef<(VisitSpot & { y: number }) | null>(null)
  const visitGap = useRef<number>(FOLLOW.stopDistance)
  // Its place in the line beside him (blocked-walk.ts): oldest first, out of the middle of his view. Never a crowded
  // place (Animator, 6 Dec: one given a place between two others was pushed off it by personal space and walked again,
  // on and on): clear means a little more than personal space to everyone; else further along, else round him.
  const pick = useRef((distance: number) => {
    visitGap.current = FOLLOW.stopDistance
    const owner = target.current
    const poseNow = getPlayerAvatarPose()
    const others = otherAvatars(agentId, null, poseNow?.position[1] ?? feetYRef.current)
    const raw = pickQueueSpot(owner, queueIndex(villageVisitLine(), agentId), distance, others, SPACE.clear + 0.1)
    const solids = solidsRef.current
    if (!solids || (solids.loading && !solids.surfaces && !hasCarryingBaseTerrain(solids))) return raw
    const worldNow = useOasisStore.getState()
    const heights = worldNow.terrainHeights
    const terrainYAt = (x: number, z: number) => sampleTerrainHeightAt(heights, x, z)
    const refY = poseNow && Number.isFinite(poseNow.position[1])
      ? poseNow.position[1]
      : initialAgentHintY(worldNow.worldSpawn, terrainYAt(raw.x, raw.z), worldNow.groundPresetId)
    const visitor = state.current
    const { place: free, ownerGap } = chooseVisitPlace(gap => findFreeStandingSpot({
      solids,
      ...(visitor && solids.groundless && distance === FOLLOW.stopDistance && sharesFloor(refY, feetYRef.current)
        ? deckVisitTarget(owner, visitor, others, raw, gap) : raw),
      refY,
      terrainYAt,
      anchor: { x: owner.x, z: owner.z, y: refY },
      occupied: arrivalClearance(others, owner, gap),
      minGap: SPACE.clear + 0.1,
      angleBias: (agentSeed(agentId) % 16) * (Math.PI / 8),
    }))
    visitGap.current = ownerGap
    if (!free.found) {
      visitNoRoomRef.current = { solids, ox: owner.x, oz: owner.z, at: performance.now() }
      visitPickYRef.current = feetYRef.current
      const cur = state.current as FollowState
      return { x: cur.x, z: cur.z }
    }
    visitNoRoomRef.current = null
    visitPickYRef.current = free.y
    return { x: free.x, z: free.z }
  })
  /** Stepping apart from an avatar it stands too close to (personal space, village-follow.ts stepApart). */
  const apart = useRef(false)
  const spaceTick = useRef(0)
  /** The Council mark it is headed for or stands on (CouncilGoal.seq), and whether it said it got there. */
  const stageSeq = useRef(-1)
  const stageSettled = useRef(false)
  const walkingRef = useRef(false)
  /** How it sets off, turns and brakes (step-weight.ts). */
  const weight = useRef(createStepWeight())
  const bodyFrom = useRef({ x: 0, z: 0, yaw: 0 })
  /** Something stands between it and him (follow-blocked.ts), and whether it is time to put it down beside him. */
  const blockedWalk = useRef(createBlockedWalk())
  const landBeside = useRef(false)
  const [away, setAway] = useState(false)
  const [walking, setWalking] = useState(false)
  const { solidsRef } = useVillageSolids()
  const feetYRef = useRef<number>(placement.anchor[1])
  const vyRef = useRef<number>(0)
  const floorLandingRef = useRef(createAgentFloorLandingState())
  const blockedForRef = useRef<number>(0)
  const lastSolidsRef = useRef<SolidIndex | null>(null)
  const lastTerrainHeightsRef = useRef<number[] | null>(null)
  const freedForSolidsRef = useRef<SolidIndex | null>(null)
  const visitPickYRef = useRef<number | null>(null)
  const visitNoRoomRef = useRef<{ solids: SolidIndex | null; ox: number; oz: number; at: number } | null>(null)
  const fullTeleportRetryRef = useRef<{ solids: SolidIndex | null; ox: number; oz: number; at: number } | null>(null)

  const sitAtDesk = () => {
    const group = mover.current
    if (!group) return
    group.position.set(placement.position[0], placement.position[1], placement.position[2])
    group.rotation.set(0, placement.rotationY, 0)
  }

  /** The mover and the published station, from where the avatar stands now. */
  const writePose = (follow: FollowState, y: number) => {
    spot.current.y = follow.mode === 'visit' && follow.hasGoal ? visitPickYRef.current ?? y : y
    const group = mover.current
    const station = live.current
    if (!group || !station) return
    // A station whose avatar spot (STATION.avatar, behind its origin) is where the avatar stands.
    const ox = follow.x - STATION.avatar[2] * Math.sin(follow.yaw)
    const oz = follow.z - STATION.avatar[2] * Math.cos(follow.yaw)
    group.position.set(ox, y, oz)
    group.rotation.set(0, follow.yaw, 0)
    station.position[0] = ox
    station.position[1] = y
    station.position[2] = oz
    station.rotationY = follow.yaw
    station.anchor[0] = follow.x
    station.anchor[1] = y
    station.anchor[2] = follow.z
  }

  // The desk itself moved (another seat, the ground was sculpted) or the switch changed.
  useLayoutEffect(() => {
    const follow = state.current as FollowState
    if (follow.mode === 'home') {
      follow.x = home.x
      follow.z = home.z
      follow.yaw = home.yaw
      feetYRef.current = placement.anchor[1]
      vyRef.current = 0
      blockedForRef.current = 0
    }
    const want = staged ? 'stage' : wanted ? 'follow' : visiting ? 'visit' : null
    if (want !== 'follow' || follow.mode !== 'follow') landedAt.current = null
    if (want && follow.mode !== want) {
      follow.mode = want
      resetFollower(follow)
      resetStepWeight(weight.current)
      resetBlockedWalk(blockedWalk.current)
      landBeside.current = false
      follow.hasGoal = false
      follow.goalDistance = 0
      follow.goalArrived = false
      visitNoRoomRef.current = null
      fullTeleportRetryRef.current = null
      stageSeq.current = -1
      blockedForRef.current = 0
      setVillageArrived(agentId, false)
    } else if (!want && (follow.mode === 'follow' || follow.mode === 'visit' || follow.mode === 'stage')) {
      follow.mode = 'return'
      landBeside.current = false
      visitNoRoomRef.current = null
      fullTeleportRetryRef.current = null
      blockedForRef.current = 0
    }
    if (follow.mode !== 'visit' && follow.mode !== 'follow') {
      // Not (or no longer) visiting or following: it is not arrived beside the owner.
      setVillageArrived(agentId, false)
    }
    if (follow.mode === 'home') {
      live.current = null
      setVillageLiveStation(agentId, null)
      setVillageAwaySpot(agentId, null)
      sitAtDesk()
    } else {
      spot.current.x = follow.mode === 'visit' && follow.hasGoal ? follow.goalX : follow.x
      spot.current.z = follow.mode === 'visit' && follow.hasGoal ? follow.goalZ : follow.z
      setVillageAwaySpot(agentId, follow.mode === 'return' ? null : spot.current)
      const firstAway = !live.current
      if (firstAway) {
        live.current = { position: [...placement.position], rotationY: placement.rotationY, anchor: [...placement.anchor] }
        feetYRef.current = placement.anchor[1]
        vyRef.current = 0
      }
      // Every run, not only the first: an effect cleanup (unmount, StrictMode's second pass) takes it out of the registry.
      setVillageLiveStation(agentId, live.current)
      const storeNow = useOasisStore.getState()
      const heights = storeNow.terrainHeights
      const terrainY = sampleTerrainHeightAt(heights, follow.x, follow.z)
      const solids = solidsRef.current
      lastSolidsRef.current = solids
      lastTerrainHeightsRef.current = heights
      const worldKey = String(storeNow.activeWorldId || '')
      const floorSignal = takeAgentFloorLanding(
        floorLandingRef.current,
        solids,
        worldKey,
        follow.x,
        follow.z,
        feetYRef.current,
        terrainY,
      )
      feetYRef.current = resolveAgentSurfaceY(
        solids,
        follow.x,
        follow.z,
        feetYRef.current,
        terrainY,
        firstAway || floorSignal.landing || floorSignal.holdLoading,
        storeNow.groundPresetId === 'none',
      )
      const hasPartialGeometry = Boolean(solids?.surfaces) || Boolean(solids && solids.at(follow.x, follow.z).length > 0) || hasCarryingBaseTerrain(solids)
      if (
        solids
        && (!solids.loading || hasPartialGeometry)
        && (!standingClear(solids, follow.x, follow.z, feetYRef.current)
          || (!solids.loading && requiresGroundlessSolidFloor(solids, terrainY, feetYRef.current) && supportFloorAt(solids, follow.x, follow.z, feetYRef.current, terrainY) === null))
      ) {
        const poseNow = getPlayerAvatarPose()
        const ownerPos = poseNow ? { x: poseNow.position[0], z: poseNow.position[2], y: poseNow.position[1] } : null
        const free = findFreeStandingSpot({
          solids,
          x: follow.x,
          z: follow.z,
          refY: feetYRef.current,
          terrainYAt: (x, z) => sampleTerrainHeightAt(heights, x, z),
          anchor: follow.mode === 'follow' && ownerPos && Math.hypot(follow.x - ownerPos.x, follow.z - ownerPos.z) < 12 ? ownerPos : null,
          occupied: landingClearance(agentId, follow.mode, ownerPos, FOLLOW.stopDistance, feetYRef.current),
          minGap: SPACE.clear + 0.1,
          angleBias: (agentSeed(agentId) % 16) * (Math.PI / 8),
        })
        if (free.found) {
          follow.x = free.x
          follow.z = free.z
          feetYRef.current = free.y
          spot.current.x = free.x
          spot.current.z = free.z
        }
        freedForSolidsRef.current = solids
      }
      writePose(follow, feetYRef.current)
    }
    setAway(follow.mode !== 'home')
    // Out of the registry on every cleanup (unmount, a hot reload); the next run puts it back.
    return () => {
      setVillageLiveStation(agentId, null)
      setVillageAwaySpot(agentId, null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId, placement, home, wanted, visiting, staged])

  useEffect(() => () => setVillageArrived(agentId, false), [agentId])

  // Someone joined or left the line beside him: a visitor takes its new place (a fresh pick next frame).
  // Once more three seconds on: the one who left may still have stood on the free spot at the first look.
  useEffect(() => {
    const repick = () => {
      const follow = state.current as FollowState
      if (follow.mode !== 'visit' || follow.act === 'aside') return
      visitNoRoomRef.current = null
      follow.hasGoal = false
      follow.goalDistance = 0
      follow.goalArrived = false
      follow.act = 'stand'
    }
    let later = 0
    const unsubscribe = subscribeVillageVisitLine(() => {
      repick()
      window.clearTimeout(later)
      later = window.setTimeout(repick, 3000)
    })
    return () => {
      unsubscribe()
      window.clearTimeout(later)
    }
  }, [])

  useEffect(() => {
    followStates.set(agentId, state.current as FollowState)
    return () => { followStates.delete(agentId) }
  }, [agentId])

  // Dev: window.__oasisVillageFollow[agentId] is this agent's movement state (tests and debugging read it).
  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return
    const all = ((window as unknown as { __oasisVillageFollow?: Record<string, unknown> }).__oasisVillageFollow ||= {})
    all[agentId] = { state: state.current, frozen: frozenRef, hold: holdRef }
    return () => { delete all[agentId] }
  }, [agentId])

  useFrameWhen(away, ({ clock, camera }, delta) => {
    // An ice bolt that already landed: the same half speed as a player. A fall ends it.
    if (vyRef.current < 0) endIceChill(agentId)
    else if (iceChillActive(agentId)) delta *= ICE_CHILL_SPEED
    const follow = state.current as FollowState
    const solids = solidsRef.current
    const worldState = useOasisStore.getState()
    const worldKey = String(currentVillageWorld() || worldState.activeWorldId || '')
    const terrainHeightsNow = worldState.terrainHeights
    const groundChanged = solids !== lastSolidsRef.current || terrainHeightsNow !== lastTerrainHeightsRef.current
    lastSolidsRef.current = solids
    lastTerrainHeightsRef.current = terrainHeightsNow
    const terrainYAt = (x: number, z: number) => sampleTerrainHeightAt(terrainHeightsNow, x, z)
    const floorSignal = takeAgentFloorLanding(
      floorLandingRef.current,
      solids,
      worldKey,
      follow.x,
      follow.z,
      feetYRef.current,
      terrainYAt(follow.x, follow.z),
    )
    const justLoaded = floorSignal.landing
    const holdWhileLoading = floorSignal.holdLoading
    const pose = getPlayerAvatarPose()
    // Following him into another world: it comes out of the portal he came out of, a moment after him, and rolls
    // out the way he did (travel-companions.ts); its usual following starts once the roll is over.
    if (follow.mode === 'follow') {
      const now = performance.now()
      const checkpoint = claimCompanionReturn(worldKey, agentId, now)
      const exit = checkpoint ?? claimCompanionExit(agentId, now)
      if (exit) {
        landedAt.current = null
        if (!checkpoint) console.info(`[WorldTravel] ${agentId} comes out of the portal after him`)
        follow.yaw = exit.yaw
        resetFollower(follow)
        resetStepWeight(weight.current)
        resetBlockedWalk(blockedWalk.current)
        landBeside.current = false
        const hintY = checkpoint?.y ?? (pose && Number.isFinite(pose.position[1])
          ? pose.position[1]
          : initialAgentHintY(worldState.worldSpawn, terrainYAt(exit.x, exit.z), worldState.groundPresetId))
        const ownerSpot = checkpoint ?? (pose ? { x: pose.position[0], z: pose.position[2], y: hintY } : null)
        const occupied = otherAvatars(agentId, ownerSpot ? { x: ownerSpot.x, z: ownerSpot.z } : null)
        const free = findFreeStandingSpot({
          solids,
          x: exit.x,
          z: exit.z,
          refY: hintY,
          terrainYAt,
          anchor: ownerSpot,
          occupied,
          minGap: SPACE.clear + 0.1,
          angleBias: (agentSeed(agentId) % 16) * (Math.PI / 8),
        })
        if (checkpoint && !free.found) return
        follow.x = free.x
        follow.z = free.z
        feetYRef.current = free.found ? free.y : resolveAgentSurfaceY(solids, exit.x, exit.z, hintY, terrainYAt(exit.x, exit.z), true)
        spot.current.x = follow.x
        spot.current.z = follow.z
        vyRef.current = 0
        blockedForRef.current = 0
        freedForSolidsRef.current = solids
        writePose(follow, feetYRef.current)
        if (walkingRef.current) { walkingRef.current = false; setWalking(false) }
        if (checkpoint) return
      }
      const rolling = companionRollAt(agentId, now)
      if (rolling) {
        resetBlockedWalk(blockedWalk.current)
        landBeside.current = false
        const res = stepAgentWithSolids({
          solids,
          fromX: follow.x,
          fromZ: follow.z,
          toX: rolling.x,
          toZ: rolling.z,
          feetY: feetYRef.current,
          vy: vyRef.current,
          dt: delta,
          terrainYAt,
          landing: Boolean(exit) || justLoaded,
        })
        follow.x = res.x
        follow.z = res.z
        feetYRef.current = res.y
        vyRef.current = res.vy
        follow.goalX = res.x
        follow.goalZ = res.z
        spot.current.x = res.x
        spot.current.z = res.z
        setVillageArrived(agentId, false)
        writePose(follow, feetYRef.current)
        return
      }
    }
    // Headset: his feet and the rig's facing. Desktop: the avatar. A camera behind him is not a place to arrive.
    const tracked = getTrackedOwnerStand()
    const stand = ownerStand(tracked, pose ? { x: pose.position[0], z: pose.position[2], forwardX: pose.forward[0], forwardZ: pose.forward[2] } : null)
    const to = target.current
    to.xrAttended = tracked ? tracked.gaze === agentId || tracked.pointed === agentId : undefined
    if (stand) {
      to.x = stand.x
      to.z = stand.z
      to.forwardX = stand.forwardX
      to.forwardZ = stand.forwardZ
      to.walks = ownerWalks()
    }
    const prevX = follow.x
    const prevZ = follow.z
    const from = bodyFrom.current
    from.x = prevX
    from.z = prevZ
    from.yaw = follow.yaw
    const ownerY = pose?.position[1] ?? feetYRef.current
    const landing = landedAt.current && stand && !groundChanged && !justLoaded
      ? holdLanding(landedAt.current, stand, ownerY, follow) : null
    if (!landing) landedAt.current = null
    // At a checked landing, turn in place instead of chasing an unreachable queue slot.
    const formation = follow.mode === 'follow' && stand && !frozenRef.current && delta > 0
      ? landing?.goal ?? followerFormation.place(follow, followStates, stand, solids, ownerY, terrainYAt, delta, clock.elapsedTime)
      : null
    let result
    let visitArrivedThisFrame = false
    let visitReachedGoal = false
    if (follow.mode === 'stage') {
      // A Council mark, or the spot the owner sent it to with a right-click (agent-selection.ts).
      const goal = getCouncilGoal(agentId) ?? getSentGoal(agentId)
      if (goal && goal.seq !== stageSeq.current) {
        stageSeq.current = goal.seq
        stageSettled.current = false
        blockedForRef.current = 0
        follow.goalX = goal.x
        follow.goalZ = goal.z
        follow.hasGoal = true
      }
      const stage = stepStage(follow, delta, frozenRef.current, goal?.calm ? COUNCIL.walkSpeed : 0, goal ? goal.faceX : follow.x, goal ? goal.faceZ : follow.z)
      if (goal && stage.settled && !stageSettled.current) {
        stageSettled.current = true
        // A right-click order: the hold before it follows him again starts here (agent-selection.ts SENT_HOLD_MS).
        noteSentArrived(agentId, goal.seq)
        reportCouncilSettled(agentId, goal.seq)
      }
      result = stage
    } else if (follow.mode === 'visit') {
      const wasGoalArrived = follow.goalArrived
      const visitRetry = visitNoRoomRef.current
      const visitPaused = Boolean(
        visitRetry
        && stand
        && visitRetry.solids === solids
        && Math.hypot(stand.x - visitRetry.ox, stand.z - visitRetry.oz) < 1.0
        && performance.now() - visitRetry.at < 2000,
      )
      // He walked onto the spot it is still heading for. One that is there already stays: he came to it.
      if (stand && follow.hasGoal && !follow.goalArrived && Math.hypot(follow.goalX - to.x, follow.goalZ - to.z) < visitGap.current - 1e-5) {
        follow.act = 'stand'
        follow.hasGoal = follow.goalArrived = false
      }
      const visit = stepVisit(follow, stand ? to : null, delta, frozenRef.current || visitPaused, holdRef.current, pick.current)
      if (visitNoRoomRef.current && visitNoRoomRef.current !== visitRetry) {
        // Even the closer visit has no clear spot. Hold in place and pause retries.
        follow.x = prevX
        follow.z = prevZ
        follow.act = 'stand'
        follow.hasGoal = false
        follow.goalDistance = 0
        follow.goalArrived = false
        visit.moved = false
        visit.arrived = false
        setVillageArrived(agentId, false)
      } else {
        if (visit.picked) {
          spot.current.x = follow.goalX
          spot.current.z = follow.goalZ
          spot.current.y = visitPickYRef.current ?? feetYRef.current
          blockedForRef.current = 0
          // It stopped right where it stands: that floor is the one it reached.
          if (follow.act === 'stand') visitPickYRef.current = spot.current.y = feetYRef.current
          // Setting off again (the owner walked on, or got busy): it is not in front of them any more.
          if (follow.act === 'walk') setVillageArrived(agentId, false)
        }
        // Defer arrived check until after stepAgentWithSolids so we verify the visitor reached the
        // picked floor layer (not a lower terrace underneath it).
        visitArrivedThisFrame = visit.arrived
        visitReachedGoal = !wasGoalArrived && follow.goalArrived
      }
      result = visit
    } else {
      result = formation && stand
        ? stepFormation(follow, to, formation, delta, followerFormation.singleFile, followerFormation.delay(follow))
        : stepFollow(follow, stand ? to : null, home, delta, frozenRef.current)
      if (follow.mode !== 'follow') {
        setVillageArrived(agentId, false)
      }
    }
    // Beside him it was there first: it does not back away from him (pressedAgainst makes room when it must).
    // Personal space: standing, it never shares a spot with another avatar (an agent at its desk, one that
    // was sent or came here too, the owner). Looked at four times a second; every frame while it steps apart.
    let stepped = false
    // Not `stepped`: that one moves goalX / goalZ below, from which the rule reads how far it got (it would call it stuck).
    let feetBusy = false
    // The rule said where; this gives the step its weight. Not for a visit or a stage: those count their own arrival.
    // It cannot get to him: a free place beside him, found by the same checked landing as after a teleport.
    let hints: VisitSpot[] | null = null
    // Asked again in the frame that lands: he may have opened its panel since the last one.
    const mayHelp = follow.mode === 'follow' && !frozenRef.current && !justLoaded && !holdWhileLoading && !landing
      && Boolean(solids && !solids.loading) && getVillageSpeech()?.agentId !== agentId
    if (landBeside.current) {
      landBeside.current = false
      const far = stand ? Math.hypot(stand.x - prevX, stand.z - prevZ) : 0
      if (mayHelp && follow.going && stand && far > FOLLOW.leashMax) {
        const look = camera.matrixWorld.elements
        hints = landingHints(stand, { x: look[12], z: look[14] }, -look[8], -look[10])
        follow.x = stand.x - (stand.x - prevX) / far * FOLLOW.stopDistance
        follow.z = stand.z - (stand.z - prevZ) / far * FOLLOW.stopDistance
      }
    } else if (mayHelp) stepRound(blockedWalk.current, follow, from)
    if (follow.mode === 'follow' && !landing && !frozenRef.current && !justLoaded) {
      const weighed = stepWeight(weight.current, follow, from, stand ? to : null, formation, delta)
      result.moved = weighed.moved
      result.turned = weighed.turned
      feetBusy = weighed.stepping
    } else resetStepWeight(weight.current)
    setAgentHeading(agentId, weight.current.heading)
    if (follow.act === 'stand' && follow.mode !== 'home' && follow.mode !== 'return' && !frozenRef.current && !to.xrAttended && !getCouncilGoal(agentId)) {
      spaceTick.current += delta
      if (apart.current || spaceTick.current >= 0.25) {
        spaceTick.current = 0
        const awayDir = stepApart(follow, standingAvatars(agentId, follow.mode === 'stage' && stand ? to : null, feetYRef.current), apart.current, agentSeed(agentId))
        apart.current = awayDir !== null
        if (awayDir) {
          const reach = SPACE.speed * Math.min(delta, 0.1)
          follow.x += awayDir.x * reach
          follow.z += awayDir.z * reach
          stepped = true
        }
      }
    } else if (apart.current) apart.current = false

    // A lone follower still uses stepFollow's own distances.
    const inCrowd = formation || follow.mode === 'visit' || (follow.mode === 'follow' && followerFormation.hasVisitors)
    const ownerGap = follow.mode === 'visit' ? visitGap.current : landing?.ownerGap ?? FOLLOW.stopDistance
    // He came closer than that: it goes no nearer, and it is not pushed out either (it ran from him, 26 Dec).
    const keepGap = stand ? Math.min(ownerGap, Math.hypot(prevX - stand.x, prevZ - stand.z)) : ownerGap
    if (stand && inCrowd && !frozenRef.current && delta > 0
      && (result.moved || stepped)
      && Math.hypot(follow.x - prevX, follow.z - prevZ) <= 2) {
      const anchors = getVillageAnchors()
      const peers = Object.keys(anchors).filter(id => id !== agentId).map(id => anchors[id])
      const adjusted = crowdStep({ x: prevX, z: prevZ }, follow, stand, peers, feetYRef.current, solids, terrainYAt, delta,
        follow.act === 'aside' ? null : formation, keepGap, follow.act === 'aside' ? SQUEEZE_GAP : BODY_GAP)
      const diverted = Math.hypot(follow.x - adjusted.x, follow.z - adjusted.z) > 1e-5
      follow.x = adjusted.x
      follow.z = adjusted.z
      if (diverted) {
        result.moved = Math.hypot(prevX - follow.x, prevZ - follow.z) > 1e-5
        if (!result.moved) {
          // Somebody stands in its way: its feet stop too, and it gathers speed anew.
          follow.act = 'stand'
          weight.current.speed = 0
          feetBusy = weight.current.turning
        } else if (follow.act === 'stand') follow.act = 'walk'
        if (follow.mode === 'visit' && (visitReachedGoal || visitArrivedThisFrame)) {
          visitReachedGoal = visitArrivedThisFrame = false
          follow.hasGoal = follow.goalArrived = false
          follow.act = 'stand'
        }
      }
    }
    const wantStep = result.moved || stepped
    const teleported = Math.hypot(follow.x - prevX, follow.z - prevZ) > 2
    const prevFeetY = feetYRef.current
    let seedFeetY = prevFeetY
    if (teleported) {
      if (follow.mode === 'visit' && visitPickYRef.current !== null && Number.isFinite(visitPickYRef.current)) {
        seedFeetY = visitPickYRef.current
      } else if ((follow.mode === 'follow' || follow.mode === 'visit') && pose && Number.isFinite(pose.position[1])) {
        seedFeetY = pose.position[1]
      } else if (follow.mode === 'stage' && pose && Number.isFinite(pose.position[1]) && !getSentGoal(agentId)) {
        seedFeetY = pose.position[1]
      } else if (follow.mode === 'return' || follow.mode === 'home') {
        seedFeetY = placement.anchor[1]
      }
    }
    const spawnFallback = worldState.worldSpawn?.position
      ? { x: worldState.worldSpawn.position[0], z: worldState.worldSpawn.position[2], y: worldState.worldSpawn.position[1] }
      : null
    let pinned = false
    let verticalMoved = false
    if (teleported && solids && (!solids.loading || Boolean(solids.surfaces) || hasCarryingBaseTerrain(solids))) {
      const ownerAnchor = (follow.mode === 'follow' || follow.mode === 'visit') && stand ? { x: stand.x, z: stand.z, y: seedFeetY } : null
      const retry = fullTeleportRetryRef.current
      const prevTerrainY = terrainYAt(prevX, prevZ)
      const prevNeedSolidFloor = requiresGroundlessSolidFloor(solids, prevTerrainY, prevFeetY)
      const prevSupport = prevNeedSolidFloor ? supportFloorAt(solids, prevX, prevZ, prevFeetY, prevTerrainY) : null
      const prevSafe = (
        (!prevNeedSolidFloor || (prevSupport !== null && Math.abs(prevSupport - prevFeetY) <= 1.5))
        && standingClear(solids, prevX, prevZ, prevFeetY)
      )
      const deferFull = Boolean(
        ownerAnchor
        && retry
        && retry.solids === solids
        && Math.hypot(ownerAnchor.x - retry.ox, ownerAnchor.z - retry.oz) < 1.0
        && performance.now() - retry.at < 2000,
      )
      if (deferFull) {
        follow.x = prevX
        follow.z = prevZ
        follow.act = 'stand'
        vyRef.current = 0
        blockedForRef.current = 0
      } else {
        const searchLanding = (gap: number) => findFreeStandingSpot({
          solids,
          x: follow.x,
          z: follow.z,
          refY: seedFeetY,
          terrainYAt,
          anchor: ownerAnchor,
          fallbackAnchor: ownerAnchor || solids.loading ? null : spawnFallback,
          occupied: landingClearance(agentId, follow.mode, stand, gap, seedFeetY),
          minGap: SPACE.clear + 0.1,
          angleBias: (agentSeed(agentId) % 16) * (Math.PI / 8),
        })
        // One that could not get to him: first where he does not see it come, and never behind the next wall.
        const free = hints && ownerAnchor
          ? chooseLanding(hints, hint => findFreeStandingSpot({
            solids, x: hint.x, z: hint.z, refY: seedFeetY, terrainYAt, maxRadius: 1.5,
            occupied: landingClearance(agentId, follow.mode, stand, FOLLOW.stopDistance, seedFeetY),
            minGap: SPACE.clear + 0.1,
            angleBias: (agentSeed(agentId) % 16) * (Math.PI / 8),
          }), () => chooseVisitPlace(searchLanding).place, place => walksTo(solids, place, ownerAnchor, terrainYAt), place => unseen(place, camera.matrixWorldInverse.elements, camera.projectionMatrix.elements))
          : follow.mode === 'follow' && ownerAnchor ? chooseVisitPlace(searchLanding).place : searchLanding(ownerGap)
        if (free?.found) {
          fullTeleportRetryRef.current = null
          if (follow.mode === 'follow') landedAt.current = ownerAnchor
          follow.x = free.x
          follow.z = free.z
          if (hints && ownerAnchor) landFollower(follow, Math.hypot(free.x - ownerAnchor.x, free.z - ownerAnchor.z))
          verticalMoved = Math.abs(free.y - feetYRef.current) > 1e-5
          feetYRef.current = free.y
        } else if (ownerAnchor) {
          // Physically full platform or no supported unoccupied arrival spot:
          // 1. If the previous spot is still safe, stay there.
          // 2. If the previous spot was newly covered (e.g. a stone placed over it), rescue locally
          //    around the previous XZ near the old feet height (without the owner as anchor).
          // 3. Otherwise defer arrival in place, never stacking on the owner, and pause retries.
          if (prevSafe) {
            follow.x = prevX
            follow.z = prevZ
          } else {
            const localFree = findFreeStandingSpot({
              solids,
              x: prevX,
              z: prevZ,
              refY: feetYRef.current,
              terrainYAt,
              anchor: null,
              fallbackAnchor: null,
              occupied: landingClearance(agentId, follow.mode, stand, ownerGap, prevFeetY),
              minGap: SPACE.clear + 0.1,
              angleBias: (agentSeed(agentId) % 16) * (Math.PI / 8),
            })
            const localTerrainY = terrainYAt(localFree.x, localFree.z)
            const localValid = localFree.found
              && Math.abs(localFree.y - feetYRef.current) <= 1.5
              && (!requiresGroundlessSolidFloor(solids, localTerrainY, feetYRef.current)
                || supportFloorAt(solids, localFree.x, localFree.z, localFree.y, localTerrainY) !== null)
            if (localValid) {
              follow.x = localFree.x
              follow.z = localFree.z
              verticalMoved = Math.abs(localFree.y - feetYRef.current) > 1e-5
              feetYRef.current = localFree.y
            } else {
              follow.x = prevX
              follow.z = prevZ
            }
          }
          follow.act = 'stand'
          fullTeleportRetryRef.current = { solids, ox: ownerAnchor.x, oz: ownerAnchor.z, at: performance.now() }
        } else if (free) {
          follow.x = free.x
          follow.z = free.z
          verticalMoved = Math.abs(free.y - feetYRef.current) > 1e-5
          feetYRef.current = free.y
        }
        vyRef.current = 0
        blockedForRef.current = 0
        freedForSolidsRef.current = solids
        spot.current.x = follow.x
        spot.current.z = follow.z
        // Immediately publish so another follower teleporting in the same frame sees this spot as occupied.
        writePose(follow, feetYRef.current)
      }
    } else if (wantStep || justLoaded || groundChanged || vyRef.current !== 0) {
      const solidStep = stepAgentWithSolids({
        solids,
        fromX: prevX,
        fromZ: prevZ,
        toX: follow.x,
        toZ: follow.z,
        feetY: seedFeetY,
        vy: teleported ? 0 : vyRef.current,
        dt: delta,
        terrainYAt,
        landing: teleported || justLoaded || holdWhileLoading,
      })
      follow.x = solidStep.x
      follow.z = solidStep.z
      verticalMoved = Math.abs(solidStep.y - feetYRef.current) > 1e-5
      feetYRef.current = solidStep.y
      vyRef.current = solidStep.vy
      if (
        teleported
        && follow.mode === 'follow'
        && stand
        && solids
        && requiresGroundlessSolidFloor(solids, terrainYAt(follow.x, follow.z), feetYRef.current)
        && supportFloorAt(solids, follow.x, follow.z, feetYRef.current, terrainYAt(follow.x, follow.z)) === null
      ) {
        // Defer groundless follower teleport while surfaces are still loading instead of stacking on the owner.
        follow.x = prevX
        follow.z = prevZ
        feetYRef.current = prevFeetY
        verticalMoved = false
        follow.act = 'stand'
        vyRef.current = 0
      }
      const horizMoved = Math.hypot(follow.x - prevX, follow.z - prevZ)
      pinned = wantStep && !teleported && solidStep.blocked && horizMoved < 1e-3
      if (follow.going) follow.walled = pinned
      if (pinned) blockedForRef.current += delta
      else blockedForRef.current = 0

      if (stepped) {
        // Keep the settled mark in sync with the wall-clamped position.
        follow.goalX = follow.x
        follow.goalZ = follow.z
        if (stand && follow.mode === 'visit') {
          follow.goalDistance = Math.max(follow.goalDistance, Math.hypot(follow.x - to.x, follow.z - to.z))
        }
        spot.current.x = follow.x
        spot.current.z = follow.z
      }

      // If pinned head-on against an impassable wall, settle cleanly instead of running in place forever.
      if (pinned && blockedForRef.current >= AGENT_WALL_PIN_SETTLE_S) {
        if (follow.mode === 'stage') {
          const councilGoal = getCouncilGoal(agentId)
          if (!councilGoal) {
            const sentGoal = getSentGoal(agentId)
            follow.goalX = follow.x
            follow.goalZ = follow.z
            follow.act = 'stand'
            blockedForRef.current = 0
            if (sentGoal && !stageSettled.current) {
              stageSettled.current = true
              noteSentArrived(agentId, sentGoal.seq)
            }
          } else if (blockedForRef.current >= AGENT_RETURN_PIN_S) {
            follow.goalX = follow.x
            follow.goalZ = follow.z
            follow.act = 'stand'
            blockedForRef.current = 0
            if (!stageSettled.current) {
              stageSettled.current = true
              reportCouncilSettled(agentId, councilGoal.seq)
            }
          }
        } else if (follow.mode === 'visit') {
          follow.goalX = follow.x
          follow.goalZ = follow.z
          follow.goalArrived = true
          follow.act = 'stand'
          spot.current.x = follow.x
          spot.current.z = follow.z
          blockedForRef.current = 0
        } else if (follow.mode === 'follow' && follow.act === 'aside') {
          follow.act = 'stand'
          follow.pressed = 0
          spot.current.x = follow.x
          spot.current.z = follow.z
          blockedForRef.current = 0
        } else if (follow.mode === 'return' && blockedForRef.current >= AGENT_RETURN_PIN_S) {
          follow.x = home.x
          follow.z = home.z
          follow.yaw = home.yaw
          follow.act = 'stand'
          follow.mode = 'home'
          feetYRef.current = placement.anchor[1]
          vyRef.current = 0
          blockedForRef.current = 0
          result.arrivedHome = true
        }
      }
    }

    // Walking visitor floor-layer check: if the visitor reached the picked goal XZ on a different
    // vertical floor (e.g. walked off a ledge onto a lower terrace 2.8 m underneath the picked spot),
    // verify and step onto the picked layer if still clear & unoccupied; otherwise do not report arrived.
    if (follow.mode === 'visit' && (visitReachedGoal || visitArrivedThisFrame)) {
      const goalY = visitPickYRef.current ?? (pose && Number.isFinite(pose.position[1]) ? pose.position[1] : feetYRef.current)
      if (!solids || Math.abs(feetYRef.current - goalY) <= 1.5) {
        if (visitArrivedThisFrame) setVillageArrived(agentId, true)
      } else {
        const goalTerrainY = terrainYAt(follow.goalX, follow.goalZ)
        const sup = requiresGroundlessSolidFloor(solids, goalTerrainY, goalY)
          ? supportFloorAt(solids, follow.goalX, follow.goalZ, goalY, goalTerrainY)
          : resolveAgentSurfaceY(solids, follow.goalX, follow.goalZ, goalY, goalTerrainY, false)
        const supported = sup !== null && Math.abs(sup - goalY) <= 0.25
        const resolvedY = sup ?? goalY
        const clearAtGoal = supported && standingClear(solids, follow.goalX, follow.goalZ, resolvedY)
        const ownerClear = !stand || Math.hypot(follow.goalX - stand.x, follow.goalZ - stand.z) >= ownerGap
        const peersClear = otherAvatars(agentId, null, resolvedY).every(o => Math.hypot(follow.goalX - o.x, follow.goalZ - o.z) >= BODY_GAP)
        if (clearAtGoal && ownerClear && peersClear) {
          follow.x = follow.goalX
          follow.z = follow.goalZ
          feetYRef.current = resolvedY
          vyRef.current = 0
          verticalMoved = true
          spot.current.x = follow.x
          spot.current.z = follow.z
          writePose(follow, resolvedY)
          if (visitArrivedThisFrame) setVillageArrived(agentId, true)
        } else {
          setVillageArrived(agentId, false)
          follow.goalArrived = false
          follow.hasGoal = false
          follow.goalDistance = 0
          follow.act = 'stand'
          visitNoRoomRef.current = { solids, ox: stand ? stand.x : follow.x, oz: stand ? stand.z : follow.z, at: performance.now() }
        }
      }
    }

    // Self-rescue: if this agent loaded or settled inside solid stone (headroom blocked or wall
    // overlap, or off a groundless floor once loaded), free it to the nearest clear standing place.
    // While loading with partial geometry already indexed, still free a blocked body without acting
    // on a not-yet-loaded floor.
    const hasPartialGeometry = Boolean(solids?.surfaces) || Boolean(solids && solids.at(follow.x, follow.z).length > 0) || hasCarryingBaseTerrain(solids)
    if (
      solids
      && (!solids.loading || hasPartialGeometry)
      && (freedForSolidsRef.current !== solids || justLoaded || groundChanged)
    ) {
      freedForSolidsRef.current = solids
      const blockedBody = !standingClear(solids, follow.x, follow.z, feetYRef.current)
      const curTerrainY = terrainYAt(follow.x, follow.z)
      const missingFloor = !solids.loading && requiresGroundlessSolidFloor(solids, curTerrainY, feetYRef.current) && supportFloorAt(solids, follow.x, follow.z, feetYRef.current, curTerrainY) === null
      if (blockedBody || missingFloor) {
        const ownerY = pose && Number.isFinite(pose.position[1]) ? pose.position[1] : feetYRef.current
        const nearOwner = follow.mode === 'follow' && stand && Math.hypot(follow.x - stand.x, follow.z - stand.z) < 12
        const free = findFreeStandingSpot({
          solids,
          x: follow.x,
          z: follow.z,
          refY: nearOwner ? ownerY : feetYRef.current,
          terrainYAt,
          anchor: nearOwner && stand ? { x: stand.x, z: stand.z, y: ownerY } : null,
          fallbackAnchor: nearOwner || solids.loading ? null : spawnFallback,
          occupied: landingClearance(agentId, follow.mode, stand, ownerGap, nearOwner ? ownerY : feetYRef.current),
          minGap: SPACE.clear + 0.1,
          angleBias: (agentSeed(agentId) % 16) * (Math.PI / 8),
        })
        if (free.found) {
          follow.x = free.x
          follow.z = free.z
          feetYRef.current = free.y
          vyRef.current = 0
          spot.current.x = free.x
          spot.current.z = free.z
          verticalMoved = true
          writePose(follow, feetYRef.current)
        }
      }
    }

    if (follow.mode !== 'follow' || !stand || teleported) {
      // Put down with no free place found: it is still on its way, and asks again a while later.
      if (!hints) resetBlockedWalk(blockedWalk.current)
    } else {
      landBeside.current = noteBlocked(blockedWalk.current, follow, from, stand, feetYRef.current, solids, terrainYAt, delta, mayHelp,
        blockedWalk.current.time > 0 ? standingAvatars(agentId, null, feetYRef.current, false) : [])
    }
    if (follow.mode === 'follow') {
      if (result.moved || stepped) {
        spot.current.x = follow.x
        spot.current.z = follow.z
      }
      // Only arrived once settled standing beside the owner (never while still walking toward him).
      setVillageArrived(agentId, isFollowerArrived(follow, stand ? to : null, holdRef.current, isVillageArrived(agentId)))
    }

    if (result.moved || result.turned || stepped || justLoaded || verticalMoved) writePose(follow, feetYRef.current)
    const nowWalking = (follow.act !== 'stand' || stepped || feetBusy) && !pinned
    if (nowWalking !== walkingRef.current) {
      walkingRef.current = nowWalking
      setWalking(nowWalking)
    }
    if (result.arrivedHome) {
      live.current = null
      setVillageLiveStation(agentId, null)
      setVillageAwaySpot(agentId, null)
      feetYRef.current = placement.anchor[1]
      vyRef.current = 0
      blockedForRef.current = 0
      sitAtDesk()
      setAway(false)
    }
  })

  return { mover, away, walking }
}

function VillageStation({ agentId, placement, avatarUrl, windowVisible, helperLabelsVisible, overlayZ, bare = false, homed = false, greeting }: {
  greeting?: string
  /** On a stage (the Council's world): the agent alone, no desk, no screen, no helpers. */
  bare?: boolean
  /** At its own home (village-homes.ts): no desk; its screen floats where the desk's would be, its marker stays. */
  homed?: boolean
  agentId: string
  placement: VillageStationPlacement
  avatarUrl: string
  /** Its desk screen shows (the "Desk screens" setting). */
  windowVisible: boolean
  /** It is among the agents near the camera: its helpers show their labels. */
  helperLabelsVisible: boolean
  overlayZ: [number, number]
}) {
  // 'helpers' (violet) when only its subagents still work.
  const status = useOasisStore(s => {
    const agent = s.agentEngine.agents[agentId]
    return agent ? villageAgentLook(agent).status : 'idle'
  })
  const name = useOasisStore(s => s.agentEngine.agents[agentId]?.name || agentId)
  const focused = useOasisStore(s => s.agentEngine.focusedAgentId === agentId)
  const nearby = useOasisStore(s => s.agentEngine.nearbyAgentId === agentId)
  // Film mode: its name stays (it is in the world), the keys and the health bar over it go.
  const filming = useFilmMode()
  const onScreen = useSyncExternalStore(subscribeVillageScreen, () => getVillageScreen() === agentId, () => false)
  // F: the camera sits at this avatar's eye height with its face in the left quarter of the view; its screen
  // takes the rest, further back (village-layout.ts faceScreenLayout). Measured from its skeleton when F opens.
  const viewSize = useThree(s => s.size)
  // The field of view is read when F opens: it is a setting changed on the camera itself, which no selector sees.
  const getThree = useThree(s => s.get)
  const screenLayout = useMemo(
    () => (onScreen ? faceScreenLayout({ faceHeight: measureVillageFace(agentId), fov: (getThree().camera as THREE.PerspectiveCamera).fov || 50, aspect: viewSize.width / Math.max(1, viewSize.height), minLeftShare: BOTTOM_LEFT_HUD_PX / Math.max(1, viewSize.width) }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [onScreen, agentId, avatarUrl, viewSize.width, viewSize.height],
  )
  // Shot by the player's bolts (village-combat.ts, cosmetic): flinch, or the knockout clip.
  const combatPose = useVillageCombatPose(agentId)
  // While placing or painting, the desk must not swallow the clicks meant for the ground plane.
  const blocked = useInputManager(s => isVillageFocusBlocked(s.inputState))
  const color = statusColor(status)
  const extras = useStationExtras(agentId)
  // Dismissed: its body plays the leaving effect (VillageLeaveEffect), its name tag goes at once.
  const leavingNow = useVillageLeaving(agentId) !== null
  const arrivingNow = useVillageArriving(agentId) !== null
  // Between the talk camera and the agent he talks to: its body fades (ClearView) and its tag goes.
  const inTheWay = useInTheWay(agentId)
  // The desk screen floats over the tag: its bottom edge stays above everything the tag can show (its keys,
  // status, name and marker), at the size chosen in Settings and for this body's height.
  const tagReach = useVillageTagReach(agentId)
  // The HP bar (and a trainee's level) just above the name tag, wherever this body's height puts it: at a fixed 2.95 m
  // it hung far above the name (the owner, 5 Dec: 'could you put the health bar right above the name?').
  const extrasAt = useMemo<[number, number, number]>(() => [EXTRAS_AT[0], tagReach + 0.16, EXTRAS_AT[2]], [tagReach])
  const deskWindowAt = useMemo<[number, number, number]>(
    () => [STATION.window[0], deskScreenHeight(tagReach, STATION.window[1], (DESK_WINDOW_WORLD.height / 2) * Math.cos(DESK_WINDOW_TILT)), STATION.window[2]],
    [tagReach],
  )
  // "Follow me" (the agent panel's switch, remembered per session; on by default for Anorak).
  // Its identity first: a new thread keeps its switches, homes and calls (villageAgentKey; 3 Dec: the ASI Piller vanished).
  const followKey = useOasisStore(s => s.agentEngine.agents[agentId]?.identity || s.agentEngine.agents[agentId]?.sessionId || agentId)
  useSyncExternalStore(subscribeVillageFollow, getVillageFollowVersion, () => 0)
  // It stays put while you talk to it (the camera frames it) and while it is hit or knocked out.
  // A trainee that is still stone (the Academy) stands at its desk whatever the switch says.
  const stone = useAcademyStone(agentId)
  // "Come to me when you need me" (its settings menu, on for every agent): it walks up when the owner must do something
  // (an open card) and goes home once they answered, or opened its panel and closed it again. A stopped agent stays at
  // its place with its error (comesToOwner).
  const needsSince = useOasisStore(s => {
    const agent = s.agentEngine.agents[agentId]
    return agent && comesToOwner(agent) ? agent.attentionSince ?? 0 : null
  })
  // Its body waits only for a real question to him (an open card: permission, plan, question); an error is a dead
  // process, not a question (the owner, 27 Nov: "everybody is in zombie mode" after the night's stop turned every
  // agent red): it rests its own way.
  const asksSince = useOasisStore(s => {
    const agent = s.agentEngine.agents[agentId]
    return agent && attentionRank(agent) === 0 ? agent.attentionSince ?? 0 : null
  })
  const [heardFor, setHeardFor] = useState<number | null>(null)
  const wasFocused = useRef(false)
  useEffect(() => {
    if (wasFocused.current && !focused && needsSince !== null) setHeardFor(needsSince)
    wasFocused.current = focused
  }, [focused, needsSince])
  // In a Council (village-council.ts) a member stands where the scene puts it, and nobody walks up to the owner.
  useSyncExternalStore(subscribeCouncil, getCouncilVersion, () => 0)
  const staged = isCouncilMember(agentId) && !stone
  // Settings > Agents "Agents come to me when they're stuck" (off by default, come-to-me.ts), and its own switch.
  const comeToMe = useSyncExternalStore(subscribeComeToMe, isComeToMeOn, () => false)
  // Come when done (village-come.ts): he asked it to come when the thing was done, or it came by itself: it walks
  // to him whatever the setting says, until he has heard it or waved it off.
  const comingToHim = useSyncExternalStore(subscribeVillageCome, () => isVillageComing(followKey), () => false)
  // Waiting on his click (a permission, a question, a plan) for a minute: it walks to him by itself, while he is in
  // the Oasis, whatever "Come to me" says; its own Come to me switch can keep it home (blocked-walk.ts). It walks
  // back when he has answered.
  const waitingSince = useOasisStore(s => blockedSince(s.agentEngine.agents[agentId]))
  const ownerHere = useOwnerPresent()
  const blockedWalking = useRef(false)
  const blockedNow = blockedWalk(waitingSince, Date.now(), ownerHere, isVillageComeOn(followKey), blockedWalking.current)
  blockedWalking.current = blockedNow.walk
  const [, wakeBlocked] = useState(0)
  const blockedPending = blockedNow.wakeIn !== null
  useEffect(() => {
    if (!blockedPending || waitingSince === null) return
    const timer = window.setTimeout(() => wakeBlocked(n => n + 1), Math.max(0, waitingSince + 60_000 - Date.now()) + 50)
    return () => window.clearTimeout(timer)
  }, [blockedPending, waitingSince])
  const visiting = !stone && !isCouncilOn() && (comingToHim || blockedNow.walk || (comeToMe && isVillageComeOn(followKey) && needsSince !== null && needsSince !== heardFor))
  // Its place in the line beside him: since when it waits on him.
  const visitSince = visiting ? (blockedNow.walk && waitingSince !== null ? waitingSince : villageComingTrip(followKey)?.at ?? needsSince ?? 0) : null
  useEffect(() => {
    setVillageVisitLine(agentId, visitSince)
  }, [agentId, visitSince])
  useEffect(() => () => setVillageVisitLine(agentId, null), [agentId])
  // The owner is talking to another agent (its panel or its full screen): wait a few metres back, don't interrupt.
  const ownerBusy = useOasisStore(s => s.agentEngine.focusedAgentId !== null && s.agentEngine.focusedAgentId !== agentId)
  // Sent somewhere with a right-click while selected: it walks there and stays (an order beats "Follow me"),
  // until it is sent back to its desk. When it needs the owner it still comes, and goes back to that spot after.
  const sentSeq = useSyncExternalStore(subscribeAgentSelection, () => getSentGoalSeq(agentId), () => 0)
  const sent = sentSeq !== 0 && !staged && !visiting && !stone && !isCouncilOn()
  // Casting a world change (village-cast.ts): it stays where it stands until the spell is done.
  const castPhase = useCastPhase(agentId)
  // Coming out of the portal after him (travel-companions.ts): the roll.
  const companionRolling = useSyncExternalStore(subscribeCompanions, () => { void getCompanionsVersion(); return isCompanionRolling(agentId) }, () => false)
  // A video for him to watch (watch-video.ts; the engine chose it to follow): it follows, behind him, until he has
  // watched it or said later, whatever its own Follow switch says.
  const watching = useOasisStore(s => isWatchFollowing(s.agentEngine.agents[agentId]))
  // Follow me is explicit (FOLLOW_DEFAULT matches nobody), so when it is ON the agent follows in every world,
  // including Studio — legacy `stays` entries in village-homes no longer block an explicit Follow me switch.
  // Sent somewhere while Follow is on: it holds there 10 s once it has arrived, then follows him again (13 Dec).
  // Follow off: it stays at its home or last sent spot.
  const followsHim = isVillageFollowOn(followKey, name)
  useEffect(() => {
    if (!sent || !followsHim) return
    const timer = window.setInterval(() => { expireSentGoal(agentId, true) }, 1000)
    return () => window.clearInterval(timer)
  }, [agentId, sent, followsHim, sentSeq])
  const follower = useVillageFollower(agentId, placement, (followsHim || watching) && !stone, visiting, staged ? Boolean(combatPose) : focused || Boolean(combatPose) || castPhase !== null, ownerBusy, staged || sent)
  // Only one resident owns the talk prompt. A focus change (E), speech or a re-render isn't a new approach.
  const welcome = nearby && homed && !bare && !follower.away && greeting ? followKey : null
  const [welcoming, setWelcoming] = useState(false)
  const cancelWelcome = useRef<(() => void) | null>(null)
  useEffect(() => {
    setWelcoming(false)
    if (!welcome) return
    const cancel = greetOnArrival(welcome, setWelcoming)
    cancelWelcome.current = cancel
    return () => { cancel(); cancelWelcome.current = null }
  }, [welcome])
  // Its voice (village-companion.ts): the clip plays from its head, and it gestures while it talks.
  const speaking = useSyncExternalStore(subscribeVillageSpeech, () => {
    const speech = getVillageSpeech()
    return speech?.agentId === agentId && speech.phase === 'speaking'
  }, () => false)
  // Finishing a conversation must not bring the greeting back, even if it lasted under five seconds.
  // A decision or an error owns the marker. Leave the welcome available for a fresh approach.
  const decision = useOasisStore(s => {
    const agent = welcome && s.agentEngine.agents[agentId]
    return !!agent && hasOpenDecision(agent)
  })
  const interrupted = inTheWay || focused || speaking || !!combatPose || leavingNow || decision || status === 'error'
  useEffect(() => {
    if (!welcome || !interrupted) return
    cancelWelcome.current?.()
    setWelcoming(false)
  }, [welcome, interrupted])
  // In the F view it stands still and looks at you while it talks (the gesturing clip turns the head away from the camera).
  const pose: AgentPose = focused && onScreen ? 'resting'
    : speaking ? 'talking'
    : asksSince !== null ? 'waiting'
    : status === 'working' ? 'working'
    : 'resting'
  const ownClip = useAgentPoseClip(agentId, pose, asksSince)
  // Facing you in the F view it stands and looks at you, whatever its own rest is.
  const poseClip = focused && onScreen ? null : ownClip
  const sitKind = poseClip === CHAIR_SIT.loop ? 'chair' as const : poseClip === GROUND_SIT.loop ? 'ground' as const : null
  const sit = useBodySit(sitKind && !follower.walking && !castPhase && !combatPose && !companionRolling ? sitKind : null)
  // What the body asks to play. A cast, a roll, or a fight wins over the sit exit. Walking is not one of
  // these clips: WorldObjects plays the walk from `moving`, and keeps this activity until the next clip
  // loads. The chair uses that same moving flag, so a walk hides it while the exit timer still asks for the sit.
  const walking = Boolean(follower.walking && !combatPose)
  const activityId = playedBodyClip({
    combat: combatPose ? combatPose.animationId : null,
    rolling: companionRolling,
    cast: castPhase ? CAST_CLIPS[castPhase] : null,
    sit: sit ? sit.clip : null,
    pose: poseClip,
    hold: [GROUND_SIT.loop, CHAIR_SIT.loop],
  })
  const chairOn = chairOnForBody(activityId, [CHAIR_SIT.enter, CHAIR_SIT.loop, CHAIR_SIT.exit], walking)
  const avatarGroup = useRef<THREE.Group>(null)
  useEffect(() => {
    const group = follower.mover.current
    if (!group) return
    return registerSlideCoverSubject(`village:${agentId}`, group)
  }, [agentId, follower.mover])
  const bodyTurn = `${agentId} ${avatarUrl}`
  useEffect(() => () => bodyTurns.leave(bodyTurn), [bodyTurn])
  // Whoever the player deals with never stands there as a stand-in, wherever it is: open or spoken to, speaking, on its
  // way to him or with him, just summoned, casting, fighting, or on a stage.
  const dealtWith = focused || nearby || speaking || visiting || followsHim || watching || arrivingNow || companionRolling || staged || castPhase !== null || Boolean(combatPose)
  useEffect(() => { bodyTurns.want(bodyTurn, dealtWith) }, [bodyTurn, dealtWith])
  // In VR the helpers are not drawn, and OasisVR hides bodies far from the head (vr-perf.ts; Perf, 29 Nov).
  const vrActive = useOasisVR(s => s.active)
  useLayoutEffect(() => {
    // Marks this station's body group for OasisVR and VillageEyes' own-body exclusion
    // (flags on its own userData, not a shared object).
    if (avatarGroup.current) {
      avatarGroup.current.userData.oasisVillageBody = true
      avatarGroup.current.userData.oasisVillageAgentId = agentId
      return registerVrBody(getThree().scene, avatarGroup.current)
    }
  }, [agentId, getThree])
  // Typing (its working clip, standing at a keyboard): only while that clip is what its body actually plays
  // (never while GroundSit_Exit / Sitting_Exit is still standing the avatar up).
  const typing = typingOnForBody(activityId, walking)
  const head = useRef<THREE.Group>(null)
  useEffect(() => {
    registerVillageHead(agentId, head.current)
    return () => registerVillageHead(agentId, null)
  }, [agentId])

  const onClick = (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation()
    // After the canvas click has finished dismissing other panels.
    // The first click selects it (its selection effect shows, a right-click on the ground sends it there);
    // a click on the selected agent opens it.
    window.setTimeout(() => { if (clickVillageAgent(agentId)) focusVillageAgent(agentId) }, 0)
  }

  const nameRef = useRef<THREE.Mesh>(null)
  const pickPose = combatPose && /death/i.test(combatPose.animationId) ? 'down'
    : !walking && sit && !sit.once && activityId === sit.clip ? sitKind : null
  const pick = useMemo(() => villagePick(agentId, nameRef, pickPose), [agentId, pickPose])
  const hitHandlers = {
    raycast: blocked ? NO_RAYCAST : pick,
    onClick,
    onPointerDown: (event: ThreeEvent<PointerEvent>) => {
      if (event.nativeEvent.button === 0) claimLeftPointer(event.nativeEvent.pointerId)
      event.stopPropagation()
      if (!useInputManager.getState().pointerLocked) event.nativeEvent.stopImmediatePropagation()
    },
    onPointerOver: (event: ThreeEvent<PointerEvent>) => {
      event.stopPropagation()
      if (!useInputManager.getState().pointerLocked) document.body.style.cursor = 'pointer'
    },
    onPointerOut: () => { document.body.style.cursor = '' },
  }

  return (
    <>
      {/* The station anchor and its screen stay where they are, also while the agent walks with you. */}
      {!bare && <group position={placement.position} rotation-y={placement.rotationY}>
        {/* Not in VR (Perf, 5 Dec): a page element placed over the canvas every frame, and the headset never shows it. */}
        {/* Drawn in the scene where the browser can (HtmlInScene, Chrome/Brave 157+: hidden by what stands in front,
            clicks only where it is seen; Anorak 6 Dec); drei's overlay elsewhere. */}
        {!focused && windowVisible && !vrActive && (
          <group position={homed ? homeWindowAt(getTagSettings().size) : deskWindowAt} rotation-x={DESK_WINDOW_TILT}>
            <HtmlInScene
              inScene={DESK_WINDOW_IN_SCENE}
              distanceFactor={deskWindowDistanceFactor('desk')}
              zIndexRange={overlayZ}
              style={{ pointerEvents: 'auto' }}
            >
              <DeskWindow agentId={agentId} nearby={nearby && !focused} mode="desk" />
            </HtmlInScene>
          </group>
        )}
      </group>}
      {/* The agent: on its station at home, beside you when it follows (useVillageFollower moves this group). */}
      <group ref={follower.mover}>
        {/* In the F view it turns to look into the camera (its face is left of where the camera looks). */}
        <group ref={avatarGroup} position={STATION.avatar} rotation-y={focused && onScreen && screenLayout ? screenLayout.faceTurn : 0}>
          {/* Typing at work: a floating laptop under its hands (TypingHologram follows its hand bones). */}
          <TypingHologram key={avatarUrl} active={typing} color={color} bodyRoot={avatarGroup} />
          <VillageLeaveEffect agentId={agentId}>
          {/* Chair sit: scaled to this avatar, while a chair-sit clip is requested and the body is not walking. In here
              with the body: it comes with it out of the summon's circle and goes with it at a dismiss, never alone. */}
          <SitChair key={avatarUrl} active={chairOn} bodyRoot={avatarGroup} />
          <ClearView id={agentId} off={leavingNow || arrivingNow}>
          <VillageCorpseDrop agentId={agentId}>
          {/* One that fails gives its turn away at once: the next body and the loading picture never wait for its new tries. */}
          <BodyLoadBoundary key={avatarUrl} avatarUrl={avatarUrl} fallback={<AvatarPlaceholder color={color} failed />} onFailed={() => bodyTurns.arrived(bodyTurn)}>
            <Suspense fallback={<AvatarPlaceholder color={color} />}>
              <BodyInTurn turn={bodyTurn} at={avatarGroup}>
              {/* Own cache entry (#village): a world NPC on the same VRM keeps its own scene and mixer. */}
              <AcademyVillageBody
              agentId={agentId}
                lifeId={agentId}
                path={`${avatarUrl}#village`}
                scale={1}
                displayName={name}
                activityAnimationId={activityId}
                activityOnce={Boolean(combatPose) || companionRolling || (castPhase !== null && !castLoops(castPhase)) || Boolean(sit?.once && !castPhase && !combatPose && !companionRolling)}
                activityFade={companionRolling ? 0.1 : castPhase ? 0.12 : undefined}
                moving={follower.walking && !combatPose}
                lipSyncId={villageLipSyncId(agentId)}
                moodStatus={status}
                asking={asksSince !== null}
                speaking={speaking}
                combatMood={combatPose ? (/death/i.test(combatPose.animationId) ? 'ko' : 'hit') : null}
              />
              </BodyInTurn>
            </Suspense>
          </BodyLoadBoundary>
          </VillageCorpseDrop>
          <IceFeet who={agentId} />
          </ClearView>
          </VillageLeaveEffect>
          <group ref={head} position={[0, HEAD_HEIGHT, 0]} />
        </group>
        {/* Its helpers (subagents): half-size copies of it, in a semicircle behind it. */}
        {!bare && !vrActive && <VillageSubagentMinis agentId={agentId} placement={placement} avatarUrl={avatarUrl} labelsVisible={helperLabelsVisible} overlayZ={overlayZ} />}
        <object3D position={STATION.avatar} {...hitHandlers} />
        {/* Not in the F view: there its face fills the left of the picture, and the sign would sit on it. */}
        {/* Its name, status and marker; and while the owner is near it (not in its panel), its T / E / F keys. Not on a
            stage (the Council): the circle is filmed, and the keys would float over whoever stands next to him. */}
        {!(focused && onScreen) && !leavingNow && !inTheWay && (
          <StationTag agentId={agentId} nameRef={nameRef} colorKey={followKey} avatarKey={avatarUrl} keys={nearby && !focused && !bare && !filming}
            greeting={welcome && welcoming && !interrupted ? greeting : undefined} />
        )}
        {!(focused && onScreen) && extras && !vrActive && !filming && (
          <Html position={extrasAt} center distanceFactor={9} zIndexRange={overlayZ} style={{ pointerEvents: 'none' }}>
            <StationExtras agentId={agentId} />
          </Html>
        )}
        {/* The F screen stays projected beside the face. Native HTML scrolls without uploading the full panel texture on each paint. */}
        {focused && onScreen && (
          <group position={screenLayout ? screenLayout.window : STATION.window}>
            <HtmlInScene
              inScene={false}
              distanceFactor={deskWindowDistanceFactor('screen')}
              screenScale={screenLayout ? screenScaleOf(screenLayout, viewSize.width) : undefined}
              zIndexRange={overlayZ}
              style={{ pointerEvents: 'auto' }}
            >
              <DeskWindow agentId={agentId} nearby={false} mode="screen" size={screenLayout?.windowPx} />
            </HtmlInScene>
          </group>
        )}
      </group>
    </>
  )
}

/**
 * Live desk windows are full DOM trees under a CSS 3D transform: which ones show is the owner's
 * "Desk screens" setting (off / nearest / all, src/lib/village/desk-screens.ts), re-evaluated a few
 * times per second. `near`: the agents close to the camera, whose helpers show their labels.
 */
function useVisibleDeskWindows(placements: Map<string, VillageStationPlacement>, homedIds: Set<string>): { windows: Set<string>; near: Set<string> } {
  const { settings } = useContext(SettingsContext)
  const mode = isDeskScreensMode(settings.villageDeskScreens) ? settings.villageDeskScreens : DESK_SCREENS_DEFAULT
  const [key, setKey] = useState('|')
  const frame = useRef(0)
  const keyRef = useRef('|')
  const modeRef = useRef(mode)
  const point = useMemo(() => new THREE.Vector3(), [])
  const deskCameraPosition = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ camera }) => {
    frame.current = (frame.current + 1) % 15
    // A changed setting applies on the next frame, not up to 15 frames later.
    if (frame.current !== 0 && modeRef.current === mode) return
    modeRef.current = mode
    const [windowsKey, nearKey] = keyRef.current.split('|')
    const desks: DeskDistance[] = []
    camera.getWorldPosition(deskCameraPosition)
    for (const [id, placement] of placements) {
      point.set(...stationLocalToWorld(placement, STATION.window))
      desks.push({ id, distance: deskCameraPosition.distanceTo(point) })
    }
    let windows = pickDeskScreens(desks, DESK_SCREEN_LIMIT[mode], new Set(windowsKey ? windowsKey.split(',') : []))
    const near = pickDeskScreens(desks, NEAR_AGENTS_MAX, new Set(nearKey ? nearKey.split(',') : []))
    // Screens are web panels drawn over the 3D picture whatever their depth: one further back can cover the tag
    // and T / E / F keys of the agent the owner is near. Such a screen is hidden while he is near that agent.
    const nearbyId = useOasisStore.getState().agentEngine.nearbyAgentId
    const nearbyAt = nearbyId ? placements.get(nearbyId) : null
    if (nearbyAt && windows.length && (camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
      const cam = camera as THREE.PerspectiveCamera
      const tan = Math.tan((cam.fov * Math.PI) / 360)
      // The tag's span over the head at the chosen size (keys row at the bottom, marker at the top), as two points
      // on screen (normalized device coordinates), and its half width (the keys row is the widest piece).
      const size = getTagSettings().size
      const low = point.set(nearbyAt.anchor[0], nearbyAt.anchor[1] + 1.5, nearbyAt.anchor[2]).clone().project(cam)
      const high = point.set(nearbyAt.anchor[0], nearbyAt.anchor[1] + 1.9 + 1.45 * size, nearbyAt.anchor[2]).clone().project(cam)
      const tagDistance = camera.position.distanceTo(point.set(nearbyAt.anchor[0], nearbyAt.anchor[1] + 2, nearbyAt.anchor[2]))
      const tagHalf = (0.1 + 0.85 * size) / (Math.max(0.5, tagDistance) * tan * cam.aspect)
      windows = windows.filter(id => {
        if (id === nearbyId) return true
        const at = placements.get(id)
        if (!at) return true
        // Where the screen really floats: lifted over its own tag (deskWindowAt in VillageStation).
        point.set(...stationLocalToWorld(at, homedIds.has(id)
          ? homeWindowAt(size)
          : [STATION.window[0], deskScreenHeight(villageTagReach(id), STATION.window[1], (DESK_WINDOW_WORLD.height / 2) * Math.cos(DESK_WINDOW_TILT)), STATION.window[2]]))
        const distance = camera.position.distanceTo(point)
        const center = point.project(cam)
        if (center.z > 1) return true
        const halfW = (DESK_WINDOW_WORLD.width / 2) / (Math.max(0.5, distance) * tan * cam.aspect) + tagHalf
        const halfH = (DESK_WINDOW_WORLD.height / 2) / (Math.max(0.5, distance) * tan)
        const covers = (p: THREE.Vector3) => Math.abs(p.x - center.x) < halfW && Math.abs(p.y - center.y) < halfH
        const top = Math.max(low.y, high.y)
        const bottom = Math.min(low.y, high.y)
        return !(covers(low) || covers(high) || (Math.abs(low.x - center.x) < halfW && bottom < center.y - halfH && top > center.y + halfH))
      })
    }
    const next = `${windows.join(',')}|${near.join(',')}`
    if (next !== keyRef.current) {
      keyRef.current = next
      setKey(next)
    }
  })
  return useMemo(() => {
    const [windowsKey, nearKey] = key.split('|')
    return { windows: new Set(windowsKey ? windowsKey.split(',') : []), near: new Set(nearKey ? nearKey.split(',') : []) }
  }, [key])
}

// ─── plaza + empty state ────────────────────────────────────────────────────

/**
 * Fixed per world, never where the camera happened to look at load, so desks stay put across reloads: the world's
 * own ring spot from the homes file (the Studio's is off its stage, 1 Dec), else the spawn.
 */
function useVillageOrigin(): VillageOrigin {
  useSyncExternalStore(subscribeVillageHomes, getVillageHomesVersion, () => 0)
  const world = useOasisStore(s => s.viewingWorldId || s.activeWorldId || '')
  const worldSpawn = useOasisStore(s => s.worldSpawn)
  const onlineRole = useCollabSession(s => s.role)
  const onlineWorldId = useCollabSession(s => s.onlineWorld?.id ?? null)
  const isOnlineVisit = onlineRole === 'online' && Boolean(onlineWorldId)
  // In an Online World, never pull a local world's saved desk ring; center the village on the Online World's spawn
  // so the owner's agents arrive right beside him (e.g. on top of The Kintsugi Moon instead of at (0, 0, 3)).
  const ring = isOnlineVisit ? null : (getVillageHomesFile().rings?.[world] ?? null)
  const spawnX = isOnlineVisit ? (worldSpawn?.position?.[0] ?? null) : null
  const spawnZ = isOnlineVisit ? (worldSpawn?.position?.[2] ?? null) : null
  const spawnYaw = isOnlineVisit ? (worldSpawn?.yaw ?? null) : null
  const x = ring?.x ?? spawnX
  const z = ring?.z ?? spawnZ
  const yaw = ring?.yaw ?? spawnYaw
  return useMemo(() => resolveVillageOrigin(x === null || z === null ? null : { x, z, yaw: yaw ?? 0 }), [x, z, yaw])
}

function VillagePlaza({ empty, origin }: { empty: boolean; origin: VillageOrigin }) {
  const gl = useThree(s => s.gl)
  const connection = useOasisStore(s => s.agentEngine.connection.status)
  const terrainHeights = useOasisStore(s => s.terrainHeights)
  const worldSpawn = useOasisStore(s => s.worldSpawn)
  const groundPresetId = useOasisStore(s => s.groundPresetId)
  const groundless = groundPresetId === 'none'
  const { solidsRef, version: solidsVersion } = useVillageSolids()
  const objects = useOasisStore(s => empty ? s.spatialWebObjects : null)
  const placements = useOasisStore(s => empty ? s.placedCatalogAssets : null)
  const firstQuests = useSyncExternalStore(subscribeFirstQuests, getFirstQuests, getFirstQuests)
  const welcomeAnorakStanding = firstQuests.active && firstQuests.choice === 'steps' && !firstQuests.done.includes('talk-anorak')
  const showEmptySign = useMemo(
    () => objects !== null && !welcomeAnorakStanding && allowsPlazaSign(objects, placements),
    [objects, placements, welcomeAnorakStanding],
  )
  const center = plazaCenter({ origin })
  const y = useMemo(() => {
    const terrainY = sampleTerrainHeightAt(terrainHeights, center.x, center.z)
    const hintY = initialAgentHintY(worldSpawn, terrainY, groundPresetId)
    return resolveAgentSurfaceY(solidsRef.current, center.x, center.z, hintY, terrainY, true, groundless)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [terrainHeights, center.x, center.z, worldSpawn, groundPresetId, groundless, solidsVersion])
  useEffect(() => {
    setVillagePlaza([center.x, y, center.z])
    return () => setVillagePlaza(null)
  }, [center.x, center.z, y])
  return (
    <group position={[center.x, y, center.z]}>
      {/* On this computer ConnectionWarning already reports an outage and offers Retry. */}
      {showEmptySign && (connection === 'open' || openedOnAnotherDevice()) && (
        // A sign standing in the world, not a page element over it (the owner's install film, 4 Dec 08:11: "an ugly HTML
        // that draws over all the rest of the scene"; PlazaSign3D.tsx). Not in the Studio, where it means nothing. 3.4 m
        // up, above the newcomer's line of sight to the first quest's ring of light (Hustler's still, 3 Dec).
        connection === 'open' ? (
          <PlazaSign3D
            position={[0, 3.4, 0]}
            title="The village is empty"
            button={{ label: 'Summon a guide', onPress: () => { void summonGuideOrShowHow(sentence => showNotice(sentence, 'error'), gl.xr.isPresenting).then(came => { if (came && getFirstQuests().welcoming) startFreePlay() }) } }}
            lines={[
              { text: GUIDE_INVITE_LINE, size: 0.095 },
              { text: 'Open Agents to bring in your own session.', size: 0.085, opacity: 0.6 },
            ]}
          />
        ) : (
          <PlazaSign3D
            position={[0, 3.4, 0]}
            title={OTHER_DEVICE_TITLE}
            titleColor="#fde68a"
            lines={[{ text: OTHER_DEVICE_LINE, size: 0.095 }]}
          />
        )
      )}
    </group>
  )
}

// ─── camera rig ─────────────────────────────────────────────────────────────

/** No agent framing puts the camera further than this from the agent's station. */
const FOCUS_GOAL_MAX_M = 60

/** Frames the focused agent next to the 2D session panel while the village owns agent-focus. */
function VillageCameraRig() {
  const { solidsRef, version } = useVillageSolids()
  const framing = useRef<{ key: string; room: number; pose: FocusPose } | null>(null)
  const camera = useThree(s => s.camera)
  const size = useThree(s => s.size)
  const flight = useRef<{ key: string; from: THREE.Vector3; fromQuat: THREE.Quaternion; elapsed: number } | null>(null)
  const goal = useMemo(() => ({ position: new THREE.Vector3(), target: new THREE.Vector3(), quaternion: new THREE.Quaternion(), matrix: new THREE.Matrix4() }), [])

  useEffect(() => {
    registerVillageCamera(camera)
    return () => registerVillageCamera(null)
  }, [camera])
  useEffect(() => () => setInTheWay(null), [])

  useFrame(({ camera: cam, gl }, delta) => {
    if (gl.xr.isPresenting) { flight.current = null; framing.current = null; setInTheWay(null); return }
    const store = useOasisStore.getState()
    const agentId = store.agentEngine.focusedAgentId
    const inputState = useInputManager.getState().inputState
    if (!agentId || !isFocusInputState(inputState) || store.focusedAgentWindowId || store.focusedImageId) {
      flight.current = null
      framing.current = null
      setInTheWay(null)
      return
    }
    const station = getVillageStation(agentId)
    if (!station) { setInTheWay(null); return }
    const perspective = cam as THREE.PerspectiveCamera
    const onScreen = getVillageScreen() === agentId
    const aspect = size.width / Math.max(1, size.height)
    const panel = getSessionPanelGeometry(size.width, size.height)
    // F: at the avatar's eye height, its face in the left quarter, its screen in the rest (faceScreenLayout).
    const screen = onScreen ? faceScreenLayout({ faceHeight: getVillageFaceHeight(agentId), fov: perspective.fov || 50, aspect, minLeftShare: BOTTOM_LEFT_HUD_PX / Math.max(1, size.width) }) : null
    let pose: FocusPose
    if (screen) {
      framing.current = null
      pose = { position: stationLocalToWorld(station, screen.camera), target: stationLocalToWorld(station, screen.target) }
    } else {
      // Only resample on a new framing or a change to the room, never along the flight.
      const key = [agentId, ...station.anchor, station.rotationY, perspective.fov, aspect, panel.side, panel.fraction].join(':')
      let framed = framing.current?.key === key ? framing.current : null
      if (framed?.room !== version) {
        const view = talkView({
          anchor: station.anchor, rotationY: station.rotationY, fov: perspective.fov || 50,
          aspect, panel: panel.side, panelFraction: panel.fraction,
          menuEdge: (2 * MENU_RAIL_PX) / Math.max(1, size.width) - 1,
          name: tagText(store.agentEngine.agents[agentId]?.name ?? ''), tagSize: getTagSettings().size,
        }, getPlayerAvatarPose()?.position, getVillageFaceHeight(agentId), solidsRef.current)
        // The room changed during the talk: fly to the new place instead of jumping there in one frame.
        if (framed && lensMoved(framed.pose, view)) flight.current = null
        framed = framing.current = { key, room: version, pose: view }
      }
      pose = framed.pose
    }
    // A framing far from the agent is a bad measure (a stray box under a body once put the F camera 5 km out and
    // flew it back for seconds, 21 Nov): keep the camera where it is rather than follow it.
    const fromStation = Math.hypot(pose.position[0] - station.anchor[0], pose.position[1] - station.anchor[1], pose.position[2] - station.anchor[2])
    if (!Number.isFinite(fromStation) || fromStation > FOCUS_GOAL_MAX_M) return
    goal.position.set(...pose.position)
    goal.target.set(...pose.target)
    // Whoever stands before it, seen from where the camera ends up: his own body too.
    const others = Object.entries(getVillageAnchors()).filter(([id]) => id !== agentId)
    const own = getPlayerAvatarPose()?.position
    if (own) others.push([OWN_BODY, own])
    setInTheWay(bodiesInTheWay(pose.position, station.anchor, others, getInTheWay()))
    goal.matrix.lookAt(goal.position, goal.target, cam.up)
    goal.quaternion.setFromRotationMatrix(goal.matrix)
    const key = `${agentId}:${onScreen ? 'screen' : 'panel'}`
    if (!flight.current || flight.current.key !== key) {
      flight.current = { key, from: cam.position.clone(), fromQuat: cam.quaternion.clone(), elapsed: 0 }
      // This frame's delta passed before the flight began. After a stall (something heavy was just built) it
      // would carry the lens a third of the way in one frame.
      delta = 0
    }
    // Its own time, from the frames' delta: R3F's clock restarts at 0 whenever the frameloop changes (Away mode
    // rests and wakes, Alt-Tab hides the window), and a start time read from that clock made t hugely negative:
    // the cubic ease exploded and lerp/slerp flung the camera millions of metres out, tumbling back for minutes
    // (the owner's spin, six reports; caught by the camera black box at VillageWorld lerpVectors, 21 Nov).
    flight.current.elapsed += Math.min(Math.max(delta, 0), 0.1)
    const t = Math.min(1, Math.max(0, flight.current.elapsed / 0.9))
    const ease = 1 - Math.pow(1 - t, 3)
    cam.position.lerpVectors(flight.current.from, goal.position, ease)
    cam.quaternion.slerpQuaternions(flight.current.fromQuat, goal.quaternion, ease)
  })

  return null
}

// ─── the layer ──────────────────────────────────────────────────────────────

export function VillageWorld() {
  // Agents cast their world changes: watches their tool calls (village-cast.ts).
  useVillageCastWatcher()
  // Re-render the layout only when the roster's identity changes, not on every event.
  const rosterKey = useOasisStore(s => s.agentEngine.order
    .map(id => {
      const agent = s.agentEngine.agents[id]
      // With its identity (3 Dec: the ASI Piller on a new session was seated, dressed and housed under it, as a slime).
      return agent ? `${id}\u0001${agent.name}\u0001${agent.sessionId || ''}\u0001${agent.identity || ''}` : ''
    })
    .filter(Boolean)
    .join('\u0002'))
  const terrainHeights = useOasisStore(s => s.terrainHeights)
  const worldSpawn = useOasisStore(s => s.worldSpawn)
  const groundPresetId = useOasisStore(s => s.groundPresetId)
  const groundless = groundPresetId === 'none'
  const playerBody = useOasisStore(s => s.avatar3dUrl)
  const worldBodiesKey = useOasisStore(s => s.placedAgentAvatars.map(avatar => avatar.avatar3dUrl || '').join('|'))
  const pool = useBodyPool()
  const origin = useVillageOrigin()
  // Shared once-per-frame worldSolidIndex query for all village agents, plaza, summon circles, and skill tree.
  // Triggers a React re-seat only when the index reference itself changes (world switch, model BVH ready, transform edit).
  const solidsRef = useRef<SolidIndex | null>(null)
  const [solidsVersion, setSolidsVersion] = useState(0)
  useFrame(({ scene }) => {
    const next = queryAgentWorldSolids(scene)
    if (next !== solidsRef.current) {
      solidsRef.current = next
      setVillageSolidsSnapshot(next)
      setSolidsVersion(v => v + 1)
    }
  })
  useEffect(() => () => { setVillageSolidsSnapshot(null) }, [])
  const solidsCtx = useMemo(() => ({ solidsRef, version: solidsVersion }), [solidsVersion])
  // A stage world ("The Council", lib/village/village-stage.ts): nobody but a Council's cast, and no desks,
  // plaza, mission wall, skill tree or helpers. The cast comes and goes with the Council (village-council.ts).
  const onlineRole = useCollabSession(s => s.role)
  const onlineWorldId = useCollabSession(s => s.onlineWorld?.id ?? null)
  const onlineWorldIn = useCollabSession(s => s.onlineWorldIn)
  const onlineIsHost = useCollabSession(s => s.onlineIsHost)
  const onlineAgentsRoomCap = useCollabSession(s => s.onlineAgentsRoomCap)
  const onlineEpoch = useCollabSession(s => s.epoch)
  const isOnlineVisit = onlineRole === 'online' && Boolean(onlineWorldId)
  const localStage = useOasisStore(s => isStageWorldName(s.worldRegistry.find(world => world.id === (s.viewingWorldId || s.activeWorldId))?.name))
  const stage = isOnlineVisit ? false : localStage
  useSyncExternalStore(subscribeCouncil, getCouncilVersion, () => 0)
  // Homes (village-homes.ts): an agent with one in this world stands there, without a desk, instead of on the ring.
  // Online Worlds keep homes and calls under a stable `online:<worldId>` key (so an agent's spot persists across
  // visits), while stationary height / free-spot caches use a per-visit key so reloads never reuse stale surfaces.
  useVillageHomesSync()
  const localWorldId = useOasisStore(s => s.viewingWorldId || s.activeWorldId || null)
  const homeWorldKey = isOnlineVisit && onlineWorldId ? onlineVillageWorldId(onlineWorldId) : localWorldId
  const onlineVisitKey = isOnlineVisit && onlineWorldId ? `online:${onlineWorldId}:${onlineEpoch}` : null
  const onlineVisitArrived = useSyncExternalStore(
    subscribeOnlineVisitArrival,
    () => (onlineVisitKey ? Boolean(getOnlineVisitArrivalPose(onlineVisitKey)) : false),
    () => false,
  )
  const worldId = isOnlineVisit
    ? `online:${onlineWorldId}:${onlineEpoch}:${onlineWorldIn ? 'in' : 'wait'}`
    : localWorldId
  useSyncExternalStore(subscribeVillageHomes, getVillageHomesVersion, () => 0)
  const castKey = stage ? [...getStageCast()].map(([id, at]) => `${id}\u0001${at.x.toFixed(2)}\u0001${at.z.toFixed(2)}\u0001${at.yaw.toFixed(4)}`).join('\u0002') : ''

  const roster = useMemo<VillageRosterAgent[]>(() => (rosterKey ? rosterKey.split('\u0002').map(item => {
    const [id, name, sessionId, identity] = item.split('\u0001')
    return { id, name, sessionId: sessionId || null, identity: identity || null }
  }) : []), [rosterKey])

  // Desks and bodies are remembered per session (village-memory.ts): a reload, a newcomer or a world
  // switch moves and re-dresses nobody. A body picked in the agent panel bumps memoryVersion.
  const memoryVersion = useSyncExternalStore(subscribeVillageMemory, getVillageMemoryVersion, () => 0)
  const village = useMemo(() => {
    const exclude = [playerBody || '', ...worldBodiesKey.split('|')]
      .filter((path): path is string => Boolean(path))
      .map(path => path.replace(/[?#].*$/, ''))
    const now = Date.now()
    const seen = rememberVillageAgents(roster, getVillageMemory(), now)
    const seated = assignVillageSeats(roster, seen, now)
    const dressed = assignVillageAvatars(roster, pool, exclude, seated.memory, now)
    return { seats: seated.seats, avatars: dressed.avatars, memory: dressed.memory }
  }, [roster, pool, playerBody, worldBodiesKey, memoryVersion])
  useEffect(() => {
    saveVillageMemory(village.memory)
  }, [village])
  const avatars = village.avatars
  const seatsKey = roster.map(agent => `${agent.id}:${village.seats[agent.id] ?? 0}`).join('|')
  const homesKey = stage ? '' : roster.map(agent => {
    const home = getVillageHome(homeWorldKey, agent.identity || agent.sessionId || agent.id)
    return home ? `${agent.id}\u0001${home.x}\u0001${home.z}\u0001${home.yaw}\u0001${typeof home.y === 'number' && Number.isFinite(home.y) ? home.y : ''}` : ''
  }).filter(Boolean).join('\u0002')
  const callWorldId = homeWorldKey
  const callsKey = stage || !callWorldId ? '' : roster.map(agent => {
    const key = agent.identity || agent.sessionId || agent.id
    if (getVillageHomesFile().calls[key] !== callWorldId) return ''
    const temp = getTemporaryCallSpot(callWorldId, key)
    return temp ? `${agent.id}:t:${temp.at ?? 0}` : `${agent.id}:c`
  }).filter(Boolean).join(',')

  // Remember settled stationary Y per (world, key, x, z) so a later model/crate load in the same
  // world never re-seats an already-landed stationary agent upward onto a roof or tree above it.
  const settledHeightsRef = useRef<{ world: string; heights: Map<string, number> }>({ world: '', heights: new Map() })
  // Cache resolved free standing spots per (world, key, targetXZ) so dragging an object (which bumps
  // solidsVersion up to 4x/s) reuses valid spots in O(1) instead of repeating full ring searches.
  const freeSpotCacheRef = useRef<{ world: string; spots: Map<string, { x: number; y: number; z: number; found: boolean; at: number }> }>({
    world: '',
    spots: new Map(),
  })
  // Preserve already-placed non-homed online stations within the same visit so walking 20 m when
  // another agent arrives does not teleport an idle agent across the world (Merge Kid 5176).
  const onlineNearSpotsRef = useRef<{ world: string; spots: Map<string, { x: number; y: number; z: number; yaw: number }> }>({
    world: '',
    spots: new Map(),
  })
  const [onlineRetryTick, setOnlineRetryTick] = useState(0)
  const prevStationByIdRef = useRef<Map<string, VillageStationPlacement>>(new Map())
  const stableStation = (id: string, next: VillageStationPlacement): VillageStationPlacement => {
    const prev = prevStationByIdRef.current.get(id)
    if (
      prev
      && prev.position[0] === next.position[0]
      && prev.position[1] === next.position[1]
      && prev.position[2] === next.position[2]
      && prev.anchor[0] === next.anchor[0]
      && prev.anchor[1] === next.anchor[1]
      && prev.anchor[2] === next.anchor[2]
      && prev.rotationY === next.rotationY
    ) {
      return prev
    }
    prevStationByIdRef.current.set(id, next)
    return next
  }
  const resolveStationaryFloor = (key: string, x: number, z: number, solids: SolidIndex | null, savedY?: number): number => {
    const worldKey = String(worldId || '')
    if (settledHeightsRef.current.world !== worldKey) {
      settledHeightsRef.current = { world: worldKey, heights: new Map() }
    }
    const hasSavedY = typeof savedY === 'number' && Number.isFinite(savedY)
    const spotKey = `${key}|${x.toFixed(2)},${z.toFixed(2)}|${hasSavedY ? savedY.toFixed(2) : ''}`
    const terrainY = sampleTerrainHeightAt(terrainHeights, x, z)
    const prevSettled = settledHeightsRef.current.heights.get(spotKey)
    const refY = prevSettled !== undefined ? prevSettled : (hasSavedY ? savedY : initialAgentHintY(worldSpawn, terrainY, groundPresetId))
    const floorReady = Boolean(solids && !solids.loading && (!requiresGroundlessSolidFloor(solids, terrainY, refY) || solids.surfaces || hasCarryingBaseTerrain(solids)))
    if (prevSettled !== undefined) {
      const y = resolveAgentSurfaceY(solids, x, z, prevSettled, terrainY, false, groundless)
      if (floorReady) settledHeightsRef.current.heights.set(spotKey, y)
      return y
    }
    const hintY = hasSavedY ? savedY : initialAgentHintY(worldSpawn, terrainY, groundPresetId)
    const y = resolveAgentSurfaceY(solids, x, z, hintY, terrainY, true, groundless)
    if (floorReady) settledHeightsRef.current.heights.set(spotKey, y)
    return y
  }

  const placements = useMemo(() => {
    const map = new Map<string, VillageStationPlacement>()
    const solids = solidsRef.current
    if (stage) {
      // Its place on the stage: out of the dark behind its spot on the circle, facing the fire.
      for (const entry of castKey ? castKey.split('\u0002') : []) {
        const [id, x, z, yaw] = entry.split('\u0001')
        const nx = Number(x)
        const nz = Number(z)
        const ground = resolveStationaryFloor(`stage:${id}`, nx, nz, solids)
        map.set(id, stableStation(`stage:${id}`, stationAtAnchor([nx, ground, nz], Number(yaw))))
      }
      return map
    }
    for (const entry of seatsKey ? seatsKey.split('|') : []) {
      const split = entry.lastIndexOf(':')
      const id = entry.slice(0, split)
      const slot = villageSeatStation(Number(entry.slice(split + 1)), { origin })
      const baseStation = { position: [slot.position[0], 0, slot.position[2]] as Vec3, rotationY: slot.rotationY }
      const anchorXZ = stationLocalToWorld(baseStation, STATION.avatar)
      const ground = resolveStationaryFloor(`seat:${id}`, anchorXZ[0], anchorXZ[2], solids)
      const station = { position: [slot.position[0], ground, slot.position[2]] as Vec3, rotationY: slot.rotationY }
      const anchor = stationLocalToWorld(station, STATION.avatar)
      map.set(id, stableStation(`seat:${id}`, { ...station, anchor }))
    }
    return map
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, castKey, seatsKey, terrainHeights, origin, worldSpawn, groundPresetId, groundless, worldId, solidsVersion])
  // The ring as seated, with the homed ones moved to their homes (the mission wall stays with the ring).
  // Agents in another world (village-worlds.ts): not here at all, so nothing looks for them in this world.
  const worldsVersion = useVillageWorldsVersion()
  const onlineSelection = useMemo(() => {
    if (!isOnlineVisit || !onlineWorldId || !onlineWorldIn) return null
    return resolveOnlineAgentsForWorld(onlineWorldId, onlineIsHost, onlineAgentsRoomCap)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnlineVisit, onlineWorldId, onlineWorldIn, onlineIsHost, onlineAgentsRoomCap, rosterKey, worldsVersion])
  const lastStayedNoticeRef = useRef<string>('')
  useEffect(() => {
    if (!isOnlineVisit || !onlineWorldIn || !onlineSelection) {
      lastStayedNoticeRef.current = ''
      return
    }
    const line = formatStayedHomeLine(onlineSelection.stayedHome)
    if (!line) {
      lastStayedNoticeRef.current = ''
      return
    }
    const noticeKey = `${onlineEpoch}:${line}`
    if (lastStayedNoticeRef.current === noticeKey) return
    lastStayedNoticeRef.current = noticeKey
    showNotice(line, 'info')
  }, [isOnlineVisit, onlineWorldIn, onlineSelection, onlineEpoch])
  const awayKey = useMemo(() => {
    if (stage) return ''
    if (isOnlineVisit) {
      if (!onlineWorldIn || !onlineSelection) return roster.map(agent => agent.id).join(',')
      const arrived = new Set(onlineSelection.arrivedIds)
      return roster.filter(agent => !arrived.has(agent.id)).map(agent => agent.id).join(',')
    }
    return roster.filter(agent => !isVillageAgentHere(agent.id)).map(agent => agent.id).join(',')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, isOnlineVisit, onlineWorldIn, onlineSelection, roster, worldsVersion])
  const homed = useMemo(() => {
    const ids = new Set<string>()
    // ids also includes temporary "Call here" placements. Only a settled home can greet.
    const atHome = new Set<string>()
    const map = new Map(placements)
    const solids = solidsRef.current
    const canResolveFree = Boolean(solids && (!solids.loading || solids.surfaces || hasCarryingBaseTerrain(solids)))
    const terrainYAt = (x: number, z: number) => sampleTerrainHeightAt(terrainHeights, x, z)
    const spawnFallback = worldSpawn?.position
      ? { x: worldSpawn.position[0], z: worldSpawn.position[2], y: worldSpawn.position[1] }
      : null
    for (const id of awayKey ? awayKey.split(',') : []) map.delete(id)

    // Track claimed spots across agents actually present in this world so no two share the same spot,
    // and any agent that loaded inside masonry/stone is freed to the nearest clear standing place.
    const claimed: Array<{ x: number; z: number; minGap?: number }> = []
    const worldKeyNow = String(worldId || '')
    if (freeSpotCacheRef.current.world !== worldKeyNow) {
      freeSpotCacheRef.current = { world: worldKeyNow, spots: new Map() }
    }
    const spotCache = freeSpotCacheRef.current.spots
    const nowMs = Date.now()
    const resolveCachedFree = (
      cacheKey: string,
      tx: number,
      tz: number,
      refY: number,
      minGap: number,
      angleBias: number,
      anchor: { x: number; z: number; y?: number } | null = null,
      extraOccupied?: ReadonlyArray<{ x: number; z: number; minGap?: number }>,
      checkOwnSpot = true,
    ): { x: number; y: number; z: number; found: boolean } => {
      if (!solids || !canResolveFree) return { x: tx, y: refY, z: tz, found: false }
      const occ = extraOccupied && extraOccupied.length > 0 ? [...claimed, ...extraOccupied] : claimed
      const cached = spotCache.get(cacheKey)
      if (cached) {
        if (cached.found) {
          // If the agent was previously shifted aside because an object was dragged onto its own spot,
          // check whether its own spot (tx, tz) is clear again before reusing the shifted cache.
          const shifted = checkOwnSpot && Math.hypot(cached.x - tx, cached.z - tz) > 1e-3
          if (shifted) {
            const ownOverlaps = occ.some(c => {
              const g = c.minGap ?? minGap
              return (tx - c.x) ** 2 + (tz - c.z) ** 2 < g * g
            })
            if (!ownOverlaps) {
              const oty = terrainYAt(tx, tz)
              const ownEv = evaluateStandingFloor(solids, tx, tz, refY, oty)
              if (ownEv && !ownEv.lifted) {
                spotCache.set(cacheKey, { x: tx, y: ownEv.y, z: tz, found: true, at: nowMs })
                return { x: tx, y: ownEv.y, z: tz, found: true }
              }
            }
          }
          const overlapsClaimed = claimed.some(c => {
            const g = c.minGap ?? minGap
            return (cached.x - c.x) ** 2 + (cached.z - c.z) ** 2 < g * g
          })
          if (!overlapsClaimed) {
            const cty = terrainYAt(cached.x, cached.z)
            const cy = resolveAgentSurfaceY(solids, cached.x, cached.z, cached.y, cty, false, groundless)
            const hasFloor = !requiresGroundlessSolidFloor(solids, cty, cached.y) || (supportFloorAt(solids, cached.x, cached.z, cy, cty) !== null)
            if (hasFloor && Math.abs(cy - cached.y) <= 0.25 && standingClear(solids, cached.x, cached.z, cy)) {
              cached.y = cy
              return { x: cached.x, y: cy, z: cached.z, found: true }
            }
          }
        } else if (nowMs - cached.at < 2000) {
          // Throttle failed retries while an unrelated object is actively dragged across frames.
          return { x: tx, y: refY, z: tz, found: false }
        }
      }
      const res = findFreeStandingSpot({
        solids,
        x: tx,
        z: tz,
        refY,
        terrainYAt,
        anchor,
        fallbackAnchor: anchor || solids.loading ? null : spawnFallback,
        occupied: occ,
        minGap,
        angleBias,
      })
      spotCache.set(cacheKey, { x: res.x, y: res.y, z: res.z, found: res.found, at: nowMs })
      return { x: res.x, y: res.y, z: res.z, found: res.found }
    }

    // Priority order for agents in this world:
    // 1. Active temporary "Call here" spot (while called, without overwriting any saved home).
    // 2. Explicit saved home (summoned agents, homed agents, or a home edited while called).
    // 3. Called into this world with neither a temporary spot nor a saved home -> free spot near player.
    // 4. Default ring seat / stage.
    const homesCalls = getVillageHomesFile().calls
    const keyById = new Map(roster.map(a => [a.id, a.identity || a.sessionId || a.id]))
    const calledIds = new Set<string>()
    if (!stage && callWorldId) {
      for (const id of map.keys()) {
        const key = keyById.get(id) || id
        if (homesCalls[key] === callWorldId) calledIds.add(id)
      }
    }
    for (const ck of spotCache.keys()) {
      if (ck.startsWith('call:') && !calledIds.has(ck.slice(5))) spotCache.delete(ck)
    }
    // In an Online World, share one retained destination-arrival marker (tagged with world + visit epoch
    // by PlayerAvatar's spawn effect) across both Pass 3 (called) and Pass 4 (non-homed arriving agents).
    // Before arrival is marked, only destination spawnFallback is used — never the previous world's pose (Merge Kid 5179).
    const confirmedOnlinePose = isOnlineVisit && onlineVisitKey ? getOnlineVisitArrivalPose(onlineVisitKey) : null

    const livePose = calledIds.size > 0 ? (isOnlineVisit ? confirmedOnlinePose : getPlayerAvatarPose()) : null
    const callAnchorPos = livePose
      ? { x: livePose.position[0], z: livePose.position[2], y: livePose.position[1] }
      : spawnFallback
    const callForward: [number, number, number] = livePose
      ? [livePose.forward[0], livePose.forward[1], livePose.forward[2]]
      : [Math.sin(worldSpawn?.yaw ?? 0), 0, Math.cos(worldSpawn?.yaw ?? 0)]
    const defaultCallPreferred = callAnchorPos ? spotInFront([callAnchorPos.x, callAnchorPos.y, callAnchorPos.z], callForward) : null

    // 1. Called agents with an explicit temporary "Call here" spot (session-scoped).
    if (calledIds.size > 0 && callWorldId) {
      for (const id of calledIds) {
        const key = keyById.get(id) || id
        const pending = getTemporaryCallSpot(callWorldId, key)
        if (!pending) continue
        const prefY = pending.y ?? callAnchorPos?.y ?? (groundless ? undefined : terrainYAt(pending.x, pending.z))
        if (prefY === undefined) continue
        const ck = `call:${id}`
        const free = canResolveFree
          ? resolveCachedFree(
              ck,
              pending.x,
              pending.z,
              prefY,
              AGENT_SPOT_MIN_GAP,
              (agentSeed(id) % 16) * (Math.PI / 8),
              null,
              undefined,
              false,
            )
          : { x: pending.x, y: prefY, z: pending.z, found: false }
        if (canResolveFree && !free.found) continue
        const fx = free.found ? free.x : pending.x
        const fy = free.found ? free.y : prefY
        const fz = free.found ? free.z : pending.z
        const prevCall = prevStationByIdRef.current.get(ck)
        const sameCallSpot = prevCall
          && Math.hypot(fx - prevCall.anchor[0], fz - prevCall.anchor[2]) <= 1e-4
        const yaw = sameCallSpot ? prevCall.rotationY : pending.yaw
        claimed.push({ x: fx, z: fz })
        map.set(id, stableStation(ck, stationAtAnchor([fx, fy, fz], yaw)))
        ids.add(id)
      }
    }

    // 2. Saved homes (summoned agents, homed agents, or an explicit home saved while called).
    for (const entry of homesKey ? homesKey.split('\u0002') : []) {
      const [id, x, z, yaw, yStr] = entry.split('\u0001')
      if (!map.has(id) || ids.has(id)) continue
      const nx = Number(x)
      const nz = Number(z)
      const savedY = yStr !== '' && yStr !== undefined && Number.isFinite(Number(yStr)) ? Number(yStr) : undefined
      const ground = resolveStationaryFloor(`home:${id}`, nx, nz, solids, savedY)
      let fx = nx, fy = ground, fz = nz
      if (canResolveFree) {
        const ck = `home:${id}|${nx.toFixed(2)},${nz.toFixed(2)}|${savedY !== undefined ? savedY.toFixed(2) : ''}`
        const free = resolveCachedFree(ck, nx, nz, savedY ?? ground, 0.85, (agentSeed(id) % 16) * (Math.PI / 8))
        if (free.found) { fx = free.x; fy = free.y; fz = free.z }
      }
      claimed.push({ x: fx, z: fz })
      map.set(id, stableStation(`home:${id}`, stationAtAnchor([fx, fy, fz], Number(yaw))))
      ids.add(id)
      atHome.add(id)
    }

    // 3. Called agents with neither a temporary spot nor a saved home (e.g. direct /api/village/homes action="call"):
    // place them on a free standing spot near the player instead of a far-off default ring seat.
    if (calledIds.size > 0 && worldId && callAnchorPos && defaultCallPreferred) {
      for (const id of calledIds) {
        if (ids.has(id)) continue
        const ck = `call:${id}`
        const free = canResolveFree
          ? resolveCachedFree(
              ck,
              defaultCallPreferred.x,
              defaultCallPreferred.z,
              callAnchorPos.y,
              AGENT_SPOT_MIN_GAP,
              (agentSeed(id) % 16) * (Math.PI / 8),
              callAnchorPos,
              [{ x: callAnchorPos.x, z: callAnchorPos.z, minGap: AGENT_SPOT_MIN_GAP }],
              false,
            )
          : { x: defaultCallPreferred.x, y: callAnchorPos.y, z: defaultCallPreferred.z, found: false }
        if (canResolveFree && !free.found) continue
        const fx = free.found ? free.x : defaultCallPreferred.x
        const fy = free.found ? free.y : callAnchorPos.y
        const fz = free.found ? free.z : defaultCallPreferred.z
        const prevCall = prevStationByIdRef.current.get(ck)
        const sameCallSpot = prevCall
          && Math.hypot(fx - prevCall.anchor[0], fz - prevCall.anchor[2]) <= 1e-4
        const yaw = sameCallSpot ? prevCall.rotationY : Math.atan2(callAnchorPos.x - fx, callAnchorPos.z - fz)
        claimed.push({ x: fx, z: fz })
        map.set(id, stableStation(ck, stationAtAnchor([fx, fy, fz], yaw)))
        ids.add(id)
      }
    }

    // 4. Remaining present agents (ring seats / stage, or near-player arc for non-homed agents in Online Worlds):
    // ensure clear floor, headroom, no wall overlap, and no collision with homed or earlier seated agents.
    let deferredOnline = false
    if (isOnlineVisit) {
      if (onlineNearSpotsRef.current.world !== worldKeyNow) {
        onlineNearSpotsRef.current = { world: worldKeyNow, spots: new Map() }
      }
      const onlineNearSpots = onlineNearSpotsRef.current.spots
      for (const cachedId of [...onlineNearSpots.keys()]) {
        if (!map.has(cachedId) || ids.has(cachedId)) onlineNearSpots.delete(cachedId)
      }
      const placedOnline = new Set<string>()
      // Pass A: keep valid idle online stations where they already stand during this visit.
      for (const [id] of map) {
        if (ids.has(id)) continue
        const saved = onlineNearSpots.get(id)
        if (!saved) continue
        const overlapsClaimed = claimed.some(c => {
          const g = c.minGap ?? AGENT_SPOT_MIN_GAP
          return (saved.x - c.x) ** 2 + (saved.z - c.z) ** 2 < g * g
        })
        if (overlapsClaimed) {
          onlineNearSpots.delete(id)
          continue
        }
        if (canResolveFree && solids) {
          const ty = terrainYAt(saved.x, saved.z)
          const sy = resolveAgentSurfaceY(solids, saved.x, saved.z, saved.y, ty, false, groundless)
          const hasFloor = !requiresGroundlessSolidFloor(solids, ty, saved.y) || supportFloorAt(solids, saved.x, saved.z, sy, ty) !== null
          if (!hasFloor || Math.abs(sy - saved.y) > 0.25 || !standingClear(solids, saved.x, saved.z, sy)) {
            onlineNearSpots.delete(id)
            continue
          }
          saved.y = sy
        }
        claimed.push({ x: saved.x, z: saved.z })
        map.set(id, stableStation(`online-near:${id}`, stationAtAnchor([saved.x, saved.y, saved.z], saved.yaw)))
        placedOnline.add(id)
      }
      // Pass B: place newly arriving non-homed agents near the confirmed visit pose or destination spawn;
      // defer any arrival when neither is ready or when no supported floor spot exists.
      const baseAnchor = confirmedOnlinePose
        ? { x: confirmedOnlinePose.position[0], y: confirmedOnlinePose.position[1], z: confirmedOnlinePose.position[2] }
        : spawnFallback
      const baseYaw = confirmedOnlinePose ? confirmedOnlinePose.yaw : (worldSpawn?.yaw ?? 0)
      let onlineIdx = placedOnline.size
      for (const id of [...map.keys()]) {
        if (ids.has(id) || placedOnline.has(id)) continue
        if (!baseAnchor || (groundless && !canResolveFree)) {
          map.delete(id)
          deferredOnline = true
          continue
        }
        const spread = (onlineIdx % 2 === 0 ? 1 : -1) * Math.ceil((onlineIdx + 1) / 2) * 0.52
        const radius = 2.4 + Math.floor(onlineIdx / 5) * 1.15
        const angle = baseYaw + Math.PI + spread
        const tx = baseAnchor.x + Math.sin(angle) * radius
        const tz = baseAnchor.z + Math.cos(angle) * radius
        const ty = resolveStationaryFloor(`online-near:${id}`, tx, tz, solids, baseAnchor.y)
        let fx = tx, fy = ty, fz = tz
        if (canResolveFree) {
          const ck = `online-near:${id}|${tx.toFixed(1)},${tz.toFixed(1)}`
          const free = resolveCachedFree(
            ck, tx, tz, ty, AGENT_SPOT_MIN_GAP,
            (agentSeed(id) % 16) * (Math.PI / 8),
            baseAnchor,
            [{ x: baseAnchor.x, z: baseAnchor.z, minGap: 1.5 }],
          )
          if (!free.found) {
            map.delete(id)
            deferredOnline = true
            continue
          }
          fx = free.x; fy = free.y; fz = free.z
        }
        const yaw = Math.atan2(baseAnchor.x - fx, baseAnchor.z - fz)
        onlineNearSpots.set(id, { x: fx, y: fy, z: fz, yaw })
        claimed.push({ x: fx, z: fz })
        map.set(id, stableStation(`online-near:${id}`, stationAtAnchor([fx, fy, fz], yaw)))
        onlineIdx += 1
      }
    } else if (canResolveFree) {
      for (const [id, station] of map) {
        if (ids.has(id)) continue
        const ax = station.anchor[0], ay = station.anchor[1], az = station.anchor[2]
        const ck = `${stage ? 'stage' : 'seat'}:${id}|${ax.toFixed(2)},${az.toFixed(2)}`
        const free = resolveCachedFree(ck, ax, az, ay, AGENT_SPOT_MIN_GAP, (agentSeed(id) % 16) * (Math.PI / 8))
        const fx = free.found ? free.x : ax
        const fy = free.found ? free.y : ay
        const fz = free.found ? free.z : az
        claimed.push({ x: fx, z: fz })
        if (free.found && (Math.abs(fx - ax) > 1e-4 || Math.abs(fy - ay) > 1e-4 || Math.abs(fz - az) > 1e-4)) {
          const dx = fx - ax
          const dz = fz - az
          const shifted: VillageStationPlacement = {
            position: [station.position[0] + dx, fy, station.position[2] + dz],
            rotationY: station.rotationY,
            anchor: [fx, fy, fz],
          }
          map.set(id, stableStation(`${stage ? 'stage' : 'seat'}:${id}`, shifted))
        }
      }
    }

    return { ids, atHome, placements: map, hasDeferredOnline: deferredOnline }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placements, homesKey, callsKey, terrainHeights, awayKey, worldSpawn, groundPresetId, groundless, worldId, callWorldId, solidsVersion, stage, isOnlineVisit, onlineVisitKey, onlineVisitArrived, onlineRetryTick])

  // Retry deferred online arrivals when the player moves to a wider area after destination arrival,
  // preserving every station already placed (Merge Kid 5177/5179).
  useEffect(() => {
    if (!isOnlineVisit || !onlineWorldIn || !onlineVisitArrived || !homed.hasDeferredOnline || !onlineVisitKey) return
    const initial = getOnlineVisitArrivalPose(onlineVisitKey)
    let lastPos: [number, number, number] | null = initial ? [...initial.position] : null
    const check = () => {
      const cur = getOnlineVisitArrivalPose(onlineVisitKey)
      const moved = Boolean(
        cur
        && (!lastPos
          || Math.hypot(cur.position[0] - lastPos[0], cur.position[2] - lastPos[2]) >= 1.0
          || Math.abs(cur.position[1] - lastPos[1]) >= 0.5),
      )
      if (moved) {
        lastPos = cur ? [...cur.position] : null
        setOnlineRetryTick(t => t + 1)
      }
    }
    const unsubTeleport = subscribePlayerAvatarTeleport(pose => {
      lastPos = [...pose.position]
      setOnlineRetryTick(t => t + 1)
    })
    const timer = window.setInterval(check, 300)
    return () => {
      unsubTeleport()
      window.clearInterval(timer)
    }
  }, [isOnlineVisit, onlineWorldIn, onlineVisitArrived, homed.hasDeferredOnline, onlineVisitKey])

  // Prune stale temporary "Call here" spots only after a real homes file has loaded from the server
  // (never inside the placement memo, before /api/village/homes arrives on reload, or while a call is in flight).
  const homesLoaded = hasVillageHomesLoaded()
  useEffect(() => {
    if (!homesLoaded || !callWorldId) return
    const calls = getVillageHomesFile().calls
    for (const entry of getWorldTemporaryCallSpots(callWorldId)) {
      if (calls[entry.key] !== callWorldId && !hasPendingVillageCall(entry.key)) {
        clearTemporaryCallSpot(callWorldId, entry.key)
      }
    }
  }, [homesLoaded, callWorldId, callsKey])

  // The desks, and out of the registry again when they change or the village goes. One effect for both: a
  // separate cleanup-only effect used to run after this one on a hot reload (React re-runs every effect then)
  // and left the registry empty, so no agent was "nearby" any more (no T/E/F prompt) until a full reload.
  useLayoutEffect(() => {
    setVillageStations(homed.placements, isOnlineVisit ? (onlineWorldIn ? onlineVisitKey : null) : 'local')
    return () => clearVillageStations(homed.placements)
  }, [homed, isOnlineVisit, onlineWorldIn, onlineVisitKey])
  // Who wears which body, for the report to the engine (VillagePresence).
  useLayoutEffect(() => {
    setVillageAvatars(avatars)
  }, [avatars])

  const visible = useVisibleDeskWindows(homed.placements, homed.ids)
  const mobile = useIsMobileOasis()
  const overlayZ = mobile ? OVERLAY_Z_MOBILE : OVERLAY_Z

  return (
    <VillageSolidsContext.Provider value={solidsCtx}>
    <group name={VILLAGE_GROUP}>
      {!stage && !isOnlineVisit && <VillagePlaza empty={roster.length === 0} origin={origin} />}
      {/* A summon playing: its circle opens where the agent will stand (summon-cast.ts). */}
      <SummonCastCircles />
      {/* Blood when the player's bolts hit an agent (VillageGore, village-combat.ts). */}
      <VillageGore />
      {roster.map(agent => {
        const placement = homed.placements.get(agent.id)
        if (!placement) return null
        return (
          <VillageStation
            key={isOnlineVisit ? `${worldId}:${agent.id}` : agent.id}
            agentId={agent.id}
            placement={placement}
            avatarUrl={avatars[agent.id]}
            windowVisible={visible.windows.has(agent.id)}
            helperLabelsVisible={visible.near.has(agent.id)}
            overlayZ={overlayZ}
            bare={stage}
            homed={homed.ids.has(agent.id)}
            greeting={!isOnlineVisit && homed.atHome.has(agent.id)
              ? getVillageHome(homeWorldKey, agent.identity || agent.sessionId || agent.id)?.greeting : undefined}
          />
        )
      })}
      {/* The mission wall (VillageMissionWall: his missions as framed panels behind Anorak's desk, with the 3D work clock)
          is off: the owner, 2026-11-24, works from Mindcraft now, and the panels cut through avatars. The idea stays for a
          Mindcraft world later (missions standing in the world by priority); the component is kept, unmounted. */}
      <VillageCameraRig />
      <VillageTagDriver />
      <VillageEyes />
      <VillagePresence />
      <VillageVoice />
      {/* A video to watch (VillageWatch.tsx) is a page card: it is mounted in VillageHud, never in this 3D tree. */}
      <VillageShow />
    </group>
    </VillageSolidsContext.Provider>
  )
}
