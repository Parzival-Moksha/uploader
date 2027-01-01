import type { PlanWindow } from './agent-usage'

export type AgyPoolId = 'agy-gemini' | 'agy-claude'

export interface AgyPlanPool {
  id: AgyPoolId
  label: 'Gemini (Antigravity)' | 'Claude (Antigravity)'
  windows: PlanWindow[]
}

export type AgyPlanUsage =
  | { told: true; pools: AgyPlanPool[]; asOf: number }
  | { told: false }


