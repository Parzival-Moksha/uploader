// ░▒▓ HOSTED ACADEMY — browser-only skill map model from the cleared public catalog ▓▒░
// Pure data + helpers for the deployed demo's real skill map: zero network requests, zero local
// routes, zero agent-engine or local store imports. Only skills cleared in academy-public-catalog.json
// plus the public Oasis level thresholds, paired with the visitor's own browser checklist.

import catalog from './academy-public-catalog.json'
import { ACADEMY_SAMPLE_KEYS } from './academy-sample'
import type { KeyState } from './keychain'
import {
  RETIRED_SKILLS,
  academyAgentsIn,
  academyNextStep,
  inAgentPath,
  normalizeAcademyContent,
  traineeView,
  type AcademyContent,
  type AcademyNextStep,
  type AcademyProgress,
  type AcademyTraineeView,
} from './village-academy'

const normalized = normalizeAcademyContent(
  catalog.skills,
  {
    keys: catalog.keys,
    lanes: catalog.lanes,
    levels: ACADEMY_SAMPLE_KEYS.levels,
    title: catalog.title,
  },
  'sample',
)

if (!normalized) {
  throw new Error('Hosted Academy public catalog could not be normalized')
}

export const HOSTED_ACADEMY_CONTENT: AcademyContent = normalized

export const HOSTED_ACADEMY_AGENT_KEY = 'oasis-academy-agent'
export const HOSTED_ACADEMY_ALL_LANES = '__all__'

/** Body and display typography matching the local Academy map/sheet, with zero engine imports. */
export const HOSTED_ACADEMY_FONT_BODY =
  'var(--font-space-grotesk), "Space Grotesk", "Segoe UI", system-ui, "Apple Color Emoji", "Oasis Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'
export const HOSTED_ACADEMY_FONT_DISPLAY =
  'Bahnschrift, "Barlow Condensed", var(--font-space-grotesk), "Apple Color Emoji", "Oasis Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'
export const HOSTED_ACADEMY_TYPE_CLASS = [
  '[&_.uppercase]:[font-family:Bahnschrift,var(--font-space-grotesk),sans-serif]',
  '[&_.uppercase]:[font-stretch:semi-condensed]',
  '[&_.font-mono]:[font-family:var(--font-jetbrains-mono),Consolas,monospace]',
  '[&_code]:[font-family:var(--font-jetbrains-mono),Consolas,monospace]',
  '[&_pre]:[font-family:var(--font-jetbrains-mono),Consolas,monospace]',
].join(' ')

/** Build the visitor's own trainee view purely from browser-checked skill IDs. */
export function buildHostedTraineeView(
  tried: ReadonlySet<string>,
  content: Pick<AcademyContent, 'skills' | 'levels'> = HOSTED_ACADEMY_CONTENT,
): AcademyTraineeView {
  const skills: Record<string, AcademyProgress> = {}
  for (const skill of content.skills) {
    if (tried.has(skill.id)) skills[skill.id] = { state: 'verified' }
  }
  for (const id of RETIRED_SKILLS.keys()) if (tried.has(id)) skills[id] = { state: 'verified' }
  return traineeView(content, 'visitor', {
    name: 'You',
    training: true,
    skills,
    updatedAt: 0,
  })
}

/** Map browser-checked workshop keys onto the map's lit/outline key-gem states. */
export function hostedKeyStates(
  held: ReadonlySet<string>,
  keys: ReadonlyArray<{ id: string }> = HOSTED_ACADEMY_CONTENT.keys,
): Map<string, KeyState> {
  const map = new Map<string, KeyState>()
  for (const key of keys) {
    map.set(key.id, held.has(key.id) ? 'have' : 'missing')
  }
  return map
}

/** Guide the visitor along their picked agent's path first, falling back to the full map when that path is done. */
export function hostedNextStep(
  trainee: AcademyTraineeView,
  content: Pick<AcademyContent, 'skills'> = HOSTED_ACADEMY_CONTENT,
  activeLane: string | null = null,
  /** After the door, follow the agent the visitor chose, including when they played the door first. */
  chosen = false,
): AcademyNextStep {
  if (activeLane) {
    const own = chosen && trainee.skills.body?.state === 'verified' ? firstOfOwnLane(trainee, content, activeLane) : undefined
    if (own) return { kind: 'do', skill: own, first: false }
    const pathSkills = content.skills.filter(skill => inAgentPath(skill, activeLane))
    const pathStep = academyNextStep(trainee, pathSkills)
    if (pathStep.kind !== 'done') return pathStep
  }
  return academyNextStep(trainee, content.skills)
}

function firstOfOwnLane(trainee: AcademyTraineeView, content: Pick<AcademyContent, 'skills'>, lane: string) {
  return [...content.skills].sort((a, b) => a.order - b.order).find(skill => skill.lane === lane && trainee.available.includes(skill.id))
}

/** For each agent a visitor can build: the first skill on its own lane they can do now (else the next one of its path). */
export function hostedFirstSteps(
  trainee: AcademyTraineeView,
  content: Pick<AcademyContent, 'skills'> = HOSTED_ACADEMY_CONTENT,
): Array<{ lane: string; name: string; what: string; skillId: string }> {
  return academyAgentsIn(content.skills).flatMap(agent => {
    const own = firstOfOwnLane(trainee, content, agent.lane)
    const step = own ? null : hostedNextStep(trainee, content, agent.lane)
    const skillId = own?.id ?? (step?.kind === 'do' ? step.skill.id : null)
    return skillId ? [{ lane: agent.lane, name: agent.name, what: agent.what, skillId }] : []
  })
}

/** Remembered "What agent do you want to build?" lane in this browser; defaults to the first agent (Tyler). */
export function readHostedAcademyAgent(validLanes: readonly string[]): string | null {
  const fallback = validLanes[0] ?? null
  if (typeof window === 'undefined') return fallback
  try {
    const stored = window.localStorage.getItem(HOSTED_ACADEMY_AGENT_KEY)
    if (stored === HOSTED_ACADEMY_ALL_LANES) return null
    if (stored && validLanes.includes(stored)) return stored
  } catch {
    /* storage blocked: keep default */
  }
  return fallback
}

/** Did the visitor choose an agent here, or is it only the one the page starts with? */
export function hostedAcademyAgentChosen(validLanes: readonly string[]): boolean {
  if (typeof window === 'undefined') return false
  try {
    return validLanes.includes(window.localStorage.getItem(HOSTED_ACADEMY_AGENT_KEY) ?? '')
  } catch {
    return false
  }
}

export function writeHostedAcademyAgent(lane: string | null): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(HOSTED_ACADEMY_AGENT_KEY, lane ?? HOSTED_ACADEMY_ALL_LANES)
  } catch {
    /* storage blocked */
  }
}

export interface HostedSheetGeometry {
  side: 'right' | 'bottom'
  width: number
  height: number
  margin: number
}

/** Same right-drawer / phone-bottom-drawer placement as the local AcademySheet. */
export function hostedSheetGeometry(viewportWidth: number, viewportHeight: number): HostedSheetGeometry {
  const margin = 12
  if (viewportWidth < 700) {
    const height = Math.round(Math.max(240, viewportHeight * 0.86)) // two parts to read on a phone
    return { side: 'bottom', width: Math.max(240, viewportWidth - margin * 2), height, margin }
  }
  const width = Math.round(Math.min(520, Math.max(360, viewportWidth * 0.36)))
  return { side: 'right', width, height: Math.max(240, viewportHeight - margin * 2), margin }
}
