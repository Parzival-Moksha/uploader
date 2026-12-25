// ░▒▓ PLANS & FAILOVER HELPERS — pure formatters & summon preselection for Harness Parity Repair 3 ▓▒░
// Zero runtime/DOM dependencies: shared by PlansAndFailoverSection (Settings > Agents) and SessionPicker (Summon).

import type { NewAgentDefaultView, NewAgentRuntime, PlanMoveApp, PlanMoveMode, PlanMoveView } from '../agent-engine-types'

export type PlanMoveAppInfo = PlanMoveView['apps'][number]

export const PLAN_MOVE_MODE_OPTIONS: ReadonlyArray<{ id: PlanMoveMode; label: string; title: string }> = [
  {
    id: 'most',
    label: 'Most usage left',
    title: 'Move automatically to the ready subscription app with the most usage left (never picks pay-per-token apps automatically)',
  },
  {
    id: 'app',
    label: 'Specific app',
    title: 'Always move to one chosen fallback app when a plan runs out',
  },
  {
    id: 'wait',
    label: 'Wait',
    title: 'Do not move automatically; pause and wait for the current plan to refill',
  },
]

export function planMoveModeHint(mode: PlanMoveMode): string {
  if (mode === 'most') {
    return "When an app's plan runs out, agents move to the ready subscription app with the most usage left (pay-per-token apps are never picked automatically) and return when home refills."
  }
  if (mode === 'app') {
    return "When an app's plan runs out, agents move to your chosen fallback app below and return when their home plan refills."
  }
  return 'No automatic moves: agents stay put and resume queued messages once their plan refills.'
}

/** Format engine `left` (0..1 of plan remaining, or null when unknown). */
export function formatPlanLeft(left: number | null): string | null {
  if (typeof left !== 'number' || !Number.isFinite(left)) return null
  const pct = Math.round(Math.max(0, Math.min(1, left)) * 100)
  return `${pct}% left`
}

/** Concise status string + problem flag for one app row in PlanMoveSetting. */
export function planAppStatusText(app: Pick<PlanMoveAppInfo, 'problem' | 'left' | 'perToken'>): {
  text: string
  isProblem: boolean
} {
  if (app.problem) return { text: app.problem, isProblem: true }
  const leftText = formatPlanLeft(app.left)
  if (leftText) return { text: leftText, isProblem: false }
  return { text: app.perToken ? 'ready (billed by use)' : 'ready', isProblem: false }
}

/** Option label for the fallback app <select> in Specific app mode. */
export function planAppOptionLabel(app: PlanMoveAppInfo): string {
  const notes: string[] = []
  if (app.perToken) notes.push('pay-per-token')
  if (app.problem) notes.push(app.problem)
  else {
    const leftText = formatPlanLeft(app.left)
    if (leftText) notes.push(leftText)
  }
  return notes.length ? `${app.label} (${notes.join(' · ')})` : app.label
}

export type SummonPreselectKind = NewAgentRuntime | 'pi' | 'mazed'

const VALID_NEW_AGENT_RUNTIMES = new Set<string>(['claude', 'codex', 'gemini', 'grok', 'hermes', 'opencode'])

export function isNewAgentRuntime(value: unknown): value is NewAgentRuntime {
  return typeof value === 'string' && VALID_NEW_AGENT_RUNTIMES.has(value)
}

export function isPlanMoveApp(value: unknown): value is PlanMoveApp {
  return value === 'claude' || value === 'codex' || value === 'gemini' || value === 'grok' || value === 'hermes'
}

export function supportsContinueTab(kind: SummonPreselectKind | null | undefined): boolean {
  return !kind || kind === 'claude' || kind === 'codex' || kind === 'hermes'
}

/**
 * Whether a `newAgentDefault` engine view represents an explicit owner choice.
 * Requires explicit `chosen: true` protocol support from the upgraded engine;
 * pre-restart engines omitting `chosen` are treated as unsupported/inactive so Settings and Summon never disagree.
 */
export function isNewAgentDefaultChosen(
  view: (Pick<NewAgentDefaultView, 'runtime' | 'model'> & { chosen?: boolean }) | null | undefined,
): boolean {
  if (!view || !isNewAgentRuntime(view.runtime)) return false
  return view.chosen === true
}

/**
 * Resolves initial Summon harness & model when SessionPicker opens.
 * Precedence:
 *   1. Explicit spell request (`requestKind`) — always wins
 *   2. Remembered `Continue` tab (`half === 'continue'` on a harness with a Continue tab) — stays on its own harness
 *   3. Settings `newAgentDefault` (`engineDefault`) — ONLY when explicitly chosen (`isNewAgentDefaultChosen`)
 *   4. Remembered localStorage (`savedKind`) — fallback when nothing was explicitly chosen in Settings
 */
export function resolveSummonPreselection(input: {
  requestKind?: SummonPreselectKind | null
  half?: 'new' | 'continue' | null
  engineDefault?: (Pick<NewAgentDefaultView, 'runtime' | 'model'> & { chosen?: boolean }) | null
  savedKind?: SummonPreselectKind | null
  savedModelForKind?: string | null
}): { kind: SummonPreselectKind; model: string; fromEngineDefault: boolean } {
  if (input.requestKind) {
    return {
      kind: input.requestKind,
      model: input.savedModelForKind || '',
      fromEngineDefault: false,
    }
  }
  if (input.half === 'continue' && supportsContinueTab(input.savedKind)) {
    return {
      kind: input.savedKind || 'claude',
      model: input.savedModelForKind || '',
      fromEngineDefault: false,
    }
  }
  if (input.engineDefault && isNewAgentDefaultChosen(input.engineDefault)) {
    return {
      kind: input.engineDefault.runtime,
      model: input.engineDefault.model || '',
      fromEngineDefault: true,
    }
  }
  return {
    kind: input.savedKind || 'claude',
    model: input.savedModelForKind || '',
    fromEngineDefault: false,
  }
}
