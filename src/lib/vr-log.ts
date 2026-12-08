// ░▒▓ VR LOG — every step of a VR entry, timestamped, to logs/vr-session.log (POST /api/vr-log) ▓▒░
// Perf, 5 Dec, for the owner's first real VR entries (black, then Chrome's "the page isn't responding"; Meta's log shows
// ~23 s between the session being ready and Chrome's first XR frame). OasisVR calls vrLogStart() at the button,
// vrLog(step, data) at each step, vrLogFrame() in its XR frame callback, vrLogEnd(reason) at the session's end.
// While an entry is open it also logs window errors, unhandled rejections, WebGL context loss, visibility and focus.
// Lines are batched and sent twice a second; a blocked main thread shows as a gap in the times. Local Oasis only (the
// route refuses on the deployed Oasis, and nothing here throws).

export interface VrLogLine { t: number; wall: string; step: string; data?: unknown }

/** Pure: frames per whole second since the first frame, for the first `seconds` seconds. */
export function framesPerSecond(frameTimesMs: number[], seconds = 10): number[] {
  if (!frameTimesMs.length) return []
  const start = frameTimesMs[0]
  const out = new Array<number>(seconds).fill(0)
  for (const t of frameTimesMs) {
    const s = Math.floor((t - start) / 1000)
    if (s >= 0 && s < seconds) out[s] += 1
  }
  return out
}

let open = false
let t0 = 0
let queue: VrLogLine[] = []
let timer = 0
let frames: number[] = []
let framesReported = 0
const onceSeen = new Set<string>()
const undo: Array<() => void> = []

function send(lines: VrLogLine[], beacon = false) {
  if (!lines.length || typeof window === 'undefined') return
  const body = JSON.stringify({ lines })
  try {
    if (beacon && navigator.sendBeacon) { navigator.sendBeacon('/api/vr-log', new Blob([body], { type: 'application/json' })); return }
    void fetch('/api/vr-log', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {})
  } catch { /* never throws into the caller */ }
}

function flush(beacon = false) {
  const lines = queue
  queue = []
  send(lines, beacon)
}

/** Flush critical boundaries BEFORE the code that might block the main thread. */
export function vrLogFlush(): void { flush() }

export function vrLogOnce(step: string, data?: unknown): void {
  if (!open || onceSeen.has(step)) return
  onceSeen.add(step)
  vrLog(step, data)
  flush()
}

/** One step, with optional data (kept small). No work outside a local entry. */
export function vrLog(step: string, data?: unknown): void {
  if (typeof window === 'undefined' || !open) return
  const now = performance.now()
  queue.push({ t: open ? now - t0 : 0, wall: new Date().toISOString(), step, ...(data === undefined ? {} : { data }) })
}

/** The same, sent at once instead of in the next 500 ms batch (with everything queued before it): for the setup steps
 *  just before a possible hang (requestSession, setSession, the frameloop flip, the first render), so the last line
 *  before a freeze reaches the file. The request leaves the page when it is made; a busy main thread after it doesn't
 *  hold it back. */
export function vrLogNow(step: string, data?: unknown): void {
  vrLog(step, data)
  if (open) flush()
}

/** Opens an entry: the clock starts, the page's own troubles are listened to. Call at the Enter VR button. */
export function vrLogStart(data?: unknown): void {
  if (typeof window === 'undefined') return
  if (open) vrLogEnd('restarted')
  open = true
  t0 = performance.now()
  frames = []
  framesReported = 0
  onceSeen.clear()
  vrLogNow('entry: button', data)
  const on = <K extends string>(target: EventTarget, type: K, fn: (event: Event) => void, opts?: AddEventListenerOptions) => {
    target.addEventListener(type, fn, opts)
    undo.push(() => target.removeEventListener(type, fn, opts))
  }
  on(window, 'error', event => { const e = event as ErrorEvent; vrLog('window error', { message: e.message, source: e.filename, line: e.lineno }) })
  on(window, 'unhandledrejection', event => { const r = (event as PromiseRejectionEvent).reason; vrLog('unhandled rejection', { message: String((r as Error)?.message ?? r).slice(0, 300) }) })
  on(document, 'visibilitychange', () => vrLog('visibility', { state: document.visibilityState }))
  on(window, 'focus', () => vrLog('window focus'))
  on(window, 'blur', () => vrLog('window blur'))
  on(window, 'pagehide', () => { vrLog('page hide'); flush(true) })
  // Context loss on ANY canvas (the first one in the page need not be the scene's): these events don't bubble, but a
  // capture listener on the window sees them on the way down (Anorak, 5 Dec: a makeXRCompatible that rebuilds the
  // context shows here right after the click).
  const canvasInfo = (event: Event) => { const c = event.target as HTMLCanvasElement | null; return { canvas: c?.width ? `${c.width}x${c.height}` : '?', main: c === document.querySelector('canvas') } }
  on(window, 'webglcontextlost', event => vrLogNow('webgl context lost', canvasInfo(event)), { capture: true })
  on(window, 'webglcontextrestored', event => vrLogNow('webgl context restored', canvasInfo(event)), { capture: true })
  timer = window.setInterval(() => flush(), 500)
  flush()
}

/** One XR frame drawn: the first one is logged, then frames in each of the first ten seconds, once each second is over. */
export function vrLogFrame(): void {
  if (!open) return
  if (framesReported >= 10) return
  const now = performance.now()
  if (!frames.length) vrLogNow('first XR frame')
  frames.push(now)
  const sinceFirst = now - frames[0]
  const done = Math.min(10, Math.floor(sinceFirst / 1000))
  while (framesReported < done) {
    const counts = framesPerSecond(frames, 10)
    vrLog(`frames in second ${framesReported + 1}`, { frames: counts[framesReported] })
    framesReported += 1
  }
}

/** Closes the entry (session end, or a failed start) and sends what is left. */
export function vrLogEnd(reason: string, data?: unknown): void {
  if (!open) return
  vrLog('entry end: ' + reason, data)
  open = false
  window.clearInterval(timer)
  undo.splice(0).forEach(fn => fn())
  flush()
}
