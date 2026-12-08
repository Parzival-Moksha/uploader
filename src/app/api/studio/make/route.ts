// POST /api/studio/make — Make Video: the one message to the villager the Studio is bound to, built here from the fixed
// template (lib/studio/studio.ts makeVideoMessage). The page sends it as the owner's own message (the engine client).
// Body { clipPath, clipSeconds, stations, worldId }: the clip only inside the studio folder and only if it exists,
// each station's value only from its set, the length only as a number, the world id only of the fixed shape; nothing else reaches
// the text (Anorak, 1 Dec). The job id is made here (Tyler names the result after it).
// The agent is this machine's setting (studioAgent), never the world's. This machine only. Answers { ok, agent, job, text }.
import fs from 'node:fs'
import path from 'node:path'
import { NextRequest, NextResponse } from 'next/server'

import { guardAgentRoute } from '@/lib/local-request-guard'
import { clipInside, clipSeconds, makeVideoMessage, studioJobId, studioStations } from '@/lib/studio/studio'
import { realFileInside, studioAgentName, studioDirs } from '@/lib/studio/studio-server'
import { resultPlaces, type ResultPlaces, type WorldLike } from '@/lib/studio/result-places'
import { loadWorld } from '@/lib/forge/world-server'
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
  const clip = clipInside(clips, body.clipPath)
  const exists = Boolean(clip) && realFileInside(clips, clip as string) !== null // a real file there, not a link
  if (!clip || !exists) return fail(400, 'Pick a clip at the shrine first (no clip, or the one picked is no longer in the Studio folder).')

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
  // Which world this job lands in when it ends in the background (lib/studio/studio-job.ts): the Oasis places the results
  // there itself, whatever the agent's turn did in between.
  if (worldId) {
    try {
      const runs = path.join(studioDirs().root, 'runs')
      await fs.promises.mkdir(runs, { recursive: true })
      await fs.promises.writeFile(path.join(runs, `${job}.where.json`), JSON.stringify({ job, worldId, at: new Date().toISOString() }))
    } catch { /* then the agent places them, as before */ }
  }
  const text = makeVideoMessage({
    job,
    clipPath: clip,
    seconds: clipSeconds(body.clipSeconds),
    stations: studioStations(body.stations),
    resultsDir: results,
    worldId: typeof body.worldId === 'string' ? body.worldId : null,
    places,
  })
  return NextResponse.json({ ok: true, agent: studioAgentName(), job, text })
}
