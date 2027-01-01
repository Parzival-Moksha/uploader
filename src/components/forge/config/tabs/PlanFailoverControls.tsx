'use client'

// Settings > Agents > Plans & Failover: Harness Parity Repair 3 controls.
//   1. PlanMoveSetting (`planMove`): auto-move on plan limit (most usage left / specific app / wait),
//      live app availability with problem/left % and a crisp 'pay-per-token' badge when perToken=true.
//   2. NewAgentDefaultSetting (`newAgentDefault`): default harness & optional model for new agents
//      (preselected in Summon and used by summons with runtime='default').

import { useEffect, useState } from 'react'
import { KitCard, KitChip, KitSelectField, KitTabs, KitTextField, useKitStyle } from '@/components/ui-kit'
import { getAgentEngineClient } from '@/lib/agent-engine-client'
import type { NewAgentDefaultView, NewAgentRuntime, PlanMoveApp, PlanMoveMode, PlanMoveView } from '@/lib/agent-engine-types'
import {
  PLAN_MOVE_MODE_OPTIONS,
  isNewAgentRuntime,
  isPlanMoveApp,
  planAppOptionLabel,
  planAppStatusText,
  planMoveModeHint,
} from '@/lib/village/plans-failover'

function badgeClass(kit: ReturnType<typeof useKitStyle>): string {
  if (kit === 'parchment') {
    return 'inline-flex shrink-0 items-center rounded border border-[#8b2500]/45 bg-[#8b2500]/10 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-[#7a1e00]'
  }
  if (kit === 'terminal') {
    return 'inline-flex shrink-0 items-center rounded-none border border-[#fbbf24]/70 bg-[#1a1405] px-1.5 py-0.5 text-[10px] font-semibold leading-none text-[#fde68a]'
  }
  if (kit === 'forged') {
    return 'inline-flex shrink-0 items-center rounded border border-[#c9a256]/55 bg-[#332714]/85 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-[#f3d48c]'
  }
  return 'inline-flex shrink-0 items-center rounded border border-amber-300/45 bg-amber-400/15 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-amber-200'
}

