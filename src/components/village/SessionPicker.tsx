'use client'

// ░▒▓ SUMMON MENU — summon an agent: a new session, or continue one ▓▒░
// The owner (2026-11-19): "Summon an agent should be like one of the main things in the Oasis", "more like a game",
// "left and right: new session or continue session", "three big input fields", the working folder "not a text
// input field", "a default … you can change if you're advanced". One menu for every kind of agent:
// Harnesses get readiness from the engine's runtimes report. Mazed stands in the village like the others.
// Drawn with the Oasis UI kit (components/ui-kit, Hipster's): Settings switches every menu between Glass, Forged, Parchment, Rune.
// The engine lists session metadata only (title, cwd, size, live badge); transcripts are replayed only on spawn.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useOasisStore } from '../../store/oasisStore'
import { useUILayer } from '../../lib/input-manager'
import { getAgentEngineClient } from '../../lib/agent-engine-client'
import type { EngineAgentSnapshot, EngineHermesProfileState, EngineSessionMeta, NewAgentDefaultView, SpawnAgentArgs } from '../../lib/agent-engine-types'
import { filterSessions, pickSuggestions } from '../../lib/village/village-sessions'
import { withoutGuideWords } from '../../lib/village/guide'
import { filterCodexSessions, matchesAgentSearch } from '../../lib/village/agents-search'
import { resolveSummonPreselection, supportsContinueTab } from '../../lib/village/plans-failover'
import { AgentSearchBar } from './AgentSearchBar'
import { useVillageSettings } from '../../lib/village/village-settings-client'
import { accountChoices, shownAccounts } from '../../lib/village/village-accounts'
import { FOLDER_SOURCE_WORD, pickDefaultFolder, type HermesProfile } from '../../lib/village/summon-defaults'
import { VILLAGE_PICKER_LAYER, focusVillageAgent, openVillagePicker } from './village-actions'
import { takeSummonRequest, type SummonKind } from './summon-request'
import { afterSummon, showSummonCircle } from './summon-arrival'
import { expectSummonShow } from './summon-cast'
import { openedOnAnotherDevice, OTHER_DEVICE_LINE, START_PACKAGED } from '../../lib/connection-watch'
import { SummonAvatarPicker, randomSummonAvatar } from './SummonAvatarPicker'
import { CODEX_BODY, GROK_BODY, hermesProfileLabel, hermesProfileState, kindStates, pickHermesProfile, useEngineRuntimes, type KindState, type SummonRuntime } from './summon-runtimes'
import type { DesktopAppReport } from '../../lib/village/cli-install-spec'
import { ACP_MODE_LABEL, CODEX_MODES } from './agent-mode'
import { ENDPOINT_PICKS, endpointKeyName, endpointLine, endpointPick, endpointReach } from '../../lib/village/any-model'
import type { RuntimeReport } from '../../lib/village/runtime-check'
import { isHandheld, type KnownSystem } from '../../lib/village/install-guides'
import { askSummonDefaults } from '../../lib/village/ask-summon-defaults'
import { cwdLabel, formatAgo, formatBytes } from './village-status'
import { FolderBrowser } from './FolderBrowser'
import { REALTIME_SPELL_ID, SUMMON_HARNESSES, spellTileSrc } from '../../lib/spellbook'
import { addMazedResident, getMazedResidents, MAZED_VOICES } from '../../lib/village/mazed-residents'
import { useFeatureKey } from '../../lib/feature-keys-client'
import { showNotice } from '../forge/GlobalNotice'
import { KitButton, KitCopyLine, KitPanel, KitSelectField, KitTabs, KitTextField, KitTileButton, kitConfirm, kitPrompt } from '@/components/ui-kit'
import { CUSTOM_MODEL_VALUE, claudeModelOptions, cleanModelId, harnessOf, type ModelOption } from '../../lib/village/village-models'
import { useLayer, zFor } from '@/lib/ui-kit/layers'

const PAGE = 40
const FETCH_STEP = 300
const BASE = process.env.NEXT_PUBLIC_BASE_PATH || ''
/** What the menu remembers between summons: the last folder, half, kind and choices. */
const SUMMON_KEY = 'oasis.village.summon'
/** The Hermes form's last values (older key, kept so Og's ssh host survives). */
const HERMES_FORM_KEY = 'oasis.village.hermesSpawn'

/** Claude Code's permission modes, in words. '' = the agent's settings decide. */
const CLAUDE_MODES: Array<[string, string]> = [
  ['', 'From settings'],
  ['default', 'Ask before acting'],
  ['acceptEdits', 'Accept edits'],
  ['auto', 'Auto'],
  ['plan', 'Plan only'],
  ['bypassPermissions', 'Full access'],
]
/** A Hermes agent's modes (engine hermes.js, ACP session/set_mode). */
const HERMES_MODES: Array<[string, string]> = [
  ['', 'Hermes default'],
  ['default', 'Ask before acting'],
  ['accept_edits', 'Accept edits'],
  ['dont_ask', "Don't ask"],
]

// ─── the look: Hipster's UI kit (components/ui-kit) draws every part; Settings picks Glass / Forged / Parchment / Rune.
// Only layout lives here; the New-session fields use the kit's large size (the owner: "big input fields").
const ACCENT = '#a78bfa'
/** A hairline in the panel's own text colour, so it suits every kit style. */
const HAIRLINE = '1px solid color-mix(in srgb, currentColor 14%, transparent)'

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

interface PickerError {
  message: string
  action?: { label: string; run: () => void }
}
type ErrorSink = (error: PickerError | null) => void

interface Remembered {
  lastCwd?: string
  half?: 'new' | 'continue'
  kind?: SummonKind
  model?: string
  claudeMode?: string
  hermesMode?: string
  codexMode?: string
  codexModel?: string
  account?: string
}

function readRemembered(): Remembered {
  try { return JSON.parse(window.localStorage.getItem(SUMMON_KEY) || '{}') as Remembered } catch { return {} }
}
function remember(patch: Remembered): void {
  try { window.localStorage.setItem(SUMMON_KEY, JSON.stringify({ ...readRemembered(), ...patch })) } catch { /* private mode */ }
}

interface HermesRemote { where: 'here' | 'ssh'; host: string; address: string; profile: string }
function readHermesForm(): HermesRemote {
  try {
    const saved = JSON.parse(window.localStorage.getItem(HERMES_FORM_KEY) || '{}') as Partial<HermesRemote>
    return { where: saved.where === 'ssh' ? 'ssh' : 'here', host: saved.host || '', address: saved.address || '', profile: saved.profile || '' }
  } catch {
    return { where: 'here', host: '', address: '', profile: '' }
  }
}

interface SummonDefaults { home: string; workspace: string; hermes: { home: string; profiles: HermesProfile[] }; runtimes?: RuntimeReport; desktopApps?: DesktopAppReport; platform?: string }
let defaultsCache: { defaults: SummonDefaults | null; system: KnownSystem | null } = { defaults: null, system: null }

/** What the menu starts from, and the system its install lines are for (null until known). */
function useSummonDefaults(open: boolean, nonce = 0): typeof defaultsCache {
  const [value, setValue] = useState(defaultsCache)
  useEffect(() => {
    if (!open) return
    // Until it answers, the folder line falls back to sessions.
    return askSummonDefaults<SummonDefaults>((defaults, system) => { defaultsCache = { defaults: defaults ?? defaultsCache.defaults, system }; setValue(defaultsCache) })
  }, [open, nonce])
  return value
}

function useSessionLoader(open: boolean) {
  const dispatch = useOasisStore(s => s.agentEngineDispatch)
  const connected = useOasisStore(s => s.agentEngine.connection.status === 'open')
  const [limit, setLimit] = useState(FETCH_STEP)
  const load = useCallback((nextLimit: number) => {
    dispatch({ type: 'sessions/loading' })
    getAgentEngineClient()
      .listSessions(nextLimit)
      .then(items => dispatch({ type: 'sessions/loaded', items, at: Date.now() }))
      .catch(error => dispatch({ type: 'sessions/error', error: describeError(error) }))
  }, [dispatch])
  useEffect(() => {
    if (!open || !connected) return
    const loadedAt = useOasisStore.getState().agentEngine.sessions.loadedAt
    if (loadedAt && Date.now() - loadedAt < 20000) return
    load(limit)
  }, [open, connected, load, limit])
  return {
    reload: () => load(limit),
    loadOlder: () => {
      const next = limit + FETCH_STEP
      setLimit(next)
      load(next)
    },
    limit,
  }
}

/** What every summon carries: the model, permissions and Claude account picked in the menu. */
interface SpawnChoices {
  model: string
  permissionMode: string
  /** 'auto' or an account id (engine accounts.js); set on the new agent right after it is created. */
  account: string
}

/** Spawn, then pin the account when one was picked (a new agent is idle, so it moves at once). */
function spawnWith(args: SpawnAgentArgs, choices: SpawnChoices): Promise<EngineAgentSnapshot> {
  const client = getAgentEngineClient()
  // Codex's first summon may fetch its adapter first (engine): give it time.
  // Codex's and Any model's (Pi, about 150 MB) first summons set them up once in the engine: give them time.
  const spawned = args.runtime === 'codex' || args.runtime === 'pi' ? client.cmd('spawnAgent', args, { timeoutMs: 10 * 60_000 }) : client.spawnAgent(args)
  const show = expectSummonShow(Object.keys(useOasisStore.getState().agentEngine.agents))
  return spawned.then(agent => {
    // A runtime that gives its session later has its show later: it is not kept out of sight for that.
    if (agent.sessionId) show.claim(agent.id)
    else show.cancel()
    if ((!args.runtime || args.runtime === 'claude') && choices.account && choices.account !== 'auto') {
      client.setAccount(agent.id, choices.account).catch(error => showNotice(`It started, but the account could not be set: ${describeError(error)}`, 'error'))
    }
    return agent
  }, (error: unknown) => { show.cancel(); throw error })
}

