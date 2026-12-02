// The Studio on the page (lib/studio/studio.ts has the rules): the shrine opens the file picker and copies the clip
// into the studio folder on this machine through the page server, with its progress on the shrine; Make Video asks the
// page server for the one message (built there from the fixed template) and sends it as the owner's own message to
// the villager the Studio is bound to. Local Oasis only. No Node modules here, and no static import of the agent
// engine client (it imports the store, which calls this).

import { STUDIO_DEFAULT_AGENT, STUDIO_NO_CLIP_LINE, studioAgentFor } from './studio-ids'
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
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', '/api/studio/clip')
    xhr.setRequestHeader('x-file-name', encodeURIComponent(file.name))
    xhr.setRequestHeader('content-type', file.type || 'application/octet-stream')
    let lastPercent = -1
    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable) return
      const percent = Math.floor((event.loaded / event.total) * 100)
      if (percent >= lastPercent + 5) { lastPercent = percent; update({ description: `Copying ${name}… ${percent}%` }) }
    }
    xhr.onload = () => {
      let data: { ok?: boolean; path?: string; size?: number; error?: string } = {}
      try { data = JSON.parse(xhr.responseText || '{}') } catch { /* not JSON */ }
      if (xhr.status >= 200 && xhr.status < 300 && data.ok && data.path) {
        update({ value: data.path, description: `${name} · ${megabytes(data.size || file.size)}`, errorMessage: undefined })
      } else {
        const line = data.error || `The copy failed (HTTP ${xhr.status}).`
        update({ description: line, errorMessage: line })
      }
    }
    xhr.onerror = () => update({ description: 'The copy stopped: is the Oasis still running?', errorMessage: 'The copy stopped.' })
    xhr.send(file)
  })
  input.click()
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
  const clipSeconds = await clipLength(`/api/studio/file/clips/${encodeURIComponent(clipName)}`)
  let data: { ok?: boolean; agent?: string; job?: string; text?: string; error?: string } = {}
  let status = 0
  try {
    const response = await fetch('/api/studio/make', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ clipPath, clipSeconds, stations: press.stations, worldId: press.worldId }),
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
