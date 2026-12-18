'use client'

// Mazed in the village: the same panel as every other agent. Residents are merged into the agent store, one
// call is shared by the side panel and the F screen, and a stray realtime window (the old floating menu)
// becomes a villager standing where that window's body stood.

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { KitButton, KitSelectField, KitTextField } from '@/components/ui-kit'
import { useOasisStore } from '@/store/oasisStore'
import type { EngineAgentState } from '@/store/slices/agentEngineSlice'

import { clearMazedCallBlock, endMazedCall, ensureMazedCall, setMazedSight, type MazedSight, getMazedCall, leaveMazedCall, mazedCallBlocked, setMazedMicMuted, retryMazedCall, sendMazedText, subscribeMazedCall, type MazedCallSnapshot } from '../../lib/village/mazed-call'
import { MAZED_VOICES, addMazedResident, getMazedResidents, subscribeMazedResidents, updateMazedResident, type MazedResident, type MazedVoice } from '../../lib/village/mazed-residents'
import { setVillageAgentSkin } from '../../lib/village/village-memory'
import { AgentSettingsSections } from './AgentSettingsMenu'
import { getVillageScreen, subscribeVillageScreen, takeVillageVoiceRequest } from './village-actions'
import { callVillageAgent, currentVillageWorld, getVillageHome, setVillageHome } from './village-homes'

function useMazedCall(): MazedCallSnapshot {
  const [snap, setSnap] = useState(getMazedCall)
  useEffect(() => subscribeMazedCall(() => setSnap(getMazedCall())), [])
  return snap
}

const SIGHT_WORD: Record<'camera' | 'screen' | 'world', string> = { camera: 'your camera', screen: 'your screen', world: 'the world' }

/** What Mazed is being sent, small, in the thread: so the owner sees that it really sees them. */
function SightPreview({ stream, sight }: { stream: MediaStream; sight: 'camera' | 'screen' | 'world' }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.srcObject = stream
    void el.play().catch(() => {})
    return () => { el.srcObject = null }
  }, [stream])
  return (
    <div data-mazed-sight-preview className="relative shrink-0 self-start overflow-hidden rounded-lg border border-emerald-300/40 bg-black shadow-lg">
      <video ref={ref} muted playsInline autoPlay className={`block h-[120px] w-auto max-w-[220px] object-cover ${sight === 'camera' ? '-scale-x-100' : ''}`} />
      <div className="absolute left-1.5 top-1.5 flex items-center gap-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-emerald-100">
        <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-rose-500" />
        Mazed sees {SIGHT_WORD[sight]}
      </div>
    </div>
  )
}

function residentKey(list: MazedResident[]): string {
  return list.map(resident => [resident.id, resident.name, resident.voice, resident.role, resident.avatarUrl, resident.status, resident.createdAt].join('|')).join('\n')
}

/** Home saves under way (0) or failed (when), by world and resident. The old window stays until its home is saved
 *  (Kid's second page read: a 503 lost the window with no home to replace it). A failed save is tried again later. */
const homeSaves = new Map<string, number>()
const HOME_RETRY_MS = 10_000

