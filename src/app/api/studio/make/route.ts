// POST /api/studio/make — Make Video: the one message to the villager the Studio is bound to, built here from the fixed
// template (lib/studio/studio.ts makeVideoMessage). The page sends it as the owner's own message (the engine client).
// The Studio's rules file (<studio>/RULES.md, studio-rules.ts) is read at every press: its recording (any video on this PC that
// exists), the stations he set in words (over the dials) and his notes. Without a recording there, the old body clipPath.
// Body { clipPath, clipSeconds, stations, worldId }: the clip only inside the studio folder and only if it exists,
// each station's value only from its set, the length only as a number, the world id only of the fixed shape; nothing else reaches
// the text (Anorak, 1 Dec). The job id is made here (Tyler names the result after it).
// The agent is this machine's setting (studioAgent), never the world's. This machine only. Answers { ok, agent, job, text }.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { NextRequest, NextResponse } from 'next/server'

import { guardAgentRoute } from '@/lib/local-request-guard'
import { clipInside, clipSeconds, jobFileMissingLine, makeVideoMessage, stationLog, studioJobId, studioStations } from '@/lib/studio/studio'
import { showsDir } from '@/lib/studio/shows-server'
import { readStudioRules, realFileInside, recordingAt, studioAgentName, studioDirs } from '@/lib/studio/studio-server'
import { refreshPack, tylerPackSource } from '@/lib/studio/tyler-pack'
import { resultPlaces, type ResultPlaces, type WorldLike } from '@/lib/studio/result-places'
import { loadWorld } from '@/lib/forge/world-server'
import { studioBuildProfile } from '@/lib/studio/studio-build-profile'
import { fillBuildPrompt, missingVars, studioBuildJob, studioBuildSettings, studioBuildTitle } from '@/lib/studio/studio-build-prompt'
import { getLocalUserId } from '@/lib/local-auth'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })

