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
  giveUpQuestLink,
  setQuestWorldView,
  setQuestWorldWritable,
  setFirstQuestsHosted,
  closeFinishedOverNothing,
  firstQuestsPayXp,
  questStepsPay,
  completeBasicStep,
  payOwedBasicSteps,
  unpaidBasicSteps,
  completeQuest,
  decideFirstQuests,
  firstQuestsRunning,
  getFirstQuests,
  getQuestLight,
  recordMobileMoveProgress,
  recordMoveDirection,
  setQuestProgress,
  subscribeFirstQuests,
  takeQuestSignal,
} from '@/lib/first-quests/state'
import { dismissWelcomeAnorakGreeting, getWelcomeAnorakState, talkToWelcomeAnorak } from '@/lib/first-quests/anorak-npc'
import { installPointerDeviceObserver } from '@/lib/first-quests/device-input'
import { matchesControl } from '@/lib/controls/keybindings'
import { isProbablyMobileDevice } from '@/lib/mobile-controls'
import { useInputManager } from '@/lib/input-manager'
import { finishFirstMinute, firstMinuteEnabled, getFirstMinuteState, resetFirstMinute, startFirstMinute, subscribeFirstMinute } from '@/lib/first-minute'
import { getPlayerAvatarPose } from '@/lib/player-avatar-runtime'
import { freshInstallInputs } from '@/lib/village/quest-signals'
import { refreshCachedJson } from '@/lib/cached-json'
import { worldCanBeWritten } from '@/lib/first-quests/welcome'
import { builtIds, isSweptWorld } from '@/lib/keep/keep-it'
import { isQuietQuestWorld, questWorldIdOf, questWorldLoaded } from '@/lib/first-quests/quiet-worlds'
import { useOasisStore } from '@/store/oasisStore'
import { awardXp, sendFirstStepXp } from '@/hooks/useXp'
import { LOOK_STEP_RAD, MOVE_STEP_M, headingOf, turnBetween } from '@/lib/first-quests/basics'
import { nowChanged } from '@/components/village/NowMissions'
import { refreshWorkVow } from '@/components/village/work-vow-client'

