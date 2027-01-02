// ░▒▓ VILLAGE HOMES (server) — the homes file on disk, changed one write at a time ▓▒░
// data/village-homes.local.json (git-ignored like the other *.local.json). See lib/village/village-homes.ts.

import { randomBytes } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'

import { readVillageFile, saveVillageFile } from '@/lib/village/village-file'
import { EMPTY_HOMES, HOME, cleanHome, isHomeKey, parseHomesFile, withAnswer, withCall, withHome, withRequest, withRing, withStay, withVillageWorld, type HomeRequest, type HomesFile } from '@/lib/village/village-homes'

export function homesFilePath(env: NodeJS.ProcessEnv = process.env): string {
  return env.OASIS_VILLAGE_HOMES_FILE || path.join(process.cwd(), 'data', 'village-homes.local.json')
}

export async function readHomes(file = homesFilePath()): Promise<HomesFile> {
  return (await read(file)).homes
}

/** A file that is there but cannot be read right now throws (village-file.ts); one that is no JSON reads as empty, `broken`. */
async function read(file: string): Promise<{ homes: HomesFile; broken: boolean }> {
  const text = await readVillageFile(file)
  const empty = (): HomesFile => ({ ...EMPTY_HOMES, homes: {}, requests: [], done: [], calls: {}, rings: {}, stays: {} })
  if (text === null) return { homes: empty(), broken: false }
  try { return { homes: parseHomesFile(JSON.parse(text)), broken: false } } catch { return { homes: empty(), broken: true } }
}

// One change at a time: two writers (the owner's page and an agent's script) never lose each other's change.
let chain: Promise<unknown> = Promise.resolve()

async function change(fn: (file: HomesFile) => HomesFile, file = homesFilePath()): Promise<HomesFile> {
  const job = chain.then(async () => {
    const { homes, broken } = await read(file)
    // The save below replaces it: what is left of it stays beside it.
    if (broken) await fs.copyFile(file, `${file}.broken-${Date.now()}`)
    const next = fn(homes)
    await saveVillageFile(file, next)
    return next
  })
  chain = job.catch(() => {})
  return job
}

export class HomesError extends Error {
  constructor(message: string, readonly status = 400) { super(message) }
}

/** What a client may ask (POST /api/village/homes). */
export async function applyHomesAction(body: Record<string, unknown>, file = homesFilePath()): Promise<{ file: HomesFile; request?: HomeRequest }> {
  const action = String(body.action || '')
  if (action === 'set' || action === 'answer') {
    const greeting = (body.home as { greeting?: unknown } | null)?.greeting
    if (greeting !== undefined && (typeof greeting !== 'string' || greeting.length > HOME.maxGreeting)) {
      throw new HomesError(`home greeting must be text of at most ${HOME.maxGreeting} characters`)
    }
  }
  if (action === 'set' || action === 'clear') {
    const world = body.world
    const agent = body.agent
    if (!isHomeKey(world) || !isHomeKey(agent)) throw new HomesError('world and agent are needed')
    const home = action === 'set' ? cleanHome({ ...(body.home as object), by: (body.home as { by?: unknown })?.by, at: Date.now() }) : null
    if (action === 'set' && !home) throw new HomesError('home needs x and z (numbers)')
    return { file: await change(f => withHome(f, world, agent, home), file) }
  }
  if (action === 'request') {
    const agent = body.agent
    const kind = body.kind
    if (!isHomeKey(agent)) throw new HomesError('agent is needed (its session id, or its agent id)')
    if (kind !== 'here' && kind !== 'at' && kind !== 'clear') throw new HomesError('kind is here, at or clear')
    const x = Number(body.x)
    const z = Number(body.z)
    if (kind === 'at' && !(Number.isFinite(x) && Number.isFinite(z))) throw new HomesError('at needs x and z')
    const request: HomeRequest = {
      id: `h${Date.now().toString(36)}${randomBytes(3).toString('hex')}`,
      agentKey: agent,
      agentId: isHomeKey(body.agentId) ? body.agentId : null,
      kind,
      ...(kind === 'at' ? { x, z } : {}),
      at: Date.now(),
    }
    return { file: await change(f => withRequest(f, request), file), request }
  }
  if (action === 'answer') {
    const id = body.id
    if (!isHomeKey(id)) throw new HomesError('id is needed')
    const world = isHomeKey(body.world) ? body.world : undefined
    const key = body.agent
    const home = body.home === null ? null : cleanHome({ ...(body.home as object), by: 'agent', at: Date.now() })
    return {
      file: await change(f => {
        // Answered by another page already: nothing to do.
        if (!f.requests.some(r => r.id === id)) return f
        let next = f
        if (body.ok !== false && world && isHomeKey(key)) next = withHome(next, world, key, home)
        return withAnswer(next, id, { ok: body.ok !== false, note: String(body.note || '').slice(0, 300), world })
      }, file),
    }
  }
  if (action === 'village') {
    const world = body.world === null ? null : body.world
    if (world !== null && !isHomeKey(world)) throw new HomesError('world is a world id, or null')
    return { file: await change(f => withVillageWorld(f, world), file) }
  }
  if (action === 'call') {
    const agent = body.agent
    const world = body.world === null ? null : body.world
    if (!isHomeKey(agent)) throw new HomesError('agent is needed')
    if (world !== null && !isHomeKey(world)) throw new HomesError('world is a world id, or null (sent home)')
    return { file: await change(f => withCall(f, agent, world), file) }
  }
  if (action === 'ring') {
    const world = body.world
    if (!isHomeKey(world)) throw new HomesError('world is needed')
    const ring = body.ring === null ? null : cleanHome({ ...(body.ring as object), at: Date.now() })
    if (body.ring !== null && !ring) throw new HomesError('ring needs x and z (numbers), or null for the spawn')
    return { file: await change(f => withRing(f, world, ring ? { x: ring.x, z: ring.z, yaw: ring.yaw } : null), file) }
  }
  if (action === 'stay') {
    const world = body.world
    const agent = body.agent
    if (!isHomeKey(world) || !isHomeKey(agent)) throw new HomesError('world and agent are needed')
    return { file: await change(f => withStay(f, world, agent, body.stay !== false), file) }
  }
  throw new HomesError(`unknown action "${action}"`)
}
