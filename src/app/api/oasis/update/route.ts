// The Upgrade button (the owner, 27 Nov: "new version available. Hit this flashy, big, satisfying button to build it...
// as soon as it has built... flashing on my main screen... when I hit it, that's when it all reloads").
// Contract: 7c_oasis docs/missions/oasis-upgrade-button.md. Local only (guardAgentRoute: loopback, never cross-site,
// 404 on the hosted Oasis). This file answers kind 'village' (his own git checkout, built copies served by
// scripts/oasis-world.mjs); the 'package' branch is Hustler's.
//   GET  -> { kind, running: {label, commit, at, dist} | null, newer: {label, count} | null, head, busy, phase, step,
//             startedAt, ready: {commit, at, dist} | null, error }
//            phase: idle | building | proving | ready | swapping | failed ("ready" only once the copy passed its check)
//   POST { action: 'build' }  -> 202: build beside the running copy and prove it, in the background
//   POST { action: 'switch' } -> 202: swap to the ready copy (about 2 s; the old copy comes back if the new one fails)
// Every POST is refused (403) from a copy of the Oasis on another port (oasis-own-page.ts).
// The work is scripts/oasis-village-build.mjs (status, start, swap-start), run as its own process: a switch restarts
// this page server, so nothing of it may live inside it.
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { NextRequest, NextResponse } from 'next/server'
import { guardAgentRoute } from '@/lib/local-request-guard'
import { engineHttpBase } from '@/lib/agent-engine-http'
import { notOwnPage } from '@/lib/oasis-own-page'
import { villageView, type VillageStatus } from '@/lib/oasis-village-update'

export const dynamic = 'force-dynamic'

const ROOT = process.cwd()
const SCRIPT = path.join(ROOT, 'scripts', 'oasis-village-build.mjs')

function script(args: string[]): Promise<{ code: number; out: string; err: string }> {
  return new Promise(resolve => {
    // His Upgrade button: the build script lets this through (whoMayBuild: OASIS_BUILD_BY=owner-page).
    const env = { ...process.env, OASIS_BUILD_BY: 'owner-page', OASIS_BUILD_NOTIFY_URL: engineHttpBase('management') ?? 'off' }
    execFile(process.execPath, [SCRIPT, ...args], { cwd: ROOT, timeout: 20_000, windowsHide: true, env }, (error, stdout, stderr) => {
      resolve({ code: error ? (typeof error.code === 'number' ? error.code : 1) : 0, out: String(stdout), err: String(stderr) })
    })
  })
}

function isVillage(): boolean {
  // The proof of a new copy runs it from a copy of the folder without .git (OASIS_VILLAGE_UPDATE=1): it must answer there too.
  return process.env.OASIS_UPDATE_KIND !== 'package' && fs.existsSync(SCRIPT) && (fs.existsSync(path.join(ROOT, '.git')) || process.env.OASIS_VILLAGE_UPDATE === '1')
}

function git(args: string[]): Promise<{ code: number; out: string }> {
  return new Promise(resolve => {
    execFile('git', args, { cwd: ROOT, timeout: 10_000, windowsHide: true }, (error, stdout) => resolve({ code: error ? (typeof error.code === 'number' ? error.code : 1) : 0, out: String(stdout) }))
  })
}

/**
 * The agent engine next to the copy he runs (Anorak, 29 Nov: after a Switch the page can be newer than the engine).
 * needsRestart: the engine reports no commit (older than this check), or the checkout's HEAD (what a restart loads:
 * the engine runs from this folder) holds engine changes it has not loaded. Counted against HEAD, not the page copy
 * he runs: that copy can be older than main (8 Dec 00:2x: copy fd79c598, engine fda5c018, main had Gina's bypass,
 * and Settings said nothing to restart). HEAD is never older than the copy, so a Switch's case is still counted. idleRestart: a "restart when everyone is idle" waiting, with what it waits for.
 */
