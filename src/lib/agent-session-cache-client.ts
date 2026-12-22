// Read-only client for the old agent session cache (/api/agent-sessions). Nothing writes there since One Oasis
// (19 Dec); Hermes still reads the chats whose only copy is there.

export interface ClientAgentSessionCacheRecord<TPayload = unknown> {
  sessionId: string
  agentType: string
  title?: string
  model?: string
  payload: TPayload
  messageCount: number
  source: string
  createdAt: string
  updatedAt: string
  lastActiveAt: string
}

function apiUrl(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value))
  }
  return `/api/agent-sessions?${search.toString()}`
}

export async function listClientAgentSessionCaches<TPayload>(
  agentType: string,
  limit?: number,
): Promise<ClientAgentSessionCacheRecord<TPayload>[]> {
  try {
    const response = await fetch(apiUrl({ agentType, limit }), { cache: 'no-store' })
    if (!response.ok) return []
    const data = await response.json().catch(() => ({})) as { records?: unknown[] }
    return Array.isArray(data.records) ? data.records as ClientAgentSessionCacheRecord<TPayload>[] : []
  } catch {
    return []
  }
}

export async function getClientAgentSessionCache<TPayload>(
  agentType: string,
  sessionId: string,
): Promise<ClientAgentSessionCacheRecord<TPayload> | null> {
  if (!sessionId) return null
  try {
    const response = await fetch(apiUrl({ agentType, sessionId }), { cache: 'no-store' })
    if (!response.ok) return null
    const data = await response.json().catch(() => ({})) as { record?: unknown }
    return data.record ? data.record as ClientAgentSessionCacheRecord<TPayload> : null
  } catch {
    return null
  }
}