export function PlanMoveSetting({ initialView = null }: { initialView?: PlanMoveView | null }) {
  const kit = useKitStyle()
  const [view, setView] = useState<PlanMoveView | null>(initialView)
  const [modelDraft, setModelDraft] = useState<string>(initialView?.model ?? '')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  useEffect(() => {
    if (initialView !== null) return
    let alive = true
    getAgentEngineClient().cmd('planMove', {})
      .then(reply => {
        if (!alive) return
        const data = ((reply as { data?: PlanMoveView })?.data) ?? null
        setView(data)
        setModelDraft(data?.model ?? '')
      })
      .catch(() => { if (alive) setView(null) }) // older engine without planMove: hide cleanly
    return () => { alive = false }
  }, [initialView])

  const send = (args: { mode?: PlanMoveMode; app?: PlanMoveApp; model?: string | null }) => {
    setBusy(true)
    setNote(null)
    getAgentEngineClient().cmd('planMove', args)
      .then(reply => {
        const data = ((reply as { data?: PlanMoveView })?.data) ?? null
        if (data) {
          setView(data)
          setModelDraft(data.model ?? '')
        }
      })
      .catch(error => setNote(error instanceof Error ? error.message : String(error)))
      .finally(() => setBusy(false))
  }

  if (view === null) return null

  const warnClass = kit === 'parchment' ? 'text-[#8b2500] font-semibold' : 'text-amber-300'
  const selectedApp = view.apps.find(item => item.id === view.app) || null
  const modelDirty = modelDraft.trim() !== (view.model ?? '')
  const stopInputKeys = (event: React.KeyboardEvent) => {
    if (event.key !== 'Escape') event.stopPropagation()
  }

  return (
    <div data-plan-move={view.mode} className="space-y-2">
      <div className="kit-label">Auto-move on plan limit</div>
      <div data-plan-move-mode={view.mode}>
        <KitTabs<PlanMoveMode>
          tabs={PLAN_MOVE_MODE_OPTIONS.map(option => ({ id: option.id, label: option.label, title: option.title }))}
          active={view.mode}
          onChange={mode => { if (!busy && mode !== view.mode) send({ mode }) }}
        />
      </div>
      <div className="kit-hint">{planMoveModeHint(view.mode)}</div>

      {view.mode === 'app' && (
        <div className="space-y-2" data-plan-move-app-picker>
          <KitSelectField
            label="Fallback app"
            value={view.app}
            disabled={busy}
            onChange={event => {
              const next = event.target.value
              if (isPlanMoveApp(next) && next !== view.app) send({ app: next })
            }}
            options={view.apps.map(app => ({ value: app.id, label: planAppOptionLabel(app) }))}
            data-plan-move-app
          />
          {selectedApp?.problem && (
            <div className={`text-[11px] ${warnClass}`} data-plan-move-app-problem>
              {selectedApp.label}: {selectedApp.problem}.
            </div>
          )}
          {selectedApp?.perToken && (
            <div className={`text-[11px] ${warnClass}`} data-plan-move-app-pertoken>
              {selectedApp.label} bills pay-per-token — only used because you chose it directly.
            </div>
          )}
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-0 flex-1">
              <KitTextField
                label="Fallback model (optional)"
                value={modelDraft}
                disabled={busy}
                placeholder="App default"
                onChange={event => setModelDraft(event.target.value)}
                onKeyDown={event => {
                  stopInputKeys(event)
                  if (event.key === 'Enter' && !busy && modelDirty) {
                    event.preventDefault()
                    send({ model: modelDraft.trim() || null })
                  }
                }}
                data-plan-move-model
              />
            </div>
            {modelDirty && (
              <KitChip
                disabled={busy}
                onClick={() => send({ model: modelDraft.trim() || null })}
                data-plan-move-model-save
              >
                Save
              </KitChip>
            )}
            {view.model && !modelDirty && (
              <KitChip
                disabled={busy}
                onClick={() => send({ model: null })}
                data-plan-move-model-clear
              >
                Reset
              </KitChip>
            )}
          </div>
        </div>
      )}

      {view.mode !== 'wait' && view.apps.length > 0 && (
        <KitCard className="space-y-1.5" data-plan-move-apps>
          {view.apps.map(app => {
            const status = planAppStatusText(app)
            return (
              <div
                key={app.id}
                data-plan-move-app-row={app.id}
                className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs"
              >
                <span className="flex min-w-0 flex-wrap items-center gap-1.5 font-medium">
                  <span className="truncate">{app.label}</span>
                  {app.perToken && (
                    <span
                      className={badgeClass(kit)}
                      data-per-token-badge={app.id}
                      title="Bills per token by use; never picked automatically by Most usage left"
                    >
                      pay-per-token
                    </span>
                  )}
                </span>
                <span className={status.isProblem ? `shrink-0 text-[11px] ${warnClass}` : 'shrink-0 text-[11px] tabular-nums opacity-80'}>
                  {status.text}
                </span>
              </div>
            )
          })}
        </KitCard>
      )}

      {note && <div className={`text-[11px] ${warnClass}`} data-plan-move-error>{note}</div>}
    </div>
  )
}