async function engineView() {
  const base = engineHttpBase('management')
  if (!base) return null
  let health: { commit?: string | null; idleRestart?: { askedAt: number; waitingFor: Record<string, string[]>; line?: string; helperGraceMin?: number } | null } | null = null
  try { health = await (await fetch(`${base}/health`, { signal: AbortSignal.timeout(3000), cache: 'no-store' })).json() } catch { return null }
  // Only a hash goes into git's args, so a value starting with '-' can never be read as an option (Merge Goat, 8 Dec).
  const commit = typeof health?.commit === 'string' && /^[0-9a-f]{7,40}$/.test(health.commit) ? health.commit : null
  let behind: number | null = null
  if (commit) {
    const r = await git(['rev-list', '--count', `${commit}..HEAD`, '--', 'packages/oasis-agent-engine'])
    behind = r.code === 0 ? Number(r.out.trim()) || 0 : null
  }
  const needsRestart = !commit || (behind ?? 0) > 0
  // Why a restart would be refused, here on the page he runs, without waiting for a newer engine (the owner, 6 Dec:
  // two 'Restart now' presses and a restart asked at 13:49 never fired, and the page said only that the engine was
  // older; Summoner's unfinished engine files had held it since 13:50). Asked only while a restart is wanted.
  const blocked = needsRestart || health?.idleRestart ? await engineBlocked() : null
  return { commit, behind, needsRestart, idleRestart: health?.idleRestart || null, blocked }
}

/** engine-ready.mjs (the same belt the supervisor and the engine use), in a child process, at most once a minute. */
let blockedCache: { at: number; why: string | null } | null = null
async function engineBlocked(): Promise<string | null> {
  if (blockedCache && Date.now() - blockedCache.at < 60_000) return blockedCache.why
  const out = await new Promise<string>(resolve => {
    execFile(process.execPath, [path.join(ROOT, 'packages', 'oasis-agent-engine', 'scripts', 'engine-ready.mjs'), '--root', ROOT], { cwd: ROOT, timeout: 60_000, windowsHide: true }, (_error, stdout) => resolve(String(stdout || '')))
  })
  let why: string | null = null
  try {
    const ready = JSON.parse(out.trim().split(String.fromCharCode(10)).pop() || '{}') as { ok?: boolean; why?: string }
    why = ready.ok ? null : ready.why || 'the engine folder is not ready'
  } catch { why = null } // the check did not run: say nothing rather than a wrong reason
  blockedCache = { at: Date.now(), why }
  return why
}

async function current() {
  const r = await script(['status'])
  if (r.code !== 0) throw new Error(r.err.trim() || 'the build script did not answer')
  const view = villageView(JSON.parse(r.out) as VillageStatus)
  return { ...view, engine: await engineView() }
}

/** Ask the engine (with this machine's key) to restart when everyone is idle, or to stop waiting. */
async function engineWhenIdle(cancel: boolean) {
  const base = engineHttpBase('management')
  if (!base) throw new Error('Agent engine offline')
  const tokenFile = process.env.OASIS_TOKEN_FILE || path.join(process.env.OASIS_DATA_DIR || path.join(os.homedir(), '.oasis'), 'token')
  const token = (() => { try { return fs.readFileSync(tokenFile, 'utf8').trim() } catch { return '' } })()
  const res = await fetch(`${base}/api/cmd`, { redirect: 'error', method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { 'x-oasis-token': token } : {}) }, body: JSON.stringify({ cmd: 'restartWhenIdle', ...(cancel ? { cancel: true } : {}) }), signal: AbortSignal.timeout(5000) })
  const answer = await res.json().catch(() => ({})) as { ok?: boolean; error?: string }
  if (!res.ok || answer.ok === false) {
    const old = /unknown command/i.test(answer.error || '')
    throw new Error(old ? 'this engine is older than "restart when idle": restart it now once (Settings > Misc), later ones can wait for idle' : answer.error || `the engine answered ${res.status}`)
  }
}

export async function GET(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  if (!isVillage()) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  try {
    return NextResponse.json(await current(), { headers: { 'cache-control': 'no-store' } })
  } catch (e) {
    return NextResponse.json({ kind: 'village', error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  if (!isVillage()) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const copy = await notOwnPage()
  if (copy) return NextResponse.json({ error: copy }, { status: 403 })
  const body = await request.json().catch(() => ({})) as { action?: string }
  if (body.action === 'engine-when-idle' || body.action === 'engine-cancel-idle') {
    try { await engineWhenIdle(body.action === 'engine-cancel-idle') } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 409 }) }
    return NextResponse.json(await current().catch(() => ({ kind: 'village' })), { status: 202 })
  }
  const action = body.action === 'switch' ? 'swap-start' : body.action === 'build' ? 'start' : null
  if (!action) return NextResponse.json({ error: "action is 'build', 'switch', 'engine-when-idle' or 'engine-cancel-idle'" }, { status: 400 })
  const r = await script([action])
  if (r.code !== 0) return NextResponse.json({ error: r.err.replace(/^\[village-build\]\s*/, '').trim() || 'it did not start' }, { status: 409 })
  // A switch restarts this server a moment later: answer now.
  return NextResponse.json(await current().catch(() => ({ kind: 'village', phase: action === 'swap-start' ? 'swapping' : 'building' })), { status: 202 })
}
