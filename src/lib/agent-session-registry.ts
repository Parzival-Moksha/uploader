import 'server-only'

import { randomUUID } from 'crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'fs/promises'
import { join } from 'path'

export interface AgentSessionRecord {
  sessionId: string
  agentType: string
  createdAt: string
  updatedAt: string
  model?: string
}

const REGISTRY_PATH = join(process.cwd(), 'prisma', 'data', 'agent-session-registry.json')

function sanitizeSessionId(value: string): string {
  return value.trim()
}

function parseRegistry(raw: string): Record<string, AgentSessionRecord> {
  const parsed: unknown = JSON.parse(raw)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`agent-session-registry: ${REGISTRY_PATH} did not read as a JSON object`)
  }
  return parsed as Record<string, AgentSessionRecord>
}

// The read side (get, list) answers as empty on any problem, warning first, exactly as
// main did: a damaged or unreadable registry file must not turn every message in a chat
// into a 500 (Merge Goat, 10 Dec). Repairing a damaged file is the write path's job, not
// a read's. A missing file is the normal empty case and stays silent.
async function readRegistryForReads(): Promise<Record<string, AgentSessionRecord>> {
  let raw: string
  try {
    raw = await readFile(REGISTRY_PATH, 'utf-8')
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ENOTDIR') return {}
    console.warn(`agent-session-registry: read failed, answering empty: ${(error as Error).message}`)
    return {}
  }
  try {
    return parseRegistry(raw)
  } catch (error) {
    console.warn(`agent-session-registry: ${(error as Error).message}`)
    return {}
  }
}

// The write side (performUpsert): a missing file starts from {}. A file that is readable
// but damaged - bad JSON, empty, or a stray non-object - is renamed aside to
// agent-session-registry.json.bad-<time> so nothing is lost, and the registry starts from
// an empty one, so it repairs itself instead of breaking every write forever. Any other
// read error (EACCES, EBUSY, ...) throws and leaves the file alone; if the move aside
// itself fails, that error throws too and the file stays untouched.
async function readRegistryForWrites(): Promise<Record<string, AgentSessionRecord>> {
  let raw: string
  try {
    raw = await readFile(REGISTRY_PATH, 'utf-8')
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    // ENOTDIR means the file cannot exist either; treat both like a missing file.
    if (code === 'ENOENT' || code === 'ENOTDIR') return {}
    throw error
  }
  try {
    return parseRegistry(raw)
  } catch {
    const aside = `${REGISTRY_PATH}.bad-${Date.now()}`
    await rename(REGISTRY_PATH, aside)
    console.warn(`agent-session-registry: the registry file was not a registry object; moved aside to ${aside} and started from an empty one`)
    return {}
  }
}

// Safe write: the new registry lands in one step. It is first written whole to a temp file,
// then renamed over the old one, so a crash or a failed rename leaves the old registry
// untouched and whole instead of a half-written file (follows writeFileAtomic in
// keychain-server.ts). Both failure stages clean up: a temp write that fails partway
// (for example ENOSPC after some bytes landed) removes the partial temp file, and a
// failed rename removes the temp file; in both cases the original error reaches the caller
// and the live registry keeps its exact previous bytes.
async function writeRegistry(registry: Record<string, AgentSessionRecord>) {
  await mkdir(join(process.cwd(), 'prisma', 'data'), { recursive: true })
  const text = JSON.stringify(registry, null, 2)
  // pid plus a random uuid: two module copies in one process share a pid, and a shared
  // temp name made the slower rename fail with ENOENT (112 of 300 paired writes,
  // Merge Goat, 10 Dec).
  const temp = `${REGISTRY_PATH}.${process.pid}.${randomUUID()}.tmp`
  try {
    await writeFile(temp, text)
  } catch (error) {
    await unlink(temp).catch(() => {})
    throw error
  }
  for (let attempt = 0; ; attempt += 1) {
    try {
      await rename(temp, REGISTRY_PATH)
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (attempt >= 4 || (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES')) {
        await unlink(temp).catch(() => {})
        throw error
      }
      await new Promise(resolve => setTimeout(resolve, 40 * (attempt + 1)))
    }
  }
}

export async function getAgentSessionRecord(sessionId: string): Promise<AgentSessionRecord | null> {
  const safeSessionId = sanitizeSessionId(sessionId)
  if (!safeSessionId) return null

  const registry = await readRegistryForReads()
  return registry[safeSessionId] || null
}

export async function listAgentSessionRecords(agentType: string): Promise<AgentSessionRecord[]> {
  const safeAgentType = agentType.trim().toLowerCase()
  if (!safeAgentType) return []

  const registry = await readRegistryForReads()
  return Object.values(registry)
    .filter(record => record.agentType === safeAgentType)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

// The write chain lives on globalThis, not in module state: the codex and merlin routes
// can load two copies of this module in one process, and two chains let one copy's write
// drop the other's row (Merge Goat, 10 Dec).
const WRITE_CHAIN_KEY = '__oasisAgentSessionRegistryWriteChain'

function currentChain(): Promise<unknown> {
  const scope = globalThis as unknown as Record<string, unknown>
  if (!(scope[WRITE_CHAIN_KEY] instanceof Promise)) scope[WRITE_CHAIN_KEY] = Promise.resolve()
  return scope[WRITE_CHAIN_KEY] as Promise<unknown>
}

function rememberChain(chain: Promise<unknown>) {
  (globalThis as unknown as Record<string, unknown>)[WRITE_CHAIN_KEY] = chain
}

export async function upsertAgentSessionRecord(
  sessionId: string,
  agentType: string,
  options?: { model?: string },
): Promise<AgentSessionRecord> {
  const safeSessionId = sanitizeSessionId(sessionId)
  const safeAgentType = agentType.trim().toLowerCase()
  if (!safeSessionId) throw new Error('sessionId is required')
  if (!safeAgentType) throw new Error('agentType is required')

  const run = currentChain().then(() => performUpsert(safeSessionId, safeAgentType, options))
  rememberChain(run.catch(() => {}))
  return run
}

async function performUpsert(
  safeSessionId: string,
  safeAgentType: string,
  options: { model?: string } | undefined,
): Promise<AgentSessionRecord> {
  const registry = await readRegistryForWrites()
  const now = new Date().toISOString()
  const previous = registry[safeSessionId]

  const next: AgentSessionRecord = {
    sessionId: safeSessionId,
    agentType: safeAgentType,
    createdAt: previous?.createdAt || now,
    updatedAt: now,
    model: options?.model || previous?.model,
  }

  registry[safeSessionId] = next
  await writeRegistry(registry)
  return next
}
