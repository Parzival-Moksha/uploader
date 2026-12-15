// ░▒▓ WHAT A PRESS ON A FILE CARD DOES IN THE HEADSET — one sound, one viewer (Hipster, 14 Dec) ▓▒░
// vr-agent-files.ts says which files a thread holds and vr-agent-panel-draw.ts draws their cards; this is the state behind
// them: a sound plays or pauses where it is (the card shows PLAYING with the clock), a .md/.txt opens in the reader over the
// thread, a picture opens large, a video plays in the panel. Back closes the viewer. The media elements are injected, so a
// test drives it with fakes; OasisVR passes the real ones and the engine's file URL (which carries the local key).
//
// A picture or a video frame can be drawn into the panel only when the engine's /file route answers with CORS (the canvas
// would be tainted, and WebGL refuses a tainted texture). An engine started before that header exists makes the picture
// fail to load: the picture says so, and a video then plays its sound without the picture.

import type { VrFileViewer } from '@/lib/vr/vr-agent-panel-draw'
import type { VrAttachment } from '@/lib/vr/vr-agent-files'

export interface VrFileSessionDeps {
  url: (fileId: string) => string
  readText: (fileId: string) => Promise<{ text: string }>
  audio: (url: string) => HTMLAudioElement
  video: () => HTMLVideoElement
  image: () => HTMLImageElement
  /** Something the drawing shows changed (a clock, a loaded file): redraw if the panel is up. */
  changed: () => void
  notice: (text: string) => void
  /** A timer for a playing video's frames (default: setInterval). */
  every?: (fn: () => void, ms: number) => () => void
}

export interface VrPlayingSound { id: string; playing: boolean; seconds: number; length: number }

const GONE = 'That file is gone. The agent engine keeps files only until it restarts.'
const PICTURE_BLOCKED = 'This picture would not load. If the agent engine was started before this update, restart it once.'

