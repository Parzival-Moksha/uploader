// /api/village/missions — Mindcraft: the owner's missions, for the mission wall in the village.
// The missions are the markdown files in OASIS_MISSIONS_DIR (default: data/missions in the Oasis folder).
//   GET    the ranked list
//   PATCH  { file, patch: { state, who, doneWhen, ease, impact, urgency }, by }   header lines; changes go into the log
//   POST   { file, who, text, guess? }  one more entry in the mission's log        (or { create: title, who })
//   PUT    { file, markdown, expected } the whole text, refused when the file changed meanwhile
// Local requests only: these are the owner's own notes, and agents edit the same files.
// GET answers scripts and agents; PATCH, POST and PUT speak as the owner (defaulting by/who to 'owner'),
// so only the Oasis page in a browser may write here (not scripts, agents or automated pages).
// (/api/missions is the old SQLite mission system; this one is the markdown folder.)

import { promises as fs } from 'node:fs'
import path from 'node:path'
import { NextRequest, NextResponse } from 'next/server'

import { guardAgentRoute } from '@/lib/local-request-guard'
import { missionsDir } from '@/lib/oasis-settings'
import { siliconPictureUrl } from '@/lib/village/silicon-cover-server'
import { readRecentMissionWork, readSiliconMissionAccounting } from '@/lib/village/ledger-stats-server'
import { emptySiliconAccounting, unknownSiliconAccounting } from '@/lib/village/silicon-accounting'
import { questionsDir } from '@/lib/village/carbon-server'
import { isMissionFile, parseMission, rankMissions } from '@/lib/village/village-missions'
import { appendMissionLog, missionFileName, newMissionMarkdown, setMissionHeader, type MissionHeaderPatch } from '@/lib/village/village-mission-edit'
import { fromOasisPage } from '@/lib/village/own-mission'
import { isAutomationRequest } from '@/lib/village/work-vow'
import { removeHeader, setHeader } from '../../../../../packages/oasis-agent-engine/src/mission-thread.js'
import { MissionBusyError, withMissionLock } from '../../../../../packages/oasis-agent-engine/src/mission-file-lock.js'
import { isDoneState } from '@/lib/village/mission-list'
import { headOf, missionStatus } from '@/lib/village/mission-status'
import { compareDoneNewestFirst, DONE_PAGE_SIZE, missionDoneStampInFile, paginateDone, resolveMissionDoneStamp } from '@/lib/village/mission-done'
import { doneListVersion, readGitDoneDates, readMissionHeaderSnippet } from '@/lib/village/mission-done-server'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const MAX_BYTES = 400_000

