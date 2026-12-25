// ░▒▓ AGENTS SEARCH — instant live-filter matching for the Agents menu & session pickers ▓▒░
// Pure, zero-dependency multi-term search across an agent's name, role/title, model, harness/runtime,
// status, attention state, workspace/repo, world name, and running helper descriptions.

/** Split a user query into normalized lowercase search tokens. */
export function normalizeSearchQuery(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean)
}

/**
 * Case-insensitive multi-token AND match: returns true when the query is empty or every whitespace-separated
 * token appears somewhere across the provided searchable fields.
 */
export function matchesAgentSearch(
  fields: ReadonlyArray<string | null | undefined>,
  query: string,
): boolean {
  const tokens = normalizeSearchQuery(query)
  if (tokens.length === 0) return true
  const haystack = fields
    .filter((part): part is string => typeof part === 'string' && part.length > 0)
    .join(' ')
    .toLowerCase()
  return tokens.every(token => haystack.includes(token))
}

export interface SearchableVoiceWindow {
  label?: string | null
  linkedLabel?: string | null
  fallbackLabel: string
  agentType?: string | null
  status: string
  modelLine: string
  rawModel?: string | null
}

/**
 * Single shared matcher for realtime voice windows across menu counts, headings, rows, and Enter-to-open.
 * Matches window label, linked avatar name, fallback label, agentType, live status, formatted model line, and raw model id.
 */
export function matchesVoiceWindowSearch(voice: SearchableVoiceWindow, query: string): boolean {
  return matchesAgentSearch([
    voice.label,
    voice.linkedLabel,
    voice.fallbackLabel,
    voice.agentType,
    voice.status,
    voice.modelLine,
    voice.rawModel,
    'voice',
    'realtime',
  ], query)
}

export interface SearchableCodexSession {
  id?: string | null
  title?: string | null
  cwd?: string | null
  source?: string | null
}

/** Instant live filter for Codex session lists (Continue Codex tab). */
export function filterCodexSessions<T extends SearchableCodexSession>(rows: readonly T[], query: string): T[] {
  if (normalizeSearchQuery(query).length === 0) return rows as T[]
  return rows.filter(row => matchesAgentSearch([row.title, row.cwd, row.source, row.id], query))
}