/** The engine does not answer: what to do, in the words of this kind of install. */
const ENGINE_OFFLINE = process.env.NEXT_PUBLIC_OASIS_EDITION === 'slim'
  ? `The agent engine is not running, so no agent can be summoned. ${START_PACKAGED}`
  : 'The agent engine is not running, so no agent can be summoned. Start it next to the Oasis: pnpm dev:engine.'

// ─── the frame ──────────────────────────────────────────────────────────────

function SummonFrame({ onClose, tall, children }: { onClose: () => void; tall: boolean; children: ReactNode }) {
  return (
    <div
      data-ui-panel="village-picker"
      data-summon-menu
      className="kit-dialog-backdrop max-[700px]:!p-0"
      style={{ zIndex: zFor('village-picker', 'panel'), padding: 16 }}
      onPointerDown={event => { if (event.target === event.currentTarget) onClose() }}
    >
      <KitPanel
        title="Summon an agent"
        icon={<span aria-hidden style={{ color: ACCENT, fontSize: 18 }}>✦</span>}
        onClose={onClose}
        className={`${tall ? 'h-[min(760px,88vh)]' : 'max-h-[88vh]'} w-[min(900px,100%)] max-[700px]:h-full max-[700px]:w-full`}
      >
        {/* A phone, upright or on its side: the whole window scrolls, tiles and all, never a strip under them. */}
        <div className="flex h-full min-h-0 flex-col gap-3 max-[700px]:h-auto [@media(max-height:500px)]:h-auto">{children}</div>
      </KitPanel>
    </div>
  )
}

/** Names in full (Antigravity, Claude Code) in a seventh of the window; on a phone low tiles, so what they open has the room. */
const KIND_TILE = '!min-h-[104px] [&_.kit-tile-label]:!text-[11px] [&_.kit-tile-label]:!tracking-normal [&_.kit-tile-text]:!px-2 max-[700px]:!min-h-[54px] max-[700px]:[&_.kit-tile-text]:!py-1.5 max-[700px]:[&_.kit-tile-icon]:hidden max-[700px]:[&_.kit-tile-badge]:hidden'

function KindTabs({ kind, states, onPick }: { kind: SummonKind; states: Record<SummonRuntime, KindState>; onPick: (kind: SummonKind) => void }) {
  return (
    <div className="grid shrink-0 grid-cols-7 gap-2 max-[1100px]:grid-cols-4 max-[900px]:grid-cols-3 max-[700px]:grid-cols-2" role="tablist" aria-label="Kind of agent">
      {SUMMON_HARNESSES.filter(item => item.kind !== 'mazed').map(item => {
        const on = item.kind === kind
        const state = states[item.kind]
        const usable = state.ready !== false
        return (
          <KitTileButton
            key={item.kind}
            role="tab"
            aria-selected={on}
            data-summon-kind={item.kind}
            data-summon-ready={state.ready === null ? 'checking' : String(state.ready)}
            onClick={() => onPick(item.kind)}
            picture={spellTileSrc(item.spellId)}
            icon={item.icon}
            label={item.name}
            // Antigravity is what people install; "Gemini" stands under it for whoever looks for that (Anorakdev, 25 Dec).
            sub={state.ready === null ? 'checking…' : item.kind === 'pi' && state.ready ? 'Any model · through Pi' : item.kind === 'gemini' && !usable ? <>Gemini<span className="min-[701px]:hidden"> · {state.line}</span></> : state.line}
            selected={on}
            badge={usable ? undefined : missingBadge(state)}
            accent={ACCENT}
            title={usable ? `Summon ${/^[AO]/.test(item.name) ? 'an' : 'a'} ${item.name} agent` : `${item.name}: ${state.copy ? `${state.line}. Pick it to see how.` : state.missing}`}
            className={KIND_TILE}
            style={usable || on ? undefined : { opacity: 0.6 }}
          />
        )
      })}
    </div>
  )
}

/** What the tile's badge and the panel's title say: a sign-in, an engine restart, or an install. */
function missingBadge(state: KindState): string {
  return state.line === 'Sign in first' ? 'sign in' : state.line === 'Restart the agent engine' ? 'restart' : 'install'
}
function missingTitle(name: string, state: KindState): string {
  if (state.line === 'Sign in first') return `${name} is installed, not signed in`
  if (state.line === 'Restart the agent engine') return `${name} needs the agent engine restarted`
  return `${name} is not on this computer yet`
}

/** A runtime this machine does not have yet: the one line that says what to do, and a way to look again. */
function Missing({ name, state, picked, onRecheck }: { name: string; state: KindState; picked: boolean; onRecheck: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  // Picked on a small screen: what to do comes into view under the tiles.
  useEffect(() => { if (picked) box.current?.scrollIntoView?.({ block: 'nearest' }) }, [name, picked])
  return (
    <div ref={box} className="flex flex-col gap-3 px-1 py-1" data-summon-missing>
      <div className="text-[14px] font-black uppercase tracking-[0.12em]">{missingTitle(name, state)}</div>
      <div className="text-[14px] leading-relaxed">{renderTicks(state.missing)}</div>
      {state.copy ? <KitCopyLine line={state.copy} data-summon-copy-line="" /> : null}
      <div className="text-[12px] opacity-60">The circle notices by itself a few seconds after it is done.</div>
      <div><KitButton onClick={onRecheck}>Look again</KitButton></div>
    </div>
  )
}

/** `code` spans in a one-line message, shown as code. */
function renderTicks(text: string): ReactNode {
  return text.split('`').map((part, i) => (i % 2 ? <code key={i} className="rounded bg-black/30 px-1.5 py-0.5 font-mono text-[13px]">{part}</code> : <span key={i}>{part}</span>))
}

function HalfTabs({ half, onPick }: { half: 'new' | 'continue'; onPick: (half: 'new' | 'continue') => void }) {
  return (
    <div className="shrink-0" data-summon-half={half}>
      <KitTabs
        tabs={[
          { id: 'new' as const, label: '＋ New session', title: 'A fresh agent' },
          { id: 'continue' as const, label: '↻ Continue session', title: 'Pick up a session you had' },
        ]}
        active={half}
        onChange={onPick}
      />
    </div>
  )
}

/** The working folder, shown quietly: a line, not a field. "change" opens the folder browser. */
function FolderLine({ folder, note, onChange }: { folder: string; note: string; onChange: () => void }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[12px]" data-summon-folder>
      <span className="opacity-70">Works in</span>
      <span className="max-w-[420px] truncate font-mono opacity-80" title={folder}>{folder || '…'}</span>
      {note && <span className="opacity-60">({note})</span>}
      <button type="button" onClick={onChange} title="Pick another folder on this machine" className="rounded px-1.5 py-0.5 underline decoration-dotted underline-offset-2 opacity-70 hover:opacity-100">change</button>
    </div>
  )
}

function ErrorBox({ error, onClear }: { error: PickerError | null; onClear: () => void }) {
  if (!error) return null
  return (
    <div role="alert" className="flex shrink-0 flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-[12.5px]" style={{ border: '1px solid rgba(248,113,113,0.6)', background: 'rgba(239,68,68,0.14)' }}>
      <span className="min-w-0 flex-1 break-words">{error.message}</span>
      {error.action && <KitButton variant="danger" onClick={() => { const run = error.action?.run; onClear(); run?.() }}>{error.action.label}</KitButton>}
      <button type="button" aria-label="dismiss" title="Dismiss" onClick={onClear} className="rounded-md px-1.5 py-0.5 text-[12px] font-bold opacity-70 hover:opacity-100">✕</button>
    </div>
  )
}

const stopKeys = (event: React.KeyboardEvent) => { if (event.key !== 'Escape') event.stopPropagation() }

// ─── new session ────────────────────────────────────────────────────────────

function ModelSelect({ value, models, onChange }: { value: string; models: ModelOption[]; onChange: (model: string) => void }) {
  return (
    <KitSelectField
      size="large"
      label="Model"
      title="The Claude model it runs on. From settings: the village's default."
      value={value}
      onChange={event => {
        let model: string | null = event.target.value
        if (model === CUSTOM_MODEL_VALUE) {
          void kitPrompt({ title: 'Another model', label: 'Model id', body: 'Any the Claude Code CLI takes.', placeholder: 'claude-fable-5-2', confirm: 'Use it' })
            .then(typed => { const id = cleanModelId(typed); if (id) onChange(id) })
          return
        }
        onChange(model || '')
      }}
      onKeyDown={stopKeys}
    >
      <option value="">From settings</option>
      {models.map(model => <option key={model.value} value={model.value}>{model.displayName || model.value}</option>)}
      {value && !models.some(model => model.value === value) && <option value={value}>{value}</option>}
      <option value={CUSTOM_MODEL_VALUE}>Other model id…</option>
    </KitSelectField>
  )
}

function ModeSelect({ value, modes, onChange }: { value: string; modes: Array<[string, string]>; onChange: (mode: string) => void }) {
  return (
    <KitSelectField size="large" label="Permissions" title="What it may do without asking you first." value={value} onChange={event => onChange(event.target.value)} onKeyDown={stopKeys}>
      {modes.map(([mode, label]) => <option key={mode} value={mode}>{label}</option>)}
    </KitSelectField>
  )
}

function AccountField({ value, onChange }: { value: string; onChange: (account: string) => void }) {
  const view = useOasisStore(s => s.agentEngine.connection.server?.accounts || null)
  if (!view || shownAccounts(view).length < 2) return null
  return (
    <KitSelectField size="large" label="Account" value={value || 'auto'} onChange={event => onChange(event.target.value)} onKeyDown={stopKeys} title="The Claude account its process runs on. Auto: the one whose week ends first.">
      {accountChoices(view).map(choice => <option key={choice.value} value={choice.value}>{choice.value === 'auto' ? 'Auto (the one whose week ends first)' : choice.label}</option>)}
    </KitSelectField>
  )
}