/** Only a plain mission file name inside the folder: no path, no README. */
function missionPath(file: unknown): string | null {
  if (typeof file !== 'string' || !isMissionFile(file) || file !== path.basename(file) || /[\\/:*?"<>|]/.test(file) || file.startsWith('.')) return null
  return path.join(missionsDir(), file)
}

function stamp(now = new Date()): string {
  const two = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}:${two(now.getMinutes())}`
}

async function readMission(file: string): Promise<string> {
  return (await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
}

function fail(status: number, error: string) {
  return NextResponse.json({ error }, { status })
}

/** Writes speak as the owner (defaulting by/who to 'owner'): only the Oasis page in a real browser may write here. */
function guardPageWrite(request: NextRequest): Response | null {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  if (!fromOasisPage(request.headers.get('origin'), request.headers.get('host'))) {
    return fail(403, 'Only the Oasis page can edit or log on a mission here. Agents edit the mission file or use me.mjs thread.')
  }
  if (isAutomationRequest(request.headers.get('user-agent'), null)) {
    return fail(403, 'automated pages cannot edit missions')
  }
  return null
}

// Inline edits and log writes must not put an old, open copy back over Done or an agent's reply.
async function editMission(file: string, change: (before: string) => Promise<Response>): Promise<Response> {
  try {
    return await withMissionLock(file, async () => change(await readMission(file)))
  } catch (error) {
    if (error instanceof MissionBusyError) return fail(503, error.message)
    return fail(404, 'mission not found')
  }
}

export async function GET(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  const dir = missionsDir()
  const params = new URL(request.url).searchParams

  const readLedgerContext = async () => {
    // Bare legacy ledger stems cannot distinguish the two lanes. Leave collisions unknown.
    const carbonStems = await fs.readdir(questionsDir())
      .then(files => new Set(files.filter(name => /\.md$/i.test(name)).map(name => name.replace(/\.md$/i, '').toLowerCase())))
      .catch(error => (error as NodeJS.ErrnoException).code === 'ENOENT' ? new Set<string>() : null)
    const [recent, accountingMap] = carbonStems
      ? await Promise.all([
          readRecentMissionWork(Date.now(), undefined, carbonStems).catch(() => null),
          readSiliconMissionAccounting(undefined, carbonStems).catch(() => null),
        ])
      : [null, null]
    return { carbonStems, recent, accountingMap }
  }

  // Single-file deep-link lookup (O(1) read when opening a DONE Silicon mission from a thread link).
  const singleFile = params.get('file')
  if (singleFile !== null) {
    const target = missionPath(singleFile)
    if (!target) return fail(400, 'invalid mission file')
    try {
      const [{ carbonStems, recent, accountingMap }, raw] = await Promise.all([readLedgerContext(), fs.readFile(target, 'utf8')])
      const mission = parseMission(singleFile, raw)
      const stem = singleFile.replace(/\.md$/i, '')
      const stemKey = stem.toLowerCase()
      const known = recent && (recent[stem] !== undefined || !carbonStems?.has(stemKey))
      const accounting = accountingMap === null
        ? unknownSiliconAccounting()
        : accountingMap[stemKey] ?? emptySiliconAccounting()
      const done = missionStatus(headOf(mission.markdown)).kind === 'done'
      const needsGit = done && !missionDoneStampInFile(mission.markdown)
      const gitDates = needsGit ? await readGitDoneDates(dir) : new Map()
      const stamp = done ? resolveMissionDoneStamp(mission.markdown, gitDates.get(singleFile) ?? null) : null
      const pictureUrl = await siliconPictureUrl(path.join(dir, 'pictures'), singleFile, mission.picture)
      return NextResponse.json({
        dir,
        mission: {
          ...mission,
          pictureUrl,
          ...(known ? { lastWorkAt: recent[stem] ?? null } : {}),
          accounting,
          ...(done ? { doneAt: stamp?.at ?? null, doneSource: stamp?.source ?? null } : {}),
        },
      })
    } catch {
      return fail(404, 'mission not found')
    }
  }

  let names: string[]
  try {
    names = (await fs.readdir(dir)).filter(isMissionFile).sort()
  } catch {
    // No folder on this machine: an empty wall, not an error.
    return NextResponse.json({ dir, missions: [], error: 'missions folder not found' })
  }

  const scope = params.get('scope')
  const wantDone = params.get('done') === '1'
  const { carbonStems, recent, accountingMap } = await readLedgerContext()
  const attachLedger = (name: string) => {
    const stem = name.replace(/\.md$/i, '')
    const stemKey = stem.toLowerCase()
    const known = recent && (recent[stem] !== undefined || !carbonStems?.has(stemKey))
    const accounting = accountingMap === null
      ? unknownSiliconAccounting()
      : accountingMap[stemKey] ?? emptySiliconAccounting()
    return { ...(known ? { lastWorkAt: recent[stem] ?? null } : {}), accounting }
  }

  // ?scope=open: fast Mindcraft opening — read headers first so done/hidden files are counted without reading/parsing bodies or covers.
  if (scope === 'open') {
    let doneCount = 0
    const openOnly = (await Promise.all(names.map(async name => {
      try {
        const fullPath = path.join(dir, name)
        const { snippet, fullText, headerComplete } = await readMissionHeaderSnippet(fullPath)
        const headerText = headerComplete ? snippet : await fs.readFile(fullPath, 'utf8')
        const head = headOf(headerText)
        if (head['duplicate of'] || head['merged into']) return null
        if (missionStatus(head).kind === 'done') {
          doneCount += 1
          return null
        }
        const raw = fullText ?? (headerComplete ? await fs.readFile(fullPath, 'utf8') : headerText)
        return parseMission(name, raw)
      } catch {
        return null
      }
    }))).filter((mission): mission is NonNullable<typeof mission> => mission !== null)
    const openWithMeta = await Promise.all(openOnly.map(async mission => ({
      ...mission,
      pictureUrl: await siliconPictureUrl(path.join(dir, 'pictures'), mission.file, mission.picture),
      ...attachLedger(mission.file),
    })))
    return NextResponse.json({ dir, missions: rankMissions(openWithMeta), doneCount })
  }

  // ?done=1&offset=0&limit=35: lazy-loaded DONE section ordered by real completion time, cover-checked per page only.
  if (wantDone) {
    const finished = (await Promise.all(names.map(async name => {
      try {
        const fullPath = path.join(dir, name)
        const { snippet, fullText, headerComplete } = await readMissionHeaderSnippet(fullPath)
        const headerText = headerComplete ? snippet : await fs.readFile(fullPath, 'utf8')
        const head = headOf(headerText)
        if (head['duplicate of'] || head['merged into'] || missionStatus(head).kind !== 'done') return null
        const raw = fullText ?? (headerComplete ? await fs.readFile(fullPath, 'utf8') : headerText)
        return parseMission(name, raw)
      } catch {
        return null
      }
    }))).filter((mission): mission is NonNullable<typeof mission> => mission !== null)
    const needsGit = finished.some(m => !missionDoneStampInFile(m.markdown))
    const gitDates = needsGit ? await readGitDoneDates(dir) : new Map()
    const stamped = finished.map(m => {
      const s = resolveMissionDoneStamp(m.markdown, gitDates.get(m.file) ?? null)
      return { ...m, doneAt: s?.at ?? null, doneSource: s?.source ?? null }
    })
    const oldest = params.get('order') === 'oldest'
    stamped.sort((a, b) => {
      if (!oldest) return compareDoneNewestFirst(a, b)
      if (!a.doneAt && !b.doneAt) return a.file.localeCompare(b.file)
      if (!a.doneAt) return 1
      if (!b.doneAt) return -1
      return compareDoneNewestFirst(b, a)
    })
    const page = paginateDone(stamped, params.get('offset'), params.get('limit') ?? DONE_PAGE_SIZE)
    const pageWithMeta = await Promise.all(page.items.map(async mission => ({
      ...mission,
      pictureUrl: await siliconPictureUrl(path.join(dir, 'pictures'), mission.file, mission.picture),
      ...attachLedger(mission.file),
    })))
    return NextResponse.json({
      dir,
      missions: pageWithMeta,
      total: page.total,
      offset: page.offset,
      limit: page.limit,
      hasMore: page.hasMore,
      version: doneListVersion(stamped),
    })
  }

  const parsed = (await Promise.all(names.map(async name => {
    try {
      return parseMission(name, await fs.readFile(path.join(dir, name), 'utf8'))
    } catch {
      return null // deleted between the listing and the read
    }
  }))).filter((mission): mission is NonNullable<typeof mission> => mission !== null)

  const missions = await Promise.all(parsed.map(async mission => ({
    ...mission,
    pictureUrl: await siliconPictureUrl(path.join(dir, 'pictures'), mission.file, mission.picture),
    ...attachLedger(mission.file),
  })))
  return NextResponse.json({ dir, missions: rankMissions(missions) })
}

/** Header lines. What changed is written into the log, so scores keep a history. */
export async function PATCH(request: NextRequest) {
  const denied = guardPageWrite(request)
  if (denied) return denied
  const body = await request.json().catch(() => null) as { file?: unknown; patch?: MissionHeaderPatch; by?: unknown } | null
  if (isAutomationRequest(request.headers.get('user-agent'), body)) return fail(403, 'automated pages cannot edit missions')
  const file = missionPath(body?.file)
  if (!file || !body?.patch || typeof body.patch !== 'object') return fail(400, 'file and patch are required')
  const patch = body.patch
  return editMission(file, async before => {
    const { markdown, changes } = setMissionHeader(before, patch)
    if (!changes.length) return NextResponse.json({ ok: true, changes })
    const by = typeof body.by === 'string' && body.by.trim() ? body.by : 'owner'
    const at = stamp()
    // Closed from the page: the time is part of the record (the done list sorts by it).
    const moved = changes.some(change => change.startsWith('state '))
    const closed = moved && isDoneState(String(patch.state || ''))
    // Moved back from done: the old stamp must not speak for the next finish.
    const kept = moved ? ['done-at', 'done-id', 'done-for', 'done-agent', 'done-delivery', 'reopened'].reduce(removeHeader, markdown) : markdown
    await fs.writeFile(file, appendMissionLog(closed ? setHeader(kept, { 'done-at': at }) : kept, { at, who: by, text: changes.join(', ') }), 'utf8')
    return NextResponse.json({ ok: true, changes })
  })
}

/** One more entry in the log, or a new mission. */
export async function POST(request: NextRequest) {
  const denied = guardPageWrite(request)
  if (denied) return denied
  const body = await request.json().catch(() => null) as { file?: unknown; who?: unknown; text?: unknown; guess?: { who?: unknown; text?: unknown }; create?: unknown } | null
  if (isAutomationRequest(request.headers.get('user-agent'), body)) return fail(403, 'automated pages cannot edit missions')
  const who = typeof body?.who === 'string' && body.who.trim() ? body.who : 'owner'
  if (typeof body?.create === 'string' && body.create.trim()) {
    const name = missionFileName(body.create)
    const target = missionPath(name)
    if (!target) return fail(400, 'that title makes no file name')
    try {
      // wx: never over an existing mission.
      await fs.writeFile(target, newMissionMarkdown(body.create, who, stamp()), { encoding: 'utf8', flag: 'wx' })
    } catch {
      return fail(409, `${name} already exists`)
    }
    return NextResponse.json({ ok: true, file: name })
  }
  const file = missionPath(body?.file)
  if (!file || typeof body?.text !== 'string' || !body.text.trim()) return fail(400, 'file and text are required')
  if (body.text.length > 20_000) return fail(413, 'too long for a log entry')
  const guess = body.guess && typeof body.guess.text === 'string' && body.guess.text.trim()
    ? { who: typeof body.guess.who === 'string' ? body.guess.who : 'owner', text: body.guess.text }
    : null
  const text = body.text
  return editMission(file, async before => {
    await fs.writeFile(file, appendMissionLog(before, { at: stamp(), who, text, guess }), 'utf8')
    return NextResponse.json({ ok: true })
  })
}

/** The whole text. `expected` is what the editor started from: a file changed meanwhile is not overwritten. */
export async function PUT(request: NextRequest) {
  const denied = guardPageWrite(request)
  if (denied) return denied
  const body = await request.json().catch(() => null) as { file?: unknown; markdown?: unknown; expected?: unknown } | null
  if (isAutomationRequest(request.headers.get('user-agent'), body)) return fail(403, 'automated pages cannot edit missions')
  const file = missionPath(body?.file)
  if (!file || typeof body?.markdown !== 'string' || typeof body.expected !== 'string') return fail(400, 'file, markdown and expected are required')
  if (body.markdown.length > MAX_BYTES) return fail(413, 'too long')
  const { expected, markdown } = body
  return editMission(file, async before => {
    if (before !== expected.replace(/\r\n?/g, '\n')) return fail(409, 'the file changed on disk since you opened it')
    await fs.writeFile(file, `${markdown.replace(/\r\n?/g, '\n').replace(/\s+$/, '')}\n`, 'utf8')
    return NextResponse.json({ ok: true })
  })
}
