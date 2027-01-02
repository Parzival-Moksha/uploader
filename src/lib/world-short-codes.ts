import 'server-only'

import { createHash, randomInt, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

import { MissionBusyError, withMissionLock } from '../../packages/oasis-agent-engine/src/mission-file-lock.js'
import { prisma } from './db'
import { listDemoShortCodes } from './demo-short-codes'
import { DISCOVERABLE_VISIBILITIES, PUBLICLY_READABLE_VISIBILITIES, normalizeWorldKind, visibilityBothAllow } from './forge/world-access'
import {
  WORLD_LINK_CODE_ALPHABET,
  WORLD_LINK_CODE_LENGTH,
  isLinkOnlyVisibility,
  isWorldNumber,
  normalizeWorldShortCode,
} from './world-code-format'

export { normalizeWorldShortCode } from './world-code-format'

export const WORLD_NUMBER_MIN_LENGTH = 4
export const WORLD_NUMBER_MAX_LENGTH = 6
// Somebody who keeps changing the same world wins again and again, so twelve tries were not enough (Merge Goat, 28 Dec: 19
// of 2400 changes gave up). Forty, with their pauses, come to about two seconds.
const WRITE_ATTEMPTS = 40
const LONGEST_PAUSE_MS = 100

/**
 * Before each new try after a lost race, never before the first, so an ordinary change waits for nothing. Writers that lost
 * together would read together and lose again: a random pause, from a range that doubles up to a tenth of a second.
 */
async function pauseBeforeTry(attempt: number): Promise<void> {
  if (attempt > 0) await new Promise(resolve => setTimeout(resolve, Math.random() * Math.min(LONGEST_PAUSE_MS, 4 * 2 ** attempt)))
}

function randomFrom(alphabet: string, length: number): string {
  let code = ''
  for (let i = 0; i < length; i += 1) code += alphabet[randomInt(alphabet.length)]
  return code
}

export function isWorldShortCodeCollision(error: unknown): boolean {
  const record = error as { code?: unknown; meta?: { target?: unknown } }
  if (record?.code !== 'P2002') return false
  const target = record.meta?.target
  return Array.isArray(target)
    ? target.includes('shortCode')
    : String(target || '').includes('shortCode')
}

// Event routes take precedence over worlds. Numbers stopped by the operator must remain restorable.
async function unavailableCodes(): Promise<Set<string>> {
  const taken = new Set(listDemoShortCodes().map(entry => entry.code))
  const dir = process.env.OASIS_DATA_DIR
  if (!dir) return taken
  try {
    const records = JSON.parse(await readFile(path.join(dir, 'stopped-world-numbers.json'), 'utf8'))
    for (const record of records) taken.add(record.number)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  return taken
}

function numberDataDir(): string {
  return process.env.OASIS_DATA_DIR || path.join(homedir(), '.oasis')
}

// Empty directories shared by all page workers contain no world or visitor details. Keep the claim
// even if the caller goes away before its write. A number can never be issued to a different world.
function numberClaim(code: string): string {
  return path.join(numberDataDir(), 'retired-world-numbers', code)
}

/** Before deleting a world or freeing an older number that predates exclusive claims. */
export async function retireWorldNumber(code: string | null): Promise<void> {
  if (code && isWorldNumber(code)) await mkdir(numberClaim(code), { recursive: true, mode: 0o700 })
}

async function claimIfFree(code: string, reserved: Set<string>): Promise<boolean> {
  if (reserved.has(code) || await prisma.world.findUnique({ where: { shortCode: code }, select: { id: true } })) return false
  if (!isWorldNumber(code)) return true
  // A lookup alone races another worker issuing and retiring this number before our write.
  // Only the parent may be created recursively. Exactly one worker can create the final directory.
  const claim = numberClaim(code)
  await mkdir(path.dirname(claim), { recursive: true, mode: 0o700 })
  try {
    await mkdir(claim, { mode: 0o700 })
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false
    throw error
  }
}

async function newWorldNumber(reserved: Set<string>): Promise<string> {
  for (let length = WORLD_NUMBER_MIN_LENGTH; length <= WORLD_NUMBER_MAX_LENGTH; length += 1) {
    const attempts = length === WORLD_NUMBER_MIN_LENGTH ? 80 : 40
    for (let i = 0; i < attempts; i += 1) {
      const code = randomFrom('0123456789', length)
      if (await claimIfFree(code, reserved)) return code
    }
  }
  throw new Error('Could not allocate a world short code.')
}

class WorldLinkBusyError extends Error {}

// Within one worker, requests for exactly the same number share the file lock.
// Each still checks its own access revision and performs its own conditional write.
const pendingNumbers = new Map<string, Promise<string>>()

// Changing visibility back and forth must not consume the public number pool. Save only the digits,
// keyed by the world's identity and creation time so recreating a world cannot revive its predecessor's URL.
// The lock covers concurrent first publications on different page workers. It is released before the DB write.
async function publicNumberFor(id: string, createdAt: Date, current?: string): Promise<string> {
  const key = createHash('sha256').update(JSON.stringify([id, createdAt])).digest('hex')
  const file = path.join(numberDataDir(), 'world-public-numbers', key)
  const request = JSON.stringify([file, current])
  const existing = pendingNumbers.get(request)
  if (existing) return existing
  const work = storePublicNumber(file, id, current)
  pendingNumbers.set(request, work)
  try { return await work } finally { pendingNumbers.delete(request) }
}

async function storePublicNumber(file: string, id: string, current?: string): Promise<string> {
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
  return withMissionLock(file, async () => {
    let saved: string | null = null
    try { saved = await readFile(file, 'utf8') } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    if (current && saved === current) return current
    let code = current
    if (!code) {
      const reserved = await unavailableCodes()
      if (saved && isWorldNumber(saved) && !reserved.has(saved)) {
        const owner = await prisma.world.findUnique({ where: { shortCode: saved }, select: { id: true } })
        if (!owner || owner.id === id) {
          await retireWorldNumber(saved)
          return saved
        }
      }
      code = await newWorldNumber(reserved)
    }
    await writeFile(file + '.new', code, { mode: 0o600 })
    await rename(file + '.new', file)
    return code
  }).catch((error: unknown) => {
    if (error instanceof MissionBusyError) throw new WorldLinkBusyError('This world’s link is being updated. Try again in a moment.')
    throw error
  })
}

async function newWorldLinkCode(): Promise<string> {
  const reserved = new Set(listDemoShortCodes().map(entry => entry.code))
  // About one draw in six is all letters (or all digits) and is no code; a taken one is next to never.
  for (let i = 0; i < 200; i += 1) {
    const code = randomFrom(WORLD_LINK_CODE_ALPHABET, WORLD_LINK_CODE_LENGTH)
    if (normalizeWorldShortCode(code) && !isWorldNumber(code) && await claimIfFree(code, reserved)) return code
  }
  throw new Error('Could not allocate a world short code.')
}

/** Public worlds use numbers, link-only worlds use six mixed characters, private worlds have no code. */
export async function generateWorldShortCode(visibility: string | null | undefined): Promise<string | null> {
  if (normalizeWorldKind(visibility) === 'private') return null
  return isLinkOnlyVisibility(visibility) ? newWorldLinkCode() : newWorldNumber(await unavailableCodes())
}

/** The code a world has after its visibility goes to `next`. */
async function codeAfterChange(id: string, world: { createdAt: Date; visibility: string | null; shortCode: string | null }, next: string): Promise<string | null> {
  const { visibility, shortCode } = world
  if (normalizeWorldKind(next) === 'private') return null
  if (isLinkOnlyVisibility(next)) {
    // Turned link-only: whatever code it had was in a list or could be guessed. One that already was link-only keeps its
    // code, except an old number when its rights change (from look to build).
    const keeps = shortCode && isLinkOnlyVisibility(visibility) && (visibility === next || !isWorldNumber(shortCode))
    return keeps ? shortCode : newWorldLinkCode()
  }
  return shortCode && isWorldNumber(shortCode) ? shortCode : publicNumberFor(id, world.createdAt)
}

// A world may have many saves between two presses. Only access decisions advance this value.
export const visibilityRevisionKey = (id: string) => 'world-visibility:' + id

export async function readVisibilityRevision(id: string): Promise<string> {
  const entry = await prisma.appConfig.findUnique({ where: { key: visibilityRevisionKey(id) }, select: { value: true } })
  return entry?.value ?? ''
}

// Prisma writes millisecond integers but also reads SQLite CURRENT_TIMESTAMP text as a Date.
// The ordinary conditional write matches integers. A miss there is a competing write, so
// return it to the caller's retry loop without opening an interactive transaction per miss.
// For text dates compare the decoded date inside the same transaction as the retry.
// The caller's owner, visibility and shortCode predicates still apply on both paths.
export async function writeOriginalWorld(
  id: string,
  createdAt: Date,
  write: (db: Pick<typeof prisma, 'world' | 'appConfig'>, identity: { id: string; createdAt?: Date }) => Promise<{ count: number }>,
): Promise<{ count: number } | null> {
  const result = await write(prisma, { id, createdAt })
  if (result.count) return result
  const [stored] = await prisma.$queryRaw<{ kind: string }[]>`SELECT typeof("createdAt") AS kind FROM "World" WHERE "id" = ${id}`
  if (!stored) return null
  if (stored.kind === 'integer') return result
  return prisma.$transaction(async tx => {
    const current = await tx.world.findUnique({ where: { id }, select: { createdAt: true } })
    if (!current || current.createdAt.getTime() !== createdAt.getTime()) return null
    return write(tx, { id })
  })
}

/**
 * Writes a world's new visibility and the code that goes with it in one step, so no moment leaves a link-only world on
 * its old number. Every change of a visibility goes through here. Null when the world is gone.
 *
 * `seen`: the setting the caller knew when it asked. When the world has another one by now, or somebody else changes it
 * before our write lands, only what both settings allow is written (visibilityBothAllow). The answer is what the world
 * really has afterwards, which may not be `next`. Even a repeated press advances the visibility revision.
 * Content saves, renames and code mints leave it alone. `data` as a function gets the settings really written, from and to.
 */
export async function writeWorldVisibility(
  worldId: string,
  next: string,
  data: Record<string, unknown> | ((from: string, to: string) => Record<string, unknown>) = {},
  originalCreatedAt?: Date,
  seen?: string,
  seenRevision?: string,
): Promise<{ visibility: string; shortCode: string | null } | null> {
  let retriedBusyLink = false
  let overtaken = false
  let retryingCode = false
  let before: { visibility: string; shortCode: string | null; revision: string } | null = null
  for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt += 1) {
    await pauseBeforeTry(attempt)
    const revision = await readVisibilityRevision(worldId)
    const world = await prisma.world.findUnique({ where: { id: worldId }, select: { visibility: true, shortCode: true, createdAt: true } })
    if (!world) return null
    originalCreatedAt ??= world.createdAt
    if (world.createdAt.getTime() !== originalCreatedAt.getTime()) return null
    if (!before) overtaken = (seen !== undefined && normalizeWorldKind(seen) !== normalizeWorldKind(world.visibility))
      || (seenRevision !== undefined && seenRevision !== revision)
    else {
      // Not overtaken: the world only got its missing code, or we retried a busy/taken code. A row that looks the same after
      // a lost write was changed and changed back.
      const sameSetting = before.visibility === world.visibility && before.revision === revision
      const onlyGotCode = sameSetting && !before.shortCode && world.shortCode
      const untouched = sameSetting && before.shortCode === world.shortCode && retryingCode
      if (!onlyGotCode && !untouched) overtaken = true
    }
    before = { ...world, revision }
    retryingCode = false
    const to = overtaken && next !== world.visibility ? visibilityBothAllow(next, world.visibility) : next
    if (!to) return { visibility: world.visibility, shortCode: world.shortCode }
    let shortCode: string | null
    try {
      shortCode = await codeAfterChange(worldId, world, to)
      if (world.shortCode && isWorldNumber(world.shortCode) && world.shortCode !== shortCode) {
        await retireWorldNumber(world.shortCode)
        if (DISCOVERABLE_VISIBILITIES.some(v => v === world.visibility)) {
          await publicNumberFor(worldId, world.createdAt, world.shortCode)
        }
      }
    } catch (error) {
      // The lock already waited up to five seconds. Retry once from the read,
      // so a simultaneous privacy change or world replacement wins.
      if (!(error instanceof WorldLinkBusyError) || retriedBusyLink || attempt + 1 === WRITE_ATTEMPTS) throw error
      retriedBusyLink = true
      retryingCode = true
      continue
    }
    try {
      const updated = await writeOriginalWorld(worldId, originalCreatedAt, async (db, identity) => {
        const key = visibilityRevisionKey(worldId)
        const value = randomUUID()
        const change = db.world.update({
          // A nullable unique column can be compared to null only as a filter in Prisma.
          where: { ...identity, visibility: world.visibility, AND: { shortCode: world.shortCode } },
          data: { ...(typeof data === 'function' ? data(world.visibility, to) : data), visibility: to, shortCode },
          select: { id: true },
        })
        const advance = revision
          ? db.appConfig.update({ where: { key, value: revision }, data: { value, updatedAt: new Date() } })
          : db.appConfig.create({ data: { key, value } })
        // Both must match or neither commits. Use a single batch on the ordinary path. The
        // fallback for text creation dates is already inside writeOriginalWorld's transaction.
        if (db === prisma) {
          try { await prisma.$transaction([change, advance]) }
          catch (error) {
            if ((error as { code?: string }).code === 'P2025') return { count: 0 }
            throw error
          }
        } else {
          await change
          await advance
        }
        return { count: 1 }
      })
      if (!updated) return null
      if (updated.count > 0) return { visibility: to, shortCode }
    } catch (error) {
      // A stale revision rolled the batch back, including a race to record the very first decision.
      const e = error as { code?: string; meta?: { target?: string[] } }
      if (e.code === 'P2025' || (e.code === 'P2002' && e.meta?.target?.includes('key'))) continue
      if (!isWorldShortCodeCollision(error)) throw error
      retryingCode = true
    }
  }
  throw new Error('Could not change the world visibility.')
}

/** The world's code, made now when it has none. Null for a private world and one that does not exist. */
export async function ensureWorldShortCode(worldId: string, originalCreatedAt?: Date): Promise<string | null> {
  for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt += 1) {
    await pauseBeforeTry(attempt)
    const world = await prisma.world.findUnique({
      where: { id: worldId },
      select: { id: true, visibility: true, shortCode: true, createdAt: true },
    })
    if (!world || normalizeWorldKind(world.visibility) === 'private') return null
    originalCreatedAt ??= world.createdAt
    if (world.createdAt.getTime() !== originalCreatedAt.getTime()) return null
    if (world.shortCode) return world.shortCode
    const shortCode = isLinkOnlyVisibility(world.visibility) ? await newWorldLinkCode() : await publicNumberFor(worldId, world.createdAt)
    try {
      const updated = await writeOriginalWorld(worldId, originalCreatedAt, (db, identity) => db.world.updateMany({
        where: { ...identity, visibility: world.visibility, shortCode: null },
        data: { shortCode },
      }))
      if (!updated) return null
      if (updated.count > 0) return shortCode
    } catch (error) {
      if (!isWorldShortCodeCollision(error)) throw error
    }
  }
  return null
}

/** The world a code opens. `publicOnly`: as if every link-only world's code did not exist (world-code-entry.ts). */
export async function findReadableWorldByShortCode(shortCodeInput: string, { publicOnly = false } = {}): Promise<{
  id: string
  shortCode: string | null
  visibility: string
} | null> {
  const shortCode = normalizeWorldShortCode(shortCodeInput)
  if (!shortCode) return null
  return prisma.world.findFirst({
    where: {
      shortCode,
      visibility: { in: publicOnly ? DISCOVERABLE_VISIBILITIES : PUBLICLY_READABLE_VISIBILITIES },
    },
    select: {
      id: true,
      shortCode: true,
      visibility: true,
    },
  })
}