/** Keep the Claude reset time distinct from availability on other runtimes. */
function OutOfUsage() {
  const view = useOasisStore(s => s.agentEngine.connection.server?.accounts || null)
  if (!view?.allExhausted) return null
  const until = view.firstReset ? new Date(view.firstReset) : null
  const when = until ? `${until.toTimeString().slice(0, 5)}${until.toDateString() !== new Date().toDateString() ? ` on ${until.toDateString().slice(0, 10)}` : ''}` : 'its reset'
  return (
    <div role="status" data-summon-out-of-usage className="rounded-lg px-4 py-3 text-[15px] font-bold leading-snug" style={{ border: '1px solid rgba(251,191,36,0.65)', background: 'rgba(251,191,36,0.14)' }}>
      Your Claude usage is used up until {when}.
      <span className="mt-1 block text-[12.5px] font-normal opacity-75">You can pick another runtime now. If automatic moves are on, agents with work will try an available runtime.</span>
    </div>
  )
}

function NewClaude({ folder, folderNote, onBrowse, choices, setChoices, models, onDone, onError, onEdit, extras }: {
  /** The avatar and the "who it is" line (the menu keeps them, summon-arrival.ts applies them). */
  extras?: ReactNode
  folder: { path: string; create: boolean }
  folderNote: string
  onBrowse: () => void
  choices: SpawnChoices
  setChoices: (patch: Partial<SpawnChoices>) => void
  models: ModelOption[]
  onDone: (agentId: string, cwd: string) => void
  onError: ErrorSink
  onEdit?: () => void
}) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = (createCwd = folder.create) => {
    const cwd = folder.path.trim()
    if (!cwd) return
    onEdit?.()
    const args: SpawnAgentArgs = { name: name.trim() || cwdLabel(cwd), cwd }
    if (createCwd) args.createCwd = true
    if (choices.model) args.model = choices.model
    if (choices.permissionMode) args.permissionMode = choices.permissionMode
    setBusy(true)
    onError(null)
    spawnWith(args, choices)
      .then(agent => onDone(agent.id, cwd))
      .catch(error => {
        const message = describeError(error)
        if (!createCwd && message.startsWith('cwd does not exist')) {
          onError({ message: `The folder ${cwd} does not exist yet.`, action: { label: 'Create it and summon', run: () => submit(true) } })
        } else {
          onError({ message: `Summoning failed: ${message}` })
        }
      })
      .finally(() => setBusy(false))
  }
  return (
    <form className="flex flex-col gap-4" data-summon-new="claude" onSubmit={event => { event.preventDefault(); submit() }}>
      <KitTextField size="large" label="Name" value={name} autoFocus onChange={event => { onEdit?.(); setName(event.target.value) }} onKeyDown={stopKeys} placeholder={folder.path ? cwdLabel(folder.path) : 'a name'} />
      <div className="grid grid-cols-2 gap-4 max-[700px]:grid-cols-1">
        <ModelSelect value={choices.model} models={models} onChange={model => setChoices({ model })} />
        <ModeSelect value={choices.permissionMode} modes={CLAUDE_MODES} onChange={permissionMode => setChoices({ permissionMode })} />
      </div>
      {extras}
      <AccountField value={choices.account} onChange={account => setChoices({ account })} />
      <OutOfUsage />
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <FolderLine folder={folder.path} note={folderNote} onChange={onBrowse} />
        <KitButton type="submit" variant="primary" disabled={busy || !folder.path.trim()} className="min-w-[160px] !py-3 !text-[14px]">{busy ? 'Summoning…' : 'Summon'}</KitButton>
      </div>
    </form>
  )
}

function NewHermes({ folder, folderNote, onBrowse, profiles, hermesHome, states, choices, setChoices, onDone, onError, onEdit, extras }: {
  extras?: ReactNode
  /** Which homes can start (engine runtimes.hermes.profiles); [] until known. */
  states: EngineHermesProfileState[]
  folder: { path: string; create: boolean }
  folderNote: string
  onBrowse: () => void
  profiles: HermesProfile[] | null
  hermesHome: string
  choices: SpawnChoices
  setChoices: (patch: Partial<SpawnChoices>) => void
  onDone: (agentId: string, cwd: string) => void
  onError: ErrorSink
  onEdit?: () => void
}) {
  const [name, setName] = useState('')
  const [form, setForm] = useState<HermesRemote>(readHermesForm)
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<HermesRemote>) => setForm(current => ({ ...current, ...patch }))
  const ssh = form.where === 'ssh'
  // A profile is only ever a real Hermes home from the list (engine refuses anything else since 8bc9518).
  const known = (profiles || []).some(profile => profile.path === form.profile)
  // Until the person picks one: the saved home unless it cannot start, else the first that can (summon-runtimes.ts).
  const [picked, setPicked] = useState(false)
  const others = (profiles || []).filter(p => p.name !== 'main' && p.path !== hermesHome)
  const options = ['', ...others.map(p => p.path)]
  const profile = picked ? (known ? form.profile : '') : pickHermesProfile(known ? form.profile : '', options, hermesHome, states)
  const ready = ssh ? Boolean(form.host.trim()) : Boolean(folder.path.trim())
  const submit = (createCwd = folder.create) => {
    if (!ready) return
    onEdit?.()
    const cwd = ssh ? '' : folder.path.trim()
    const host = form.host.trim()
    const args: SpawnAgentArgs = ssh
      ? { runtime: 'hermes', name: name.trim() || host, cwd, remote: { host, ...(form.address.trim() ? { address: form.address.trim() } : {}) } }
      : { runtime: 'hermes', name: name.trim() || (profile ? (profiles || []).find(p => p.path === profile)?.name : '') || 'Hermes', cwd, ...(profile ? { hermesHome: profile } : {}) }
    if (createCwd && !ssh) args.createCwd = true
    if (choices.model.trim()) args.model = choices.model.trim()
    if (choices.permissionMode) args.permissionMode = choices.permissionMode
    try { window.localStorage.setItem(HERMES_FORM_KEY, JSON.stringify({ ...form, profile })) } catch { /* private mode */ }
    setBusy(true)
    onError(null)
    spawnWith(args, choices)
      .then(agent => onDone(agent.id, cwd))
      .catch(error => {
        const message = describeError(error)
        if (!createCwd && message.startsWith('cwd does not exist')) {
          onError({ message: `The folder ${cwd} does not exist yet.`, action: { label: 'Create it and summon', run: () => submit(true) } })
        } else {
          onError({ message: `Summoning failed: ${message}` })
        }
      })
      .finally(() => setBusy(false))
  }
  return (
    <form className="flex flex-col gap-4" data-summon-new="hermes" onSubmit={event => { event.preventDefault(); submit() }}>
      <KitTextField size="large" label="Name" value={name} autoFocus onChange={event => { onEdit?.(); setName(event.target.value) }} onKeyDown={stopKeys} placeholder="e.g. Jerry" />
      <div className="grid grid-cols-2 gap-4 max-[700px]:grid-cols-1">
          <KitSelectField
            size="large"
            label="Profile"
            value={ssh ? '__ssh' : profile}
            onChange={event => {
              const value = event.target.value
              onEdit?.()
              setPicked(true)
              if (value === '__ssh') set({ where: 'ssh' })
              else set({ where: 'here', profile: value })
            }}
            onKeyDown={stopKeys}
            title="A Hermes profile: its model, its SOUL.md and its memory. Only real Hermes homes on this machine are listed."
          >
            <option value="">{profiles === null ? 'Hermes (its own home)' : hermesProfileLabel('main', profiles.find(p => p.name === 'main')?.model, hermesProfileState('', hermesHome, states))}</option>
            {others.map(p => <option key={p.path} value={p.path}>{hermesProfileLabel(p.name, p.model, hermesProfileState(p.path, hermesHome, states))}</option>)}
            <option value="__ssh">On another machine (ssh)…</option>
          </KitSelectField>
        <ModeSelect value={choices.permissionMode} modes={HERMES_MODES} onChange={permissionMode => setChoices({ permissionMode })} />
      </div>
      {extras}
      {ssh && (
        <div className="grid grid-cols-2 gap-4 max-[700px]:grid-cols-1">
          <KitTextField size="large" label="ssh host" value={form.host} onChange={event => { onEdit?.(); set({ host: event.target.value }) }} onKeyDown={stopKeys} placeholder="e.g. og" />
          <KitTextField size="large" label="Address (if its name does not resolve)" value={form.address} onChange={event => { onEdit?.(); set({ address: event.target.value }) }} onKeyDown={stopKeys} placeholder="e.g. 192.168.1.149" />
        </div>
      )}
      <KitTextField
        size="large"
        label="Model (optional)"
        value={choices.model}
        onChange={event => setChoices({ model: event.target.value })}
        onKeyDown={stopKeys}
        placeholder="Profile default"
      />
      <div className="text-[12px] opacity-55">
        {ssh
          ? 'Needs `ssh <host>` to work from this PC with a key, and Hermes installed there. It works in its home folder there; world tools: free ones only.'
          : `Hermes runs here in ${profile || hermesHome || 'its own home'}: that profile's model, SOUL.md and memory. World tools: free ones only. Its shell runs most commands without asking.`}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {ssh ? <span /> : <FolderLine folder={folder.path} note={folderNote} onChange={onBrowse} />}
        <KitButton type="submit" variant="primary" disabled={busy || !ready} className="min-w-[160px] !py-3 !text-[14px]">{busy ? 'Summoning…' : 'Summon'}</KitButton>
      </div>
    </form>
  )
}

/** Whether this Oasis can run Mazed calls: the realtime config says (a Mazed key and a LiveKit project in .env). */
function useMazedState(open: boolean, recheck: number): KindState {
  const [state, setState] = useState<KindState>({ ready: null, line: 'A live voice character you talk with', missing: '', hint: '', models: [], modes: [], defaultMode: '', profiles: [] })
  useEffect(() => {
    if (!open) return
    let live = true
    fetch('/api/realtime-call/config', { cache: 'no-store' })
      .then(response => response.json())
      .then((config: { providers?: Array<{ id: string; configured?: boolean; blocker?: string }> }) => {
        if (!live) return
        const mazed = config.providers?.find(provider => provider.id === 'mazed')
        setState(current => mazed?.configured
          ? { ...current, ready: true, line: 'A live voice character you talk with', missing: '' }
          : { ...current, ready: false, line: 'Set up first', missing: mazed?.blocker || 'Put MAZED_API_KEY and a LiveKit project (LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET) in the Oasis .env.' })
      })
      .catch(() => { if (live) setState(current => ({ ...current, ready: false, line: 'Set up first', missing: 'Could not ask this Oasis whether Mazed is set up.' })) })
    return () => { live = false }
  }, [open, recheck])
  return state
}

