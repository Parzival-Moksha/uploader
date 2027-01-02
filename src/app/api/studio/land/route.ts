// POST /api/studio/land — for the Studio's background runner only (scripts/studio-job-run.mjs; lib/studio/studio-job.ts).
// Body { runFile, token, phase }: the run file's name in <studio>/runs and the token the run was started with.
//   progress  the status line on the panel at the Make Video station (studio-run-status), only when it changed
//   end       a finished run's results placed where the world gives (lib/studio/result-places.ts): after a job the video
//             (or the four films of one clip in every style)
//             and the shorts (shorts this job did not make are removed), after thumbs the thumbnail -> { placed }
//   message   the words the Studio's agent gets (STUDIO JOB DONE / FAILED) -> { message }
// This machine only, and only with the run's own token.
import fs from 'node:fs'
import path from 'node:path'
import { NextRequest, NextResponse } from 'next/server'

import { guardAgentRoute } from '@/lib/local-request-guard'
import { realFileInside, studioDirs } from '@/lib/studio/studio-server'
import { endMessage, readRun, statusLine, studioRunsDir, styleFilms, type StudioRunState } from '@/lib/studio/studio-job'
import { resultPlaces, RESULT_SHORTS_MAX, type ResultPose, type WorldLike } from '@/lib/studio/result-places'
import { UPLOAD_PARTS, uploadSections } from '@/lib/studio/output-options'
import { resultShortId, resultVideoId, STUDIO_IDS, STUDIO_SHORTS_IN_WORLD, STUDIO_STYLE_FILMS } from '@/lib/studio/studio-ids'
import { loadWorld } from '@/lib/forge/world-server'
import { getLocalUserId } from '@/lib/local-auth'
import { callTool } from '@/lib/mcp/oasis-tools'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const RUN_STATUS_ID = 'studio-run-status'
const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })

type Entry = { id?: string; value?: unknown; position?: unknown; rotation?: unknown }

/** The status panel's pose: 1.3 m above the Make Video button, turned as it is. Null when the world has no button. */
function statusPose(world: WorldLike): { position: [number, number, number]; rotation: [number, number, number] } | null {
  const make = (world.spatialWebObjects || []).find((o) => o.id === STUDIO_IDS.make) as Entry | undefined
  const t = world.transforms?.[STUDIO_IDS.make]
  const p = (Array.isArray(t?.position) ? t?.position : make?.position) as number[] | undefined
  if (!Array.isArray(p) || p.length !== 3 || !p.every((n) => Number.isFinite(n))) return null
  const r = (Array.isArray(t?.rotation) ? t?.rotation : make?.rotation) as number[] | undefined
  return { position: [p[0], p[1] + 1.3, p[2]], rotation: [0, Array.isArray(r) && Number.isFinite(r[1]) ? r[1] : 0, 0] }
}

async function place(worldId: string, id: string, url: string, kind: 'video' | 'image', name: string, pose: ResultPose): Promise<boolean> {
  const r = await callTool('place_media', {
    worldId, id, url, kind, name, frameStyle: 'gilt', ...(kind === 'video' ? { audioState: 'paused', reviewControls: true } : {}),
    position: pose.position, rotation: [0, pose.rotationY, 0], scale: pose.scale,
  })
  if (!r.ok) return false
  // The size is the placement's own. modify_object's scale multiplies it (given the size again, 4 m stood 16 m tall), so it is 1: that also
  // clears what an open page still holds from the last result under this id, its size and its place (Sol Reviewer on ea7bdd82).
  await callTool('modify_object', { worldId, objectId: id, scale: 1 })
  return true
}

