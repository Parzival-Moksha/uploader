'use client'
// ░▒▓ FIRST QUESTS — the world side (Wizard's): the lit ring, the dummy's place, the summon circle ▓▒░
// Anorak, 30 Nov (C:/7c_oasis/docs/missions/onboarding.md, "First quests"). While Battlemage's chain is active
// (src/lib/first-quests/state.ts), this stands three things in front of where a fresh install lands
// (src/lib/first-quests/world-places.ts), all in view from the landing camera without turning:
//   1. walk-to-light: a lit ring on the ground about 8 m ahead (setQuestLight tells the chain where it is);
//   2. cast-dummy: the straw dummy (first-minute.ts startFirstMinute; TargetDummy draws it);
//   4. summon-agent: a circle on the spot where the first agent's desk stands, so summoning puts someone in it.
// Only the light waits in view. The dummy and the blue summon marker appear during their own steps. Nothing is
// saved into the world; when the chain ends all three go (the dummy too, unless the first-minute prototype is on).
// Cheap: a few flat-shaded meshes and one pulse per visible thing.

import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { Billboard, Text } from '@react-three/drei'
import { controlCode, keyShort } from '@/lib/controls/keybindings'
import { getFirstQuests, isWelcomeShoot, setQuestLight, subscribeFirstQuests, type FirstQuests, type QuestId } from '@/lib/first-quests/state'
import { firstMinuteEnabled, getFirstMinuteState, resetFirstMinute, startFirstMinute } from '@/lib/first-minute'
import { firstQuestPlaces, phoneShootPlace } from '@/lib/first-quests/world-places'
import { getPlayerAvatarPose, getPlayerAvatarPoseCount, getPlayerAvatarPoseSeq, getPlayerCameraOrbit, subscribePlayerAvatarTeleport } from '@/lib/player-avatar-runtime'
import { useInputManager } from '@/lib/input-manager'
import { isProbablyMobileDevice } from '@/lib/mobile-controls'
import { registerSummonCircle } from '@/lib/village/summon-reach'
import { questWorldIdOf } from '@/lib/first-quests/quiet-worlds'
import { isQuestLiteActive } from '@/lib/quest-lite'
import { useOasisStore } from '@/store/oasisStore'
import { useWorldWalkable } from '@/lib/ui-kit/image-pool'
import { ANORAK_TALK_RADIUS_M, WELCOME_ANORAK_AVATAR, getWelcomeAnorakState, setWelcomeAnorakWorldState, subscribeWelcomeAnorak, talkToWelcomeAnorak } from '@/lib/first-quests/anorak-npc'
import { claimLeftPointer } from '@/lib/free-mouse-turn'
import { RemoteVRMAvatar } from '@/components/forge/RemoteVRMAvatar'
import { TargetDummyFontWarmup } from '../first-minute/TargetDummy'

// Our own file: a Text with no font asks cdn.jsdelivr.net which one to use, and waits for the answer.
const KEY_FONT = `${process.env.NEXT_PUBLIC_BASE_PATH || ''}/fonts/inter-latin-700.woff`

function useFirstQuests(): FirstQuests {
  const [state, setState] = useState(() => getFirstQuests())
  useEffect(() => subscribeFirstQuests(() => setState(getFirstQuests())), [])
  return state
}

type Stage = 'gone' | 'waiting' | 'current'

/** Where a quest stands: done or skipped (or the chain over) is gone; the current one is bright; later ones wait. */
export function questStage(state: Pick<FirstQuests, 'active' | 'current' | 'done' | 'skipped'>, id: QuestId): Stage {
  if (!state.active || state.done.includes(id) || state.skipped.includes(id)) return 'gone'
  return state.current === id ? 'current' : 'waiting'
}

