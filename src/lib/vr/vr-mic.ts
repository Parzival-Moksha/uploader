import type { useOasisStore } from '@/store/oasisStore'
import { MIC_TAKE_MAX_SECONDS, MIC_TAKE_NO_MIC_LINE, MIC_TAKE_DENIED_LINE, MIC_TAKE_EMPTY_LINE,
  MIC_TAKE_UPLOAD_LINE, micTakeMimeType, micTakeFileName, micTakeClock } from '@/lib/media/mic-take'
import { uploadsHere, uploadMediaFile } from '@/lib/media/visitor-upload'
import { placeVrSound } from './vr-spell-library'
import { AGENT_MIC_FENCED_LINE, agentGetUserMedia } from '@/lib/voice/mic-device'
import type { Page } from './vr-spell-shelf'

type Phase = 'idle' | 'asking' | 'recording' | 'stopping' | 'ready' | 'saving' | 'saved'
type State = ReturnType<typeof useOasisStore.getState>

/** A sound for this world only. Never uses the agent recorder. Stop releases the
 * microphone, Save uploads once, Place uses the current headset position. */
export function vrMic(hosted: boolean, busy: () => boolean, redraw: (changed: boolean) => void) {
  let phase: Phase = 'idle', message = '', epoch = 0, seconds = 0, max = 0
  let timer: ReturnType<typeof setInterval> | null = null
  let recorder: MediaRecorder | null = null
  let clip: File | null = null
  let saved: { url: string; name: string } | null = null

  function set(next: Phase, line = '') {
    phase = next; message = line; redraw(true)
  }
  function release() {
    if (timer !== null) clearInterval(timer)
    timer = null
    const old = recorder
    recorder = null
    if (!old) return
    old.ondataavailable = null; old.onstop = null; old.onerror = null
    try { if (old.state !== 'inactive') old.stop() } catch { /* device lost */ }
    old.stream.getTracks().forEach(track => { if (track.readyState !== 'ended') track.stop() })
  }
  function reset() {
    ++epoch
    release()
    phase = 'idle'; message = ''; clip = null; saved = null; seconds = 0
  }
  function fail(line: string) { reset(); set('idle', line) }
  function stop() {
    if (phase !== 'recording' || !recorder) return
    const take = recorder
    if (timer !== null) clearInterval(timer)
    timer = null
    set('stopping')
    try {
      if (take.state !== 'inactive') take.stop()
      // The final data event is queued. Do not retain the device while waiting.
      take.stream.getTracks().forEach(track => { if (track.readyState !== 'ended') track.stop() })
    } catch { fail(MIC_TAKE_EMPTY_LINE) }
  }
  async function start() {
    if (phase !== 'idle' || busy()) return
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return fail(MIC_TAKE_NO_MIC_LINE)
    const token = ++epoch
    set('asking')
    max = MIC_TAKE_MAX_SECONDS
    if (hosted) {
      const policy = await uploadsHere()
      if (token !== epoch) return
      if (!policy.open || !policy.maxTakeSeconds || policy.maxTakeSeconds < 1) return fail('Recording is closed here.')
      max = Math.min(20, policy.maxTakeSeconds)
    }
    if (busy()) return fail('Microphone in use.')
    let stream: MediaStream
    try {
      // The agent mic fence: refused in a Collab Room; a room coming into view drops the take.
      stream = await agentGetUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }, { onFenced: () => fail(AGENT_MIC_FENCED_LINE) })
    } catch (error) { if (token === epoch) fail(error instanceof Error && error.name === 'AgentMicFencedError' ? AGENT_MIC_FENCED_LINE : MIC_TAKE_DENIED_LINE); return }
    if (token !== epoch || busy()) {
      stream.getTracks().forEach(track => track.stop())
      if (token === epoch) fail('Microphone in use.')
      return
    }
    try {
      const mime = micTakeMimeType(type => MediaRecorder.isTypeSupported(type))
      const take = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 64_000 } : undefined)
      recorder = take
      const chunks: Blob[] = []
      take.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
      take.onerror = () => { if (recorder === take) fail('Recording interrupted. Try again.') }
      take.onstop = () => {
        if (recorder !== take) return
        release()
        if (!chunks.length) return fail(MIC_TAKE_EMPTY_LINE)
        const type = take.mimeType || mime || 'audio/webm'
        clip = new File(chunks, micTakeFileName(type), { type })
        set('ready')
      }
      const started = Date.now()
      take.start(1000)
      timer = setInterval(() => {
        seconds = (Date.now() - started) / 1000
        if (seconds >= max) stop()
        else redraw(false)
      }, 1000)
      set('recording')
    } catch {
      if (!recorder) stream.getTracks().forEach(track => track.stop())
      fail(MIC_TAKE_NO_MIC_LINE)
    }
  }
  async function save(worldId: string) {
    if (phase !== 'ready' || !clip) return
    const token = ++epoch
    set('saving')
    const result = await uploadMediaFile(clip, { kind: 'sound', take: hosted, worldId })
    if (token !== epoch) return
    if (!result.ok || !result.url) return set('ready', result.ok ? MIC_TAKE_UPLOAD_LINE : result.line)
    saved = result; clip = null
    set('saved')
  }
  function page(s: State, world: string): Page {
    const rows: Page['rows'] = []
    const elapsed = micTakeClock(seconds)
    const notice = message || ({
      idle: 'Record a sound for a speaker.', asking: 'Checking microphone access…',
      recording: 'Recording ' + elapsed + ' / ' + micTakeClock(max), stopping: 'Finishing sound…',
      ready: 'Stopped. Save before leaving this world or VR.', saving: 'Saving sound…', saved: 'Saved. Choose where to place your speaker.',
    })[phase]
    if (phase === 'idle') rows.push({ name: 'Record sound', icon: '●', hit: 'pick:mic-start', disabled: busy(),
      sub: busy() ? 'Finish your Voice Message first.' : 'Closing the menu stops the microphone.', run: () => void start() })
    if (phase === 'recording') rows.push({ name: 'Stop', icon: '■', hit: 'pick:mic-stop', run: stop })
    if (phase === 'ready') rows.push({ name: 'Save sound', icon: '♫', hit: 'pick:mic-save', sub: 'Upload this recording · ' + elapsed, run: () => void save(world) })
    if (phase === 'asking' || phase === 'ready') rows.push({ name: phase === 'ready' ? 'Discard sound' : 'Cancel', icon: '×', hit: 'pick:mic-cancel', run: () => { reset(); redraw(true) } })
    if (phase === 'saved' && saved) {
      const item = saved
      rows.push({ name: 'Place speaker', icon: '♫', hit: 'pick:mic-place', sub: 'Three metres ahead.',
        apply: site => { if (saved === item) { placeVrSound(s, site, item.name, item.url); reset() } } })
      rows.push({ name: 'New recording', icon: '●', hit: 'pick:mic-new', run: () => { reset(); redraw(true) } })
    }
    return { title: 'Record Mic', rows, notice }
  }
  return { page, reset, leave() { if (phase === 'asking') reset(); else stop() } }
}