/** A run's results into the world -> the ids placed. */
async function landResults(run: StudioRunState, worldId: string, world: WorldLike): Promise<string[]> {
  const { results } = studioDirs()
  const has = (name: string) => fs.existsSync(path.join(results, name))
  const readResultText = (name: string): string | null => {
    const file = realFileInside(results, path.join(results, name))
    if (!file) return null
    try { return fs.readFileSync(file, 'utf8') } catch { return null }
  }
  const places = resultPlaces(world)
  const url = (name: string) => `/api/studio/file/results/${name}`
  const title = typeof run.result?.title === 'string' ? String(run.result.title).slice(0, 60) : run.job
  const placed: string[] = []
  if (run.verb === 'job') {
    if (places.video && has(`${run.job}.mp4`) && await place(worldId, STUDIO_IDS.resultVideo, url(`${run.job}.mp4`), 'video', title, places.video)) placed.push(STUDIO_IDS.resultVideo)
    // One clip in every style (style on:all): the films two by two, each named, to play one after another.
    const films = styleFilms(run)
    for (const [i, film] of films.slice(0, places.films.length).entries()) {
      const words = film.style.replace(/-/g, ' ')
      if (has(film.file) && await place(worldId, resultVideoId(i + 1), url(film.file), 'video', words[0].toUpperCase() + words.slice(1), places.films[i])) placed.push(resultVideoId(i + 1))
    }
    // What an earlier job left in a place this one did not fill goes: its films, and beside new films its one video too.
    const first = world.catalogPlacements?.find(item => item.id === STUDIO_IDS.resultVideo)?.videoUrl
    const firstIsOurs = films.some(film => url(film.file) === first)
    for (let i = films.length && !firstIsOurs ? 1 : 2; i <= STUDIO_STYLE_FILMS; i++) {
      if (!placed.includes(resultVideoId(i))) await callTool('remove_object', { worldId, objectId: resultVideoId(i) }).catch(() => null)
    }
    const transcript = run.result?.transcript ? readResultText(run.job + '.transcript.txt') : null
    const station = world.spatialWebObjects?.find(object => object.id === 'studio-transcription')
    const transcriptPosition = station?.position
    if (transcript && Array.isArray(transcriptPosition) && transcriptPosition.length === 3) {
      const excerpt = transcript.trim().slice(0, 10000)
      await callTool('create_spatial_web_object', {
        worldId, id: 'studio-result-transcript', type: 'output', label: 'Your last result', value: excerpt,
        formId: 'studio', visualStyle: 'terminal-panel',
        position: [transcriptPosition[0], transcriptPosition[1] + 1.6, transcriptPosition[2]],
        rotation: station?.rotation, scale: 0.9,
      })
    } else if (world.spatialWebObjects?.some(object => object.id === 'studio-result-transcript')) {
      await callTool('remove_object', { worldId, objectId: 'studio-result-transcript' })
    }
    const shortFiles = Array.from({ length: STUDIO_SHORTS_IN_WORLD }, (_, i) => `${run.job}-short${i === 0 ? '' : `-${i + 1}`}.mp4`)
    const n = Math.min(RESULT_SHORTS_MAX, places.shorts.length)
    for (let i = 0; i < n; i++) {
      if (!has(shortFiles[i])) break
      if (await place(worldId, resultShortId(i + 1), url(shortFiles[i]), 'video', `Short${i === 0 ? '' : ` ${i + 1}`}: ${title}`, places.shorts[i])) placed.push(resultShortId(i + 1))
    }
    // The last job's shorts this one did not replace go (a new job's wall shows only its own).
    for (let i = 1; i <= STUDIO_SHORTS_IN_WORLD; i++) {
      const id = resultShortId(i)
      if (!placed.includes(id)) await callTool('remove_object', { worldId, objectId: id }).catch(() => null)
    }
    // Nothing of the LAST job stands beside this one, whatever the agent does after (Anorak 6 Dec: a newcomer's video
    // whole on the screen with the agent saying nothing). Thumbnail off: the old thumbnail goes (on: the runner's own
    // thumbs run places the new one). The upload text panel: the old title and chapters give way to a plain line until
    // the agent writes this video's (guide 4b).
    if (!run.result?.thumbnail_next) await callTool('remove_object', { worldId, objectId: STUDIO_IDS.thumbPick }).catch(() => null)
    if (places.uploadText) {
      await callTool('create_spatial_web_object', {
        worldId, type: 'output', id: STUDIO_IDS.resultText, label: 'Upload text', formId: 'studio', visualStyle: 'terminal-panel',
        value: run.result?.upload_text_enabled ? 'Preparing your upload text…' : '',
        position: places.uploadText.position, rotation: [0, places.uploadText.rotationY, 0], scale: places.uploadText.scale,
      }).catch(() => null)                            // not in `placed`: the agent's DONE must still send it to write 4b
    }
  } else {
    const uploadText = run.result?.upload_text ? readResultText(run.job + '.upload.txt') : null
    if (places.uploadText && uploadText !== null) {
      const currentVideo = world.catalogPlacements?.find(item => item.id === STUDIO_IDS.resultVideo)
      if (currentVideo?.videoUrl === url(`${run.job}.mp4`)) {
        const mask = Number(run.result?.upload_parts ?? 7)
        const sections = uploadSections(uploadText)
        const value = UPLOAD_PARTS.filter((part, index) => (mask & (1 << index)) && sections[part])
          .map(part => `${part}\n${sections[part]}`).join('\n\n').slice(0, 10000)
        const result = await callTool('create_spatial_web_object', {
          worldId, id: STUDIO_IDS.resultText, type: 'output', label: 'Your last result', value,
          formId: 'studio', visualStyle: 'terminal-panel', position: places.uploadText.position,
          rotation: [0, places.uploadText.rotationY, 0], scale: places.uploadText.scale,
        })
        if (result.ok) placed.push(STUDIO_IDS.resultText)
      }
    }
    if (places.thumbnail && has(`${run.job}-thumb.jpg`) && await place(worldId, STUDIO_IDS.thumbPick, url(`${run.job}-thumb.jpg`), 'image', `Thumbnail: ${title}`, places.thumbnail)) {
      placed.push(STUDIO_IDS.thumbPick)
    }
  }
  return placed
}

