// The Studio on the page (lib/studio/studio.ts has the rules): the shrine opens the file picker and copies the clip
// into the studio folder on this machine through the page server, with its progress on the shrine; Make Video asks the
// page server for the one message (built there from the fixed template) and sends it as the owner's own message to
// the villager the Studio is bound to. Local Oasis only. No Node modules here, and no static import of the agent
// engine client (it imports the store, which calls this).

import { STUDIO_DEFAULT_AGENT, STUDIO_NO_CLIP_LINE, STUDIO_PIECE_BYTES, studioAgentFor } from './studio-ids'
import { takeSpeakerLabelChoice } from './speaker-label-choice'
import { clearStudioTurns, rememberStudioAgent } from './studio-notes'
import { TYLER_OFFER_LINE, summonTylerAndSend, tylerStep } from './summon-tyler'

export type StudioObjectUpdate = { value?: string; description?: string; errorMessage?: string }

/** Not on the deployed Oasis: the Studio copies files to this machine and speaks to this machine's agents. */
export function studioHere(win: (Window & { __oasisModeFallback?: string }) | undefined = typeof window === 'undefined' ? undefined : window): boolean {
  if (!win) return false
  if (win.__oasisModeFallback === 'hosted') return false
  return !/(^|\.)04515\.xyz$/i.test(win.location?.hostname || '')
}

const NOT_HERE = 'The Studio works in your own Oasis on your computer, not on the demo.'