export function QuestWorldLayer() {
  const state = useFirstQuests()
  const worldSpawn = useOasisStore(s => s.worldSpawn)
  const places = useMemo(() => firstQuestPlaces(worldSpawn), [worldSpawn])
  const walkable = useWorldWalkable()
  const ring = state.path.includes('walk-to-light') ? questStage(state, 'walk-to-light') : 'gone'
  const dummy = questStage(state, 'cast-dummy')
  const phoneShoot = isWelcomeShoot(state) && isProbablyMobileDevice()
  const walking = useInputManager(s => phoneShoot && s.inputState === 'third-person')
  const placeAfter = useRef<'walking' | number | null>(null)
  const summon = questStage(state, 'summon-agent')
  const placedDummy = useRef(false)
  // Only in the chain's home world (Battlemage's 3a5427e5): a page that opens in the Studio, say, shows and points at
  // nothing; the quests wait there. No home yet means the chain is just starting here.
  // The world on screen: in view mode the viewed one (activeWorldId stays the visitor's own; Merge Kid, 13 Dec).
  const worldId = useOasisStore(questWorldIdOf)
  const atHome = !state.home || state.home.id === worldId

  // The chain knows where the light is while quest 1 is open.
  useEffect(() => {
    setQuestLight(ring === 'gone' || !atHome ? null : { position: places.ring, radius: places.ringRadius })
  }, [ring, places, atHome])

  // Arming Firebolt switches to the shoulder view. Wait for PlayerAvatar to render
  // a walking pose, then leave the target fixed even when the player turns.
  useFrame(() => {
    if (placeAfter.current === null || !walking) return
    if (placeAfter.current === 'walking') placeAfter.current = getPlayerAvatarPoseCount()
    if (getPlayerAvatarPoseSeq() <= placeAfter.current) return
    const pose = getPlayerAvatarPose()
    const orbit = getPlayerCameraOrbit()
    if (!pose || !orbit) return
    placeAfter.current = null
    if (getFirstMinuteState().dummy?.totalHits) return
    const target = phoneShootPlace(pose.position, orbit.azimuth)
    startFirstMinute(target.dummyFrom, target.forward)
  })

  // The dummy stands only while the shooting quest is the current one (the owner, 13 Dec: on a phone it stood there from landing,
  // before anyone was asked to shoot), and leaves with the chain. Done is handled by FirstQuestsLayer (a moment later).
  useEffect(() => {
    if (state.active && atHome && dummy === 'current' && !getFirstMinuteState().dummy) {
      placedDummy.current = true
      if (phoneShoot) {
        placeAfter.current = 'walking'
        // The room can assign a seat after the welcome was answered. Never reset a hit.
        const off = subscribePlayerAvatarTeleport(pose => {
          if (pose.landing || pose.onFloor) placeAfter.current = 'walking'
        })
        return () => { placeAfter.current = null; off() }
      }
      startFirstMinute(places.dummyFrom, places.forward)
    }
    if ((!state.active || !atHome || dummy === 'waiting') && placedDummy.current) {
      placedDummy.current = false
      if (!firstMinuteEnabled()) resetFirstMinute()
    }
  }, [state.active, dummy, places, atHome, phoneShoot])

  useEffect(() => () => { setQuestLight(null); setWelcomeAnorakWorldState({ visible: false, nearby: false, position: null }) }, [])

  const showAnorak = state.active && atHome && state.choice === 'steps' && (!state.done.includes('talk-anorak') || getWelcomeAnorakState().greetingOpen)

  if (!state.active || !atHome) return null
  return (
    <>
      {walkable && dummy === 'waiting' && <TargetDummyFontWarmup />}
      {showAnorak && <WelcomeAnorakNPC position={places.anorak} yaw={places.anorakYaw} />}
      {ring !== 'gone' && <LightRing position={places.ring} radius={places.ringRadius} bright={ring === 'current'} />}
      {summon === 'current' && <SummonCircle position={places.summon} radius={places.summonRadius} />}
    </>
  )
}