/** A realtime agent window is the old Mazed menu: a floating panel beside a body. It becomes a villager. */
export function adoptRealtimeWindows(): void {
  const state = useOasisStore.getState()
  // Mid-switch the windows may still be the last world's: adopt only once this world is in.
  if (!state._worldReady) return
  // Only the old Mazed window: a real-time window of another provider (OpenAI and the rest) stays a window.
  const windows = state.placedAgentWindows.filter(window => {
    if (window.agentType !== 'realtime') return false
    const avatar = window.linkedAvatarId ? state.placedAgentAvatars.find(item => item.id === window.linkedAvatarId) : undefined
    return /mazed/i.test(`${avatar?.label || ''} ${window.label || ''}`)
  })
  if (!windows.length) return
  const world = currentVillageWorld()
  for (const window of windows) {
    const avatar = window.linkedAvatarId ? state.placedAgentAvatars.find(item => item.id === window.linkedAvatarId) : undefined
    const name = (avatar?.label || window.label || 'Mazed').trim() || 'Mazed'
    let resident = getMazedResidents().find(item => item.name.toLowerCase() === name.toLowerCase())
    if (!resident) {
      const voice: MazedVoice = /sophie/i.test(`${name} ${avatar?.avatar3dUrl || ''}`) ? 'sophie' : 'derek'
      resident = addMazedResident({ name, voice, role: '', avatarUrl: avatar?.avatar3dUrl || '' })
      if (avatar?.avatar3dUrl) setVillageAgentSkin(resident.id, avatar.avatar3dUrl)
    }
    // A same-name window in a second world is the same resident: it gets a home here too, where its body stood,
    // unless it already has one in this world (Kid's page read: only the first world got a home).
    const id = resident.id
    if (world) {
      const saveKey = `${world}|${id}`
      const save = homeSaves.get(saveKey)
      if (save === 0) continue // a save is under way: this window waits for it
      const failed = save !== undefined
      if (failed && Date.now() - save < HOME_RETRY_MS) continue
      if (failed || !getVillageHome(world, id)) {
        homeSaves.set(saveKey, 0)
        const pos = avatar?.position || window.position
        const yaw = avatar?.rotation?.[1] ?? window.rotation?.[1] ?? 0
        const windowId = window.id
        const seen = window
        void setVillageHome(world, id, { x: pos[0], z: pos[2], yaw })
          .then(() => {
            homeSaves.delete(saveKey)
            // Only on the visit that started the save, and only that same window: after a switch the store holds
            // another world, where a window may carry the same id (Kid's third page read: world B lost its copy),
            // and the resident may since have been called to that world (Kid's fourth: A's late call replaced B's).
            // Gone or changed: no call, and the next pass in this world removes the window (the home is saved now).
            const now = useOasisStore.getState()
            if (now._worldReady && currentVillageWorld() === world && now.placedAgentWindows.includes(seen)) {
              now.removeAgentWindow(windowId)
              return callVillageAgent(id, world)
            }
            globalThis.setTimeout(adoptRealtimeWindows, 0)
          })
          .catch(() => {
            homeSaves.set(saveKey, Date.now())
            globalThis.setTimeout(adoptRealtimeWindows, HOME_RETRY_MS + 50)
          })
        continue
      }
    }
    state.removeAgentWindow(window.id)
  }
}

/** Keep the agent store in step with the resident list, and fold stray realtime windows into it. */
export function MazedResidentsSync() {
  useEffect(() => {
    let last = ''
    const push = () => {
      const list = getMazedResidents()
      const key = residentKey(list)
      if (key === last) return
      last = key
      useOasisStore.getState().agentEngineDispatch({ type: 'mazed/sync', residents: list })
    }
    const unsubResidents = subscribeMazedResidents(push)
    const unsubStore = useOasisStore.subscribe((state, prev) => {
      if (
        state.placedAgentWindows !== prev.placedAgentWindows
        || state.placedAgentAvatars !== prev.placedAgentAvatars
        || state.activeWorldId !== prev.activeWorldId
        || state._worldReady !== prev._worldReady
      ) adoptRealtimeWindows()
    })
    push()
    adoptRealtimeWindows()
    const later = window.setTimeout(adoptRealtimeWindows, 1200)
    return () => {
      unsubResidents()
      unsubStore()
      window.clearTimeout(later)
    }
  }, [])
  return null
}

/** The call follows the focused villager, including while the F screen replaces the side panel. */
export function MazedCallHost() {
  const focusedId = useOasisStore(s => s.agentEngine.focusedAgentId)
  const focusedRuntime = useOasisStore(s => (focusedId ? s.agentEngine.agents[focusedId]?.runtime : null))
  const screenId = useSyncExternalStore(subscribeVillageScreen, getVillageScreen, () => null)
  const screenRuntime = useOasisStore(s => (screenId ? s.agentEngine.agents[screenId]?.runtime : null))
  const residents = useOasisStore(s => s.agentEngine.mazedResidents)
  useEffect(() => {
    const id = (focusedRuntime === 'mazed' ? focusedId : null) || (screenRuntime === 'mazed' ? screenId : null)
    if (!id) {
      clearMazedCallBlock()
      leaveMazedCall()
      return
    }
    if (mazedCallBlocked(id)) return
    const resident = (residents || []).find(item => item.id === id) || getMazedResidents().find(item => item.id === id)
    if (!resident) return
    ensureMazedCall(resident)
  }, [focusedId, focusedRuntime, screenId, screenRuntime, residents])
  return null
}