function megabytes(bytes: number): string {
  return bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`
}

function shortName(name: string): string {
  return name.length > 28 ? `${name.slice(0, 18)}…${name.slice(-8)}` : name
}

/** The clip on its way to the shrine now (its short name and how far, in percent), or null: Make Video pressed meanwhile
 *  says so instead of 'Pick a clip first' or sending the clip that was there before (studioCopyingLine). */
let copying: { name: string; percent: number | null } | null = null
export function clipCopying(): { name: string; percent: number | null } | null { return copying }

/**
 * The shrine: opens the file picker now (call it from the press itself: the picker needs the click or key), then
 * copies the chosen clip, telling `update` its progress and, when it is kept, its path (the shrine's value).
 */
export function pickStudioClip(update: (u: StudioObjectUpdate) => void): void {
  if (!studioHere()) { update({ description: NOT_HERE, errorMessage: NOT_HERE }); return }
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'video/*,.mkv,.mov,.m4v'
  input.style.display = 'none'
  document.body.appendChild(input)
  const done = () => { try { input.remove() } catch { /* gone */ } }
  input.addEventListener('cancel', done)
  input.addEventListener('change', () => {
    const file = input.files?.[0]
    done()
    if (!file) return
    const name = shortName(file.name)
    update({ description: `Copying ${name}…`, errorMessage: undefined })
    const mine = { name, percent: null as number | null }
    copying = mine
    let lastPercent = -1
    const onPercent = (percent: number) => {
      mine.percent = percent
      if (percent >= lastPercent + 5) { lastPercent = percent; update({ description: `Copying ${name}… ${percent}%` }) }
    }
    // Every ending clears 'copying' (finally), so a stopped copy never leaves Make Video saying 'still copying' (Merge
    // Goat on ab8ebbc6), and every failure, a stall included, puts its line on the button (Anorak 8 Dec: never a stuck 100%).
    copyInPieces(file, xhrPiece, onPercent)
      .then((got) => {
        if (got.ok) update({ value: got.path, description: `${name} · ${megabytes(got.size || file.size)}`, errorMessage: undefined })
        else update({ description: got.line, errorMessage: got.line })
      })
      .finally(() => { if (copying === mine) copying = null })
  })
  input.click()
}

/** One piece's request: its answer, or an Error whose message is the line for the button. */
export type PieceSend = (body: Blob, headers: Record<string, string>, onLoaded: (bytes: number) => void) => Promise<{ status: number; data: Record<string, unknown> }>

/** A piece that gives no answer for this long has stalled (128 MB on this machine takes seconds; a slow disk, a minute). */
export const STUDIO_PIECE_TIMEOUT_MS = 10 * 60 * 1000

/** The browser's way: one XMLHttpRequest per piece, with its progress, its own timeout and a line for each way it can end. */
const xhrPiece: PieceSend = (body, headers, onLoaded) => new Promise((resolve, reject) => {
  const xhr = new XMLHttpRequest()
  xhr.open('PUT', '/api/studio/clip')
  for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v)
  xhr.timeout = STUDIO_PIECE_TIMEOUT_MS
  xhr.upload.onprogress = (event) => { if (event.lengthComputable) onLoaded(event.loaded) }
  xhr.onload = () => {
    let data: Record<string, unknown> = {}
    try { data = JSON.parse(xhr.responseText || '{}') } catch { /* not JSON */ }
    resolve({ status: xhr.status, data })
  }
  xhr.onerror = () => reject(new Error('The copy stopped: is the Oasis still running?'))
  xhr.ontimeout = () => reject(new Error('The copy stalled (no answer for 10 minutes); pick the clip again.'))
  xhr.onabort = () => reject(new Error('The copy was stopped; pick the clip again.'))
  xhr.send(body)
})

/**
 * The clip to the shrine IN PIECES (Hustler 8 Dec: one body through the page server's middleware arrives as one buffer,
 * which cannot pass 2 GB; his 30-minute take, 4.8 GB, hung at 100%): STUDIO_PIECE_BYTES at a time, each appended by the
 * route to the same .part, the last one keeping the clip. -> the kept clip, or a plain line; a stopped copy's .part is
 * dropped (DELETE). `send` is the browser's XMLHttpRequest (xhrPiece) or a test's.
 */
export async function copyInPieces(
  file: Blob & { name: string; type: string },
  send: PieceSend,
  onPercent: (percent: number) => void = () => {},
  drop: (id: string) => Promise<unknown> = (id) => fetch('/api/studio/clip', { method: 'DELETE', headers: { 'x-upload-id': id } }),
): Promise<{ ok: true; path: string; size: number; name: string } | { ok: false; line: string }> {
  const total = file.size
  let offset = 0
  let id = ''
  const failed = async (line: string) => {
    if (id) await drop(id).catch(() => {})
    return { ok: false as const, line }
  }
  for (;;) {
    const end = Math.min(total, offset + STUDIO_PIECE_BYTES)
    const headers: Record<string, string> = {
      'x-file-name': encodeURIComponent(file.name),
      'content-type': file.type || 'application/octet-stream',
      'x-upload-total': String(total),
      'x-upload-offset': String(offset),
      ...(id ? { 'x-upload-id': id } : {}),
    }
    let answer: { status: number; data: Record<string, unknown> }
    try {
      answer = await send(file.slice(offset, end), headers, (bytes) => onPercent(total ? Math.floor(((offset + bytes) / total) * 100) : 100))
    } catch (error) {
      return failed((error as Error)?.message || 'The copy stopped.')
    }
    const { status, data } = answer
    if (status < 200 || status >= 300 || !data.ok) return failed(typeof data.error === 'string' ? data.error : `The copy failed (HTTP ${status}).`)
    if (data.more) {
      const received = Number(data.received)
      if (typeof data.id !== 'string' || !(received > offset) || received > total) return failed('The copy stopped before the end; pick the clip again.')
      id = data.id
      offset = received
      continue
    }
    if (typeof data.path !== 'string') return failed('The copy stopped before the end; pick the clip again.')
    return { ok: true, path: data.path, size: Number(data.size) || total, name: String(data.name || '') }
  }
}

/** A kept clip's length in seconds, read from its first bytes (null when the page cannot tell in 5 s). */
function clipLength(url: string): Promise<number | null> {
  if (typeof document === 'undefined') return Promise.resolve(null)
  return new Promise((resolve) => {
    const video = document.createElement('video')
    video.preload = 'metadata'
    video.muted = true
    const finish = (value: number | null) => { clearTimeout(timer); video.removeAttribute('src'); video.load(); resolve(value) }
    const timer = setTimeout(() => finish(null), 5000)
    video.onloadedmetadata = () => finish(Number.isFinite(video.duration) ? video.duration : null)
    video.onerror = () => finish(null)
    video.src = url
  })
}

export interface StudioPress {
  /** The shrine's value: the kept clip's path (checked again on the page server). */
  clipPath: unknown
  /** Every station's value by its key (lib/studio/studio-ids.ts STUDIO_STATIONS; checked again on the page server). */
  stations: Record<string, unknown>
  worldId: string | null
  agents: Array<{ id: string; name: string }>
  /** A later line for the button (Tyler's tools getting ready after a summon). */
  onUpdate?: (line: string) => void
}

/** Make Video: the message from the page server, sent to the bound villager as the owner's. A line for the button. */
export async function makeStudioVideo(press: StudioPress): Promise<{ ok: boolean; line: string; job?: string; agentId?: string }> {
  if (!studioHere()) return { ok: false, line: NOT_HERE }
  const clipPath = typeof press.clipPath === 'string' ? press.clipPath : ''
  if (!clipPath) return { ok: false, line: STUDIO_NO_CLIP_LINE }
  const clipName = clipPath.split(/[\\/]/).pop() || ''
  const speakerLabels = takeSpeakerLabelChoice(press.worldId)
  const clipSeconds = await clipLength(`/api/studio/file/clips/${encodeURIComponent(clipName)}`)
  let data: { ok?: boolean; agent?: string; job?: string; text?: string; title?: string; prompt?: string | null; buildJob?: string; profile?: Record<string, unknown> | null; error?: string } = {}
  let status = 0
  try {
    const response = await fetch('/api/studio/make', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ clipPath, clipSeconds, stations: press.stations, worldId: press.worldId, speakerLabels }),
    })
    status = response.status
    data = await response.json().catch(() => ({}))
  } catch {
    return { ok: false, line: 'Make Video could not reach the Oasis server.' }
  }
  if (!data.ok || !data.text || !data.agent) return { ok: false, line: data.error || `Make Video failed (HTTP ${status}).` }
  const agent = studioAgentFor(data.agent, press.agents)
  // No villager by the default name on this machine (a fresh install): offer Tyler, summon him on a second press
  // (summon-tyler.ts). Any other bound name, or two Tylers, keeps its plain line.
  if ('error' in agent && data.agent === STUDIO_DEFAULT_AGENT && !press.agents.some(a => a.name === STUDIO_DEFAULT_AGENT)) {
    const step = tylerStep(Date.now())
    if (step === 'offer') return { ok: false, line: TYLER_OFFER_LINE }
    if (step === 'busy') return { ok: false, line: `${STUDIO_DEFAULT_AGENT} is on his way.` }
    // The summon says 'Summoning Tyler…' itself, at once (summon-tyler.ts, Summoner's 7ca76418; Anorak 03:40).
    const summoned = await summonTylerAndSend(data.text, data.job || '', undefined, press.onUpdate)
    return { ...summoned, job: data.job }
  }
  if ('error' in agent) return { ok: false, line: agent.error }
  // One agent per video (Anorak 6 Dec 12:23; the owner: "no script should do that. An agent should do that"): a build
  // agent of its own, beside the Studio's agent, with his settings in its prompt. An engine without buildAgent: as before.
  if (data.prompt && data.title && data.buildJob && data.profile) {
    try {
      const { getAgentEngineClient } = await import('@/lib/agent-engine-client')
      // Tyler's build list first (from his page it applies at once), then the agent on it.
      await getAgentEngineClient().cmd('setBuildProfile', { agentId: agent.id, profile: data.profile })
      const made = await getAgentEngineClient().cmd('buildAgent', { agentId: agent.id, title: data.title, prompt: data.prompt, job: data.buildJob })
      rememberStudioAgent(agent.name)
      clearStudioTurns()
      return { ok: true, line: `${data.title}: its own agent, beside ${agent.name}. Its thread shows each step, and the video lands there.`, job: data.buildJob, agentId: made?.agentId || agent.id }
    } catch (error) {
      const said = error instanceof Error ? error.message : String(error)
      // The engine's refusals are one line for him, shown as they are; only an engine without the command falls back.
      // A double press: 'X is already making this one' says it all. Another clip or other settings run beside it.
      if (!/unknown command/i.test(said)) return { ok: false, line: said }
    }
  }
  try {
    const { getAgentEngineClient } = await import('@/lib/agent-engine-client')
    await getAgentEngineClient().send(agent.id, data.text)
    // The owner's turns ride with his next message to this villager; the job just told them all (studio-notes.ts).
    rememberStudioAgent(agent.name)
    clearStudioTurns()
  } catch (error) {
    return { ok: false, line: `${agent.name} did not get it: ${error instanceof Error ? error.message : 'the agent engine did not answer'}.` }
  }
  return { ok: true, line: `Sent to ${agent.name} · ${data.job}`, job: data.job, agentId: agent.id }
}
