// ░▒▓ BUILDS AS SMALL FIGURES — Anorak, 3 Dec 08:10 (the owner: "why don't I see the helper behind you as a small
// avatar? what's a builder? we need names: who owns the mission, who will walk to me") ▓▒░
// Helpers get small bodies, not names: the named agent owns the work and walks to him; each thing running under it (a
// build session it started, a subagent) stands behind it as a small figure with one or two words over it. It has no
// thread and can't be talked to; E on it opens its owner's Build tab on that build. At most four figures per agent,
// then '+N'. Pure: tested.

import type { EngineAgentBuildItem } from '../agent-engine-types'

/** The figures behind one agent, subagents and builds together, oldest first. */
export const MAX_SMALL_FIGURES = 4
/** An ended build stays this long (the engine sends ended ones for a minute too). */
export const BUILD_FIGURE_RECENT_MS = 60_000
/** A figure's key for a build: never the same as a subagent's (those are tool-use ids). */
export const BUILD_FIGURE_PREFIX = 'build:'

export type BuildFigureLook = 'running' | 'done' | 'failed' | 'stopped'

/** The builds that stand behind it now: running ones, and ended ones for a minute. */
export function visibleBuilds(builds: EngineAgentBuildItem[] | null | undefined, now: number): EngineAgentBuildItem[] {
  return (builds || [])
    .filter(build => build.state === 'building' || (typeof build.endedAt === 'number' && now - build.endedAt < BUILD_FIGURE_RECENT_MS))
    .sort((a, b) => (a.since ?? 0) - (b.since ?? 0))
}

export function buildFigureLook(build: Pick<EngineAgentBuildItem, 'state'>): BuildFigureLook {
  return build.state === 'building' ? 'running' : build.state === 'done' ? 'done' : build.state === 'failed' ? 'failed' : 'stopped'
}

/** Its one or two words: the build's own label, else 'build'. */
export function buildFigureWords(build: Pick<EngineAgentBuildItem, 'label'>): string {
  const label = (build.label || '').trim()
  return label ? label.slice(0, 20) : 'build'
}

export function buildFigureKey(build: Pick<EngineAgentBuildItem, 'id'>): string {
  return `${BUILD_FIGURE_PREFIX}${build.id}`
}

/** A build's own helper (its session's open subagents, by name): a figure of its own, keyed under the build. */
export const BUILD_HELPER_MARK = ':h:'

export function buildHelperFigureKey(build: Pick<EngineAgentBuildItem, 'id'>, helper: string): string {
  return `${BUILD_FIGURE_PREFIX}${build.id}${BUILD_HELPER_MARK}${helper}`
}

/** The build id a figure's key names (a build's own figure or one of its helpers), or null for a subagent's key. */
export function buildIdOfFigure(key: string): string | null {
  if (!key.startsWith(BUILD_FIGURE_PREFIX)) return null
  const rest = key.slice(BUILD_FIGURE_PREFIX.length)
  const mark = rest.indexOf(BUILD_HELPER_MARK)
  return mark >= 0 ? rest.slice(0, mark) : rest
}

/** The first `max` stand; the rest are a '+N'. */
export function cappedFigures<T>(items: T[], max: number = MAX_SMALL_FIGURES): { shown: T[]; extra: number } {
  return { shown: items.slice(0, max), extra: Math.max(0, items.length - max) }
}

/**
 * The build its Build tab shows: the one picked (a figure pressed, a chip), else the newest with a view. null: none to
 * show. `main` is the snapshot's single build (the newest), for an engine that sends no list.
 */
export function buildForView(
  builds: EngineAgentBuildItem[] | null | undefined,
  main: { state: string; title?: string | null; step?: string | null; observerId?: string | null } | null | undefined,
  picked: string | null | undefined,
): { id: string; label: string; state: string; step: string | null; observerId: string } | null {
  const withView = (builds || []).filter(build => build.observerId)
  const chosen = (picked != null ? withView.find(build => build.id === picked) : null) || withView[withView.length - 1] || null
  if (chosen?.observerId) return { id: chosen.id, label: buildFigureWords(chosen), state: chosen.state, step: chosen.step ?? null, observerId: chosen.observerId }
  if (main?.observerId) return { id: '', label: main.title || 'build', state: main.state, step: main.step ?? null, observerId: main.observerId }
  return null
}

/** Is there a build to show in its Build tab (the list's or the single one's view)? */
export function hasBuildView(agent: { build?: { observerId?: string | null } | null; builds?: EngineAgentBuildItem[] | null; pastBuilds?: unknown[] | null }): boolean {
  return Boolean(agent.build?.observerId || (agent.builds || []).some(build => build.observerId) || (agent.pastBuilds || []).length)
}