const STATE_WORD: Record<MazedCallSnapshot['state'], string> = {
  idle: 'Not on a call',
  connecting: 'Calling…',
  live: 'Live · just talk',
  error: 'Call failed',
}

/** The thread page: captions from the live call, and a text box that talks into it. */
export function MazedThread({ agentId, composer = false }: { agentId: string; composer?: boolean }) {
  const snap = useMazedCall()
  const lines = snap.linesById[agentId] || []
  const live = snap.activeId === agentId
  const scroller = useRef<HTMLDivElement>(null)
  const [text, setText] = useState('')
  useEffect(() => { takeVillageVoiceRequest(agentId) }, [agentId])
  useEffect(() => {
    const el = scroller.current
    if (el) el.scrollTop = el.scrollHeight
  }, [lines.length, lines[lines.length - 1]?.text, snap.state, snap.detail])

  const send = () => {
    const value = text.trim()
    if (!value) return
    sendMazedText(value)
    setText('')
  }

  return (
    <div data-mazed-thread className="flex min-h-0 flex-1 flex-col gap-2" onKeyDown={event => event.stopPropagation()}>
      <div ref={scroller} className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1 text-[13px] leading-snug">
        {lines.length === 0 && (
          <div className="text-white/55">
            {live ? 'The microphone is on. Say something, or type it below.' : 'Walk up and press E to talk. What you said last stays here.'}
          </div>
        )}
        {lines.map(line => (
          <div
            key={line.id}
            data-mazed-line={line.role}
            className={line.role === 'user' ? 'text-sky-100' : line.role === 'assistant' ? 'text-white' : 'text-[12px] text-white/55'}
          >
            <span className="mr-1.5 text-[10px] uppercase tracking-wide text-white/40">
              {line.role === 'user' ? 'You' : line.role === 'assistant' ? 'Mazed' : line.role === 'tool' ? 'Tool' : 'Note'}
            </span>
            {line.text}
            {line.role !== 'system' && !line.final ? <span className="text-white/35"> …</span> : null}
          </div>
        ))}
      </div>
      {live && snap.state === 'live' && snap.sight && snap.sightStream && <SightPreview stream={snap.sightStream} sight={snap.sight} />}
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 text-[11px] text-white/60 [&>span]:mr-auto" data-mazed-call-state={live ? snap.state : 'idle'}>
        <span>
          {live ? STATE_WORD[snap.state] : 'Idle'}
          {live && snap.micMuted ? ' · mic muted' : ''}
          {live && snap.listening && !snap.micMuted ? ' · hearing you' : ''}
          {live && snap.speaking ? ' · speaking' : ''}
          {live && snap.detail && snap.state === 'error' ? ` · ${snap.detail}` : ''}
        </span>
        {live && snap.state === 'live' && (
          <button
            type="button"
            data-mazed-mute={snap.micMuted ? 'on' : 'off'}
            title={snap.micMuted ? 'Turn the microphone back on' : 'Mute your microphone: Mazed stops hearing you'}
            className={`rounded border px-2 py-0.5 ${snap.micMuted ? 'border-rose-300/50 bg-rose-500/20 text-rose-100' : 'border-white/20 text-white/80 hover:bg-white/10'}`}
            onClick={() => setMazedMicMuted(!snap.micMuted)}
          >
            {snap.micMuted ? '🔇 Muted' : '🎙 Mute'}
          </button>
        )}
        {live && snap.state === 'live' && (
          <select
            data-mazed-sight
            value={snap.sight || ''}
            disabled={snap.sightBusy}
            title="What Mazed sees. It can talk about what is on your camera, your screen or in the world."
            className="rounded border border-white/20 bg-black/40 px-1.5 py-0.5 text-white/85 outline-none disabled:opacity-50"
            onChange={event => setMazedSight((event.target.value || null) as MazedSight)}
          >
            <option value="">👁 Sees nothing</option>
            <option value="camera">📷 Sees your camera</option>
            <option value="screen">🖥 Sees your screen</option>
            <option value="world">🌄 Sees the world</option>
          </select>
        )}
        {live && (snap.state === 'live' || snap.state === 'connecting') && (
          <button
            type="button"
            data-mazed-hangup
            title="End the call. Mazed stops listening and talking."
            className="rounded border border-rose-300/50 bg-rose-600/30 px-2 py-0.5 text-rose-50 hover:bg-rose-600/50"
            onClick={() => endMazedCall()}
          >
            ☎ Hang up
          </button>
        )}
        {live && snap.state === 'idle' && (
          <button
            type="button"
            data-mazed-call
            title="Call them again"
            className="rounded border border-emerald-300/50 bg-emerald-600/30 px-2 py-0.5 text-emerald-50 hover:bg-emerald-600/50"
            onClick={() => retryMazedCall()}
          >
            ☎ Call
          </button>
        )}
        {live && snap.state === 'error' && (
          <button type="button" className="rounded border border-white/20 px-2 py-0.5 text-white/80 hover:bg-white/10" onClick={() => retryMazedCall()}>
            Try again
          </button>
        )}
      </div>
      {composer && (
        <form
          data-mazed-composer
          className="flex shrink-0 items-center gap-2"
          onSubmit={event => { event.preventDefault(); send() }}
        >
          <input
            value={text}
            onChange={event => setText(event.target.value)}
            placeholder={live && snap.state !== 'error' ? 'Or type it' : 'The call starts when this panel is open'}
            disabled={!live || snap.state === 'error' || snap.state === 'idle'}
            className="min-w-0 flex-1 rounded-md border border-white/15 bg-black/30 px-2 py-1.5 text-[13px] text-white outline-none placeholder:text-white/35 focus:border-white/40 disabled:opacity-50"
          />
          <KitButton type="submit" variant="primary" disabled={!live || !text.trim() || snap.state === 'error'}>Send</KitButton>
        </form>
      )}
    </div>
  )
}

