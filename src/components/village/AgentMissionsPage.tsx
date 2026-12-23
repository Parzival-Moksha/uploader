'use client'

// ░▒▓ AGENT MISSIONS — the "Mindcraft" page of an agent's panel ▓▒░
// The owner, 22 Nov 2026: "if you've got questions I want to see them". And 9 Dec: the panel still drew them the old way
// while Mindcraft had moved on. So this page draws nothing of its own: it is Mindcraft's list and mission detail,
// holding this agent's open missions. The panel is narrow, so it shows one or the other. X brings the list back.

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { carbonListItem } from '../../lib/village/mission-list'
import type { CarbonMission } from '../../lib/village/carbon-missions'
import { clearDictationError, stopDictation, toggleDictation } from '../../lib/voice/village-dictation'
import { missionVoiceKey } from '../../lib/village/mission-voice'
import { subscribeVillageVoiceStop, subscribeVillageVoiceToggle, takeVillageVoiceRequest } from './village-actions'
import { isMissionSendInFlight } from './mission-thread-client'
import { CarbonMissionView } from './CarbonMissions'
import { MissionList } from './MissionList'
import { useMindcraftLook } from './mindcraft-look'
import { nowChanged } from './NowMissions'
import { applyVillageMissionScore, getVillageMissions, openMissionsOf, refreshVillageMissions, subscribeVillageMissions } from './village-missions-client'

const NONE: CarbonMission[] = []

export function AgentMissionsPage({ agentId, name }: { agentId: string; name: string }) {
  // Keyed: another agent's panel starts with nothing open.
  return <AgentMissions key={agentId} agentId={agentId} name={name} />
}

function AgentMissions({ agentId, name }: { agentId: string; name: string }) {
  useMindcraftLook() // the panel can be open before Mindcraft ever was: bring the look with it
  const missions = useSyncExternalStore(subscribeVillageMissions, getVillageMissions, () => NONE)
  const [selected, setSelected] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  useEffect(() => { void refreshVillageMissions().then(() => setLoaded(true)) }, [])
  const rows = useMemo(() => openMissionsOf(agentId, missions).map(carbonListItem), [agentId, missions])
  // From every mission, not only the open ones: an answered one stays on screen until he closes it, as in Mindcraft.
  const current = selected ? missions.find(mission => mission.file === selected) ?? null : null
  const file = current?.file
  // The agent composer is unmounted in this tab. Its text stays in the agent store. The
  // mission gets V only while its own box is visible, in either the E or F panel.
  useEffect(() => {
    stopDictation(agentId)
    takeVillageVoiceRequest(agentId)
  }, [agentId])
  useEffect(() => {
    if (!file) return
    const key = missionVoiceKey(file)
    const offToggle = subscribeVillageVoiceToggle(() => {
      if (isMissionSendInFlight(`carbon:${file}`)) return
      clearDictationError(key)
      toggleDictation(key)
    })
    const offStop = subscribeVillageVoiceStop(() => stopDictation(key))
    return () => { offToggle(); offStop(); stopDictation(key) }
  }, [file])
  const changed = () => {
    void refreshVillageMissions()
    nowChanged()
  }

  return (
    <div data-agent-missions-page className="mc-scope flex min-h-0 flex-1 flex-col" onKeyDown={e => e.stopPropagation()}>
      {current ? (
        <CarbonMissionView
          key={current.file}
          mission={current}
          ownerPanelOf={agentId}
          onBack={() => setSelected(null)}
          onAnswered={changed}
          onSent={changed}
          onMission={next => {
            applyVillageMissionScore(current.markdown, next)
            void refreshVillageMissions()
          }}
        />
      ) : rows.length ? (
        <MissionList items={rows} lane="carbon" selected={null} onOpen={setSelected} />
      ) : (
        <div className="px-1 text-white/55">{loaded ? `${name} has no open mission for you.` : 'Reading the missions…'}</div>
      )}
    </div>
  )
}
