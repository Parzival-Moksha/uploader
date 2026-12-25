import { getAgentEngineClient } from '../agent-engine-client'

export type Turn = { speaker: number; start: number; text: string; unsure?: boolean }
export type SpeakerNames = Record<number, string>
export const speakerName = (names: SpeakerNames, id: number) => names[id]?.trim() || (id ? 'Speaker ' + id : 'Unknown')
export const reviewedName = (names: SpeakerNames, turn: Turn) => speakerName(names, turn.speaker) + (turn.unsure ? ' (unsure)' : '')
export function needsFile(turns: Turn[]) {
  return turns.reduce((n, t) => n + (t.text.match(/\S+/g)?.length || 0), 0) > 2000
}

/** Reassign a single mistaken turn, or all turns when merging a split speaker. */
export function reassign(turns: Turn[], from: number, to: number, index?: number): Turn[] {
  return turns.map((turn, i) => turn.speaker === from && (index === undefined || index === i) ?
    { ...turn, speaker: to, unsure: index === undefined ? turn.unsure : false } : turn)
}

export function timeLabel(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
}

export function transcript(turns: Turn[], names: SpeakerNames): string {
  const clean = (s: string) => s.replace(/\s+/g, ' ').trim()
  return ['Conversation transcript (quoted speech)', ...turns.map(t =>
    '> [' + timeLabel(t.start) + '] ' + clean(reviewedName(names, t)) + ': ' + clean(t.text),
  )].join('\n')
}

/** Decode once and downmix one bounded message at a time. */
async function chunk(audio: AudioBuffer, offset: number) {
  const size = Math.min(524288, audio.length - offset / 2)
  const pcm = new Int16Array(size)
  const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i))
  for (let i = 0; i < size; i++) {
    let v = 0
    for (const data of channels) v += data[i + offset / 2]
    pcm[i] = Math.max(-32768, Math.min(32767, Math.round(v * 32768 / channels.length)))
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = () => reject(new Error('Could not read the recording.'))
    reader.readAsDataURL(new Blob([pcm.buffer]))
  })
}

export function localConversation() {
  const url = getAgentEngineClient().url
  if (!url) return false
  const host = new URL(url).hostname
  return ['localhost', '127.0.0.1', '[::1]'].includes(host)
}

type Recording = { jobId: string; audio: Blob; count: 2 | 3 | 4 | -1; other: boolean; at: number }
type Preview = { recording?: Recording; cleanupId?: string; status?: string; error?: string; turns?: Turn[]; file?: string }
const states = new Map<string, Preview>()
const listeners = new Set<() => void>()
export function subscribePreview(fn: () => void) {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}
export const preview = (id: string) => states.get(id)
function update(id: string, change: Partial<Preview>) {
  states.set(id, { ...states.get(id), ...change })
  for (const fn of listeners) fn()
}

