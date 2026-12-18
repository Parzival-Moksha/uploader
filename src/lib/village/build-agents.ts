// ░▒▓ ONE AGENT PER VIDEO — the page half (Anorak, 5 Dec 18:51; the owner 18:48) ▓▒░
// Each build (a Moonshots episode, a Daily Pill, an Innermost dose, a Studio Make Video) is its own visible agent
// (Citizens: an owned agent with buildFor = its show agent, building {title, startedAt, endedAt?, model}; talkable, on
// the build's narrow profile). The page gives it a place beside its show agent (the Studio's beside the Make Video
// station), the show agent's own body (already loaded: nothing more to download), a sign that says 'built' once it
// ended, a Dismiss, and the show agent's Build tab lists its past builds. At most four alive at once (the engine).
// Pure parts: tested.

/** Its place: this far to the right of its show agent, the next one this much further. */
export const BUILD_SPOT = { first: 2.2, step: 1.7 } as const

export interface Spot { x: number; z: number; yaw: number }

/**
 * The index-th build's place beside its show agent: along the show agent's right (facing +Z at yaw 0 means its right
 * is -X: right = (-cos yaw, sin yaw)), facing the same way. Index 0 nearest.
 */
export function buildSpot(show: Spot, index: number): Spot {
  const d = BUILD_SPOT.first + BUILD_SPOT.step * Math.max(0, index)
  return { x: show.x - Math.cos(show.yaw) * d, z: show.z + Math.sin(show.yaw) * d, yaw: show.yaw }
}

/** The first slot no other build of this show agent stands in (spots within 0.6 m count as taken). */
export function freeBuildSlot(show: Spot, taken: Array<{ x: number; z: number }>, max = 8): number {
  for (let i = 0; i < max; i++) {
    const s = buildSpot(show, i)
    if (!taken.some(t => Math.hypot(t.x - s.x, t.z - s.z) < 0.6)) return i
  }
  return max
}

/** A Studio build (Make Video): its name says so, or its show agent is the Studio's editor. */
export function isStudioBuild(agent: { name?: string | null }, show: { name?: string | null } | null | undefined): boolean {
  return /^studio\b/i.test(agent.name || '') || /^tyler$/i.test(show?.name || '')
}

/** Beside the Make Video station: in front of it and to its side, so the station stays clear. */
export function studioSpot(station: { x: number; z: number }, index: number): Spot {
  return { x: station.x + 2 + 1.6 * Math.max(0, index), z: station.z + 2.2, yaw: Math.PI }
}

/** The sign under its name: 'built' once its build ended and it is not working; else its own status. */
export function buildAgentStatusWord(agent: { building?: { endedAt?: number | null; state?: string | null } | null; status?: string; lastTurnAt?: number }): string | null {
  if (!agent.building || agent.status === 'working') return null
  // The engine retains the build result for history even when the owner talks to this agent again.
  // Keep the failure until a newer turn finishes. A later presence update alone says nothing.
  if (agent.building.state === 'failed') {
    if (agent.building.endedAt != null && (agent.lastTurnAt ?? 0) > agent.building.endedAt) return null
    return 'failed'
  }
  return agent.building.state === 'built' || agent.building.endedAt ? 'built' : null
}