export async function POST(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  const raw = await request.text().catch(() => '')
  if (raw.length > 4096) return fail(413, 'Too much for a Make Video press.')
  let body: Record<string, unknown> = {}
  try { body = JSON.parse(raw || '{}') as Record<string, unknown> } catch { return fail(400, 'Not JSON.') }

  const { clips, results } = studioDirs()
  // The rules file, read at every press (lib/studio/studio-rules.ts; the owner, 8 Dec: point at the recording, never copy it).
  // Its recording wins; a clip in the old clips folder (an older shrine) still works when it names none.
  const { rules } = readStudioRules()
  let clip: string | null = null
  if (rules.recording) {
    clip = recordingAt(rules.recording)
    if (!clip) return fail(400, `The recording in the Studio's rules file is not a video on this PC: ${rules.recording.slice(0, 300)}`)
  } else {
    const old = clipInside(clips, body.clipPath)
    clip = old && realFileInside(clips, old) !== null ? old : null // a real file there, not a link
  }
  if (!clip) return fail(400, 'Point the shrine at a recording first (its path on this PC).')

  await fs.promises.mkdir(results, { recursive: true })
  const job = studioJobId()
  // Where each result goes in this world (Architect, 4 Dec: each part at its own station, the video on the screen's face):
  // read here from the world itself, given to Tyler as numbers (lib/studio/result-places.ts). Without the world, the old
  // screen-relative words.
  const worldId = typeof body.worldId === 'string' && /^world-[a-z0-9-]{4,60}$/i.test(body.worldId) ? body.worldId : null
  let places: ResultPlaces | null = null
  if (worldId) {
    try {
      const world = await loadWorld(worldId, await getLocalUserId())
      if (world) places = resultPlaces(world as unknown as WorldLike)
    } catch { /* the words without places */ }
  }
  const stale = refreshPack(tylerPackSource(), studioDirs().root)
  if (stale) return fail(409, `Tyler's tools could not be brought up to date (${stale}). Press Make Video again in a moment.`)
  // Which world this job lands in when it ends in the background (lib/studio/studio-job.ts): the Oasis places the results
  // there itself, whatever the agent's turn did in between.
  if (worldId) {
    try {
      const runs = path.join(studioDirs().root, 'runs')
      await fs.promises.mkdir(runs, { recursive: true })
      await fs.promises.writeFile(path.join(runs, `${job}.where.json`), JSON.stringify({ job, worldId, at: new Date().toISOString() }))
    } catch { /* then the agent places them, as before */ }
  }
  const stations = { ...studioStations(body.stations), ...rules.stations }   // a station he set in words wins over its dial
  let text = makeVideoMessage({
    job,
    speakerLabels: body.speakerLabels === 'elevenlabs' ? 'elevenlabs' : 'local',
    clipPath: clip,
    seconds: rules.recording ? null : clipSeconds(body.clipSeconds),   // the page measured only the old picked clip
    stations,
    notes: rules.notes,
    unread: rules.unread,
    resultsDir: results,
    worldId: typeof body.worldId === 'string' ? body.worldId : null,
    places,
  })
  // The job file, written here from this very message (Anorak 6 Dec, the 0.7.8 gate's sixth try: the agent wrote it itself
  // "from the job card", without its first line, and a person's switches retyped by an agent is where they could drift).
  // Never over an existing file; if it cannot be written, the guide's old way stands (the agent saves the message).
  let jobFile: string | null = null
  try {
    const inbox = path.join(studioDirs().root, 'tyler', 'work', 'inbox')
    await fs.promises.mkdir(inbox, { recursive: true })
    await fs.promises.writeFile(path.join(inbox, `${job}.txt`), `${text}\n`, { encoding: 'utf8', flag: 'wx' })
    jobFile = `work/inbox/${job}.txt`
    // The station log beside it, for the Effect labels station's teaching film (lib/studio/studio.ts stationLog): every
    // station turn the show files recorded, so the job names each one as it was set up in the clip. None: no labels.
    try {
      const history = await fs.promises.readFile(path.join(showsDir(), 'history.jsonl'), 'utf8')
      const log = stationLog(history)
      if (log) await fs.promises.writeFile(path.join(inbox, `${job}.stations.jsonl`), log, { encoding: 'utf8', flag: 'wx' })
    } catch { /* no history yet: the job makes no setup labels */ }
  } catch (error) {
    // Two presses in one second share a job id: the file holds the FIRST press's switches, so this press must not run on it
    // (Merge Goat, LOW on d7cbb7d6). Any other failure: the message says to save it, not that it was saved.
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return fail(409, 'Pressed twice in one second: press Make Video again.')
  }
  if (!jobFile) text = text.replace(/^job file: .*$/m, jobFileMissingLine(job))
  // One agent per video (Anorak 6 Dec 12:23): the build agent's prompt, filled here (Tyler's build_agent_prompt.md); the
  // page starts it with the engine's buildAgent. Without the file the page sends the job text to Tyler, as before.
  const title = studioBuildTitle(clip)
  // Its job: the same for the same clip and settings (a double press makes one agent; Citizens e0c11ef7).
  const buildJob = studioBuildJob(path.basename(clip), stations, value => crypto.createHash('sha1').update(value).digest('hex'))
  let prompt: string | null = null
  let profile: ReturnType<typeof studioBuildProfile> = null
  try {
    const template = await fs.promises.readFile(path.join(process.cwd(), 'packages', 'tyler-studio', 'build_agent_prompt.md'), 'utf8')
    const handoff = worldId && places
      ? JSON.stringify({ worldId, ...places })
      : 'No Studio result placement is available for this run. Deliver in your thread.'
    const filled = fillBuildPrompt(template, { RUN: job, HANDOFF: handoff, TITLE: title, JOB: buildJob, CLIP: clip, SETTINGS: studioBuildSettings(text), TY: path.join(studioDirs().root, 'tyler'), STUDIO: studioDirs().root, OASIS: process.cwd() })
    if (!missingVars(filled).length) prompt = filled
    // Tyler's build list for this computer (the page sets it on him with setBuildProfile, then starts the agent).
    const file = JSON.parse(await fs.promises.readFile(path.join(process.cwd(), 'packages', 'tyler-studio', 'build_agent.json'), 'utf8'))
    profile = studioBuildProfile(file, { ty: path.join(studioDirs().root, 'tyler'), studio: studioDirs().root, oasis: process.cwd(), platform: process.platform })
  } catch { /* no prompt or list file: the old way */ }
  if (!profile) prompt = null
  return NextResponse.json({ ok: true, agent: studioAgentName(), job, text, jobFile, title, prompt, buildJob, profile, unread: rules.unread })
}