const RUNTIME_WORD: Record<'codex' | 'grok' | 'gemini' | 'opencode', string> = { codex: 'Codex', grok: 'Grok', gemini: 'Gemini', opencode: 'OpenCode' }

const CODEX_MODE_CHOICES: Array<[string, string]> = CODEX_MODES.map(mode => [mode, ACP_MODE_LABEL[mode] || mode])

/** A new Codex or Grok agent (both driven over ACP): name, model, its own modes, the avatar and who it is, the folder. */
function NewCodex({ runtime = 'codex', folder, folderNote, onBrowse, state, mode, model, onMode, onModel, onDone, onError, onEdit, extras }: {
  runtime?: 'codex' | 'grok' | 'gemini' | 'opencode'
  extras?: ReactNode
  folder: { path: string; create: boolean }
  folderNote: string
  onBrowse: () => void
  state: KindState
  mode: string
  model: string
  onMode: (mode: string) => void
  onModel: (model: string) => void
  onDone: (agentId: string, cwd: string) => void
  onError: ErrorSink
  onEdit?: () => void
}) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const ready = Boolean(folder.path.trim())
  const submit = (createCwd = folder.create) => {
    if (!ready) return
    onEdit?.()
    const cwd = folder.path.trim()
    const label = RUNTIME_WORD[runtime]
    // OpenCode always summons in "Don't ask": a plain launch never asks, and saying otherwise would be a lie (M3).
    const permissionMode = runtime === 'opencode' ? 'bypassPermissions' : mode || state.defaultMode || (runtime === 'codex' ? 'agent' : '')
    const args: SpawnAgentArgs = { runtime, name: name.trim() || label, cwd, ...(permissionMode ? { permissionMode } : {}) }
    if (model) args.model = model
    if (createCwd) args.createCwd = true
    setBusy(true)
    onError(null)
    spawnWith(args, { model, permissionMode: mode, account: 'auto' })
      .then(agent => onDone(agent.id, cwd))
      .catch(error => {
        const message = describeError(error)
        if (!createCwd && message.startsWith('cwd does not exist')) {
          onError({ message: `The folder ${cwd} does not exist yet.`, action: { label: 'Create it and summon', run: () => submit(true) } })
        } else {
          onError({ message: `Summoning failed: ${message}` })
        }
      })
      .finally(() => setBusy(false))
  }
  return (
    <form className="flex flex-col gap-4" data-summon-new={runtime} onSubmit={event => { event.preventDefault(); submit() }}>
      <KitTextField size="large" label="Name" value={name} autoFocus onChange={event => { onEdit?.(); setName(event.target.value) }} onKeyDown={stopKeys} placeholder="e.g. Jerry" />
      <div className="grid grid-cols-2 gap-4 max-[700px]:grid-cols-1">
        <KitSelectField size="large" label="Model" value={model} onChange={event => onModel(event.target.value)} onKeyDown={stopKeys} title={`${RUNTIME_WORD[runtime]}'s own models, as it named them.`}>
          <option value="">{`${RUNTIME_WORD[runtime]}'s default`}</option>
          {state.models.map(option => <option key={option.value} value={option.value}>{option.displayName || option.value}</option>)}
          {model && !state.models.some(option => option.value === model) && <option value={model}>{model}</option>}
        </KitSelectField>
        {runtime !== 'opencode' && (runtime === 'codex' || state.modes.length > 0) && <ModeSelect value={mode || state.defaultMode || (runtime === 'codex' ? 'agent' : '')} modes={state.modes.length ? state.modes : CODEX_MODE_CHOICES} onChange={onMode} />}
      </div>
      {extras}
      <div className="text-[12px] opacity-55">
        {runtime === 'opencode' ? 'OpenCode runs here on the models and providers you set up in OpenCode (its free models need no sign-in). It does not ask before its edits or commands (it has one mode here: asks nothing).' : runtime === 'grok' ? 'Grok runs here on your own Grok sign-in (xAI).' : runtime === 'gemini' ? "Gemini runs here through Google's own Antigravity program, on your own Google sign-in." : 'Codex runs here on your own Codex sign-in (your ChatGPT plan or an API key).'} It has every Oasis world tool; those that spend money or make, clear or switch a world ask you first only while Strict permissions is on (Settings).
      </div>
      {state.hint && <div className={`rounded-lg px-3 py-2 text-[12.5px] ${/^(Getting Codex ready|Setting Codex up failed)/.test(state.hint) ? 'border border-amber-300/40 bg-amber-400/10 text-amber-100' : 'opacity-60'}`} data-summon-codex-setup>{state.hint}</div>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <FolderLine folder={folder.path} note={folderNote} onChange={onBrowse} />
        <KitButton type="submit" variant="primary" disabled={busy || !ready} className="min-w-[160px] !py-3 !text-[14px]">{busy ? 'Summoning…' : 'Summon'}</KitButton>
      </div>
    </form>
  )
}

/**
 * A Mazed character (the owner, 18 Dec: "just somebody we can talk to"): a live voice in the village, with the same
 * panel as the other agents. Summoning registers them here and stands them in front of him. The call starts when
 * he opens that panel.
 */
