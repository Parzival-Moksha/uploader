'use client'

// ░▒▓ AGENT SESSION PANEL — the focused agent's session view + composer ▓▒░
// Opens when an agent is focused (E, click, N, roster chip). Right side on desktop, bottom sheet
// on phones. Typing never reaches the world: keydown stops here, keyup still bubbles so no
// movement key can get stuck (the WASD-stuck bug class).

import { settingsTextCss } from '@/components/forge/config/settings-text'
import { useEffect, useMemo, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from 'react'
import { storedChoicesKey } from '../../lib/village/village-identity-client'
import { kitConfirm } from '../ui-kit'
import { ACP_MODE_LABEL, GROK_MODES, HERMES_MODES, MODE_LABEL, MODE_MEANING, PERMISSION_MODES, acpModeChoice, acpModesFor, switchAgentMode } from './agent-mode'
import { CUSTOM_MODEL_VALUE, cleanModelId, harnessModelOptions, type ModelOption } from '../../lib/village/village-models'
import { useOasisStore } from '../../store/oasisStore'
import { useUILayer } from '../../lib/input-manager'
import { effectiveStatus, isClaudeParked, type EngineAgentState } from '../../store/slices/agentEngineSlice'
import { getAgentEngineClient } from '../../lib/agent-engine-client'
import { beginCancel, beginMove, moveView, movePhase, runtimeMoves, type MovePhase } from '../../lib/village/runtime-move'
import { showNotice } from '../forge/GlobalNotice'
import { AgentSessionView, StatusPill } from './AgentSessionView'
import {
  VILLAGE_SESSION_LAYER,
  focusVillageAgent,
  getSessionPanelGeometry,
  getSessionPanelWidth,
  getVillageScreen,
  leaveVillageFocus,
  sessionPanelMaxWidth,
  setSessionPanelWidth,
  subscribeSessionPanelWidth,
  subscribeVillageScreen,
  pressVillageView,
  villageEscape,
} from './village-actions'
import { VillageComposer } from './VillageComposer'
import { EffortSelect } from './EffortSelect'
import { AccountSelect } from './AccountSelect'
import { EyesToggle } from './EyesToggle'
import { ChromeToggle } from './ChromeToggle'
import { AutoSpeakKitToggle, FollowKitToggle, VoiceKitToggle } from './CompanionToggles'
import { AgentSettingsSections } from './AgentSettingsMenu'
import { usePanelLook } from './PanelLook'
import { dismissVillageAgent } from './village-leave'
import { AgentWhereBar } from './AgentWhereBar'
import { AgentPanelHeaderTabs, ThreadFontScale, ThreadFontSlider, useAgentPanelTab, useSettingsZoom } from './AgentPanelTabs'
import { AgentBuildView, hasBuildView } from './AgentBuildView'
import { dismissBuildAgent } from './build-agent-homes'
import { AgentMissionsPage } from './AgentMissionsPage'
import { MazedSettings, MazedThread } from './MazedVillage'
import { KitButton, KitSelectField, KitChip, KitTextField, kitPrompt } from '@/components/ui-kit'
import { ENDPOINT_PICKS, endpointKeyName, endpointLine, endpointReach } from '../../lib/village/any-model'
import { useMindcraftLook } from './mindcraft-look'
import { VILLAGE_FONT_BODY, VILLAGE_TYPE_CLASS, agentDisplayName, canTalkTo, cwdLabel, formatCost, modelLabel, statusColor, statusLabel } from './village-status'
import { useKitStyle } from '@/components/ui-kit'
import { raiseLayer, useLayer } from '@/lib/ui-kit/layers'
import { isAcpRuntime, RUNTIME_LABEL, type EngineRuntime } from '../../lib/agent-engine-types'
import { runtimeMenuBlocked } from './runtime-choice'
import { modePickFor, moveModeWords, rememberApplies, saveMoveMode, savedMoveMode, type MoveModeChoice } from './runtime-modes'


function useViewport() {
  const [size, setSize] = useState(() => ({
    width: typeof window === 'undefined' ? 1280 : window.innerWidth,
    height: typeof window === 'undefined' ? 800 : window.innerHeight,
  }))
  useEffect(() => {
    const onResize = () => setSize({ width: window.innerWidth, height: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return size
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Watching a session (one found on this machine, or open in the desktop app or a terminal). "Talk to it here" makes it
 * yours: the same session, not a copy.
 * If it is still open elsewhere (the desktop app, a terminal), the engine stops that idle process first; when the
 * owner types there again, the engine lets go and the Oasis goes back to watching.
 */
function ObservedFooter({ agentId }: { agentId: string }) {
  const agent = useOasisStore(s => s.agentEngine.agents[agentId])
  const [busy, setBusy] = useState(false)
  if (!agent) return null
  const takeOver = async () => {
    if (!agent.cwd || !agent.sessionId) {
      showNotice('This session has no folder or id to resume from.', 'error')
      return
    }
    setBusy(true)
    const client = getAgentEngineClient()
    try {
      const live = await client.listLive().catch(() => [])
      const openElsewhere = live.some(entry => entry.sessionId === agent.sessionId)
      if (openElsewhere && !await kitConfirm({
        title: `Talk to "${agentDisplayName(agent)}" here?`,
        body: 'Same conversation, not a copy. It is open in the desktop app or a terminal, so that window stops holding it. When you type there again, it moves back and the Oasis goes to watching. The desktop app may only show what you said here after you reopen the session there.',
        confirm: 'Talk to it here',
      })) return
      const spawned = await client.spawnAgent({ name: agentDisplayName(agent).slice(0, 32), cwd: agent.cwd, sessionId: agent.sessionId, move: openElsewhere })
      await client.unobserve(agent.id).catch(() => {})
      focusVillageAgent(spawned.id)
    } catch (error) {
      showNotice(`Could not move it here: ${describeError(error)}`, 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex shrink-0 flex-col gap-1.5 border-t border-white/10 pt-2 text-[11.5px] leading-snug opacity-90">
      <div>
        One of your Claude Code sessions, as it was last. You can read it here; to carry it on, talk to it here (on your own plan, in its own folder).
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={() => { void takeOver() }}
        className="self-start rounded-md border border-emerald-300/45 bg-emerald-400/20 px-3 py-1 text-[11.5px] font-black text-emerald-50 transition hover:bg-emerald-400/35 disabled:opacity-40"
      >
        {busy ? 'one moment…' : 'Talk to it here'}
      </button>
    </div>
  )
}

export function AgentSessionPanel() {
  useMindcraftLook()
  const agentId = useOasisStore(s => s.agentEngine.focusedAgentId)
  const agent = useOasisStore(s => (s.agentEngine.focusedAgentId ? s.agentEngine.agents[s.agentEngine.focusedAgentId] : undefined))
  const viewport = useViewport()
  useUILayer(VILLAGE_SESSION_LAYER, Boolean(agentId))
  const [busy, setBusy] = useState(false)
  const screenAgentId = useSyncExternalStore(subscribeVillageScreen, getVillageScreen, () => null)
  // On the panel layer (src/lib/ui-kit/layers.ts), with Mindcraft and the Wizard console: the later opened or clicked
  // is on top; Esc closes it when it is the topmost. Another agent opened (from Mindcraft, N) comes to the front.
  const shown = Boolean(agentId && agent && screenAgentId !== agentId)
  const zIndex = useLayer('village-session', 'panel', shown, () => villageEscape())
  useEffect(() => { if (agentId && shown) raiseLayer('village-session', 'panel') }, [agentId, shown])
  // The remembered width (the owner drags the left edge); geometry reads it, this re-renders on a change.
  useSyncExternalStore(subscribeSessionPanelWidth, getSessionPanelWidth, () => null)
  // Its own harness's models only (village-models.ts harnessModelOptions; the owner, 2 Dec: no Grok model on a Claude agent).
  const harnessModelsKey = useOasisStore(s => (agent ? JSON.stringify(harnessModelOptions(agent, Object.values(s.agentEngine.agents))) : '[]'))
  const harnessModels = useMemo(() => JSON.parse(harnessModelsKey) as ModelOption[], [harnessModelsKey])
  // Transparency + blur for all agent chats, this agent's colour (PanelLook.tsx).
  const { accent: panelAccent, ...panelLook } = usePanelLook(storedChoicesKey(agent, agentId || ''))
  // The one menu style (ui-kit): Glass keeps this agent's own colour, see-through and blur; a textured style dresses the panel like every menu.
  const menuStyle = useKitStyle()
  const textured = menuStyle !== 'glass'

  // The page shown (thread or settings): a hook, so above the early return below.
  const panelTab = useAgentPanelTab()
  // F: the agent's own screen took over (camera + composer in the world); the layer above stays pushed.
  if (!agentId || !agent || screenAgentId === agentId) return null
  const geometry = getSessionPanelGeometry(viewport.width, viewport.height)
  // Its build's read-only page, while there is one to show (else the thread, as before).
  const showingBuild = panelTab === 'build' && hasBuildView(agent)
  const shownStatus = effectiveStatus(agent)
  const color = statusColor(shownStatus)
  const models = harnessModels
  const currentModel = agent.model || 'default'
  const style = geometry.side === 'right'
    ? { top: geometry.margin, right: geometry.margin, bottom: geometry.margin, width: geometry.width, zIndex }
    : { left: geometry.margin, right: geometry.margin, bottom: geometry.margin, height: geometry.height, zIndex }

  const mazed = agent.runtime === 'mazed'
  const composer = <VillageComposer key={agent.id} agentId={agent.id} containerHeight={geometry.height} />

  // Asks in the village's dialog, plays its leaving effect, then stops it (village-leave.ts; Delete does the same).
  const dismiss = () => {
    setBusy(true)
    void dismissVillageAgent(agent.id, () => leaveVillageFocus()).finally(() => setBusy(false))
  }

  // Drag the left edge: wider to the left (remembered); double-click: the automatic width again.
  const startWidthDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const handle = event.currentTarget
    const startX = event.clientX
    const startWidth = geometry.width
    const max = sessionPanelMaxWidth(viewport.width)
    handle.setPointerCapture(event.pointerId)
    const onMove = (move: PointerEvent) => setSessionPanelWidth(Math.min(max, startWidth + (startX - move.clientX)))
    const onUp = () => {
      handle.removeEventListener('pointermove', onMove)
      handle.removeEventListener('pointerup', onUp)
      handle.removeEventListener('pointercancel', onUp)
    }
    handle.addEventListener('pointermove', onMove)
    handle.addEventListener('pointerup', onUp)
    handle.addEventListener('pointercancel', onUp)
  }

  return (
    <div
      data-ui-panel="village-session"
      data-kit-style={textured ? menuStyle : undefined}
      className={textured
        ? `kit-panel fixed flex flex-col gap-2 p-3 text-white ${VILLAGE_TYPE_CLASS}`
        : `fixed flex flex-col gap-2 rounded-xl border bg-slate-950/95 p-3 text-white shadow-[0_24px_70px_rgba(0,0,0,0.55)] backdrop-blur-xl ${VILLAGE_TYPE_CLASS}`}
      style={textured
        ? { ...style, boxShadow: `0 24px 70px rgba(0,0,0,0.55)`, fontFamily: VILLAGE_FONT_BODY }
        : { ...style, ...panelLook, borderColor: `${color}88`, boxShadow: `inset 0 3px 0 ${panelAccent}, 0 24px 70px rgba(0,0,0,0.55)`, fontFamily: VILLAGE_FONT_BODY }}
      onPointerDown={() => raiseLayer('village-session', 'panel')}
    >
      {geometry.side === 'right' && (
        <div
          onPointerDown={startWidthDrag}
          onDoubleClick={() => setSessionPanelWidth(null)}
          title="Drag to make the panel wider or narrower (double-click: automatic)"
          className="group absolute -left-1.5 bottom-6 top-6 z-10 flex w-3 cursor-ew-resize touch-none items-center justify-center"
        >
          <span className="h-16 w-1 rounded-full bg-white/15 transition group-hover:bg-white/50" />
        </div>
      )}
      {/* The name keeps its room: with Mindcraft and Settings in the header the buttons go to a second line on a
          narrow panel rather than squeezing the name to a letter per line. */}
      <div className="flex shrink-0 flex-wrap items-start justify-between gap-x-2 gap-y-1">
        <div className="min-w-[9rem] flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color, boxShadow: `0 0 10px ${color}` }} />
            <span className="min-w-0 break-words text-[17px] font-bold leading-tight tracking-wide" style={{ fontFamily: VILLAGE_FONT_BODY }}>{agentDisplayName(agent)}</span>
            <StatusPill
              status={shownStatus}
              label={`${statusLabel({ status: shownStatus, unseen: agent.unseen, parked: agent.parked, offline: agent.offline, runtime: agent.runtime })}${shownStatus === 'waiting' && agent.unseen && !isClaudeParked(agent) && !agent.offline ? ' · new reply' : ''}${agent.bridged ? ' · desktop app' : agent.readOnly ? ' · read-only' : ''}`}
            />
          </div>
          {/* The repo it works in. Its session id is on the Settings page (with Copy); the engine's status word and the
              session's API-price total went (the owner, 2026-11-23: "it feels like bloat"; "$12 since when?"). */}
          <div className="mt-0.5 truncate text-[10.5px] text-white/70" title={mazed ? 'Mazed · live voice' : (agent.cwd || '')}>
            {mazed ? 'Mazed · live voice' : (cwdLabel(agent.cwd) || 'unknown folder')}
          </div>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {/* Its pages: Mindcraft (its missions for you) and Settings; the thread when neither is pressed. */}
          <AgentPanelHeaderTabs missions={agent.openMissions || 0} build={hasBuildView(agent) ? { state: agent.build?.state || (agent.builds.some(b => b.state === 'building') ? 'building' : 'done'), observerId: 'any' } : null} />
          <KitChip tone="danger" disabled={busy} onClick={dismiss} title={mazed ? 'They leave the village and the call ends' : agent.owned ? 'Stop this agent and remove it from the village' : 'Stop observing'}>
            {agent.owned ? 'dismiss' : 'unobserve'}
          </KitChip>
          <KitChip onClick={() => pressVillageView('F')} title="Zoom into the agent's screen and talk there (F)">
            F screen
          </KitChip>
          <KitChip onClick={() => leaveVillageFocus()} title="Back to the world (Esc)" aria-label="Close">
            ✕
          </KitChip>
        </div>
      </div>

      {/* Three pages (AgentPanelTabs.tsx, chosen in the header): the thread, its missions, its settings. */}
      {panelTab === 'settings' ? (
        mazed ? <MazedSettings agent={agent} /> : <AgentControls agent={agent} />
      ) : showingBuild ? (
        <AgentBuildView agent={agent} />
      ) : panelTab === 'mindcraft' ? (
        <AgentMissionsPage agentId={agent.id} name={agent.name} />
      ) : mazed ? (
        <MazedThread agentId={agent.id} composer />
      ) : (
        <>
      {/* Where it is when that is not here: Call here / Go there / Send home (village-worlds.ts). */}
      <AgentWhereBar agentId={agent.id} />
      {/* A build agent whose build ended (one agent per video): Dismiss, and it leaves. */}
      {agent.buildFor && (agent.building?.endedAt || agent.building?.state === 'built' || agent.building?.state === 'failed') ? (
        <div data-build-agent-done className="flex shrink-0 items-center gap-2 rounded-md border border-sky-300/30 bg-sky-950/40 px-2 py-1 text-[11.5px] text-sky-50">
          <span className="min-w-0 flex-1 truncate" title={agent.building.line || undefined}>{agent.building.state === 'failed' ? 'Failed' : 'Built'}{agent.building.title ? `: ${agent.building.title}` : ''}{agent.building.line ? ` · ${agent.building.line}` : ''}. Its thread stays readable from its show agent&apos;s Build tab.</span>
          <KitChip type="button" className="shrink-0 text-[11px]" onClick={() => { void dismissBuildAgent(agent).catch(error => showNotice(`Dismiss failed: ${describeError(error)}`, 'error')) }}>Dismiss</KitChip>
        </div>
      ) : null}

      <div className="min-h-0 flex-1">
        <ThreadFontScale><AgentSessionView agentId={agent.id} variant="2d" /></ThreadFontScale>
      </div>
        </>
      )}

      {/* Keyed by agent: N to the next agent gets a fresh box, and T's "mic on" request finds it. The build's page has
          none: it is read-only, the foreman's own thread is one tab away. */}
      {panelTab === 'mindcraft' || showingBuild || mazed ? null : agent.owned ? (
        agent.alive || agent.status !== 'error' ? composer : (
          <div className="shrink-0 border-t border-white/10 pt-2 text-[11.5px] text-rose-100/90">
            The process stopped. Sending a message restarts it.
            {composer}
          </div>
        )
      ) : canTalkTo(agent) ? composer : (
        <ObservedFooter agentId={agent.id} />
      )}
    </div>
  )
}

/**
 * The agent's settings page (its panel's Settings tab, in the side panel and on the full screen): model and mode on
 * top, then thinking, account and its switches, Follow across worlds, and the thread's text size.
 */
/**
 * Its permission mode, one row per mode with what it means (agent-mode.ts): a click switches, bypass asks once, and
 * when its running process refuses, it restarts in the mode with the same conversation, without another question.
 */
function ModeChooser({ agent }: { agent: EngineAgentState }) {
  const [busy, setBusy] = useState<string | null>(null)
  const current = agent.permissionMode || agent.effectivePermissionMode || 'default'
  return (
    <div data-agent-mode-chooser className="flex flex-col gap-1">
      <div className="kit-label text-[10px] uppercase tracking-[0.12em]">Permissions</div>
      {PERMISSION_MODES.map(mode => {
        const on = mode === current
        return (
          <div key={mode} className="flex items-center gap-2">
            <KitChip
              data-mode={mode}
              pressed={on}
              tone={mode === 'bypassPermissions' ? 'danger' : undefined}
              disabled={busy !== null || on}
              onClick={() => { setBusy(mode); void switchAgentMode(agent.id, agent.name, mode).finally(() => setBusy(null)) }}
              className="w-[7.5rem] shrink-0 justify-center"
            >
              {busy === mode ? '…' : MODE_LABEL[mode]}
            </KitChip>
            <span className={`text-[11px] leading-snug ${on ? 'text-white/90' : 'text-white/55'}`}>{MODE_MEANING[mode]}</span>
          </div>
        )
      })}
    </div>
  )
}

/** Its session id, whole, to copy (it left the header: "7d97fabf. Is it the commit hash or something?"). */
function SessionIdLine({ sessionId }: { sessionId: string | null }) {
  const [copied, setCopied] = useState(false)
  if (!sessionId) return null
  return (
    <div data-agent-session-id className="flex items-center gap-2 text-[10.5px] text-white/60">
      <span className="shrink-0">Session</span>
      <code className="min-w-0 truncate font-mono text-white/80" title="Its Claude Code session id: what resume and the desktop app call it">{sessionId}</code>
      <KitChip onClick={() => { void navigator.clipboard?.writeText(sessionId).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1500) }).catch(() => {}) }}>
        {copied ? 'Copied' : 'Copy'}
      </KitChip>
    </div>
  )
}

/**
 * Unified Follow toggle at the top of every agent's Settings (walks beside you here and travels across local & online worlds).
 */
function FollowPair({ agent }: { agent: EngineAgentState }) {
  return (
    <div data-agent-follow-pair className="flex flex-col gap-1">
      <FollowKitToggle agent={agent} />
    </div>
  )
}

/** 'locked' (and 'allowed only') in one word each, with his unlock / off. Nothing when neither. */
function LockedRow({ agent }: { agent: EngineAgentState }) {
  if (!agent.locked && !agent.allowedOnly) return null
  const client = getAgentEngineClient()
  const fail = (what: string) => (error: unknown) => showNotice(`${what} failed: ${describeError(error)}`, 'error')
  return (
    <div data-agent-locked-row className="flex flex-wrap items-center gap-2 text-[11.5px]">
      {agent.locked && (
        <>
          <span data-agent-locked className="rounded border border-amber-300/50 px-1.5 py-0.5 font-semibold text-amber-100" title="Its mode, Chrome and allowed tools change only here, on your page. Keeps the village's agents and scripts from changing it by mistake or by instruction; not a wall against hostile software running as you.">locked</span>
          <KitChip type="button" onClick={() => { void client.cmd('setLocked', { agentId: agent.id, locked: false }).catch(fail('Unlock')) }} title="Unlock: its settings can be changed again">Unlock</KitChip>
        </>
      )}
      {agent.allowedOnly && (
        <>
          <span data-agent-allowed-only className="rounded border border-sky-300/50 px-1.5 py-0.5 text-sky-100" title="It runs only its allowed list; anything else is refused with one line, no card">allowed only</span>
          <KitChip type="button" onClick={() => { void client.cmd('setAllowedOnly', { agentId: agent.id, on: false }).catch(fail('Allowed only off')) }} title="Let it ask you again for anything outside its list">Off</KitChip>
        </>
      )}
    </div>
  )
}

/**
 * 'While building: these tools' (Anorak 5 Dec: one body, two threads; engine build.js): what a build in this body may
 * use, read-only here (only his own Oasis widens it, setBuildProfile); and while a build runs, that this thread is the
 * build's and his words here go into it. Nothing when it has no build profile.
 */
export function BuildRow({ agent }: { agent: EngineAgentState }) {
  const p = agent.buildProfile
  const b = agent.buildBody
  if (!p && !b) return null
  return (
    <div data-agent-build-row className="flex flex-col gap-1 text-[11.5px]">
      {b && <div data-agent-building className="text-amber-100">Building <b>{b.title}</b> now: this thread is the build. What you type here goes into it.</div>}
      {p && (
        <div data-agent-build-profile className="text-white/70" title={p.allow.join(String.fromCharCode(10))}>
          While building: {p.model || 'its own model'} · {p.allow.length} tool{p.allow.length === 1 ? '' : 's'} ({p.allow.slice(0, 3).join(', ')}{p.allow.length > 3 ? ', …' : ''}); no browser, no messages to other agents.
        </div>
      )}
    </div>
  )
}

const PANEL_RUNTIMES: Array<[EngineRuntime, string]> = [
  ['claude', 'Claude'],
  ['codex', 'Codex'],
  ['grok', 'Grok'],
  ['gemini', 'Gemini'],
  ['hermes', 'Hermes'],
  ['pi', 'Pi'],
  ['opencode', 'OpenCode'],
]

/** The mode a move starts from: on Gemini by the standing pick, the one from before it (as the engine reads it). */
const modeOfMove = (agent: EngineAgentState) => (agent.runtime === 'gemini' && agent.permissionMode === 'bypassPermissions' && agent.beforeStanding ? agent.beforeStanding.mode : agent.permissionMode) || null

/**
 * The move in flight and its result, per agent and per request, kept in the page-wide store (runtime-move.ts) so leaving
 * Settings for the chat and coming back finds it still going. The handlers below are thin: beginMove / beginCancel hold the rules.
 */
type MoveCall = () => Promise<{ booked?: boolean } | null | undefined>
function useRuntimeMove(agent: EngineAgentState) {
  const state = useSyncExternalStore(runtimeMoves.subscribe, runtimeMoves.get, runtimeMoves.get)
  const runtimeNow = agent.runtime || 'claude'
  // The engine's snapshot is the truth: a move that landed ends the wait, and a "timed out" that was only slow turns ready.
  const phase: MovePhase = movePhase(agent, runtimeNow)
  useEffect(() => { runtimeMoves.dispatch({ type: 'observe', agentId: agent.id, runtime: runtimeNow, phase, reason: agent.statusReason || undefined }) }, [agent.id, runtimeNow, phase, agent.statusReason])
  const run = (target: string, label: string, lands: string, call: MoveCall) => beginMove(runtimeMoves, {
    agent: { id: agent.id, name: agent.name, runtime: runtimeNow },
    target, label, lands, call,
    fromLabel: RUNTIME_LABEL[runtimeNow as EngineRuntime] || runtimeNow,
    describe: describeError,
    say: (text, kind) => showNotice(text, kind, kind === 'info' ? { hint: true } : undefined),
  })
  const cancel = () => beginCancel(runtimeMoves, agent.id, () => getAgentEngineClient().cmd('cancelRuntimeMove', { agentId: agent.id }), error => showNotice(`Could not take the move back: ${describeError(error)}`, 'error'))
  return { view: moveView(state, agent.id, runtimeNow), run, cancel }
}

/** Address, model and key for a move onto Any model. The command waits until Move. The key, if typed, is kept on this page first. */
function PiMove({ agent, pending, run, onCancel }: { agent: EngineAgentState; pending: boolean; run: (target: string, label: string, lands: string, call: MoveCall) => boolean; onCancel: () => void }) {
  const [address, setAddress] = useState(ENDPOINT_PICKS[0].baseUrl)
  const [model, setModel] = useState('')
  const [api, setApi] = useState<'openai' | 'anthropic'>('openai')
  const [key, setKey] = useState('')
  const [kept, setKept] = useState<string[]>([])
  const keyName = endpointKeyName(address)
  const keyKept = Boolean(keyName && kept.includes(keyName))
  const reach = endpointReach(address)
  const mode = modeOfMove(agent) || ''
  const modeOk = mode === '' || mode === 'default'
  // Pi has one mode, asking before every write. An agent in another mode picks it explicitly; the engine never does it for him.
  const [askFirst, setAskFirst] = useState(false)
  const ready = reach !== 'bad' && Boolean(model.trim()) && (modeOk || askFirst)
  useEffect(() => {
    let live = true
    getAgentEngineClient().cmd('modelKeys', {}).then(r => { if (live) setKept((r.keys || []).filter(k => k.set).map(k => k.name)) }).catch(() => { /* an older engine: no keys yet */ })
    return () => { live = false }
  }, [])
  const stopKeys = (event: { stopPropagation: () => void }) => event.stopPropagation()
  const move = () => {
    if (!ready || pending) return
    const endpoint = { baseUrl: address.trim(), model: model.trim(), api }
    run('pi', 'Pi', '', async () => {
      let used: string | undefined
      if (keyName && key.trim()) {
        const r = await getAgentEngineClient().cmd('setModelKey', { keyName, key: key.trim(), baseUrl: address.trim() })
        setKept((r.keys || []).filter(k => k.set).map(k => k.name))
        setKey('')
        used = keyName
      } else if (keyKept) used = keyName
      return getAgentEngineClient().cmd('changeRuntime', {
        agentId: agent.id,
        runtime: 'pi',
        book: true,
        ...(!modeOk && askFirst ? { mode: 'default' } : {}),
        endpoint: { ...endpoint, ...(used ? { keyName: used } : {}) },
      })
    })
  }
  return (
    <div data-agent-runtime-pi className="flex flex-col gap-2">
      <KitTextField label="Address" value={address} onChange={event => setAddress(event.target.value)} onKeyDown={stopKeys} placeholder="http://localhost:11434/v1" hint="Replace this with the address of the model." />
      {address.trim() && <div className={`text-[12px] ${reach === 'internet' ? 'text-amber-100/90' : reach === 'bad' ? 'text-rose-200/90' : 'opacity-70'}`} data-any-model-reach={reach}>{endpointLine(address)}</div>}
      <KitTextField label="Model" value={model} onChange={event => setModel(event.target.value)} onKeyDown={stopKeys} placeholder="e.g. qwen3:32b" hint="its name as that address knows it" />
      <KitTextField type="password" autoComplete="off" label="Key (optional)" value={key} onChange={event => setKey(event.target.value)} onKeyDown={stopKeys} hint="only if the address asks for one; kept in the keychain on this computer" />
      <div className="text-[12px] opacity-70" data-any-model-key={keyKept ? 'kept' : 'none'}>{keyKept ? 'A key is kept for this address.' : 'No key kept for this address.'}</div>
      {!modeOk && (
        <div data-pi-mode-pick className="flex flex-col gap-2 rounded-md border border-white/10 p-2">
          <div className="text-[12px] opacity-80">{MODE_LABEL[mode] || mode} does not exist on Pi. How should {agent.name} work there?</div>
          <div className="flex flex-wrap gap-2">
            <KitButton type="button" variant={askFirst ? 'primary' : 'plain'} disabled={pending} onClick={() => setAskFirst(v => !v)}>{askFirst ? '✓ ' : ''}Asks before every write</KitButton>
          </div>
        </div>
      )}
      <KitSelectField label="It speaks" value={api} onChange={event => setApi(event.target.value === 'anthropic' ? 'anthropic' : 'openai')} onKeyDown={stopKeys} title="Almost every address speaks the OpenAI style.">
        <option value="openai">OpenAI style (most addresses)</option>
        <option value="anthropic">Anthropic style</option>
      </KitSelectField>
      <div className="flex flex-wrap gap-2">
        <KitButton type="button" variant="primary" disabled={pending || !ready} onClick={move}>Move</KitButton>
        <KitButton type="button" variant="plain" disabled={pending} onClick={onCancel}>Cancel</KitButton>
      </div>
    </div>
  )
}

/** Runtime, from his click, between turns: same avatar, home, memory and mission, a fresh session. Any model waits for an address and a model. */
export function RuntimeChoice({ agent }: { agent: EngineAgentState }) {
  // The move in flight, from his click until the engine answers (it summarizes the thread and waits for the old process to stop).
  const { view: { switching, result: moveResult, cancelling }, run, cancel: takeBack } = useRuntimeMove(agent)
  const pending = cancelling || Boolean(switching)
  const [picked, setPicked] = useState<EngineRuntime | null>(null)
  const [needsMode, setNeedsMode] = useState<EngineRuntime | null>(null)
  const [rememberFor, setRememberFor] = useState<EngineRuntime | null>(null)
  const [, bump] = useState(0)
  const current = (agent.runtime || 'claude') as EngineRuntime
  // With strict permissions on, the engine does not apply the standing pick: Gemini is then asked about like the others.
  const [strict, setStrict] = useState(false)
  useEffect(() => {
    let live = true
    getAgentEngineClient().cmd('strictPermissions', {}).then(r => { if (live) setStrict(r.data?.on === true) }).catch(() => { /* an older engine */ })
    return () => { live = false }
  }, [agent.id, current])
  const moveFrom = modeOfMove(agent)
  const shown = picked || current
  const blocked = runtimeMenuBlocked(agent)
  // Working is no longer a reason to refuse: the pick is booked and the agent moves at its next pause (the owner, 9 Dec).
  const working = blocked === 'mid-turn'
  const can = !pending && blocked !== 'remote'
  const booked = agent.bookedMove || null
  const labelOf = (runtime: string) => PANEL_RUNTIMES.find(([id]) => id === runtime)?.[1] || RUNTIME_LABEL[runtime as EngineRuntime] || runtime
  const hint = blocked === 'remote'
    ? 'This agent runs on another machine. Its runtime stays there.'
    : working
      ? 'It is working. Pick a runtime and it moves at its next pause.'
      : 'Same avatar, home, memory and mission. A fresh session on the runtime you pick. It is told its handover file, up to 20 recent messages, excerpts of up to 10 of your recent requests (400 characters each), and a short summary of its recent history when one could be written. The rest of the older thread stays on disk; the new session does not read it.'
  useEffect(() => { setPicked(null); setNeedsMode(null); setRememberFor(null) }, [agent.id, current])
  const moveTo = (runtime: string, mode?: string) => {
    const label = labelOf(runtime)
    const lands = mode || (runtime === 'gemini' && !strict ? 'bypassPermissions' : '') // what the move lands in, for the words
    setNeedsMode(null)
    setRememberFor(null)
    run(runtime, label, lands ? moveModeWords(runtime, lands).toLowerCase() : '', () => getAgentEngineClient().cmd('changeRuntime', { agentId: agent.id, runtime, book: true, ...(mode ? { mode } : {}) }))
  }
  const choices: readonly MoveModeChoice[] = needsMode ? modePickFor(needsMode, moveFrom) : []
  const savedForAny = (['gemini', 'grok', 'codex', 'hermes'] as const).filter(r => savedMoveMode(r))
  return (
    <div className="flex flex-col gap-2">
      <KitSelectField
        label="Runtime"
        data-agent-runtime={shown}
        value={switching ? switching.runtime : shown}
        disabled={!can}
        hint={hint}
        onChange={event => {
          const runtime = event.target.value as EngineRuntime
          // Taking a booked move back is the button's job; the menu only changes what is picked.
          if (!runtime || runtime === current) { setPicked(null); setNeedsMode(null); setRememberFor(null); return }
          setNeedsMode(null)
          setRememberFor(null)
          if (runtime === 'pi') { setPicked('pi'); return }
          setPicked(null)
          // Gemini moves straight away: asks nothing is his standing pick (the engine's); only a pick he saved here overrides it.
          if (runtime === 'gemini' && !strict) { moveTo(runtime, savedMoveMode(runtime) || undefined); return }
          // His mode has no equivalent there (auto, plan, dontAsk): he picks one of the runtime's own, or uses his saved choice. The engine never picks.
          if (modePickFor(runtime, moveFrom).length) {
            const saved = savedMoveMode(runtime)
            if (saved) moveTo(runtime, saved)
            else setNeedsMode(runtime)
            return
          }
          moveTo(runtime)
        }}
        onKeyDown={event => event.stopPropagation()}
      >
        {!PANEL_RUNTIMES.some(([id]) => id === current) && <option value={current}>{RUNTIME_LABEL[current]}</option>}
        {PANEL_RUNTIMES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </KitSelectField>
      {can && !switching && (
        <div data-runtime-asks className="text-[12px] opacity-80">
          {current !== 'gemini' && (savedMoveMode('gemini') || 'bypassPermissions') === 'bypassPermissions' ? 'On Gemini this agent asks nothing before it runs commands, unless Strict permissions is on. ' : ''}Pi never asks, and OpenCode asks only if its own settings say so.
        </div>
      )}
      {switching && (
        <div data-runtime-switching={switching.runtime} role="status" aria-live="polite" className="flex items-center gap-2 text-[12px] text-sky-100">
          <span aria-hidden className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-sky-300/40 border-t-sky-200" />
          <span>Switching {agent.name} to {switching.label}... it is handing over what it was working on; this can take a little while.</span>
        </div>
      )}
      {!switching && moveResult && (
        <div data-runtime-result={moveResult.kind} role="status" className={`text-[12px] ${moveResult.kind === 'failed' ? 'text-rose-200' : moveResult.kind === 'ready' ? 'text-emerald-200' : 'text-amber-100'}`}>
          {moveResult.kind === 'ready' ? '✓ ' : moveResult.kind === 'unsure' ? '⏳ ' : '✗ '}{moveResult.text}
        </div>
      )}
      {booked && (
        <div data-runtime-booked={booked.runtime} className="flex flex-wrap items-center gap-2 text-[12px]">
          <span>Moves to {labelOf(booked.runtime)} at its next pause{booked.mode || (booked.runtime === 'gemini' && !strict) ? ` (${moveModeWords(booked.runtime, booked.mode || 'bypassPermissions').toLowerCase()})` : ''}.</span>
          <KitButton type="button" variant="plain" disabled={pending} onClick={takeBack}>Take it back</KitButton>
        </div>
      )}
      {needsMode && choices.length > 0 && (
        <div data-runtime-mode-pick={needsMode} className="flex flex-col gap-2 rounded-md border border-white/10 p-2">
          <div className="text-[12px] opacity-80">{MODE_LABEL[moveFrom || ''] || moveFrom} does not exist on {labelOf(needsMode)}. How should {agent.name} work there?</div>
          <div className="flex flex-wrap gap-2">
            {choices.map(c => (
              <KitButton key={c.mode} type="button" variant="primary" disabled={pending} onClick={() => { if (rememberApplies(rememberFor, needsMode)) saveMoveMode(needsMode, c.mode); moveTo(needsMode, c.mode) }}>{c.words}</KitButton>
            ))}
            <KitButton type="button" variant="plain" disabled={pending} onClick={() => { setNeedsMode(null); setPicked(null); setRememberFor(null) }}>Cancel</KitButton>
          </div>
          <label className="flex items-center gap-2 text-[12px] opacity-80">
            <input type="checkbox" checked={rememberApplies(rememberFor, needsMode)} onChange={event => setRememberFor(event.target.checked ? needsMode : null)} />
            Use my pick for every move to {labelOf(needsMode)}
          </label>
        </div>
      )}
      {!needsMode && savedForAny.length > 0 && current === 'claude' && (
        <div data-runtime-saved-modes className="text-[12px] opacity-70">
          {savedForAny.map(r => (
            <span key={r} className="mr-3">Moves to {labelOf(r)}: {moveModeWords(r, savedMoveMode(r) || '').toLowerCase()} (your saved pick){' '}
              <button type="button" className="underline" onClick={() => { saveMoveMode(r, null); bump(n => n + 1) }}>forget</button></span>
          ))}
        </div>
      )}
      {picked === 'pi' && current !== 'pi' && <PiMove agent={agent} pending={pending} run={run} onCancel={() => setPicked(null)} />}
    </div>
  )
}

export function AgentControls({ agent }: { agent: EngineAgentState }) {
  // Its own harness's models only (village-models.ts harnessModelOptions; the owner, 2 Dec: no Grok model on a Claude agent).
  const harnessModelsKey = useOasisStore(s => JSON.stringify(harnessModelOptions(agent, Object.values(s.agentEngine.agents))))
  const models = useMemo(() => JSON.parse(harnessModelsKey) as ModelOption[], [harnessModelsKey])
  const settingsZoom = useSettingsZoom()
  const currentModel = agent.model || (isAcpRuntime(agent.runtime) ? agent.resolvedModel || '' : 'default')
  return (
    <div data-agent-settings-tab className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1 text-[11.5px]" data-settings-text={settingsZoom}>
      <style>{settingsTextCss('[data-agent-settings-tab]', settingsZoom)}</style>
      {agent.owned ? (
        <>
          <RuntimeChoice agent={agent} />
          {/* Model, mode and thinking: one row (the owner, 2026-11-20: "they should fit in one line"). */}
          <div data-agent-model-row className="grid grid-cols-3 items-end gap-2 [&>*]:min-w-0 [&_select]:w-full">
          <KitSelectField
              label="Model"
              value={models.some(m => m.value === currentModel) ? currentModel : '__current'}
              onChange={event => {
                let model: string | null = event.target.value
                if (!model || model === '__current') return
                const switchTo = (id: string) => { getAgentEngineClient().setModel(agent.id, id).catch(error => showNotice(`Model switch failed: ${describeError(error)}`, 'error')) }
                if (model === CUSTOM_MODEL_VALUE) {
                  void kitPrompt({ title: 'Another model', label: 'Model id', body: 'Any the Claude Code CLI takes.', placeholder: 'claude-fable-5-2', confirm: 'Use it' })
                    .then(typed => { const id = cleanModelId(typed); if (id) switchTo(id) })
                  return
                }
                switchTo(model)
              }}
              onKeyDown={event => event.stopPropagation()}
            >
              {!models.some(m => m.value === currentModel) && <option value="__current">{modelLabel(agent)}</option>}
              {models.map(model => <option key={model.value} value={model.value}>{model.displayName || model.value}</option>)}
              {/* A typed id is Claude Code's (its CLI takes any claude-… id); another harness offers only its own list. */}
              {!isAcpRuntime(agent.runtime) && <option value={CUSTOM_MODEL_VALUE}>Other model id…</option>}
          </KitSelectField>
          {isAcpRuntime(agent.runtime) && (() => {
            const reported = agent.modes?.length ? agent.modes : agent.runtime === 'hermes' ? HERMES_MODES : agent.runtime === 'grok' ? GROK_MODES : []
            const modes = acpModesFor(agent.runtime, agent.runtime === 'grok' ? [...new Set([...GROK_MODES, ...reported])] : reported)
            const choice = acpModeChoice(modes, agent.permissionMode, agent.effectivePermissionMode)
            return (
            <div className="flex flex-col gap-1">
            <KitSelectField
                label="Mode"
                value={choice.value}
                onChange={event => {
                  const mode = event.target.value
                  if (!mode) return
                  void switchAgentMode(agent.id, agent.name, mode, agent.runtime)
                }}
                onKeyDown={event => event.stopPropagation()}
              >
                <option value="">{choice.emptyLabel}</option>
                {modes.map(mode => <option key={mode} value={mode}>{agent.runtime === 'opencode' && mode === 'bypassPermissions' ? "Don't ask (asks nothing)" : ACP_MODE_LABEL[mode] || mode}</option>)}
            </KitSelectField>
            {agent.runtime === 'gemini' && <div className="kit-hint" data-gemini-mode-state>In effect: {agent.effectivePermissionMode ? ACP_MODE_LABEL[agent.effectivePermissionMode] || agent.effectivePermissionMode : 'not yet reported'}. Bypass is a launch mode; entering or leaving it restarts this agent with the same session.</div>}
            </div>
            )
          })()}
          <EffortSelect agent={agent} />
          </div>
          {/* Locked by the owner (Citizens' a82d764e): one word, and his own unlock (the engine takes it only from his page). */}
          <LockedRow agent={agent} />
          <BuildRow agent={agent} />
          {!isAcpRuntime(agent.runtime) && <ModeChooser agent={agent} />}
          <FollowPair agent={agent} />
          <div className="flex flex-wrap items-center gap-2">
          {/* Its Claude account (engine accounts.js), when there is more than one. */}
          <AccountSelect agent={agent} />
          <EyesToggle agent={agent} />
          <ChromeToggle agent={agent} />
          </div>
          <VoiceKitToggle agent={agent} />
          <AutoSpeakKitToggle agent={agent} />
        </>
      ) : (
        <>
          <FollowPair agent={agent} />
        </>
      )}
      <ThreadFontSlider />
      <SessionIdLine sessionId={agent.sessionId} />
      <div className="kit-hint">{isAcpRuntime(agent.runtime) ? `${RUNTIME_LABEL[agent.runtime]}${agent.remoteHost ? ` on ${agent.remoteHost}` : ''} · ` : ''}{modelLabel(agent)}</div>
      {/* What the gear rolled down before (name, character, schedule, voice, walking, home, avatar, colour, all chats). */}
      <AgentSettingsSections agent={agent} />
    </div>
  )
}
