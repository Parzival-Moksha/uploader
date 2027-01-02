'use client'

// Wiring for the village (every local Oasis): keys, proximity, focus hand-off, and the picture viewer.

import { useEffect, useSyncExternalStore } from 'react'
import { useInputManager } from '../../lib/input-manager'
import { useOasisStore } from '../../store/oasisStore'
import { adoptSessionChoices, getVillageIdentityVersion, isVillageIdentityReady, subscribeVillageIdentity } from '../../lib/village/village-identity-client'
import { placeBuildAgents } from './build-agent-homes'
import { effectiveStatus, selectAttentionQueue } from '../../store/slices/agentEngineSlice'
import { playVillageChime, unlockVillageAudio } from './village-sound'
import { loadSeen, markSeen, planUnseenRestore, saveSeen } from '../../lib/village/village-seen'
import { applyVillageMissionCounts, refreshVillageMissions } from './village-missions-client'
import { resolveOnlineTravelArrival, watchVillageHomeWorlds } from './village-worlds'
import { registerOnlineTravelArrivalHook } from '../../lib/collab/online-travel'
import { startVillageCome } from './village-come'
import { startVillageCheck } from './village-check'
import { startQuestSignals } from '../../lib/village/quest-signals'
import { VillageComingStrip } from './ComeWhenDone'
import { setLocalVillageVoices, type VillageVoice } from '../../lib/village/village-voices'
import { setAgentPanelTab } from './AgentPanelTabs'
import { VillageImageViewer } from './VillageImageViewer'
import { BooksWindow, MarkdownReader } from '../forge/lazy-panels'
import { closeMdReader, getMdReaderTarget, subscribeMdReader } from '../../lib/village/md-reader'
import { VillageMissionReader } from './VillageMissionReader'
import { WorkVowHud } from './WorkVowHud'
import { isGoogleFormWorldObjects } from '../../lib/spatial-web'
import { showNotice } from '../forge/GlobalNotice'
import { PERMISSION_REMIND_MS, permissionLead } from '../../lib/village/village-decisions'
import {
  VILLAGE_SESSION_LAYER,
  discardVillageCameraPose,
  focusVillageAgent,
  getVillageScreen,
  handleVillageKeyDown,
  isFocusInputState,
  leaveVillageFocus,
  releaseVillageFocusInput,
  restoreVillageCameraPose,
  setVillageScreen,
  updateVillageProximity,
  watchVillageTravelFocus,
} from './village-actions'

