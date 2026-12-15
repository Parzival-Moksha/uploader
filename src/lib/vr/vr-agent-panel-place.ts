// Where the VR agent panel stands (the owner, 14 Dec, in the headset: "next to the agent when I select the agent, like the F
// panel"; then: it cut through the agent's head). Beside the chosen agent at eye-comfortable height, turned to the head; in front of
// the head when the agent has no place here or is far. Pure: positions are [x, y, z] metres.

export type Vec3 = readonly [number, number, number]

/** Clear space between the agent's centreline and the panel's near edge (wide and chibi avatars, hats, wings included). */
export const VR_PANEL_CLEARANCE_M = 0.65
/** The panel's centre above the agent's feet point: near eye height, so its 2.2 m square never reaches the floor (0.45 m clear) or the agent's head. */
export const VR_PANEL_CENTER_M = 1.55
/** An agent farther than this from the head keeps the old spot in front of the head. */
export const VR_PANEL_MAX_AGENT_M = 12
/** The panel never stands nearer than this to the head (the controllers must reach it, the eyes focus on it). */
export const VR_PANEL_MIN_HEAD_M = 1.8
/** A panel for an agent too close to stand beside: this far from the head, to the viewer's right of the line to the agent. */
export const VR_PANEL_NEAR_AGENT_M = 2.4
/** How far to the right of the line to a close agent that panel is turned: far enough to clear the agent by 0.65 m at 2.4 m, near enough to stay in view. */
export const VR_PANEL_NEAR_TURN_DEG = 40
/** The in-front spot: this far ahead of the head. */
export const VR_PANEL_AHEAD_M = 2.2

/** How far the panel's centre stands from the agent's centreline: half its width plus the clearance. */
export function vrPanelSideOffset(panelWidth: number): number {
  return panelWidth / 2 + VR_PANEL_CLEARANCE_M
}

export function vrAgentPanelSpot(head: Vec3, forward: Vec3, agent: Vec3 | null, panelWidth = 1.8): { position: [number, number, number]; besideAgent: boolean } {
  const flat = Math.hypot(forward[0], forward[2]) || 1
  const fx = forward[0] / flat, fz = forward[2] / flat
  const ahead: [number, number, number] = [head[0] + forward[0] * VR_PANEL_AHEAD_M, head[1] + forward[1] * VR_PANEL_AHEAD_M, head[2] + forward[2] * VR_PANEL_AHEAD_M]
  if (!agent || ![agent[0], agent[1], agent[2]].every(Number.isFinite)) return { position: ahead, besideAgent: false }
  if (Math.hypot(agent[0] - head[0], agent[2] - head[2]) > VR_PANEL_MAX_AGENT_M) return { position: ahead, besideAgent: false }
  // The side the viewer's right hand is on, taken across the line of sight to the agent (not across where the head happens to point), so the
  // panel's own plane runs along that offset. The panel turns to face the head, which tilts its plane, so the offset measured along the plane
  // is only `need` when the sideways step d satisfies d * D / sqrt(D^2 + d^2) = need, which has no answer for an agent nearer than `need`.
  const sightX = agent[0] - head[0], sightZ = agent[2] - head[2]
  const flat0 = Math.hypot(sightX, sightZ)
  const vx = flat0 > 0.01 ? sightX / flat0 : fx, vz = flat0 > 0.01 ? sightZ / flat0 : fz
  const rx = -vz, rz = vx
  const need = vrPanelSideOffset(panelWidth)
  if (flat0 < need * 1.4) {
    // A close agent (Merge Kid, 14 Dec: 1 m away gave -0.16 m, then a panel 90 degrees right, out of view): the panel stands 2.4 m from the head,
    // turned VR_PANEL_NEAR_TURN_DEG to the viewer's right of the line to the agent, so the agent is well in front of its plane and its near edge
    // is still in the field of view (about 15 degrees off the line of sight).
    const turn = VR_PANEL_NEAR_TURN_DEG * Math.PI / 180
    const dirX = vx * Math.cos(turn) + rx * Math.sin(turn), dirZ = vz * Math.cos(turn) + rz * Math.sin(turn)
    const x2 = head[0] + dirX * VR_PANEL_NEAR_AGENT_M, z2 = head[2] + dirZ * VR_PANEL_NEAR_AGENT_M
    return { position: [x2, agent[1] + VR_PANEL_CENTER_M, z2], besideAgent: true }
  }
  const side = need * flat0 / Math.sqrt(flat0 * flat0 - need * need)
  let x = agent[0] + rx * side
  let z = agent[2] + rz * side
  const y = agent[1] + VR_PANEL_CENTER_M
  const dx = x - head[0], dz = z - head[2]
  const distance = Math.hypot(dx, dz)
  if (distance < VR_PANEL_MIN_HEAD_M) {
    const k = distance > 0.01 ? VR_PANEL_MIN_HEAD_M / distance : 0
    x = distance > 0.01 ? head[0] + dx * k : head[0] + fx * VR_PANEL_MIN_HEAD_M
    z = distance > 0.01 ? head[2] + dz * k : head[2] + fz * VR_PANEL_MIN_HEAD_M
  }
  return { position: [x, y, z], besideAgent: true }
}