/** Welcome Anorak NPC: stands ahead of spawn with a calm floating gold "!" that disappears once talked to. */
function WelcomeAnorakNPC({ position, yaw }: { position: [number, number, number]; yaw: number }) {
  const [anorak, setAnorak] = useState(() => getWelcomeAnorakState())
  useEffect(() => subscribeWelcomeAnorak(() => setAnorak(getWelcomeAnorakState())), [])
  const markRef = useRef<THREE.Group>(null)
  const haloMat = useRef<THREE.MeshBasicMaterial>(null)
  const reducedMotion = useMemo(
    () => (typeof window !== 'undefined' ? window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false : false),
    [],
  )
  const touch = useMemo(() => isProbablyMobileDevice(), [])
  const useKey = keyShort(controlCode('use')) || 'E'

  useEffect(() => {
    setWelcomeAnorakWorldState({ visible: true, position })
    return () => setWelcomeAnorakWorldState({ visible: false, nearby: false, position: null })
  }, [position])

  useFrame(({ clock }) => {
    const pose = getPlayerAvatarPose()
    if (pose) {
      const dist = Math.hypot(pose.position[0] - position[0], pose.position[2] - position[2])
      const near = dist <= ANORAK_TALK_RADIUS_M
      if (near !== getWelcomeAnorakState().nearby) {
        setWelcomeAnorakWorldState({ visible: true, nearby: near, position })
      }
    }
    if (markRef.current && !anorak.talked) {
      const t = clock.elapsedTime
      if (reducedMotion) {
        markRef.current.position.y = 2.92
        markRef.current.rotation.y = 0
      } else {
        markRef.current.position.y = 2.92 + Math.sin(t * 1.65) * 0.08
        markRef.current.rotation.y = Math.sin(t * 0.75) * 0.35
      }
      if (haloMat.current) {
        haloMat.current.opacity = reducedMotion ? 0.38 : 0.28 + 0.16 * (0.5 + 0.5 * Math.sin(t * 2.1))
      }
    }
  })

  return (
    <group
      position={position}
      onPointerDown={event => {
        if (event.nativeEvent.button === 0) claimLeftPointer(event.nativeEvent.pointerId)
      }}
      onClick={event => {
        event.stopPropagation()
        if (getWelcomeAnorakState().nearby) talkToWelcomeAnorak()
      }}
    >
      <group rotation={[0, yaw, 0]}>
        <RemoteVRMAvatar
          avatarUrl={WELCOME_ANORAK_AVATAR}
          cacheKey="welcome-anorak-npc"
          displayName="Anorak"
          color="#f5c96a"
          speed={0}
          animState="idle"
        />
      </group>
      {/* MMO-style gold exclamation mark over Anorak's wizard hat & nameplate — calm motion, gone once talked to. */}
      {!anorak.talked && (
        <group ref={markRef} position={[0, 2.92, 0]} name="welcome-anorak-quest-mark">
          {/* Exclamation stem */}
          <mesh position={[0, 0.22, 0]}>
            <cylinderGeometry args={[0.068, 0.044, 0.38, 12]} />
            <meshStandardMaterial color="#ffd76a" emissive="#f5b82e" emissiveIntensity={0.95} roughness={0.28} metalness={0.55} />
          </mesh>
          {/* Exclamation dot */}
          <mesh position={[0, -0.06, 0]}>
            <sphereGeometry args={[0.058, 12, 12]} />
            <meshStandardMaterial color="#ffd76a" emissive="#f5b82e" emissiveIntensity={0.95} roughness={0.28} metalness={0.55} />
          </mesh>
          {/* Soft golden halo ring */}
          <Billboard position={[0, 0.12, -0.04]}>
            <mesh>
              <ringGeometry args={[0.26, 0.32, 32]} />
              <meshBasicMaterial ref={haloMat} color="#ffe082" transparent opacity={0.35} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
            </mesh>
          </Billboard>
        </group>
      )}
      {/* Natural proximity prompt when standing near Anorak */}
      {anorak.nearby && !anorak.talked && (
        <Billboard position={[0, 2.48, 0]}>
          <mesh position={[0, 0, -0.01]}>
            <planeGeometry args={[1.65, 0.36]} />
            <meshBasicMaterial color="#0b101d" transparent opacity={0.86} toneMapped={false} />
          </mesh>
          <Suspense fallback={null}>
            <Text font={KEY_FONT} fontSize={0.14} anchorX="center" anchorY="middle" outlineWidth={0.008} outlineColor="#05050a">
              {touch ? 'Tap Talk · Anorak' : `[${useKey}] Talk to Anorak`}
              <meshBasicMaterial color="#ffe49e" toneMapped={false} />
            </Text>
          </Suspense>
        </Billboard>
      )}
    </group>
  )
}