export async function POST(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  let body: Record<string, unknown> = {}
  try { body = JSON.parse((await request.text()).slice(0, 4096) || '{}') } catch { return fail(400, 'Not JSON.') }
  const name = typeof body.runFile === 'string' ? body.runFile : ''
  if (!/^studio-[0-9-]{6,40}\.(job|thumbs)\.json$/.test(name)) return fail(400, 'runFile: <job>.<verb>.json')
  const run = readRun(path.join(studioRunsDir(studioDirs().root), name))
  if (!run || typeof body.token !== 'string' || body.token !== run.token) return fail(403, 'Not this run.')
  const phase = body.phase

  if (phase === 'message') return NextResponse.json({ ok: true, message: endMessage(run) })

  const worldId = run.worldId && /^world-[a-z0-9-]{4,60}$/i.test(run.worldId) ? run.worldId : null
  const world = worldId ? (await loadWorld(worldId, await getLocalUserId()).catch(() => null)) as unknown as WorldLike | null : null
  if (!worldId || !world) return NextResponse.json({ ok: true, placed: [], note: 'no world known for this run: nothing placed' })

  let placed: string[] = []
  if (phase === 'end' && run.state === 'landing') placed = await landResults(run, worldId, world)

  // The station's line (only when it changed: each change is a world save).
  const pose = statusPose(world)
  if (pose) {
    // Done but nothing went on the screen: say where the file is (Anorak 6 Dec: never 'being made' for ever).
    const missed = phase === 'end' && run.state === 'landing' && run.verb === 'job' && placed.length === 0
    const line = missed ? `done, but I could not put it on the screen: the file is ${[run.result?.out ?? []].flat().join(', ') || 'in the Studio folder, results/'}`
      : run.state === 'landing' && phase === 'end' ? statusLine({ ...run, state: 'done', placed }) : statusLine(run)
    const value = `${run.job.replace(/^studio-\d{8}-(\d{2})(\d{2})\d{2}$/, 'job $1:$2')}: ${line}`
    const now = (world.spatialWebObjects || []).find((o) => o.id === RUN_STATUS_ID) as Entry | undefined
    if (now?.value !== value) {
      await callTool('create_spatial_web_object', { worldId, type: 'output', id: RUN_STATUS_ID, label: 'Make Video', formId: 'studio', value, position: pose.position, rotation: pose.rotation, scale: 1 })
    }
  }
  return NextResponse.json({ ok: true, placed })
}
