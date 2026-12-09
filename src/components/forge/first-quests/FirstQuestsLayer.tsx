'use client'
// ░▒▓ FIRST QUESTS — deciding on landing, and seeing quests 1 to 3 happen (inside the Canvas) ▓▒░
// The chain's state is src/lib/first-quests/state.ts. This layer: decides once whether this browser gets the welcome
// (a fresh install: no agents and no worlds of one's own, Citizens' freshInstallInputs; on the deployed Oasis, every
// browser that has not answered), takes Citizens' signals for quests 4 to 7 (window oasis:quest-signal), and ticks off
// the first three itself:
//   walk-to-light: within the light's radius (Wizard's setQuestLight), or 6 m walked if no light stands;
//   cast-dummy:    Firebolt in hand, the dummy ahead (Wizard's, or placed here if none after 2 s), three hits;
//   place-thing:   one more object in the world than when the quest came up.
// It draws nothing (Hipster's tracker and Wizard's light and dummy are drawn elsewhere).

import { useEffect, useRef, useSyncExternalStore } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'

import {
  DUMMY_HITS_FOR_QUEST,
  applyFirstQuestsParam,
  setQuestWorld,
  setQuestWorldWritable,
  firstQuestsPayXp,
  completeQuest,
  decideFirstQuests,
  getFirstQuests,
  getQuestLight,
  setQuestProgress,
  subscribeFirstQuests,
  takeQuestSignal,
} from '@/lib/first-quests/state'
import { finishFirstMinute, getFirstMinuteState, resetFirstMinute, startFirstMinute, subscribeFirstMinute } from '@/lib/first-minute'
import { getPlayerAvatarPose } from '@/lib/player-avatar-runtime'
import { freshInstallInputs } from '@/lib/village/quest-signals'
import { refreshCachedJson } from '@/lib/cached-json'
import { worldCanBeWritten } from '@/lib/first-quests/welcome'
import { useOasisStore } from '@/store/oasisStore'

const WALK_FALLBACK_M = 6
const DUMMY_WAIT_MS = 2000
const DUMMY_CLEAR_MS = 2500

/** Objects of the player's in this world (catalog things, crafted scenes, conjured assets). */
function worldObjectCount(): number {
  const s = useOasisStore.getState()
  return s.placedCatalogAssets.length + s.craftedScenes.length + s.worldConjuredAssetIds.length
}

