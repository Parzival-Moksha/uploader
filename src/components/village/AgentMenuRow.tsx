'use client'

import { memo, useState, useSyncExternalStore } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useKitStyle } from '../ui-kit'
import { useOasisStore } from '../../store/oasisStore'
import { agentAvatarLabel } from '../../lib/agent-avatar-catalog'
import { avatarPortraitUrlForAvatar } from '../../lib/multiplayer-identity'
import type { AgentWindow } from '../../lib/agent-window-types'
import { getViewerUserIdClient } from '../../lib/viewer-identity-client'
import { canListVoiceWindow, getVoiceInfo, useVoiceInfo, useVoiceWindowLinesVersion, voiceModelLine, type VoiceInfo } from '../../lib/village/voice-window-menu'
import { matchesVoiceWindowSearch, normalizeSearchQuery } from '../../lib/village/agents-search'
import { focusVillageVoiceWindow, getVillageAvatar, subscribeVillageAvatars } from './village-actions'
import { statusColor } from './village-status'

interface MenuRowProps {
  name: string
  label: string
  model: string
  color: string
  missions: number
  focused: boolean
  needs?: boolean
  wake?: string
  detail?: string
  avatar?: string | null
  onPick: () => void
}

const Portrait = memo(function Portrait({ avatar, name }: Pick<MenuRowProps, 'avatar' | 'name'>) {
  // A few shipped files use different names from their catalogue IDs. Custom bodies use the gallery lookup.
  const portrait = avatarPortraitUrlForAvatar(avatar)
  const thumb = portrait ? (process.env.NEXT_PUBLIC_BASE_PATH || '') + portrait : agentAvatarLabel(avatar).thumb
  const [failed, setFailed] = useState<string | null>(null)
  const initials = name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase()
  return (
    <span className="agents-portrait" aria-hidden="true">
      {thumb && failed !== thumb
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={thumb} alt="" width={48} height={48} loading="lazy" decoding="async" onError={() => setFailed(thumb)} />
        : initials || '?'}
    </span>
  )
})

/** Use the same card surface and title as Settings, with a single native button as the hit area. */
function MenuRow({ name, label, model, color, missions, focused, needs, wake, detail, avatar, onPick }: MenuRowProps) {
  const kit = useKitStyle()
  const count = missions === 1 ? '1 mission' : `${missions} missions`
  const title = [name, label, count, model, wake, detail].filter(Boolean).join(' · ')
  return (
    <button type="button" className="kit-card agents-row" data-kit-style={kit} data-needs={needs || undefined}
      aria-current={focused || undefined} title={title} onClick={onPick}>
      <Portrait avatar={avatar} name={name} />
      <span className="min-w-0 flex-1">
        <span className="kit-card-title truncate">{name}</span>
        {/* Status and missions take the first line. An optional wake that cannot fit wraps out of view, still in title. */}
        <span className="flex h-[17px] flex-wrap content-start items-center gap-x-1.5 overflow-hidden">
          <span className="flex min-w-0 max-w-full items-center gap-1.5">
            <span aria-hidden="true" className="agents-light" style={{ backgroundColor: color }} />
            <span className="truncate">{label}</span>
            <span className="shrink-0 opacity-80">· {count}</span>
          </span>
          {wake && <span className="ml-auto shrink-0 whitespace-nowrap opacity-80" data-agent-wake-line>{wake}</span>}
        </span>
        <span className="block truncate opacity-90">{model}</span>
      </span>
    </button>
  )
}

export function AgentMenuRow({ id, ...props }: Omit<MenuRowProps, 'avatar'> & { id: string }) {
  // VillageWorld resolves automatic choices and new outfits after the engine roster arrives.
  const avatar = useSyncExternalStore(subscribeVillageAvatars, () => getVillageAvatar(id), () => null)
  return <MenuRow {...props} avatar={avatar} />
}

/** Shared projection of a voice window's searchable + display fields (single source of truth). */
function describeVoiceWindow(
  win: AgentWindow,
  linked: { label?: string | null; avatar3dUrl?: string | null } | undefined,
  info: VoiceInfo | undefined,
) {
  const status = info?.status || 'idle'
  const fallbackLabel = win.agentType === 'gemini' ? 'Gemini Live' : 'Realtime Voice'
  const name = win.label || linked?.label || fallbackLabel
  const modelLine = voiceModelLine(win.agentType, info?.model)
  const color = statusColor(status === 'error' ? 'error' : status === 'idle' || status === 'stopped' ? 'idle' : 'working')
  const avatar = linked?.avatar3dUrl || info?.avatar
  return { name, status, fallbackLabel, modelLine, rawModel: info?.model, linkedLabel: linked?.label, color, avatar }
}

function VoiceRow({ win, query, onPicked }: { win: AgentWindow; query?: string; onPicked: () => void }) {
  const info = useVoiceInfo(win.id)
  const linked = useOasisStore(s => s.placedAgentAvatars.find(a => a.id === win.linkedAvatarId || a.linkedWindowId === win.id))
  const focused = useOasisStore(s => s.focusedAgentWindowId === win.id)
  const desc = describeVoiceWindow(win, linked, info)
  if (query && !matchesVoiceWindowSearch({
    label: win.label,
    linkedLabel: desc.linkedLabel,
    fallbackLabel: desc.fallbackLabel,
    agentType: win.agentType,
    status: desc.status,
    modelLine: desc.modelLine,
    rawModel: desc.rawModel,
  }, query)) return null
  return <MenuRow name={desc.name} label={desc.status} model={desc.modelLine}
    color={desc.color} missions={0} focused={focused} avatar={desc.avatar}
    onPick={() => { if (focusVillageVoiceWindow(win.id)) onPicked() }} />
}

export function useVoiceWindows(stage: boolean) {
  const viewer = getViewerUserIdClient()
  return useOasisStore(useShallow(s => stage ? [] : s.placedAgentWindows.filter(w => canListVoiceWindow(w, viewer, s.behaviors[w.id]?.visible))))
}

/**
 * Single filtered voice result set shared by VillageAgentsMenu counts, headings, rows, empty state, and Enter-to-open.
 * Reads live status/model from voice-window-menu and linked avatar names from the store via the same matcher as VoiceRow.
 */
export function useFilteredVoiceWindows(voices: AgentWindow[], query: string): AgentWindow[] {
  useVoiceWindowLinesVersion()
  const linkedAvatars = useOasisStore(s => s.placedAgentAvatars)
  if (normalizeSearchQuery(query).length === 0) return voices
  return voices.filter(win => {
    const linked = linkedAvatars.find(a => a.id === win.linkedAvatarId || a.linkedWindowId === win.id)
    const desc = describeVoiceWindow(win, linked, getVoiceInfo(win.id))
    return matchesVoiceWindowSearch({
      label: win.label,
      linkedLabel: desc.linkedLabel,
      fallbackLabel: desc.fallbackLabel,
      agentType: win.agentType,
      status: desc.status,
      modelLine: desc.modelLine,
      rawModel: desc.rawModel,
    }, query)
  })
}

export function VoiceMenuRows({ voices, query = '', onPicked }: { voices: AgentWindow[]; query?: string; onPicked: () => void }) {
  if (!voices.length) return null
  return (
    <div className="flex flex-col gap-1 mt-2" data-voice-agents>
      <div className="kit-label">Realtime voice</div>
      {voices.map(win => <VoiceRow key={win.id} win={win} query={query} onPicked={onPicked} />)}
    </div>
  )
}
