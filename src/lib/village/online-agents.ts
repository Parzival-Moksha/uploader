// Pure rules for agents in Online Worlds (Anorakdev 19:14 & 19:16):
// - Online works like at home: agents who follow across worlds, come when ready, are called here, or have a home
//   spot / home world in this online world (`online:<worldId>`) appear here; everyone else stays home.
// - Limits: 8 for the world's owner, 4 per installed guest, 24 total per room; phones and link visitors render at
//   most the nearest 8 remote agents as full VRM bodies and the rest as a name only.
// - Priority when more would come than fit: followers go first, then coming-when-ready, then called / homed here,
//   then global everywhere; the owner gets one plain line naming who stayed home.

export const ONLINE_OWNER_MAX_AGENTS = 8
export const ONLINE_GUEST_MAX_AGENTS = 4
export const ONLINE_ROOM_MAX_AGENTS = 24
export const PHONE_OR_VISITOR_MAX_AGENT_BODIES = 8
export const ONLINE_WORLD_PREFIX = 'online:'

export function onlineVillageWorldId(onlineWorldId: string): string {
  return `${ONLINE_WORLD_PREFIX}${onlineWorldId}`
}

export function isOnlineVillageWorld(worldId: string | null | undefined): boolean {
  return typeof worldId === 'string' && worldId.startsWith(ONLINE_WORLD_PREFIX)
}

export function onlineWorldIdFromVillageKey(worldId: string | null | undefined): string | null {
  if (!isOnlineVillageWorld(worldId)) return null
  const id = (worldId as string).slice(ONLINE_WORLD_PREFIX.length).trim()
  return id || null
}

/** Max agents this seat may bring into an Online World: 8 for its owner, 4 for a guest, further bounded by a room cap if reported. */
export function onlineSeatAgentLimit(isOwner: boolean, roomCap?: number | null): number {
  const base = isOwner ? ONLINE_OWNER_MAX_AGENTS : ONLINE_GUEST_MAX_AGENTS
  if (typeof roomCap === 'number' && Number.isFinite(roomCap) && roomCap >= 0) {
    return Math.min(base, Math.floor(roomCap))
  }
  return base
}

export function cleanOnlineAgentName(raw: string | null | undefined, fallback = 'Agent'): string {
  const clean = String(raw || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40)
  return clean || fallback
}

export interface OnlineAgentCandidate {
  id: string
  name: string
  /** Follow across worlds is on (highest priority when overflowing). */
  follows: boolean
  /** Coming to the owner when ready, or following with a video. */
  coming: boolean
  /** Explicitly called into this online world. */
  called: boolean
  /** Has a saved home world or home spot in this online world. */
  homedHere: boolean
  /** Global "Agents come with me" setting (VILLAGE_EVERYWHERE). */
  everywhere: boolean
}

export interface OnlineAgentSelection {
  arrivedIds: string[]
  arrived: string[]
  stayedHomeIds: string[]
  stayedHome: string[]
  limit: number
}

function priorityTier(c: OnlineAgentCandidate): number {
  if (c.follows) return 0
  if (c.coming) return 1
  if (c.called || c.homedHere) return 2
  if (c.everywhere) return 3
  return -1
}

/** Select which local agents appear in an Online World, capped at `limit` with followers first. */
export function selectOnlineAgents(
  candidates: readonly OnlineAgentCandidate[],
  limit: number,
): OnlineAgentSelection {
  const cap = Math.max(0, Math.floor(limit))
  const eligible = candidates
    .map((candidate, index) => ({ candidate, index, tier: priorityTier(candidate) }))
    .filter(item => item.tier >= 0)
    .sort((a, b) => (a.tier !== b.tier ? a.tier - b.tier : a.index - b.index))

  const arrivedIds: string[] = []
  const arrived: string[] = []
  const stayedHomeIds: string[] = []
  const stayedHome: string[] = []

  for (let i = 0; i < eligible.length; i += 1) {
    const { candidate } = eligible[i]
    const name = cleanOnlineAgentName(candidate.name, `Agent ${i + 1}`)
    if (arrivedIds.length < cap) {
      arrivedIds.push(candidate.id)
      arrived.push(name)
    } else {
      stayedHomeIds.push(candidate.id)
      stayedHome.push(name)
    }
  }

  return { arrivedIds, arrived, stayedHomeIds, stayedHome, limit: cap }
}

/** One plain line telling the owner which agents could not come because of the room limit; null when everyone fit. */
export function formatStayedHomeLine(stayedHome: readonly string[]): string | null {
  const names = stayedHome.map(n => cleanOnlineAgentName(n, '')).filter(Boolean)
  if (!names.length) return null
  if (names.length === 1) return `${names[0]} stayed home (room limit).`
  if (names.length <= 4) return `Stayed home (room limit): ${names.join(', ')}.`
  return `Stayed home (room limit): ${names.slice(0, 3).join(', ')} and ${names.length - 3} more.`
}

/** Nameplate for another player's agent: "Gina · agent of Alex", never showing work/status. */
export function formatRemoteAgentLabel(name: string | null | undefined, ownerName?: string | null): string {
  const cleanName = cleanOnlineAgentName(name, 'Agent')
  const cleanOwner = ownerName ? cleanOnlineAgentName(ownerName, '') : ''
  return cleanOwner ? `${cleanName} · agent of ${cleanOwner}` : cleanName
}

/** On phones or link visitors, pick at most `limit` (8) nearest remote agent sessionIds to render as full VRM bodies. */
export function pickNearestAgentBodyIds(
  agents: ReadonlyArray<{ sessionId: string; position: readonly [number, number, number] }>,
  viewerPosition: readonly [number, number, number] | null,
  limit = PHONE_OR_VISITOR_MAX_AGENT_BODIES,
): Set<string> {
  const cap = Math.max(0, Math.floor(limit))
  if (cap === 0 || agents.length === 0) return new Set()
  if (agents.length <= cap) return new Set(agents.map(a => a.sessionId))
  const vx = viewerPosition?.[0] ?? 0
  const vz = viewerPosition?.[2] ?? 0
  const ranked = agents
    .map(agent => {
      const dx = (agent.position[0] || 0) - vx
      const dz = (agent.position[2] || 0) - vz
      return { id: agent.sessionId, d2: dx * dx + dz * dz }
    })
    .sort((a, b) => (a.d2 !== b.d2 ? a.d2 - b.d2 : a.id.localeCompare(b.id)))
  return new Set(ranked.slice(0, cap).map(r => r.id))
}
