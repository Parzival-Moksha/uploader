// ░▒▓ CLEAR VIEW — in the talk view nobody stands between the camera and the agent he talks to ▓▒░
// The talk camera stands in front of the agent, so whoever is close before it covers it: another follower, and most of
// the time his own body (he walked up to it). Nobody steps away while he stands (Anorakdev, 26 Dec), so they fade to a
// ghost as long as the talk view is open. VillageCameraRig says who, ClearView.tsx fades them. No React, no three.

type Vec3 = readonly [number, number, number]

/** His own body, next to the agents' ids. */
export const OWN_BODY = 'own-body'

export const CLEAR_VIEW = {
  /** A body this close to the line from the camera to the agent covers it, metres; it stays faded a little further out. */
  width: 0.6,
  keep: 0.75,
  /** At the agent's side is not in front of it. */
  beside: 0.25,
  /** Just behind the camera still fills the picture's edge. */
  behind: 0.3,
  /** On another floor. */
  height: 2,
  /** What is left of a faded body, and how fast it goes there, seconds. */
  ghost: 0.12,
  seconds: 0.25,
} as const

/** Who stands between the camera and the agent. `before`: who did a frame ago. */
export function bodiesInTheWay(camera: Vec3, agentAt: Vec3, bodies: Iterable<readonly [string, Vec3]>, before: ReadonlySet<string>): Set<string> {
  const out = new Set<string>()
  const dx = agentAt[0] - camera[0]
  const dz = agentAt[2] - camera[2]
  const length = Math.hypot(dx, dz)
  if (!(length > 1e-3)) return out
  for (const [id, at] of bodies) {
    if (Math.abs(at[1] - agentAt[1]) > CLEAR_VIEW.height) continue
    const x = at[0] - camera[0]
    const z = at[2] - camera[2]
    const along = (x * dx + z * dz) / length
    if (along < -CLEAR_VIEW.behind || along > length - CLEAR_VIEW.beside) continue
    const off = Math.abs(x * dz - z * dx) / length
    if (off < (before.has(id) ? CLEAR_VIEW.keep : CLEAR_VIEW.width)) out.add(id)
  }
  return out
}

/** One frame of fading, 1 = whole. */
export function clearViewFade(opacity: number, inTheWay: boolean, delta: number): number {
  const step = (Math.min(Math.max(delta, 0), 0.1) / CLEAR_VIEW.seconds) * (1 - CLEAR_VIEW.ghost)
  return inTheWay ? Math.max(CLEAR_VIEW.ghost, opacity - step) : Math.min(1, opacity + step)
}

const NOBODY: ReadonlySet<string> = new Set()
let current: ReadonlySet<string> = NOBODY
const listeners = new Set<() => void>()

export function getInTheWay(): ReadonlySet<string> {
  return current
}

export function setInTheWay(next: ReadonlySet<string> | null): void {
  const to = next?.size ? next : NOBODY
  if (to === current || (to.size === current.size && [...to].every(id => current.has(id)))) return
  current = to
  listeners.forEach(listener => listener())
}

export function subscribeInTheWay(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