/** Quest 1: a ring of light on the ground with a soft column rising from it. */
function LightRing({ position, radius, bright }: { position: [number, number, number]; radius: number; bright: boolean }) {
  const ringMat = useRef<THREE.MeshBasicMaterial>(null)
  const beamMat = useRef<THREE.MeshBasicMaterial>(null)
  const light = useRef<THREE.PointLight>(null)
  useFrame(({ clock }) => {
    const pulse = 0.5 + 0.5 * Math.sin(clock.elapsedTime * 2.4)
    const k = bright ? 1 : 0.35
    if (ringMat.current) ringMat.current.opacity = k * (0.65 + 0.35 * pulse)
    if (beamMat.current) beamMat.current.opacity = k * (0.12 + 0.1 * pulse)
    if (light.current) light.current.intensity = k * (1.2 + 0.8 * pulse)
  })
  return (
    <group position={[position[0], position[1] + 0.06, position[2]]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[radius * 0.82, radius, 48]} />
        <meshBasicMaterial ref={ringMat} color="#ffd98a" transparent opacity={0.8} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 1.6, 0]}>
        <cylinderGeometry args={[radius * 0.8, radius * 0.95, 3.2, 32, 1, true]} />
        <meshBasicMaterial ref={beamMat} color="#ffe7b0" transparent opacity={0.18} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} blending={THREE.AdditiveBlending} />
      </mesh>
      {!isQuestLiteActive() && <pointLight ref={light} position={[0, 1.2, 0]} color="#ffcf70" distance={7} decay={2} intensity={1.6} />}
    </group>
  )
}

/** Quest 4: a turning circle of runes on the ground where the first agent will stand. */
function SummonCircle({ position, radius }: { position: [number, number, number]; radius: number }) {
  const root = useRef<THREE.Group>(null)
  const spin = useRef<THREE.Group>(null)
  const outerMat = useRef<THREE.MeshBasicMaterial>(null)
  const ticks = useMemo(() => Array.from({ length: 12 }, (_, i) => (i / 12) * Math.PI * 2), [])
  // The optional E shortcut lives exactly as long as this marker in the quest's home world.
  useLayoutEffect(() => {
    if (root.current) return registerSummonCircle(root.current, radius)
  }, [radius])
  useFrame(({ clock }, delta) => {
    if (spin.current) spin.current.rotation.y += delta * 0.5
    const pulse = 0.5 + 0.5 * Math.sin(clock.elapsedTime * 1.8)
    if (outerMat.current) outerMat.current.opacity = 0.9 * (0.7 + 0.3 * pulse)
  })
  const color = '#8fd3ff'
  return (
    <group ref={root} position={[position[0], position[1] + 0.05, position[2]]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[radius * 0.92, radius, 64]} />
        <meshBasicMaterial ref={outerMat} color={color} transparent opacity={0.8} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
      <group ref={spin}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[radius * 0.6, radius * 0.64, 48]} />
          <meshBasicMaterial color={color} transparent opacity={0.7} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
        </mesh>
        {ticks.map(a => (
          <mesh key={a} position={[Math.cos(a) * radius * 0.78, 0.005, Math.sin(a) * radius * 0.78]} rotation={[-Math.PI / 2, 0, -a]}>
            <planeGeometry args={[radius * 0.16, radius * 0.05]} />
            <meshBasicMaterial color={color} transparent opacity={0.8} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
          </mesh>
        ))}
      </group>
      <Billboard position={[0, 2.1, 0]}>
        <mesh position={[0, 0, -0.01]}>
          <planeGeometry args={[0.5, 0.42]} />
          <meshBasicMaterial color="#0b1220" transparent opacity={0.85} toneMapped={false} />
        </mesh>
        {/* Its own boundary: while the letter's font loads only the letter waits, never the circle or the whole scene. */}
        <Suspense fallback={null}>
          <Text font={KEY_FONT} fontSize={0.28} anchorX="center" anchorY="middle" outlineWidth={0.012} outlineColor="#05050a">
            {keyShort(controlCode('use'))}
            <meshBasicMaterial color="#e0f2fe" toneMapped={false} />
          </Text>
        </Suspense>
      </Billboard>
    </group>
  )
}