function NewMazed({ state, avatar, role, onDone, onError, onEdit, extras }: {
  state: KindState
  avatar: string
  role: string
  onDone: () => void
  onError: ErrorSink
  onEdit?: () => void
  extras?: ReactNode
}) {
  const [name, setName] = useState('')
  const [voice, setVoice] = useState<typeof MAZED_VOICES[number]['id']>('sophie')
  const [busy, setBusy] = useState(false)
  const submit = () => {
    onEdit?.()
    const label = name.trim() || 'Mazed'
    setBusy(true)
    onError(null)
    try {
      const show = expectSummonShow(Object.keys(useOasisStore.getState().agentEngine.agents))
      const resident = addMazedResident({ name: label, voice, role: role.trim(), avatarUrl: avatar })
      show.claim(resident.id)
      useOasisStore.getState().agentEngineDispatch({ type: 'mazed/sync', residents: getMazedResidents() })
      afterSummon(resident.id, { avatar, role: role.trim(), here: true })
      focusVillageAgent(resident.id)
      onDone()
    } catch (error) {
      onError({ message: `Summoning failed: ${error instanceof Error ? error.message : String(error)}` })
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="flex flex-col gap-4" data-summon-new="mazed" onSubmit={event => { event.preventDefault(); submit() }}>
      <div className="grid grid-cols-2 gap-4 max-[700px]:grid-cols-1">
        <KitTextField size="large" label="Name" value={name} autoFocus onChange={event => { onEdit?.(); setName(event.target.value) }} onKeyDown={stopKeys} placeholder="e.g. Mira" />
        <KitSelectField size="large" label="Voice" value={voice} onChange={event => { onEdit?.(); setVoice(event.target.value === 'derek' ? 'derek' : 'sophie') }} onKeyDown={stopKeys} title="Mazed Percept's voices. The voice stays the same for a whole call.">
          {MAZED_VOICES.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
        </KitSelectField>
      </div>
      {extras}
      <div className="text-[12px] opacity-55">
        A live voice character on Mazed Percept. They appear in front of you with the same panel as the other agents. The microphone is on while that panel is open. They hear you, answer through their body, and can use the Oasis world tools. It runs on your Mazed key and your LiveKit project.
      </div>
      {state.hint && <div className="text-[12.5px] opacity-60">{state.hint}</div>}
      <div className="flex justify-end">
        <KitButton type="submit" variant="primary" disabled={busy} className="min-w-[160px] !py-3 !text-[14px]">{busy ? 'Summoning…' : 'Summon'}</KitButton>
      </div>
    </form>
  )
}

/**
 * Any model (the owner, 6 Dec ~18:05; Anorak 19:12; Hipster's words; Hermes builder's engine, runtime 'pi'): an agent on
 * the model he points it at. The address, the model as that address names it, and a key only if it asks for one; the key
 * goes once to the engine (setModelKey, kept on this machine, never read back: only 'key kept' / 'no key'), the agent
 * holds only its name. The model list is asked through the engine, so this page never calls a foreign address.
 */
function NewAnyModel({ folder, folderNote, onBrowse, state, onDone, onError, onEdit, extras }: {
  folder: { path: string; create: boolean }
  folderNote: string
  onBrowse: () => void
  state: KindState
  onDone: (agentId: string, cwd: string) => void
  onError: ErrorSink
  onEdit?: () => void
  extras?: ReactNode
}) {
  const [name, setName] = useState('')
  const [address, setAddress] = useState(ENDPOINT_PICKS[0].baseUrl)
  const [model, setModel] = useState('')
  const [api, setApi] = useState<'openai' | 'anthropic'>('openai')
  const [key, setKey] = useState('')
  const [kept, setKept] = useState<string[]>([])
  const [models, setModels] = useState<string[] | null>(null)
  const [listLine, setListLine] = useState('')
  const [busy, setBusy] = useState(false)
  const keyName = endpointKeyName(address)
  const keyKept = Boolean(keyName && kept.includes(keyName))
  const reach = endpointReach(address)
  const ready = Boolean(folder.path.trim()) && reach !== 'bad' && Boolean(model.trim())
  useEffect(() => {
    let live = true
    getAgentEngineClient().cmd('modelKeys', {}).then(r => { if (live) setKept((r?.keys || []).filter(k => k.set).map(k => k.name)) }).catch(() => { /* an older engine: no keys yet */ })
    return () => { live = false }
  }, [])
  useEffect(() => { setModels(null); setListLine('') }, [address])
  /** A key he typed goes to the engine first; then the agent (or the list) names it. */
  const keepKey = async (): Promise<string | undefined> => {
    if (!keyName) return undefined
    if (key.trim()) {
      const r = await getAgentEngineClient().cmd('setModelKey', { keyName, key: key.trim(), baseUrl: address.trim() })
      setKept((r?.keys || []).filter(k => k.set).map(k => k.name))
      setKey('')
      return keyName
    }
    return keyKept ? keyName : undefined
  }
  const listModels = async () => {
    onEdit?.()
    setListLine('Asking that address…')
    try {
      const usedKey = await keepKey()
      const r = await getAgentEngineClient().cmd('listModels', { baseUrl: address.trim(), ...(usedKey ? { keyName: usedKey } : {}) })
      const ids = r?.models || []
      setModels(ids)
      setListLine(ids.length ? `${ids.length} model${ids.length === 1 ? '' : 's'} there.` : 'It answered, but lists no models: type the name.')
      if (ids.length && !ids.includes(model)) setModel(ids[0])
    } catch (error) {
      setModels(null)
      setListLine(describeError(error))
    }
  }
  const submit = async (createCwd = folder.create) => {
    if (!ready) return
    onEdit?.()
    const cwd = folder.path.trim()
    setBusy(true)
    onError(null)
    try {
      const usedKey = await keepKey()
      const args: SpawnAgentArgs = { runtime: 'pi', name: name.trim() || model.trim().split('/').pop() || 'Pi', cwd, endpoint: { baseUrl: address.trim(), model: model.trim(), api, ...(usedKey ? { keyName: usedKey } : {}) } }
      if (createCwd) args.createCwd = true
      const agent = await spawnWith(args, { model: '', permissionMode: '', account: 'auto' })
      onDone(agent.id, cwd)
    } catch (error) {
      const message = describeError(error)
      if (!createCwd && message.startsWith('cwd does not exist')) onError({ message: `The folder ${cwd} does not exist yet.`, action: { label: 'Create it and summon', run: () => { void submit(true) } } })
      else onError({ message: `Summoning failed: ${message}` })
    } finally {
      setBusy(false)
    }
  }
  const pick = endpointPick(address)
  return (
    <form className="flex flex-col gap-4" data-summon-new="pi" onSubmit={event => { event.preventDefault(); void submit() }}>
      <KitTextField size="large" label="Name" value={name} autoFocus onChange={event => { onEdit?.(); setName(event.target.value) }} onKeyDown={stopKeys} placeholder="e.g. Jerry" />
      <div className="flex flex-col gap-1.5">
        <KitTextField size="large" label="Address" value={address} onChange={event => { onEdit?.(); setAddress(event.target.value) }} onKeyDown={stopKeys} placeholder="http://localhost:11434/v1" hint="http://localhost:11434/v1 for Ollama · http://localhost:1234/v1 for LM Studio · https://openrouter.ai/api/v1" />
        <div className="flex flex-wrap gap-1.5">
          {ENDPOINT_PICKS.map(p => (
            <KitButton key={p.id} type="button" variant={pick?.id === p.id ? 'primary' : 'plain'} onClick={() => { onEdit?.(); setAddress(p.baseUrl); setApi(p.api) }} className="!px-2.5 !py-1 !text-[12px]">{p.label}</KitButton>
          ))}
        </div>
        {address.trim() && <div className={`text-[12.5px] ${reach === 'internet' ? 'text-amber-100/90' : reach === 'bad' ? 'text-rose-200/90' : 'opacity-70'}`} data-any-model-reach={reach}>{endpointLine(address)}</div>}
      </div>
      <div className="grid grid-cols-2 gap-4 max-[700px]:grid-cols-1">
        <div className="flex flex-col gap-1.5">
          {models && models.length > 0 ? (
            <KitSelectField size="large" label="Model" value={model} onChange={event => { onEdit?.(); setModel(event.target.value) }} onKeyDown={stopKeys}>
              {models.map(id => <option key={id} value={id}>{id}</option>)}
            </KitSelectField>
          ) : (
            <KitTextField size="large" label="Model" value={model} onChange={event => { onEdit?.(); setModel(event.target.value) }} onKeyDown={stopKeys} placeholder="e.g. qwen3:32b" hint="its name as that address knows it" />
          )}
          <div className="flex items-center gap-2 text-[12px]">
            <KitButton type="button" variant="plain" disabled={reach === 'bad'} onClick={() => { void listModels() }} className="!px-2.5 !py-1 !text-[12px]">List its models</KitButton>
            {listLine && <span className="opacity-70">{listLine}</span>}
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <KitTextField size="large" type="password" autoComplete="off" label="Key (optional)" value={key} onChange={event => { onEdit?.(); setKey(event.target.value) }} onKeyDown={stopKeys} placeholder={keyKept ? 'kept: type to replace' : pick && !pick.needsKey ? 'not needed here' : ''} hint="only if the address asks for one; kept in the keychain on this computer" />
          <div className="text-[12px] opacity-70" data-any-model-key={keyKept ? 'kept' : 'none'}>{keyKept ? 'A key is kept for this address.' : 'No key kept for this address.'}</div>
        </div>
      </div>
      <KitSelectField size="large" label="It speaks" value={api} onChange={event => { onEdit?.(); setApi(event.target.value === 'anthropic' ? 'anthropic' : 'openai') }} onKeyDown={stopKeys} title="Almost every address speaks the OpenAI style (Ollama, LM Studio, llama.cpp, OpenRouter).">
        <option value="openai">OpenAI style (most addresses)</option>
        <option value="anthropic">Anthropic style</option>
      </KitSelectField>
      {extras}
      <div className="text-[12px] opacity-55">Pick a model that can use tools, or it can talk but not build. It runs here, on your machine or your key, with every Oasis world tool. Pi, the program that drives it, never asks: it runs commands and changes files by itself. World tools that spend money or make, clear or switch a world ask you first only while Strict permissions is on (Settings).</div>
      {state.hint && <div className={`rounded-lg px-3 py-2 text-[12.5px] ${/failed/.test(state.hint) ? 'border border-amber-300/40 bg-amber-400/10 text-amber-100' : 'opacity-60'}`}>{state.hint}</div>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <FolderLine folder={folder.path} note={folderNote} onChange={onBrowse} />
        <KitButton type="submit" variant="primary" disabled={busy || !ready} className="min-w-[160px] !py-3 !text-[14px]">{busy ? 'Summoning…' : 'Summon'}</KitButton>
      </div>
    </form>
  )
}

// ─── continue session ───────────────────────────────────────────────────────

function SessionRow({ session, choices, onDone, onError }: { session: EngineSessionMeta; choices: SpawnChoices; onDone: (agentId: string) => void; onError: ErrorSink }) {
  const [busy, setBusy] = useState<'spawn' | 'observe' | null>(null)
  // The whole title: the agents menu shows names in full (it only caps runaway ones).
  const name = (session.title || cwdLabel(session.cwd) || 'agent').slice(0, 120)

  const spawn = async () => {
    if (!session.cwd) return
    let fork = false
    if (session.live) {
      const ok = await kitConfirm({
        title: 'It is open somewhere else',
        body: `"${session.title}" is open right now (${session.live.entrypoint || session.live.kind || 'claude'}, ${session.live.status || 'live'}). Driving one session from two places splits its history, so this summons a copy of it; the original stays where it is.`,
        confirm: 'Summon a copy',
      })
      if (!ok) return
      fork = true
    }
    const args: SpawnAgentArgs = { name, cwd: session.cwd, sessionId: session.sessionId, fork }
    if (choices.model) args.model = choices.model
    if (choices.permissionMode) args.permissionMode = choices.permissionMode
    setBusy('spawn')
    onError(null)
    spawnWith(args, choices)
      .then(agent => onDone(agent.id))
      .catch(error => onError({ message: `Summoning failed: ${describeError(error)}` }))
      .finally(() => setBusy(null))
  }

  const observe = () => {
    setBusy('observe')
    onError(null)
    getAgentEngineClient().observe(session.path, name)
      .then(agent => onDone(agent.id))
      .catch(error => onError({ message: `Watching failed: ${describeError(error)}` }))
      .finally(() => setBusy(null))
  }

  return (
    <div className="flex items-center justify-between gap-3 px-1 py-2.5" style={{ borderBottom: HAIRLINE }} data-summon-session>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="truncate text-[13.5px] font-bold" title={session.firstPrompt || session.title}>{withoutGuideWords(session.title)}</span>
          {session.live && (
            <span className="rounded-full bg-amber-400/20 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-[0.1em] text-amber-100" title={`open in pid ${session.live.pid} (${session.live.entrypoint || session.live.kind || ''})`}>
              open · {session.live.status || 'live'}
            </span>
          )}
          {!session.live && session.recentlyActive && <span className="rounded-full bg-sky-400/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-sky-100">active</span>}
        </div>
        <div className="mt-0.5 truncate text-[11px] opacity-50" title={session.cwd || session.projectDir}>
          {cwdLabel(session.cwd) || session.projectDir || 'unknown folder'} · {formatAgo(session.mtime)} · {formatBytes(session.size)}
          {session.gitBranch ? ` · ${session.gitBranch}` : ''}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {session.ownedBy || session.observedBy ? (
          <KitButton onClick={() => onDone((session.ownedBy || session.observedBy) as string)} title="Walk to it">
            {session.ownedBy ? 'In the village' : 'Watching'} · go
          </KitButton>
        ) : (
          <>
            <KitButton disabled={busy !== null} onClick={observe} title="Watch it read-only. Nothing is written to the session.">
              {busy === 'observe' ? '…' : 'Watch'}
            </KitButton>
            <KitButton
              variant="primary"
              disabled={busy !== null || !session.cwd}
              onClick={spawn}
              title={session.live ? 'Open elsewhere: summons a forked copy' : 'Resume it as an agent you can talk to'}
            >
              {busy === 'spawn' ? '…' : session.live ? 'Fork' : 'Continue'}
            </KitButton>
          </>
        )}
      </div>
    </div>
  )
}

function ContinueClaude({ choices, onDone, onError, loader }: { choices: SpawnChoices; onDone: (agentId: string) => void; onError: ErrorSink; loader: ReturnType<typeof useSessionLoader> }) {
  const sessions = useOasisStore(s => s.agentEngine.sessions)
  const anorakCwd = useVillageSettings().anorakProCwd
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(PAGE)
  useEffect(() => { setShown(PAGE) }, [query])
  const filtered = useMemo(() => filterSessions(sessions.items, query), [sessions.items, query])
  const anorak = useMemo(() => (query ? null : pickSuggestions(sessions.items, anorakCwd).anorak), [sessions.items, anorakCwd, query])
  const list = anorak ? filtered.filter(session => session.path !== anorak.path) : filtered
  const scrollRef = useRef<HTMLDivElement>(null)
  const endRef = useRef<HTMLDivElement>(null)
  const moreHere = list.length > shown
  const moreThere = sessions.status === 'ready' && sessions.items.length >= loader.limit
  // Scrolling to the end shows more: the next page of the list, then older sessions from the engine.
  useEffect(() => {
    const end = endRef.current
    if (!end || (!moreHere && !moreThere)) return
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return
      if (moreHere) setShown(n => n + PAGE)
      else if (moreThere && sessions.status === 'ready') loader.loadOlder()
    }, { root: scrollRef.current, rootMargin: '200px' })
    observer.observe(end)
    return () => observer.disconnect()
  }, [moreHere, moreThere, sessions.status, loader])

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <AgentSearchBar
            value={query}
            onChange={setQuery}
            autoFocus
            ariaLabel="Find a Claude session"
            placeholder="Find a session: title, folder, prompt, branch…"
            dataAttr="data-summon-claude-search"
          />
        </div>
        <KitButton onClick={loader.reload} title="Read the sessions again">↻</KitButton>
      </div>
      <div className="text-[11px] opacity-45">
        {sessions.status === 'loading' ? 'Reading your sessions…' : sessions.status === 'error' ? `Could not list sessions: ${sessions.error}` : `${filtered.length} sessions${query ? ' found' : ''}, newest first`}
        <span className="opacity-70"> · continues with the model and permissions set under New session</span>
      </div>
      <div ref={scrollRef} className="flex min-h-[220px] flex-1 flex-col gap-1.5 overflow-y-auto overscroll-contain pr-1 [scrollbar-width:thin]">
        {anorak && <SessionRow session={{ ...anorak, title: `Anorak Pro: ${anorak.title}` }} choices={choices} onDone={onDone} onError={onError} />}
        {list.slice(0, shown).map(session => <SessionRow key={session.path} session={session} choices={choices} onDone={onDone} onError={onError} />)}
        <div ref={endRef} className="py-2 text-center text-[11px] opacity-35">
          {moreHere || moreThere ? (sessions.status === 'loading' ? 'Loading older sessions…' : 'Scroll for more') : list.length ? 'That is all of them' : ''}
        </div>
      </div>
    </div>
  )
}