export function NewAgentDefaultSetting({ initialView = null }: { initialView?: NewAgentDefaultView | null }) {
  const kit = useKitStyle()
  const [view, setView] = useState<NewAgentDefaultView | null>(initialView)
  const [modelDraft, setModelDraft] = useState<string>(initialView?.model ?? '')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  useEffect(() => {
    if (initialView !== null) return
    let alive = true
    getAgentEngineClient().cmd('newAgentDefault', {})
      .then(reply => {
        if (!alive) return
        const data = ((reply as { data?: NewAgentDefaultView })?.data) ?? null
        // Require explicit `chosen: boolean` protocol support so pre-restart engines cannot misreport unset vs Claude.
        if (!data || typeof data.chosen !== 'boolean') {
          setView(null)
          return
        }
        setView(data)
        setModelDraft(data.model ?? '')
      })
      .catch(() => { if (alive) setView(null) }) // older engine without newAgentDefault: hide cleanly
    return () => { alive = false }
  }, [initialView])

  const send = (args: { runtime?: NewAgentRuntime; model?: string | null }) => {
    setBusy(true)
    setNote(null)
    getAgentEngineClient().cmd('newAgentDefault', args)
      .then(reply => {
        const data = ((reply as { data?: NewAgentDefaultView })?.data) ?? null
        if (data && typeof data.chosen === 'boolean') {
          setView(data)
          setModelDraft(data.model ?? '')
        } else {
          setView(null)
        }
      })
      .catch(error => setNote(error instanceof Error ? error.message : String(error)))
      .finally(() => setBusy(false))
  }

  if (view === null || typeof view.chosen !== 'boolean') return null

  const warnClass = kit === 'parchment' ? 'text-[#8b2500] font-semibold' : 'text-amber-300'
  const notChosen = view.chosen === false
  const modelDirty = modelDraft.trim() !== (view.model ?? '')
  const stopInputKeys = (event: React.KeyboardEvent) => {
    if (event.key !== 'Escape') event.stopPropagation()
  }
  const runtimeOptions = notChosen
    ? [{ value: '', label: 'Last used in Summon (no default set)' }, ...view.runtimes.map(item => ({ value: item.id, label: item.label }))]
    : view.runtimes.map(item => ({ value: item.id, label: item.label }))

  return (
    <div data-new-agent-default={notChosen ? 'unset' : view.runtime} className="space-y-2">
      <div className="kit-label">Default for new agents</div>
      <KitSelectField
        label="Default harness"
        value={notChosen ? '' : view.runtime}
        disabled={busy}
        onChange={event => {
          const next = event.target.value
          if (isNewAgentRuntime(next) && (notChosen || next !== view.runtime)) send({ runtime: next })
        }}
        options={runtimeOptions}
        data-new-agent-default-runtime
      />
      {!notChosen && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1">
            <KitTextField
              label="Default model (optional)"
              value={modelDraft}
              disabled={busy}
              placeholder={view.runtime === 'hermes' ? 'Profile default' : 'Harness default'}
              onChange={event => setModelDraft(event.target.value)}
              onKeyDown={event => {
                stopInputKeys(event)
                if (event.key === 'Enter' && !busy && modelDirty) {
                  event.preventDefault()
                  send({ model: modelDraft.trim() || null })
                }
              }}
              data-new-agent-default-model
            />
          </div>
          {modelDirty && (
            <KitChip
              disabled={busy}
              onClick={() => send({ model: modelDraft.trim() || null })}
              data-new-agent-default-model-save
            >
              Save
            </KitChip>
          )}
          {view.model && !modelDirty && (
            <KitChip
              disabled={busy}
              onClick={() => send({ model: null })}
              data-new-agent-default-model-clear
            >
              Reset
            </KitChip>
          )}
        </div>
      )}
      <div className="kit-hint" data-new-agent-default-hint={notChosen ? 'unset' : 'chosen'}>
        {notChosen
          ? 'Not set yet: Summon remembers whichever harness you used last until you choose a default here.'
          : 'Preselected when you open Summon for a new agent (unless a spell asks for a specific harness) and used when a summon requests the default runtime.'}
      </div>
      {note && <div className={`text-[11px] ${warnClass}`} data-new-agent-default-error>{note}</div>}
    </div>
  )
}

export function PlanFailoverControls({
  initialPlanMove = null,
  initialNewAgentDefault = null,
}: {
  initialPlanMove?: PlanMoveView | null
  initialNewAgentDefault?: NewAgentDefaultView | null
} = {}) {
  return (
    <div data-failover-controls className="space-y-3">
      <PlanMoveSetting initialView={initialPlanMove} />
      <NewAgentDefaultSetting initialView={initialNewAgentDefault} />
    </div>
  )
}