const WALK_FALLBACK_M = 6
const DUMMY_WAIT_MS = 2000
const DUMMY_CLEAR_MS = 2500
/** A step whose XP did not go through (429, offline) is tried again after this long. */
const STEP_RETRY_MS = 30_000
/** The look step counts turns only after a quest has been up this long (the intro's camera settle is not a look). */
const LOOK_GRACE_MS = 1500
/** One sample (250 ms) further than this is a spawn or a world load, not a step: not counted. */
const MOVE_JUMP_M = 3
/** One sample's turn bigger than this is the camera snapping (a spawn, a respawn), not a look: not counted. */
const LOOK_JUMP_RAD = 1.2
/** The world the address links to has not opened after this long (no world list, say): the chain stops waiting. */
const LINK_WAIT_MS = 30_000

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

  // ── which world is on screen (the viewed one in view mode), whether it has loaded, and whether it is a Google Form
  // or slide-deck world (the visitor came for the form or the deck: the chain hides there). Nothing shows, counts or
  // becomes the chain's home until the world, and the one the address links to, has arrived (Merge Kid, 13 Dec). ──
  const worldId = useOasisStore(questWorldIdOf)
  const worldName = useOasisStore(s => (s.isViewMode ? (questWorldLoaded(s) ? s.viewingWorldMeta?.name : null) : s.worldRegistry.find(w => w.id === s.activeWorldId)?.name) ?? null)
  const worldLoaded = useOasisStore(questWorldLoaded)
  const quietWorld = useOasisStore(isQuietQuestWorld)
  useEffect(() => {
    // Before the view opens, so the finished card never flashes up over a swept plaza.
    if (hosted && worldLoaded && isSweptWorld(worldId)) {
      setFirstQuestsHosted(true)
      closeFinishedOverNothing(builtIds(worldId, 'localStorage', useOasisStore.getState()).length > 0)
    }
    setQuestWorldView({ world: worldId ? { id: worldId, name: worldName || 'the first world' } : null, loaded: worldLoaded, quiet: quietWorld })
  }, [worldId, worldName, worldLoaded, quietWorld, hosted])
  // A link whose world never opens (no world list to open it from): the chain stops waiting for it.
  useEffect(() => {
    const timer = window.setTimeout(giveUpQuestLink, LINK_WAIT_MS)
    return () => window.clearTimeout(timer)
  }, [])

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
    if (!hosted) return
    // The deployed Oasis: the same strike, paid from the visitor's own XP (their session's /api/xp; the owner, 13 Dec:
    // placing an object there gave no reward at all). A replay pays nothing there either.
    const onComplete = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id
      if (!id || id === 'talk-anorak') return
      if (!questStepsPay()) { window.dispatchEvent(new CustomEvent('oasis:quest-xp', { detail: { id, xp: 0, replay: true } })); return }
      void awardXp('QUEST_STEP_COMPLETE').then(result => {
        if (!result) return
        window.dispatchEvent(new CustomEvent('oasis:quest-xp', { detail: { id, xp: result.xp, total: result.totalXp, level: result.level, leveledUp: result.leveledUp } }))
      })
    }
    window.addEventListener('oasis:quest-complete', onComplete)
    return () => window.removeEventListener('oasis:quest-complete', onComplete)
  }, [hosted])

  // ── the small steps: each pays a little XP into the visitor's own total (the bar moves, "+25"), on an install and
  // on the deployed Oasis; a replay pays nothing (the step still turns green). The server books each step once ever
  // per visitor (/api/xp/first-step), so a step without an answer (offline, 429, 5xx) is simply sent again later, and
  // two tabs pay once. "+25" shows only in the tab whose request booked it (oasis:quest-step-paid; Merge Kid, 13 Dec). ──
  const paying = useRef(false)
  const retryAt = useRef(0)
  useEffect(() => {
    const payOwed = async () => {
      if (paying.current) return
      paying.current = true
      try {
        const outcome = await payOwedBasicSteps(
          sendFirstStepXp,
          (step, xp) => {
            window.dispatchEvent(new CustomEvent('oasis:quest-step-paid', { detail: { step, xp } }))
            if (!hosted) {
              window.dispatchEvent(new CustomEvent('oasis:profile-updated'))
              void refreshCachedJson('/api/profile', 0)
              nowChanged()
              void refreshWorkVow()
            }
          },
        )
        if (outcome === 'later') retryAt.current = Date.now() + STEP_RETRY_MS
      } finally { paying.current = false }
    }
    const onStep = (event: Event) => {
      if ((event as CustomEvent<{ payXp?: boolean }>).detail?.payXp === true) void payOwed()
    }
    window.addEventListener('oasis:quest-step', onStep)
    void payOwed()
    const timer = window.setInterval(() => { if (Date.now() >= retryAt.current && unpaidBasicSteps().length) void payOwed() }, STEP_RETRY_MS / 3)
    return () => { window.removeEventListener('oasis:quest-step', onStep); window.clearInterval(timer) }
  }, [hosted])

  // ── pinch to zoom (a phone's step): the joystick layer's pinch says so on the window (the state counts it only
  // while the chain runs) ──
  useEffect(() => {
    const onZoom = () => { completeBasicStep('zoom') }
    window.addEventListener('oasis:tps-zoom-delta', onZoom)
    return () => window.removeEventListener('oasis:tps-zoom-delta', onZoom)
  }, [])

  // ── Jump and Run (Anorakdev, 14 Dec / 31 Dec): the walking avatar says when it takes off and when a run begins. Counted
  // like the others only while the chain runs in an open world, so a jump in a form hall waits for the world after
  // its portal (state.ts completeBasicStep). ──
  useEffect(() => {
    const onJump = () => { completeBasicStep('jump') }
    const onDash = () => { completeBasicStep('dash') }
    window.addEventListener('oasis:player-jump', onJump)
    window.addEventListener('oasis:player-dash', onDash)
    return () => { window.removeEventListener('oasis:player-jump', onJump); window.removeEventListener('oasis:player-dash', onDash) }
  }, [])

  // ── Pointer device refinement (mouse vs trackpad vs phone), 4-key WASD progress (25% each), and natural E for Anorak ──
  useEffect(() => installPointerDeviceObserver(), [])

  useEffect(() => {
    const isTyping = (target: EventTarget | null) => {
      const el = target as HTMLElement | null
      if (!el) return false
      return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return
      const anorak = getWelcomeAnorakState()
      if (anorak.greetingOpen && !event.repeat && (event.code === 'Escape' || matchesControl(event.code, 'use'))) {
        event.preventDefault()
        dismissWelcomeAnorakGreeting()
        return
      }
      const input = useInputManager.getState()
      if (input.hasActiveUILayer() || input.inputState === 'agent-focus') return
      if (!event.repeat && anorak.visible && anorak.nearby && !anorak.talked && matchesControl(event.code, 'use')) {
        // Yield if a real village agent is already focused or nearer.
        if (!useOasisStore.getState().agentEngine.nearbyAgentId) {
          event.preventDefault()
          talkToWelcomeAnorak()
          return
        }
      }
      const q = getFirstQuests()
      if (!q.active || q.choice !== 'steps' || q.basics.includes('move')) return
      if (matchesControl(event.code, 'walk-forward')) recordMoveDirection('forward')
      else if (matchesControl(event.code, 'walk-left')) recordMoveDirection('left')
      else if (matchesControl(event.code, 'walk-back')) recordMoveDirection('back')
      else if (matchesControl(event.code, 'walk-right')) recordMoveDirection('right')
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    if (hosted) return
    const onComplete = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id
      if (!id || id === 'talk-anorak') return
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
    // recording, 30 Nov: ten casts, nothing in hand, no hits). Armed through the spell book's own path (play mode on,
    // a pending placement dropped), and armed again whenever the hand empties while the quest is up: its words say
    // "you are holding a fire spell" (the owner's phone playtest, 14 Dec: quest 3 with nothing in hand).
    const holdsBolt = () => {
      const id = useOasisStore.getState().selectedSpellId
      return id === 'firebolt' || id === 'lightning-bolt' || id === 'ice-bolt'
    }
    const arm = () => window.dispatchEvent(new CustomEvent('oasis:cast-spell', { detail: { spellId: 'firebolt' } }))
    // Every arm, the first one too, asks the live quest when it runs, never this render's `current`: a world switch
    // empties the hand, and a view just classified as loading pauses the quest before React re-renders; Fire Bolt must
    // not land in the next or loading world nor cancel a placement there (Merge Kid, 14 Dec).
    const homeWorld = questWorldIdOf(useOasisStore.getState())
    let live = true
    let rearm: number | null = null
    const mayArm = (): boolean => {
      if (!live || !firstQuestsRunning()) return false
      const q = getFirstQuests() // null current while the quest world is loading or quiet
      if (q.current !== 'cast-dummy' || q.elsewhere) return false
      const now = useOasisStore.getState()
      if (questWorldIdOf(now) !== homeWorld || !questWorldLoaded(now)) return false
      return !holdsBolt() // another spell in hand (the place quest's own) is swapped for Fire Bolt
    }
    if (mayArm()) arm()
    // The re-arm waits a tick (the hand empties inside other store writes).
    const offHand = useOasisStore.subscribe((s, prev) => {
      if (!prev.selectedSpellId || s.selectedSpellId) return
      if (rearm !== null) window.clearTimeout(rearm)
      rearm = window.setTimeout(() => { rearm = null; if (!useOasisStore.getState().selectedSpellId && mayArm()) arm() }, 0)
    })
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
    return () => { live = false; if (rearm !== null) window.clearTimeout(rearm); window.clearTimeout(timer); off(); offHand() }
  }, [current, camera])

  // The quest done: the dummy goes a moment later (a layer, never saved into the world).
  useEffect(() => {
    if (!quests.done.includes('cast-dummy') || !getFirstMinuteState().dummy) return
    const timer = window.setTimeout(() => resetFirstMinute(), DUMMY_CLEAR_MS)
    return () => window.clearTimeout(timer)
  }, [quests.done])

  // The quest skipped: the dummy goes at once (no death to show; Merge Kid, 13 Dec: it stood on until the chain closed).
  useEffect(() => {
    if (!quests.skipped.includes('cast-dummy') || !getFirstMinuteState().dummy || firstMinuteEnabled()) return
    resetFirstMinute()
  }, [quests.skipped])

  // ── quest 3: one more object than when it came up ──
  useEffect(() => {
    if (current !== 'place-thing') return
    const baseline = worldObjectCount()
    return useOasisStore.subscribe(() => { if (worldObjectCount() > baseline) completeQuest('place-thing') })
  }, [current])

  // ── quest 1: reach the light (or walk a little, if no light stands) ──
  const walkStart = useRef<[number, number, number] | null>(null)
  const lastCheck = useRef(0)
  // The small steps: the path walked (small samples only) and the turns added up since the quest came up.
  const steps = useRef<{ since: number; last: [number, number, number] | null; walked: number; heading: number | null; turned: number }>({ since: 0, last: null, walked: 0, heading: null, turned: 0 })
  const lookDir = useRef(new THREE.Vector3())
  useEffect(() => {
    walkStart.current = null
    steps.current = { since: performance.now(), last: null, walked: 0, heading: null, turned: 0 }
  }, [current])
  useFrame(() => {
    // The small steps count under any quest of the chain (one reached the light early: look and pinch stay open).
    // The closing card too: a one-quest path ends at the light (Merge Kid, 13 Dec).
    const basics = quests.basics
    if ((!current && !quests.finished) || (current !== 'walk-to-light' && basics.includes('move') && basics.includes('look'))) return
    const now = performance.now()
    if (now - lastCheck.current < 250) return
    lastCheck.current = now
    const pose = getPlayerAvatarPose()
    if (!pose) return
    const st = steps.current
    if (!basics.includes('move')) {
      if (st.last) {
        const d = Math.hypot(pose.position[0] - st.last[0], pose.position[2] - st.last[2])
        if (d < MOVE_JUMP_M) st.walked += d
      }
      st.last = pose.position
      if (quests.choice === 'steps') {
        // Desktop/laptop tracks 4x25% WASD directions above; mobile fills smoothly by stick walking distance.
        if (isProbablyMobileDevice()) recordMobileMoveProgress(st.walked / MOVE_STEP_M)
      } else if (st.walked >= MOVE_STEP_M) {
        completeBasicStep('move')
      }
    }
    if (!basics.includes('look')) {
      const dir = camera.getWorldDirection(lookDir.current)
      const heading = Math.hypot(dir.x, dir.z) > 0.15 ? headingOf(dir.x, dir.z) : null
      if (heading !== null && now - st.since >= LOOK_GRACE_MS) {
        if (st.heading !== null) {
          const turn = Math.abs(turnBetween(st.heading, heading))
          if (turn < LOOK_JUMP_RAD) st.turned += turn
        }
        if (st.turned >= LOOK_STEP_RAD) completeBasicStep('look')
      }
      st.heading = heading
    }
    if (current !== 'walk-to-light') return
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