export function createVrFileSession(deps: VrFileSessionDeps) {
  let sound: { id: string; el: HTMLAudioElement; playing: boolean; seconds: number; length: number } | null = null
  let viewer: VrFileViewer | null = null
  let epoch = 0
  let tick = 0
  let stopFrames: (() => void) | null = null
  const every = deps.every ?? ((fn: () => void, ms: number) => { const t = setInterval(fn, ms); return () => clearInterval(t) })

  const finite = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0)

  function stopSound() {
    if (!sound) return
    const el = sound.el
    el.onplay = el.onpause = el.onended = el.ontimeupdate = el.ondurationchange = el.onerror = null
    try { el.pause() } catch { /* already gone */ }
    sound = null
  }

  function playSound(file: VrAttachment) {
    if (sound?.id === file.id) {
      if (sound.el.paused) void sound.el.play().catch(() => deps.notice(`${file.name} would not play.`))
      else sound.el.pause()
      return
    }
    stopSound()
    const el = deps.audio(deps.url(file.id))
    const mine = { id: file.id, el, playing: false, seconds: 0, length: 0 }
    sound = mine
    const live = () => sound === mine
    el.onplay = () => { if (live()) { mine.playing = true; deps.changed() } }
    el.onpause = () => { if (live()) { mine.playing = false; deps.changed() } }
    el.onended = () => { if (live()) { mine.playing = false; mine.seconds = 0; deps.changed() } }
    el.ontimeupdate = () => { if (live()) { mine.seconds = el.currentTime; ++tick; deps.changed() } }
    el.ondurationchange = () => { if (live()) { mine.length = finite(el.duration); deps.changed() } }
    el.onerror = () => { if (live()) { mine.playing = false; stopSound(); deps.notice(`${file.name} would not play (${GONE.toLowerCase().replace(/\.$/, '')}).`); deps.changed() } }
    // Pressing the card is the owner's gesture: play at once (a headset has no other chance to ask).
    void el.play().catch(() => { if (live()) { stopSound(); deps.notice(`${file.name} would not play.`); deps.changed() } })
    deps.changed()
  }

  function startFrames() {
    stopFrames?.()
    stopFrames = every(() => { ++tick; deps.changed() }, 100)
  }
  function endFrames() { stopFrames?.(); stopFrames = null }

  function openVideo(file: VrAttachment, picture: boolean, mine: number) {
    if (sound?.playing) sound.el.pause()
    const el = deps.video()
    if (picture) el.crossOrigin = 'anonymous'
    el.playsInline = true
    el.preload = 'auto'
    const view: Extract<VrFileViewer, { kind: 'video' }> = { kind: 'video', name: file.name, video: el, picture, playing: false, seconds: 0, length: 0 }
    viewer = view
    const live = () => epoch === mine && viewer === view
    el.onplay = () => { if (live()) { view.playing = true; if (picture) startFrames(); deps.changed() } }
    el.onpause = () => { if (live()) { view.playing = false; endFrames(); deps.changed() } }
    el.onended = () => { if (live()) { view.playing = false; view.seconds = 0; endFrames(); deps.changed() } }
    el.ontimeupdate = () => { if (live()) { view.seconds = el.currentTime; deps.changed() } }
    el.ondurationchange = () => { if (live()) { view.length = finite(el.duration); deps.changed() } }
    el.onloadeddata = () => { if (live()) deps.changed() }
    el.onerror = () => {
      if (!live()) return
      // No CORS from this engine yet: the same file again without the picture (sound only) says what is missing.
      if (picture) { closeMedia(); openVideo(file, false, mine); return }
      view.error = GONE; view.playing = false; endFrames(); deps.changed()
    }
    el.src = deps.url(file.id)
    void el.play().catch(() => { if (live() && !view.error) { view.playing = false; deps.changed() } })
    deps.changed()
  }

  function press(file: VrAttachment) {
    if (file.kind === 'audio') { playSound(file); return }
    const mine = ++epoch
    endFrames()
    closeMedia()
    if (file.kind === 'text') {
      const view: Extract<VrFileViewer, { kind: 'text' }> = { kind: 'text', name: file.name, text: null }
      viewer = view
      deps.readText(file.id).then(
        reply => { if (epoch === mine && viewer === view) { view.text = typeof reply.text === 'string' ? reply.text : ''; deps.changed() } },
        error => { if (epoch === mine && viewer === view) { view.error = /unknown|not found|gone/i.test(String(error?.message ?? error)) ? GONE : `Could not read ${file.name}.`; deps.changed() } })
      deps.changed()
    } else if (file.kind === 'image') {
      const img = deps.image()
      img.crossOrigin = 'anonymous'
      const view: Extract<VrFileViewer, { kind: 'image' }> = { kind: 'image', name: file.name, image: null }
      viewer = view
      img.onload = () => { if (epoch === mine && viewer === view) { view.image = img; view.width = img.naturalWidth; view.height = img.naturalHeight; deps.changed() } }
      img.onerror = () => { if (epoch === mine && viewer === view) { view.error = PICTURE_BLOCKED; deps.changed() } }
      img.src = deps.url(file.id)
      deps.changed()
    } else if (file.kind === 'video') {
      openVideo(file, true, mine)
    }
  }

  /** Drops the open video's picture and sound (not the sound card's). */
  function closeMedia() {
    if (viewer?.kind === 'video' && viewer.video) {
      const el = viewer.video
      el.onplay = el.onpause = el.onended = el.ontimeupdate = el.ondurationchange = el.onloadeddata = el.onerror = null
      try { el.pause(); el.removeAttribute('src'); el.load() } catch { /* already gone */ }
    }
  }

  return {
    press,
    /** Back: the thread again. The sound goes on. */
    back() { ++epoch; endFrames(); closeMedia(); const had = viewer !== null; viewer = null; if (had) deps.changed(); return had },
    /** Play or pause the open video. */
    toggle() {
      if (viewer?.kind !== 'video' || !viewer.video || viewer.error) return
      if (viewer.video.paused) void viewer.video.play().catch(() => deps.notice('That video would not play.'))
      else viewer.video.pause()
    },
    /** Another agent's thread, or the headset is off: nothing of this one keeps playing. */
    reset() { ++epoch; endFrames(); closeMedia(); viewer = null; stopSound() },
    viewer: (): VrFileViewer | null => viewer,
    playing: (): VrPlayingSound | null => (sound ? { id: sound.id, playing: sound.playing, seconds: sound.seconds, length: sound.length } : null),
    tick: () => tick,
  }
}

export type VrFileSession = ReturnType<typeof createVrFileSession>