/** Name, Percept voice and who they are, then the village rows that do not talk to the engine. */
export function MazedSettings({ agent }: { agent: EngineAgentState }) {
  const resident = useOasisStore(s => (s.agentEngine.mazedResidents || []).find(item => item.id === agent.id))
  const [name, setName] = useState(resident?.name || agent.name)
  const [voice, setVoice] = useState<MazedVoice>(resident?.voice || 'sophie')
  const [role, setRole] = useState(resident?.role || '')
  useEffect(() => {
    if (!resident) return
    setName(resident.name)
    setVoice(resident.voice)
    setRole(resident.role)
  }, [resident])

  const commit = (patch: Partial<Pick<MazedResident, 'name' | 'voice' | 'role'>> = {}) => {
    updateMazedResident(agent.id, {
      name: patch.name ?? name,
      voice: patch.voice ?? voice,
      role: patch.role ?? role,
    })
  }

  return (
    <div data-mazed-settings className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1" onKeyDown={event => event.stopPropagation()}>
      <KitTextField label="Name" value={name} onChange={event => setName(event.target.value)} onBlur={() => commit()} />
      <KitSelectField
        label="Voice"
        value={voice}
        title="Mazed Percept's voices. A change starts the call again."
        onChange={event => {
          const next = event.target.value === 'derek' ? 'derek' : 'sophie'
          setVoice(next)
          commit({ voice: next })
        }}
      >
        {MAZED_VOICES.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
      </KitSelectField>
      <KitTextField
        label="Who they are"
        multiline
        rows={4}
        value={role}
        placeholder="One or two sentences. They hear this at the start of a call."
        onChange={event => setRole(event.target.value)}
        onBlur={() => commit()}
      />
      <div className="text-[10.5px] leading-snug text-white/45">A change of voice or of who they are starts the call again. The microphone is on while their panel is open.</div>
      <AgentSettingsSections agent={agent} local />
    </div>
  )
}