export function VillageController() {
  // One agent per video (build-agent-homes.ts): a new build agent gets a spot beside its show agent and its body.
  useEffect(() => {
    let last = ''
    const run = () => {
      const engine = useOasisStore.getState().agentEngine
      const key = `${engine.order.filter(id => engine.agents[id]?.buildFor).map(id => `${id}:${engine.agents[id]?.sessionId || ''}`).join(',')}#${isVillageIdentityReady() ? 1 : 0}`
      if (key === last) return
      last = key
      if (key.startsWith('#')) return
      void placeBuildAgents()
    }
    run()
    const offStore = useOasisStore.subscribe(run)
    const offIdentity = subscribeVillageIdentity(run)
    return () => { offStore(); offIdentity() }
  }, [])

  // An agent on a later session: choices stored only under that session move into its identity entry, once (Merge
  // Goat on 09120856: otherwise a voice picked then is never read, and a new one is dealt under the identity).
  useEffect(() => {
    let last = ''
    const run = () => {
      if (!isVillageIdentityReady()) return
      const engine = useOasisStore.getState().agentEngine
      const later = engine.order.map(id => engine.agents[id]).filter(agent => agent && agent.identity && agent.sessionId && agent.identity !== agent.sessionId)
      const key = `${later.map(agent => `${agent.identity}>${agent.sessionId}`).join('|')}#${getVillageIdentityVersion()}`
      if (key === last) return
      last = key
      if (later.length) adoptSessionChoices(later.map(agent => ({ id: agent.id, sessionId: agent.sessionId, identity: agent.identity })))
    }
    run()
    const offStore = useOasisStore.subscribe(run)
    const offIdentity = subscribeVillageIdentity(run)
    return () => { offStore(); offIdentity() }
  }, [])

  // "Finished while you weren't looking" survives a reload or an engine restart (village-seen.ts): after
  // each hello, agents whose last turn ended after your last look are unseen again; opening one marks it seen.
  useEffect(() => useOasisStore.subscribe((state, prev) => {
    const engine = state.agentEngine
    const before = prev.agentEngine
    if (engine === before) return
    const keyOf = (id: string) => engine.agents[id]?.identity || engine.agents[id]?.sessionId || id
    if (engine.connection.status === 'open' && before.connection.status !== 'open') {
      const agents = engine.order.map(id => engine.agents[id]).filter(Boolean).filter(agent => agent.owned)
        .map(agent => ({ id: agent.id, key: agent.identity || agent.sessionId || agent.id, status: agent.status, lastOutcomeAt: agent.lastOutcomeAt }))
      const plan = planUnseenRestore(agents, loadSeen(), Date.now(), engine.focusedAgentId)
      saveSeen(plan.seen)
      if (plan.unseenIds.length) state.agentEngineDispatch({ type: 'unseen/restore', agentIds: plan.unseenIds, at: Date.now() })
      return
    }
    if (engine.focusedAgentId && engine.focusedAgentId !== before.focusedAgentId) markSeen(keyOf(engine.focusedAgentId))
    for (const id of engine.order) {
      if (before.agents[id]?.unseen && engine.agents[id] && !engine.agents[id].unseen) markSeen(keyOf(id))
    }
  }), [])

  // T / E (talk to the nearest agent) and N (next agent needing attention) win over world bindings.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!handleVillageKeyDown(event)) return
      // preventDefault also keeps the letter out of any text field that is about to take focus.
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    window.addEventListener('keydown', onKeyDown, { capture: true })
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true })
  }, [])

  // Esc / canvas click / another panel ending agent-focus also ends the village focus.
  useEffect(() => useInputManager.subscribe((state, prev) => {
    const village = useOasisStore.getState().agentEngine
    if (isFocusInputState(prev.inputState) && !isFocusInputState(state.inputState)) {
      if (village.focusedAgentId) useOasisStore.getState().agentEngineDispatch({ type: 'focus', agentId: null })
      restoreVillageCameraPose()
      return
    }
    // The canvas-click "dismiss panels" path pops every UI layer, including the session view's.
    const layerDropped = prev._uiLayerStack.includes(VILLAGE_SESSION_LAYER) && !state._uiLayerStack.includes(VILLAGE_SESSION_LAYER)
    if (layerDropped && village.focusedAgentId) {
      leaveVillageFocus()
      return
    }
    // The session view needs a free mouse: undo a pointer lock that landed after focusing.
    if (state.pointerLocked && !prev.pointerLocked && village.focusedAgentId && isFocusInputState(state.inputState)) {
      useInputManager.getState().releasePointerLock()
    }
  }), [])

  useEffect(watchVillageTravelFocus, [])

  // A world agent window or picture zoom takes the camera: drop the village focus quietly.
  useEffect(() => useOasisStore.subscribe((state, prev) => {
    const tookCamera = (state.focusedAgentWindowId && !prev.focusedAgentWindowId) || (state.focusedImageId && !prev.focusedImageId)
    if (!tookCamera || !state.agentEngine.focusedAgentId) return
    discardVillageCameraPose()
    state.agentEngineDispatch({ type: 'focus', agentId: null })
  }), [])

  // The screen (F) follows the focus: N to the next agent keeps you on screens, leaving ends it.
  useEffect(() => useOasisStore.subscribe((state, prev) => {
    const next = state.agentEngine.focusedAgentId
    if (next === prev.agentEngine.focusedAgentId || !getVillageScreen()) return
    setVillageScreen(next)
  }), [])

  // Focus can also end without the input state changing: the agent was dismissed elsewhere, or an
  // observer vanished on reconnect. Hand movement, mouse look and the camera back right away.
  useEffect(() => useOasisStore.subscribe((state, prev) => {
    if (!prev.agentEngine.focusedAgentId || state.agentEngine.focusedAgentId) return
    releaseVillageFocusInput()
  }), [])

  // Phones: the primary action button says "Talk" next to an agent (MobileOasisControls).
  useEffect(() => {
    const onTalk = () => {
      const nearby = useOasisStore.getState().agentEngine.nearbyAgentId
      if (nearby) focusVillageAgent(nearby)
    }
    window.addEventListener('oasis:village-talk', onTalk)
    return () => window.removeEventListener('oasis:village-talk', onTalk)
  }, [])

  // "T talk" hint: nearest agent within reach of the avatar (or the camera in noclip).
  useEffect(() => {
    const timer = window.setInterval(updateVillageProximity, 150)
    return () => window.clearInterval(timer)
  }, [])

  // The missions agents wrote for the owner (docs/questions): an agent with an open one needs him (the "?" and its
  // number, N, the chime, walking up). Read every 30 s, and counted again when an agent joins (village-missions-client.ts).
  useEffect(() => {
    void refreshVillageMissions()
    const timer = window.setInterval(() => { void refreshVillageMissions() }, 30_000)
    let order = useOasisStore.getState().agentEngine.order
    let focused = useOasisStore.getState().agentEngine.focusedAgentId
    const unsubscribe = useOasisStore.subscribe(state => {
      const engine = state.agentEngine
      if (engine.order !== order) {
        order = engine.order
        applyVillageMissionCounts()
      }
      // Closed, or another agent opened (N, a click): the next panel starts on its thread. E <-> F keeps the page.
      if (engine.focusedAgentId !== focused) {
        if (focused) setAgentPanelTab('thread')
        focused = engine.focusedAgentId
      }
    })
    return () => {
      window.clearInterval(timer)
      unsubscribe()
    }
  }, [])

  // This computer's own voices (data/voices.local.json, never shipped): read once for the agents' Voice menu.
  useEffect(() => {
    fetch('/api/village/voices', { cache: 'no-store' })
      .then(response => (response.ok ? response.json() : null))
      .then((data: { local?: VillageVoice[] } | null) => { if (data?.local?.length) setLocalVillageVoices(data.local) })
      .catch(() => {})
  }, [])

  // Agents live in worlds: the village's world when unset, and a new agent's home where it was summoned.
  useEffect(() => watchVillageHomeWorlds(), [])

  // Online travel arrival seam (docs/missions/agents-online.md): report which local agents arrived or stayed home.
  useEffect(() => registerOnlineTravelArrivalHook(resolveOnlineTravelArrival), [])

  // Come when done (village-come.ts): who he asked to come to him when done, and who is on the way.
  useEffect(() => startVillageCome(), [])

  // At every engine start (and page load): is every villager drawn in this world, and if not, why (village-check.ts).
  useEffect(() => startVillageCheck(), [])

  // First quests 4 to 7 (onboarding.md): the signals the chain listens for, and which runtime this machine has.
  useEffect(() => startQuestSignals(), [])

  // An agent starts needing you: a chime (heard from a background tab too) and "(2) " in the tab
  // title. Browsers allow sound only after a click or key press, so every gesture (re)unlocks it.
  useEffect(() => {
    window.addEventListener('pointerdown', unlockVillageAudio, { capture: true })
    window.addEventListener('keydown', unlockVillageAudio, { capture: true })
    let known = new Set(selectAttentionQueue(useOasisStore.getState().agentEngine))
    setAttentionTitle(known.size)
    const unsubscribe = useOasisStore.subscribe((state, prev) => {
      if (state.agentEngine === prev.agentEngine) return
      const engine = state.agentEngine
      const queue = selectAttentionQueue(engine)
      if (queue.length !== known.size) setAttentionTitle(queue.length)
      const fresh = queue.find(id => !known.has(id) && !(id === engine.focusedAgentId && document.visibilityState === 'visible'))
      known = new Set(queue)
      const agent = fresh ? engine.agents[fresh] : null
      if (agent) playVillageChime(effectiveStatus(agent))
    })
    return () => {
      window.removeEventListener('pointerdown', unlockVillageAudio, { capture: true })
      window.removeEventListener('keydown', unlockVillageAudio, { capture: true })
      unsubscribe()
      setAttentionTitle(0)
    }
  }, [])

  // A permission still open after ten minutes reaches him again, once: the chime and a notice with the plain reason
  // (the owner, 26 Nov: a delete check sat 3 h 20 min while the panel said bypass). The Telegram ping already goes
  // out after two minutes when he is away (engine telegram.js), with the same words.
  useEffect(() => {
    const reminded = new Set<string>()
    const look = () => {
      const engine = useOasisStore.getState().agentEngine
      const now = Date.now()
      for (const id of engine.order) {
        const agent = engine.agents[id]
        for (const decision of agent?.decisions || []) {
          if (decision.requestKind !== 'permission' || reminded.has(decision.requestId)) continue
          if (now - decision.receivedAt < PERMISSION_REMIND_MS) continue
          reminded.add(decision.requestId)
          playVillageChime('needs-decision')
          showNotice(`${agent.name} has waited ${Math.round((now - decision.receivedAt) / 60_000)} min for you: ${permissionLead(decision)}`, 'warn')
        }
      }
    }
    const timer = window.setInterval(look, 30_000)
    return () => window.clearInterval(timer)
  }, [])

  const mdTarget = useSyncExternalStore(subscribeMdReader, getMdReaderTarget, () => null)
  const isFormWorld = useOasisStore(s => isGoogleFormWorldObjects(s.spatialWebObjects))

  // The one full-screen picture viewer (it portals itself into <body>), and the mission wall's prompt and reader.
  return (
    <>
      <VillageImageViewer />
      {mdTarget && <MarkdownReader onLazyError={closeMdReader} />}
      <VillageMissionReader />
      {/* Who is on the way to him (come when done), each with a wave-off. */}
      {!isFormWorld && <VillageComingStrip />}
      {/* The Mindcraft work counter, bottom left: hidden in Google Form worlds so forms stay bare. */}
      {!isFormWorld && <WorkVowHud />}
      {!isFormWorld && <BooksWindow />}
    </>
  )
}

function setAttentionTitle(count: number): void {
  const base = document.title.replace(/^\(\d+\) /, '')
  document.title = count > 0 ? `(${count}) ${base}` : base
}