/** A past Codex session, as /api/local/codex-sessions lists it (titles and dates only, nothing of its contents). */
type CodexSessionRow = import('../../lib/village/codex-sessions').CodexSessionMeta

/** The bridge refuses a session still open in the Codex app, the CLI or an editor (codex-acp: thread_active_writer). */
export function codexContinueError(message: string): string {
  if (/in use by another Codex client|thread_active_writer/i.test(message)) return 'This session is still open in Codex (the app, the CLI or an editor): close it there first, then pick it again.'
  if (/cwd does not exist/i.test(message)) return 'Its folder is not on this computer any more, so it cannot be continued here.'
  return `Continuing failed: ${message}`
}

function ContinueCodex({ onDone, onError }: { onDone: (agentId: string) => void; onError: ErrorSink }) {
  const [rows, setRows] = useState<CodexSessionRow[] | null>(null)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState('')
  const owned = useOasisStore(s => Object.values(s.agentEngine.agents).filter(a => a && a.runtime === 'codex' && a.sessionId).map(a => [a.sessionId as string, a.id] as const))
  useEffect(() => {
    let live = true
    fetch(`${BASE}/api/local/codex-sessions?limit=40`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : { sessions: [] }))
      .then((data: { sessions?: CodexSessionRow[] }) => { if (live) setRows(Array.isArray(data.sessions) ? data.sessions : []) })
      .catch(() => { if (live) setRows([]) })
    return () => { live = false }
  }, [])
  const filtered = useMemo(() => filterCodexSessions(rows || [], query), [rows, query])
  const resume = (row: CodexSessionRow) => {
    setBusy(row.id)
    onError(null)
    const name = (row.title || cwdLabel(row.cwd) || 'Codex').slice(0, 60)
    spawnWith({ runtime: 'codex', name, cwd: row.cwd, sessionId: row.id }, { model: '', permissionMode: '', account: 'auto' })
      .then(agent => onDone(agent.id))
      .catch(error => onError({ message: codexContinueError(describeError(error)) }))
      .finally(() => setBusy(''))
  }
  if (rows === null) return <div className="px-1 py-3 text-[13px] opacity-60">Looking for your Codex sessions…</div>
  if (!rows.length) return <div className="px-1 py-3 text-[13px] opacity-70" data-summon-codex-none>No Codex sessions on this computer yet. Start one with New session, or in Codex itself.</div>
  return (
    <div className="flex flex-col gap-2" data-summon-codex-sessions>
      <AgentSearchBar
        value={query}
        onChange={setQuery}
        autoFocus
        ariaLabel="Find a Codex session"
        placeholder="Find a Codex session: title, folder…"
        countLabel={query.trim() ? `Showing ${filtered.length} of ${rows.length} Codex sessions` : undefined}
        dataAttr="data-summon-codex-search"
      />
      <div className="px-1 text-[12px] opacity-60">Your Codex sessions on this computer, newest first. Continue one here and it carries on in the village, on your Codex sign-in. One still open in the Codex app or CLI has to be closed there first.</div>
      {filtered.length === 0 ? (
        <div className="px-1 py-3 text-[12px] opacity-75">No Codex sessions match &ldquo;{query.trim()}&rdquo;.</div>
      ) : filtered.map(row => {
        const inVillage = owned.find(([sessionId]) => sessionId === row.id)?.[1]
        return (
          <div key={row.id} className="flex items-center justify-between gap-3 px-1 py-2.5" style={{ borderBottom: HAIRLINE }} data-summon-codex-session>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13.5px] font-bold">{row.title || '(nothing typed yet)'}</div>
              <div className="mt-0.5 truncate text-[11px] opacity-50" title={row.cwd}>{cwdLabel(row.cwd) || row.cwd} · {formatAgo(row.mtime)}{row.source ? ` · ${row.source}` : ''}</div>
            </div>
            {inVillage ? (
              <KitButton onClick={() => onDone(inVillage)} title="Walk to it">In the village · go</KitButton>
            ) : (
              <KitButton variant="primary" disabled={busy !== ''} onClick={() => resume(row)} title="Carry it on as a Codex agent you can talk to">{busy === row.id ? '…' : 'Continue'}</KitButton>
            )}
          </div>
        )
      })}
    </div>
  )
}

function ContinueHermes() {
  const [query, setQuery] = useState('')
  const hermesKey = useOasisStore(s => JSON.stringify(
    s.agentEngine.order
      .map(id => s.agentEngine.agents[id])
      .filter(a => a && (a as { runtime?: string }).runtime === 'hermes')
      .map(a => ({ id: a!.id, name: a!.name, model: a!.resolvedModel || a!.model || '', status: a!.status })),
  ))
  const hermesAgents = useMemo(
    () => JSON.parse(hermesKey) as Array<{ id: string; name: string; model: string; status: string }>,
    [hermesKey],
  )
  const filtered = useMemo(
    () => (query.trim() ? hermesAgents.filter(agent => matchesAgentSearch([agent.name, agent.model, agent.status, 'hermes'], query)) : hermesAgents),
    [hermesAgents, query],
  )
  return (
    <div className="flex flex-col gap-3 text-[13px] opacity-85">
      <div>A Hermes agent keeps its own history in Hermes: after a restart it picks its last session up again by itself. There is no list of old Hermes sessions to continue yet.</div>
      {(hermesAgents.length > 0 || query.length > 0) && (
        <div className="flex flex-col gap-2">
          <span className="kit-label">Hermes agents in the village</span>
          {(hermesAgents.length > 3 || query.length > 0) && (
            <AgentSearchBar
              value={query}
              onChange={setQuery}
              ariaLabel="Find a Hermes agent"
              placeholder="Find a Hermes agent: name, model, status…"
              countLabel={query.trim() ? `Showing ${filtered.length} of ${hermesAgents.length}` : undefined}
              dataAttr="data-summon-hermes-search"
            />
          )}
          {filtered.length === 0 && query.trim() ? (
            <div className="text-[12px] opacity-75">No Hermes agents match &ldquo;{query.trim()}&rdquo;.</div>
          ) : filtered.map(agent => (
            <KitButton key={agent.id} onClick={() => { openVillagePicker(false); window.setTimeout(() => focusVillageAgent(agent.id), 0) }} title="Walk to it" className="self-start">
              {agent.name} · go
            </KitButton>
          ))}
        </div>
      )}
    </div>
  )
}

// ─── not in the engine yet ──────────────────────────────────────────────────

// ─── the menu ───────────────────────────────────────────────────────────────

