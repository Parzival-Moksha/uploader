// A Studio run shows as a small figure beside the Studio's agent (Tyler, 3 Dec: 'register its runs under my session
// as <key>~studio-<job>.json with label video <n> / thumbs <n> / setup, pid and state'; the engine's builds.js reads
// it, Anorak 08:10 'helpers get small bodies'). studio_run can't know who called it (the world tools' MCP config is
// shared), so the figure stands beside the agent this machine's setting names (studioAgent, Tyler by default),
// looked up on the engine at each run. Never throws: no engine, no agent, no folder: no figure, the run goes on.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { studioAgentName } from './studio-server'
import { engineHttpBase } from '../agent-engine-http'

export type StudioRunKind = 'setup' | 'job' | 'thumbs'

/** 'video 02:17' (a short is part of video), 'thumbs 02:17', 'setup': from studio-YYYYMMDD-HHMMSS. */
export function studioLabel(verb: StudioRunKind, job?: unknown): string {
  if (verb === 'setup') return 'setup'
  const m = /-(\d{2})(\d{2})\d{2}$/.exec(String(job ?? ''))
  const when = m ? `${m[1]}:${m[2]}` : String(job ?? '').slice(-6)
  return `${verb === 'job' ? 'video' : 'thumbs'} ${when}`.slice(0, 20)
}

/** The file's name part after '~': the job id (studio-…), or studio-setup. [a-z0-9-]{1,40}, as builds.js reads it. */
export function studioBuildName(verb: StudioRunKind, job?: unknown): string | null {
  const name = verb === 'setup' ? 'studio-setup' : String(job ?? '').toLowerCase()
  return /^[a-z0-9-]{1,40}$/.test(name) ? name : null
}

function buildsDir(): string {
  return process.env.OASIS_BUILDS_DIR || path.join(process.cwd(), 'logs', 'builds')
}

/** The Studio agent's key on the engine (its identity, else its session, else its id), or null. */
export async function studioAgentKey(name = studioAgentName()): Promise<string | null> {
  try {
    const base = engineHttpBase('local')
    if (!base) return null
    const tokenFile = process.env.OASIS_TOKEN_FILE || path.join(process.env.OASIS_DATA_DIR || path.join(os.homedir(), '.oasis'), 'token')
    const token = (() => { try { return fs.readFileSync(tokenFile, 'utf8').trim() } catch { return '' } })()
    const res = await fetch(`${base}/api/agents`, { redirect: 'error', headers: token ? { 'x-oasis-token': token } : {}, signal: AbortSignal.timeout(3000) })
    const list = (await res.json()) as Array<{ id: string; name?: string; kind?: string; identity?: string; sessionId?: string }>
    const want = String(name || '').trim().toLowerCase()
    const a = (Array.isArray(list) ? list : []).find((x) => x.kind === 'owned' && String(x.name || '').trim().toLowerCase() === want)
    return a ? String(a.identity || a.sessionId || a.id) : null
  } catch {
    return null
  }
}

/** The run's build file and its body (no state), for the background runner that keeps it; null without a key or name. */
export function studioBuildTarget(key: string | null, verb: StudioRunKind, job: unknown, startedAt: string): { file: string; body: Record<string, unknown> } | null {
  const name = studioBuildName(verb, job)
  if (!key || !name || !/^(agent-[A-Za-z0-9-]{1,40}|[0-9a-f-]{36})$/i.test(key)) return null
  const dir = buildsDir()
  try { fs.mkdirSync(dir, { recursive: true }) } catch { return null }
  return { file: path.join(dir, `${key}~${name}.json`), body: { agentId: key, name: verb === 'setup' ? 'Studio setup' : `Studio ${verb === 'job' ? 'video' : 'thumbs'} ${String(job)}`, label: studioLabel(verb, job), startedAt } }
}

/** Write (whole, tmp + rename) the run's build file: running at the start, done or failed at the end. */
export function writeStudioBuild(key: string | null, verb: StudioRunKind, job: unknown, state: 'running' | 'done' | 'failed', extra: { pid?: number; startedAt?: string } = {}): void {
  try {
    const name = studioBuildName(verb, job)
    if (!key || !name || !/^(agent-[A-Za-z0-9-]{1,40}|[0-9a-f-]{36})$/i.test(key)) return
    const dir = buildsDir()
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, `${key}~${name}.json`)
    const body = { agentId: key, name: verb === 'setup' ? 'Studio setup' : `Studio ${verb === 'job' ? 'video' : 'thumbs'} ${String(job)}`, label: studioLabel(verb, job), state, ...(extra.pid ? { pid: extra.pid } : {}), startedAt: extra.startedAt || new Date().toISOString() }
    const tmp = `${file}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(body))
    fs.renameSync(tmp, file)
  } catch { /* no figure; the run goes on */ }
}