// A reload during decoding/upload needs the original blob as well as the engine job ID.
// Operations on one database run in order, including a discard immediately after start.
let db: Promise<IDBDatabase> | undefined
async function keep(id: string, value?: Recording | string) {
  db ||= new Promise((resolve, reject) => {
    const req = indexedDB.open('oasis-conversations', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('recordings')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  const store = (await db).transaction('recordings', value === undefined ? 'readonly' : 'readwrite')
  return new Promise<Recording | undefined>((resolve, reject) => {
    const table = store.objectStore('recordings')
    const req = table.get(id)
    req.onsuccess = () => {
      if (typeof value === 'string') {
        if (req.result?.jobId === value) table.delete(id)
      } else if (value) {
        if (req.result && req.result.jobId !== value.jobId) return store.abort()
        table.put(value, id)
      }
    }
    store.oncomplete = () => resolve(value === undefined ? req.result : undefined)
    store.onabort = () => reject(store.error)
  })
}

export function setAttachment(id: string, file?: string, jobId?: string) {
  const key = 'oasis:conversation-file:' + id
  // Sending or removing the file must not re-enable a review awaiting cleanup.
  const consumed = jobId ?? preview(id)?.cleanupId
  if (consumed) sessionStorage.setItem(key, JSON.stringify({ file, jobId: consumed }))
  else sessionStorage.removeItem(key)
  update(id, { file })
}

export async function restorePreview(id: string, added: (jobId: string) => boolean) {
  if (!id || states.has(id) || !localConversation()) return
  update(id, { status: 'Checking for a recording…' })
  try {
    const saved = sessionStorage.getItem('oasis:conversation-file:' + id)
    // Older drafts kept the plain path.
    const attachment = saved?.startsWith('{') ? JSON.parse(saved) : { file: saved || undefined }
    update(id, { file: attachment.file })
    const recording = await keep(id)
    if (!recording) return update(id, { status: '' })
    if (attachment.jobId === recording.jobId || added(recording.jobId)) {
      update(id, { cleanupId: recording.jobId, status: '' })
      return
    }
    update(id, { recording })
    await processAudio(id, recording, true)
  } catch {
    update(id, { status: '', error: 'Allow local storage to recover recordings after a reload.' })
  }
}

/** Only cleanup may be retried after a successful local add. Release the audio
 * and review in memory immediately, before making any engine request. */
export function consumePreview(id: string, jobId: string) {
  if (preview(id)?.recording?.jobId !== jobId) return
  update(id, { recording: undefined, turns: undefined, cleanupId: jobId, status: '', error: '' })
  void discardPreview(id, jobId).catch(() => { /* Keep the retry visible. */ })
}

export async function discardPreview(id: string, expected?: string) {
  const { recording, cleanupId } = preview(id) || {}
  const jobId = cleanupId ?? recording?.jobId
  if (!jobId || (expected && jobId !== expected)) return
  // Invalidate any outstanding decoder/poll before asking the worker to stop.
  const pending = recording && { ...recording }
  const current = () => preview(id)?.recording === pending && preview(id)?.cleanupId === cleanupId
  update(id, { recording: pending, status: cleanupId ? 'Cleaning up…' : 'Stopping…' })
  try {
    await getAgentEngineClient().cmd('conversation', { action: 'cancel', jobId })
    await keep(id, jobId)
    sessionStorage.removeItem('oasis:review:' + jobId)
    if (current()) update(id, { turns: undefined, recording: undefined, cleanupId: undefined, status: '', error: '' })
  } catch (e) {
    if (current()) update(id, { status: '', error: cleanupId ? 'Reconnect to finish cleanup.' : 'Could not confirm the stop. Reconnect and discard again.' })
    throw e
  }
}

export function reconnectPreview(id: string) {
  const state = preview(id)
  if (state?.recording && !state.status && !state.turns) {
    update(id, { status: 'Checking progress…', error: '' })
    void processAudio(id, state.recording, true)
  }
}

export async function startPreview(id: string, audio: Blob, count: Recording['count'], other: boolean) {
  if (!localConversation()) throw new Error('Connect to the engine on this computer first.')
  if (!audio.size || audio.size > 1024 ** 3) throw new Error('Choose a recording up to 1 GB.')
  if (preview(id)?.recording || preview(id)?.cleanupId) await discardPreview(id)
  const recording = { jobId: crypto.randomUUID(), audio, count, other, at: Date.now() }
  update(id, { recording, status: 'Keeping the recording for reload…', error: '' })
  try { await keep(id, recording) }
  catch {
    if (preview(id)?.recording === recording) update(id, { status: '', error: 'Could not keep the recording. Check free browser storage.' })
    return
  }
  await processAudio(id, recording, false)
}

async function processAudio(id: string, recording: Recording, resume: boolean) {
  const { jobId, audio, count, other, at } = recording
  const active = () => preview(id)?.recording === recording
  const client = getAgentEngineClient()
  const status = (text: string) => { if (active()) update(id, { status: text }) }
  try {
    if (!active()) return
    let response = resume ? await client.cmd('conversation', { action: 'status', jobId }) : undefined
    if (!active()) return
    if (response?.phase === 'missing' && Date.now() - at > 5 * 60_000) {
      throw new Error('The previous job expired or the engine restarted. Try again or discard the recording.')
    }
    if (!response || response.phase === 'upload' || response.phase === 'missing') {
      status('Reading audio…')
      const decoded = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await audio.arrayBuffer())
      if (!active()) return
      if (decoded.duration < 1 || decoded.duration > 10800) throw new Error('Choose between one second and three hours of speech.')
      const bytes = decoded.length * 2
      response = await client.cmd('conversation', { action: 'start', jobId, speakers: count,
        model: other ? 'parakeet-v3' : 'moonshine-medium', bytes })
      while (active() && response.phase === 'upload') {
        const offset: number = response.offset || 0
        status('Preparing audio · ' + Math.floor(100 * offset / bytes) + '%')
        const pcm = await chunk(decoded, offset)
        if (!active()) return
        response = await client.cmd('conversation', { action: 'chunk', jobId, offset, pcm })
      }
    }
    while (active() && response.phase === 'running') {
      status((response.text || 'Working…') + ' · ' + timeLabel((Date.now() - at) / 1000) + ' elapsed')
      await new Promise(resolve => setTimeout(resolve, 1200))
      if (!active()) return
      response = await client.cmd('conversation', { action: 'status', jobId })
    }
    if (!active()) return
    if (!response.turns?.length) throw new Error(response.error || 'Job stopped. Try again.')
    update(id, { status: '', turns: response.turns })
  } catch (e) {
    if (active()) update(id, { status: '', error: e instanceof Error ? e.message : 'Could not transcribe this recording.' })
  }
}