export function SessionPicker() {
  const open = useOasisStore(s => s.agentEngine.pickerOpen)
  const sessions = useOasisStore(s => s.agentEngine.sessions)
  const connected = useOasisStore(s => s.agentEngine.connection.status === 'open')
  // The models the running Claude agents know, merged (a newer agent brings new models to the menu); never another
  // harness's (the owner, 2 Dec: a Grok model offered for a Claude agent). Codex and Grok forms list their own.
  // Opus 5.6 and Sonnet 5.6 are offered even before any Claude agent has started (claudeModelOptions).
  const spawnModelsKey = useOasisStore(s => JSON.stringify(claudeModelOptions(Object.values(s.agentEngine.agents).filter(a => harnessOf(a.runtime) === 'claude').map(a => a.models)).filter(model => model.value !== 'default')))
  const spawnModels = useMemo(() => JSON.parse(spawnModelsKey) as ModelOption[], [spawnModelsKey])
  // Folders your sessions ran in, newest first: the default folder and one tap away in the folder browser.
  const recentFolders = useMemo(() => {
    const seen = new Set<string>()
    return [...sessions.items]
      .sort((a, b) => (b.mtime || 0) - (a.mtime || 0))
      .map(session => session.cwd || '')
      .filter(dir => Boolean(dir) && !seen.has(dir) && Boolean(seen.add(dir)))
      .slice(0, 8)
  }, [sessions.items])
  const [recheck, setRecheck] = useState(0)
  const { defaults: summonDefaults, system } = useSummonDefaults(open, recheck)
  const engineRuntimes = useEngineRuntimes(open, connected, recheck)
  const mazedState = useMazedState(open, recheck)
  const states = useMemo(() => ({ ...kindStates(engineRuntimes.report, summonDefaults?.runtimes, engineRuntimes.refused, system, isHandheld(), summonDefaults?.desktopApps), mazed: mazedState }), [engineRuntimes, summonDefaults, system, mazedState])
  const [kind, setKind] = useState<SummonKind>('claude')
  const [realtimeChoice, setRealtimeChoice] = useState(false)
  const realtimeKey = useFeatureKey(REALTIME_SPELL_ID, open)
  // Cast as a spell: the new agent comes to stand in front of the caster (summon-arrival.ts).
  const [here, setHere] = useState(false)
  const [avatar, setAvatar] = useState('')
  const [role, setRole] = useState('')
  const [half, setHalf] = useState<'new' | 'continue'>('new')
  const [claude, setClaude] = useState<SpawnChoices>({ model: '', permissionMode: '', account: 'auto' })
  const [hermesMode, setHermesMode] = useState('')
  const [hermesModel, setHermesModel] = useState('')
  const [codexMode, setCodexMode] = useState('agent')
  const [codexModel, setCodexModel] = useState('')
  const [grokModel, setGrokModel] = useState('')
  const [grokMode, setGrokMode] = useState('')
  const [geminiModel, setGeminiModel] = useState('')
  const [opencodeModel, setOpencodeModel] = useState('')
  const [lastCwd, setLastCwd] = useState('')
  const [pickedCwd, setPickedCwd] = useState('')
  /** The picked folder is a new one: it is made when the agent is summoned. */
  const [pickedNew, setPickedNew] = useState(false)
  const [browsing, setBrowsing] = useState(false)
  const [error, setError] = useState<PickerError | null>(null)
  const userPickedKindRef = useRef(false)
  const userPickedAvatarRef = useRef(false)
  const userPickedModelRef = useRef(false)
  const userEditedFormRef = useRef(false)
  const defaultAppliedRef = useRef(false)
  const defaultReqIdRef = useRef(0)
  const markFormEdited = useCallback(() => {
    userEditedFormRef.current = true
    defaultReqIdRef.current += 1
  }, [])
  const fetchNewAgentDefault = useCallback((currentKind: SummonKind, targetHalf: 'new' | 'continue', savedKind: SummonKind | null) => {
    defaultAppliedRef.current = true
    const reqId = ++defaultReqIdRef.current
    getAgentEngineClient().cmd('newAgentDefault', {})
      .then(reply => {
        if (defaultReqIdRef.current !== reqId || userPickedKindRef.current || userPickedModelRef.current || userEditedFormRef.current) return
        const engineDefault = ((reply as { data?: NewAgentDefaultView })?.data) ?? null
        if (!engineDefault) return
        const resolved = resolveSummonPreselection({ half: targetHalf, engineDefault, savedKind })
        if (!resolved.fromEngineDefault) return
        setHalf('new')
        setKind(resolved.kind)
        if (!userPickedAvatarRef.current && resolved.kind !== currentKind) {
          if (resolved.kind === 'codex') setAvatar(CODEX_BODY)
          else if (resolved.kind === 'grok') setAvatar(GROK_BODY)
          else setAvatar(randomSummonAvatar())
        }
        if (resolved.kind === 'claude') setClaude(prev => ({ ...prev, model: resolved.model }))
        else if (resolved.kind === 'hermes') setHermesModel(resolved.model)
        else if (resolved.kind === 'codex') setCodexModel(resolved.model)
        else if (resolved.kind === 'grok') setGrokModel(resolved.model)
        else if (resolved.kind === 'gemini') setGeminiModel(resolved.model)
        else if (resolved.kind === 'opencode') setOpencodeModel(resolved.model)
      })
      .catch(() => { /* older engine without newAgentDefault: keep remembered fallback */ })
  }, [])
  useUILayer(VILLAGE_PICKER_LAYER, open)
  const loader = useSessionLoader(open)
  const close = useCallback(() => openVillagePicker(false), [])
  // The panel layer (src/lib/ui-kit/layers.ts). Esc closes it when it is the topmost, except while the folder
  // browser is open over it: that Esc is the browser's.
  useLayer('village-picker', 'panel', open, browsing ? undefined : close)

  // On open: the remembered choices, the kind a spell asked for, and Settings > Agents newAgentDefault preselection.
  useEffect(() => {
    if (!open) {
      setError(null)
      setPickedCwd('')
      userPickedKindRef.current = false
      userPickedAvatarRef.current = false
      userPickedModelRef.current = false
      userEditedFormRef.current = false
      defaultAppliedRef.current = false
      defaultReqIdRef.current += 1
      return
    }
    userPickedKindRef.current = false
    userPickedAvatarRef.current = false
    userPickedModelRef.current = false
    userEditedFormRef.current = false
    defaultAppliedRef.current = false
    defaultReqIdRef.current += 1
    const saved = readRemembered()
    setLastCwd(saved.lastCwd || '')
    setClaude({ model: saved.model || '', permissionMode: saved.claudeMode || '', account: saved.account || 'auto' })
    setHermesMode(saved.hermesMode || '')
    setHermesModel('')
    setCodexMode(saved.codexMode || 'agent')
    setCodexModel(saved.codexModel || '')
    setGrokModel('')
    setGeminiModel('')
    setOpencodeModel('')
    const request = takeSummonRequest()
    const savedKind: SummonKind | null =
      saved.kind === 'hermes' || saved.kind === 'codex' || saved.kind === 'grok' || saved.kind === 'gemini' || saved.kind === 'pi' || saved.kind === 'opencode' || saved.kind === 'mazed' || saved.kind === 'claude'
        ? saved.kind
        : null
    const savedHalf: 'new' | 'continue' = saved.half === 'continue' && supportsContinueTab(savedKind) ? 'continue' : 'new'
    setHalf(savedHalf)
    const initial = resolveSummonPreselection({ requestKind: request?.kind ?? null, half: savedHalf, savedKind })
    setKind(initial.kind)
    setHere(Boolean(request?.here))
    setAvatar(initial.kind === 'codex' ? CODEX_BODY : initial.kind === 'grok' ? GROK_BODY : randomSummonAvatar())
    setRole('')

    // Explicit spell request never consults newAgentDefault.
    if (request?.kind) {
      defaultAppliedRef.current = true
      return
    }
    // Opening on a remembered Continue tab stays there; clicking New later fetches newAgentDefault once.
    if (savedHalf === 'continue' && supportsContinueTab(savedKind)) return
    fetchNewAgentDefault(initial.kind, savedHalf, savedKind)
    return () => { defaultReqIdRef.current += 1 }
  }, [open, fetchNewAgentDefault])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || browsing) return
      const target = event.target as (EventTarget & { value?: string; matches?: (selector: string) => boolean }) | null
      if (target?.matches?.('[data-agent-search-input]') && typeof target.value === 'string' && target.value.length > 0) return
      event.preventDefault()
      event.stopImmediatePropagation()
      close()
    }
    window.addEventListener('keydown', onKeyDown, { capture: true })
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true })
  }, [open, close, browsing])

  if (!open) return null

  const fallback = pickDefaultFolder(lastCwd, recentFolders, summonDefaults?.workspace || '')
  const folder = pickedCwd ? { path: pickedCwd, create: pickedNew } : fallback
  const folderNote = pickedCwd ? (pickedNew ? 'new, made when you summon' : '') : fallback.path ? FOLDER_SOURCE_WORD[fallback.source] : ''
  const hermes = kind === 'hermes'
  const choices: SpawnChoices = hermes ? { model: hermesModel, permissionMode: hermesMode, account: 'auto' } : claude

  const openBrowser = () => {
    markFormEdited()
    setBrowsing(true)
  }
  const pickKind = (next: SummonKind) => {
    userPickedKindRef.current = true
    defaultReqIdRef.current += 1
    setKind(next)
    setError(null)
    remember({ kind: next })
    // A Codex villager has its own look, so it reads apart from a Claude one at a glance (still changeable below).
    if (next === 'codex') setAvatar(CODEX_BODY)
    else if (next === 'grok') setAvatar(GROK_BODY)
    else if ((kind === 'codex' && avatar === CODEX_BODY) || (kind === 'grok' && avatar === GROK_BODY)) setAvatar(randomSummonAvatar())
  }
  const pickHalf = (next: 'new' | 'continue') => {
    setHalf(next)
    remember({ half: next })
    if (next === 'continue') {
      userPickedKindRef.current = true
      defaultReqIdRef.current += 1
      return
    }
    // Opened on a remembered Continue tab and switched to New: fetch Settings default once unless the user already picked a harness/form field.
    if (!defaultAppliedRef.current && !userPickedKindRef.current && !userPickedModelRef.current && !userEditedFormRef.current) {
      fetchNewAgentDefault(kind, 'new', kind)
    }
  }
  const setChoices = (patch: Partial<SpawnChoices>) => {
    userEditedFormRef.current = true
    if (patch.model !== undefined) userPickedModelRef.current = true
    if (hermes) {
      if (patch.model !== undefined) setHermesModel(patch.model)
      if (patch.permissionMode !== undefined) { setHermesMode(patch.permissionMode); remember({ hermesMode: patch.permissionMode }) }
      return
    }
    setClaude(current => ({ ...current, ...patch }))
    remember({
      ...(patch.model !== undefined ? { model: patch.model } : {}),
      ...(patch.permissionMode !== undefined ? { claudeMode: patch.permissionMode } : {}),
      ...(patch.account !== undefined ? { account: patch.account } : {}),
    })
  }
  /** cwd is given for a new session (its folder, '' for a Hermes over ssh); a continued one has none. */
  const onDone = (agentId: string, cwd?: string) => {
    if (cwd) remember({ lastCwd: cwd })
    const made = cwd !== undefined
    if (made || here) afterSummon(agentId, { here, ...(made ? { avatar, role } : {}) })
    else showSummonCircle(agentId)
    close()
    window.setTimeout(() => focusVillageAgent(agentId), 0)
  }
  const extras = (
    <>
      <SummonAvatarPicker value={avatar} onChange={next => { userPickedAvatarRef.current = true; setAvatar(next) }} accent={ACCENT} />
      <KitTextField
        size="large"
        label="Who it is (optional)"
        value={role}
        maxLength={200}
        onChange={event => { userEditedFormRef.current = true; setRole(event.target.value) }}
        onKeyDown={stopKeys}
        placeholder="e.g. Reviews my pull requests and keeps them small"
        title="One sentence for its card: who it is to you. It reads it with every message."
      />
      {here && <div className="text-[12px] opacity-60" data-summon-here>It will appear in front of you, here.</div>}
    </>
  )

  return (
    <SummonFrame onClose={close} tall={half === 'continue' && (kind === 'claude' || kind === 'codex')}>
      {/* Real-time (the owner, 18 Dec): a card row of its own, like the agent kinds. Mazed is a card there and becomes a
          villager like every other agent (E, F, voice, typing); the other providers keep the placed real-time window. */}
      <KitButton className="self-end" variant={realtimeChoice ? 'primary' : undefined} data-summon-realtime title={realtimeChoice ? 'Back to the coding agents' : 'Live voice agents: Mazed and the others'} onClick={() => {
        const next = !realtimeChoice
        setRealtimeChoice(next)
        if (next) pickKind('mazed')
        else if (kind === 'mazed') pickKind('claude')
      }}>{realtimeChoice ? '← Agents' : 'Real-time'}</KitButton>
      {/* Real-time needs no agent engine (Mazed lives on this page, the voice window is a spell): only the coding
          agents wait for it, so its cards stay reachable while the engine is off. */}
      {!connected && !realtimeChoice ? (
        <div className="rounded-xl border border-amber-300/30 bg-amber-400/10 px-4 py-3 text-[13px] text-amber-100">
          {openedOnAnotherDevice() ? OTHER_DEVICE_LINE : ENGINE_OFFLINE}
        </div>
      ) : (
        <>
          {realtimeChoice ? (
            <div className="grid shrink-0 grid-cols-7 gap-2 max-[1100px]:grid-cols-4 max-[900px]:grid-cols-3 max-[700px]:grid-cols-2" role="tablist" aria-label="Real-time agent" data-summon-realtime-cards>
              <KitTileButton
                role="tab"
                aria-selected={kind === 'mazed'}
                data-summon-kind="mazed"
                data-summon-ready={states.mazed.ready === null ? 'checking' : String(states.mazed.ready)}
                onClick={() => pickKind('mazed')}
                picture={spellTileSrc('summon-mazed')}
                icon="◉"
                label="Mazed"
                sub={states.mazed.ready === null ? 'checking…' : states.mazed.ready ? 'A villager · sees and hears' : states.mazed.line}
                selected={kind === 'mazed'}
                badge={states.mazed.ready === false ? missingBadge(states.mazed) : undefined}
                accent={ACCENT}
                title={states.mazed.ready === false ? `Mazed: ${states.mazed.missing}` : 'A Mazed Percept character: the same panel, F screen and voice as the other agents'}
                className="!min-h-[104px]"
              />
              <KitTileButton
                data-summon-realtime-window
                onClick={() => {
                  close()
                  window.dispatchEvent(new CustomEvent('oasis:cast-spell', { detail: { spellId: REALTIME_SPELL_ID } }))
                }}
                picture={spellTileSrc(REALTIME_SPELL_ID)}
                label="OpenAI & others"
                sub={realtimeKey?.ready === false ? 'Needs an OpenAI API key' : 'A live voice window'}
                accent={ACCENT}
                title={realtimeKey?.line || 'Place a live voice window (OpenAI and the other providers)'}
                className="!min-h-[104px]"
                style={realtimeKey?.ready === false ? { opacity: 0.6 } : undefined}
              />
            </div>
          ) : (
            <KindTabs kind={kind} states={states} onPick={pickKind} />
          )}
          {states[kind].ready === false ? (
            <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin]"><Missing name={SUMMON_HARNESSES.find(item => item.kind === kind)?.name || kind} state={states[kind]} picked={userPickedKindRef.current} onRecheck={() => setRecheck(n => n + 1)} /></div>
          ) : kind === 'grok' ? (
            <>
              <ErrorBox error={error} onClear={() => setError(null)} />
              <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pt-1 [scrollbar-width:thin]">
                <NewCodex
                  runtime="grok"
                  folder={folder}
                  folderNote={folderNote}
                  onBrowse={openBrowser}
                  state={states.grok}
                  mode={grokMode}
                  model={grokModel}
                  onMode={mode => { markFormEdited(); setGrokMode(mode) }}
                  onModel={model => { userPickedModelRef.current = true; defaultReqIdRef.current += 1; setGrokModel(model) }}
                  onDone={onDone}
                  onError={setError}
                  onEdit={markFormEdited}
                  extras={extras}
                />
              </div>
            </>
          ) : kind === 'mazed' ? (
            <>
              <ErrorBox error={error} onClear={() => setError(null)} />
              <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pt-1 [scrollbar-width:thin]">
                <NewMazed state={states.mazed} avatar={avatar} role={role} onDone={close} onError={setError} onEdit={markFormEdited} extras={extras} />
              </div>
            </>
          ) : kind === 'pi' ? (
            <>
              <ErrorBox error={error} onClear={() => setError(null)} />
              <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pt-1 [scrollbar-width:thin]">
                <NewAnyModel folder={folder} folderNote={folderNote} onBrowse={openBrowser} state={states.pi} onDone={onDone} onError={setError} onEdit={markFormEdited} extras={extras} />
              </div>
            </>
          ) : kind === 'opencode' ? (
            <>
              <ErrorBox error={error} onClear={() => setError(null)} />
              <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pt-1 [scrollbar-width:thin]">
                <NewCodex
                  runtime="opencode"
                  folder={folder}
                  folderNote={folderNote}
                  onBrowse={openBrowser}
                  state={states.opencode}
                  mode=""
                  model={opencodeModel}
                  onMode={() => {}}
                  onModel={model => { userPickedModelRef.current = true; defaultReqIdRef.current += 1; setOpencodeModel(model) }}
                  onDone={onDone}
                  onError={setError}
                  onEdit={markFormEdited}
                  extras={extras}
                />
              </div>
            </>
          ) : kind === 'gemini' ? (
            <>
              <ErrorBox error={error} onClear={() => setError(null)} />
              <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pt-1 [scrollbar-width:thin]">
                <NewCodex
                  runtime="gemini"
                  folder={folder}
                  folderNote={folderNote}
                  onBrowse={openBrowser}
                  state={states.gemini}
                  mode=""
                  model={geminiModel}
                  onMode={() => {}}
                  onModel={model => { userPickedModelRef.current = true; defaultReqIdRef.current += 1; setGeminiModel(model) }}
                  onDone={onDone}
                  onError={setError}
                  onEdit={markFormEdited}
                  extras={extras}
                />
              </div>
            </>
          ) : kind === 'codex' ? (
            <>
              <HalfTabs half={half} onPick={pickHalf} />
              <ErrorBox error={error} onClear={() => setError(null)} />
              <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pt-1 [scrollbar-width:thin]">
                {half === 'continue' ? <ContinueCodex onDone={id => onDone(id)} onError={setError} /> : <NewCodex
                  folder={folder}
                  folderNote={folderNote}
                  onBrowse={openBrowser}
                  state={states.codex}
                  mode={codexMode}
                  model={codexModel}
                  onMode={mode => { markFormEdited(); setCodexMode(mode); remember({ codexMode: mode }) }}
                  onModel={model => { userPickedModelRef.current = true; defaultReqIdRef.current += 1; setCodexModel(model); remember({ codexModel: model }) }}
                  onDone={onDone}
                  onError={setError}
                  onEdit={markFormEdited}
                  extras={extras}
                />}
              </div>
            </>
          ) : (
            <>
              <HalfTabs half={half} onPick={pickHalf} />
              <ErrorBox error={error} onClear={() => setError(null)} />
              <div className="flex min-h-0 flex-1 flex-col pt-1">
                {half === 'new' ? (
                  hermes ? (
                    <NewHermes
                      folder={folder}
                      folderNote={folderNote}
                      onBrowse={openBrowser}
                      profiles={summonDefaults ? summonDefaults.hermes.profiles : null}
                      hermesHome={summonDefaults?.hermes.home || ''}
                      states={states.hermes.profiles}
                      choices={choices}
                      setChoices={setChoices}
                      onDone={onDone}
                      onError={setError}
                      onEdit={markFormEdited}
                      extras={extras}
                    />
                  ) : (
                    <NewClaude folder={folder} folderNote={folderNote} onBrowse={openBrowser} choices={choices} setChoices={setChoices} models={spawnModels} onDone={onDone} onError={setError} onEdit={markFormEdited} extras={extras} />
                  )
                ) : hermes ? <ContinueHermes /> : (
                  <ContinueClaude choices={choices} onDone={id => onDone(id)} onError={setError} loader={loader} />
                )}
              </div>
            </>
          )}
        </>
      )}
      {browsing && (
        <FolderBrowser
          initialPath={folder.path}
          recent={recentFolders}
          onPick={(dir, isNew) => { userEditedFormRef.current = true; setPickedCwd(dir); setPickedNew(Boolean(isNew)); setBrowsing(false) }}
          onClose={() => setBrowsing(false)}
        />
      )}
    </SummonFrame>
  )
}