export function FirstQuestsLayer({ hosted }: { hosted: boolean }) {
  const camera = useThree(s => s.camera)
  const quests = useSyncExternalStore(subscribeFirstQuests, getFirstQuests, getFirstQuests)
  // A world-bound quest in another world (the light and the dummy stand in the chain's home world): nothing to detect.
  const current = quests.elsewhere ? null : quests.current

  // ── which world the player stands in (the chain's home is the first it is seen in) ──
  const activeWorldId = useOasisStore(s => s.activeWorldId)
  const worldName = useOasisStore(s => s.worldRegistry.find(w => w.id === s.activeWorldId)?.name ?? null)
  useEffect(() => { setQuestWorld(activeWorldId ? { id: activeWorldId, name: worldName || 'the first world' } : null) }, [activeWorldId, worldName])

  // A read-only hosted world cannot finish place-thing, so that quest leaves the path until the world can be written.
  const writable = useOasisStore(s => {
    const meta = s.worldRegistry.find(w => w.id === s.activeWorldId)
    return worldCanBeWritten({
      viewMode: s.isViewMode,
      viewEditable: s.isViewModeEditable,
      canWrite: meta ? meta.canWrite === true : null,
      hosted,
      registryEmpty: s.worldRegistry.length === 0,
    })
  })
  useEffect(() => { setQuestWorldWritable(writable) }, [writable])

  // ── ?quests=1 / 0, noted before the address was cleaned: applied here, where hosted is known (never there) ──
  useEffect(() => { applyFirstQuestsParam(hosted) }, [hosted])

  // ── decide once, when both are known (Citizens' freshInstallInputs: the engine's hello for agents, the loaded world
  // list for worlds). Never on a guess: decideFirstQuests remembers its answer, so an early call would show the quests
  // to someone who has agents, or switch them off for good on a fresh install (Merge Goat, 30 Nov). On the deployed
  // Oasis there is no install to wait for: the welcome shows on the first arrival. ──
  useEffect(() => {
    if (hosted) {
      decideFirstQuests({ hosted: true, freshInstall: true })
      return
    }
    let decided = false
    const check = () => {
      if (decided) return
      const { hasAgents, hasOwnWorlds } = freshInstallInputs()
      if (hasAgents === null || hasOwnWorlds === null) return
      decided = true
      decideFirstQuests({ hosted, freshInstall: !hasAgents && !hasOwnWorlds })
    }
    check()
    const timer = window.setInterval(check, 1000)
    return () => window.clearInterval(timer)
  }, [hosted])

  // ── XP for a finished quest (not a skipped one): booked by the page server into Mindcraft's one total, then told to
  // the page (oasis:quest-xp, Hipster's strike) and the profile read again (the level). Not on the deployed Oasis. ──
  useEffect(() => {
    if (hosted) return
    const onComplete = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id
      if (!id) return
      // A replay (?quests=1, Help > Replay) books nothing into the real book: the strike still plays, with no number.
      if (!firstQuestsPayXp()) { window.dispatchEvent(new CustomEvent('oasis:quest-xp', { detail: { id, xp: 0, replay: true } })); return }
      void fetch('/api/first-quests/xp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) })
        .then(r => (r.ok ? r.json() : null))
        .then((answer: { id: string; awarded: boolean; xp: number; total: number; level: number; leveledUp: boolean } | null) => {
          if (!answer?.awarded) return
          window.dispatchEvent(new CustomEvent('oasis:quest-xp', { detail: { id: answer.id, xp: answer.xp, total: answer.total, level: answer.level, leveledUp: answer.leveledUp } }))
          window.dispatchEvent(new CustomEvent('oasis:profile-updated'))
          // The rail's Character button keeps its own copy of the profile (a minute between reads): read it now, so its
          // level moves with the strike (the recording, 30 Nov: three quests done, 180 XP, it still said level 1).
          void refreshCachedJson('/api/profile', 0)
        })
        .catch(() => {})
    }
    window.addEventListener('oasis:quest-complete', onComplete)
    return () => window.removeEventListener('oasis:quest-complete', onComplete)
  }, [hosted])

  // ── Citizens' signals (quests 4 to 7, and the machine's runtime) ──
  useEffect(() => {
    const onSignal = (event: Event) => { takeQuestSignal((event as CustomEvent<{ quest?: unknown; runtime?: unknown }>).detail) }
    window.addEventListener('oasis:quest-signal', onSignal)
    return () => window.removeEventListener('oasis:quest-signal', onSignal)
  }, [])

  // ── quest 2: Firebolt in hand, a dummy ahead, the hits counted ──
  useEffect(() => {
    if (current !== 'cast-dummy') return
    // Firebolt in hand unless a bolt is already: the place quest just before leaves its own spell selected (the first
    // recording, 30 Nov: ten casts, nothing in hand, no hits).
    const store = useOasisStore.getState()
    const bolt = store.selectedSpellId === 'firebolt' || store.selectedSpellId === 'lightning-bolt' || store.selectedSpellId === 'ice-bolt'
    if (!bolt) store.setSelectedSpellId('firebolt')
    // Wizard places the dummy; if none stands after 2 s, one goes where the camera looks.
    const timer = window.setTimeout(() => {
      if (getFirstMinuteState().dummy) return
      const pose = getPlayerAvatarPose()
      if (!pose) return
      const look = camera.getWorldDirection(new THREE.Vector3())
      startFirstMinute(pose.position, Math.hypot(look.x, look.z) > 0.2 ? [look.x, 0, look.z] : pose.forward)
    }, DUMMY_WAIT_MS)
    // The demo prototype's guided taps are not this: taps select as usual here.
    const onDummy = () => {
      const d = getFirstMinuteState()
      if (d.dummy && !d.done) finishFirstMinute()
      const hits = d.dummy?.totalHits ?? 0
      setQuestProgress(hits, DUMMY_HITS_FOR_QUEST)
      if (hits >= DUMMY_HITS_FOR_QUEST) completeQuest('cast-dummy')
    }
    onDummy()
    const off = subscribeFirstMinute(onDummy)
    return () => { window.clearTimeout(timer); off() }
  }, [current, camera])

  // The quest done: the dummy goes a moment later (a layer, never saved into the world).
  useEffect(() => {
    if (!quests.done.includes('cast-dummy') || !getFirstMinuteState().dummy) return
    const timer = window.setTimeout(() => resetFirstMinute(), DUMMY_CLEAR_MS)
    return () => window.clearTimeout(timer)
  }, [quests.done])

  // ── quest 3: one more object than when it came up ──
  useEffect(() => {
    if (current !== 'place-thing') return
    const baseline = worldObjectCount()
    return useOasisStore.subscribe(() => { if (worldObjectCount() > baseline) completeQuest('place-thing') })
  }, [current])

  // ── quest 1: reach the light (or walk a little, if no light stands) ──
  const walkStart = useRef<[number, number, number] | null>(null)
  const lastCheck = useRef(0)
  useEffect(() => { walkStart.current = null }, [current])
  useFrame(() => {
    if (current !== 'walk-to-light') return
    const now = performance.now()
    if (now - lastCheck.current < 250) return
    lastCheck.current = now
    const pose = getPlayerAvatarPose()
    if (!pose) return
    const [x, , z] = pose.position
    const light = getQuestLight()
    if (light) {
      if (Math.hypot(x - light.position[0], z - light.position[2]) <= light.radius) completeQuest('walk-to-light')
      return
    }
    walkStart.current ??= pose.position
    if (Math.hypot(x - walkStart.current[0], z - walkStart.current[2]) >= WALK_FALLBACK_M) completeQuest('walk-to-light')
  })

  return null
}
