// Is the next world ready to be SEEN (the owner, 3 Dec: "the tunnel glitches and then as soon as I'm released from the
// tunnel, that glitches too, so I never really see the un-glitched animation of me rolling out")? The wormhole used to
// end when the new world's files were in (THREE's loading manager idle). That is not ready to draw: the graphics chip
// still compiles every new shader and uploads every texture on first sight, so the reveal and the roll-out stuttered.
// Now the tunnel also waits until the scene warmer has nothing left and the world draws steadily (TravelReadyDriver
// feeds the frames), with a cap so a slow machine still gets through.

/** Frames in a row that must each be under STEADY_FRAME_MS. */
export const STEADY_FRAMES = 20
/** A steady frame: under 33 ms (30 fps or better; at 60 fps two frames' worth, so one small hitch does not reset it). */
export const STEADY_FRAME_MS = 33
/** After the files are in, wait at least this long: the idle warmer looks for new objects once a second. */
export const SETTLE_AFTER_LOAD_MS = 1200
/** The longest the tunnel waits for steady frames once the files are in. */
export const DRAW_READY_CAP_MS = 6000

/** Counts frames in a row under the limit; a slower frame starts the count again. */
export class SteadyFrames {
  private run = 0
  constructor(private readonly need = STEADY_FRAMES, private readonly limitMs = STEADY_FRAME_MS) {}
  /** One frame's duration; true once `need` frames in a row were under the limit. */
  push(ms: number): boolean {
    this.run = ms > 0 && ms < this.limitMs ? this.run + 1 : 0
    return this.run >= this.need
  }
  reset(): void { this.run = 0 }
}

/** The ready decision for one frame (pure): files in, settled, nothing waiting to warm, frames steady; or the cap. */
export function drawReady(i: { loading: boolean; sinceLoadedMs: number; warmWaiting: number; steady: boolean }): 'ready' | 'capped' | null {
  if (i.loading) return null
  if (i.sinceLoadedMs >= DRAW_READY_CAP_MS) return 'capped'
  if (i.sinceLoadedMs < SETTLE_AFTER_LOAD_MS || i.warmWaiting > 0) return null
  return i.steady ? 'ready' : null
}

// The first picture has its own clock. Never reset a portal trip or wait for its
// 1.2 s settle period on startup. Only look at live programs of the current frame.
type Shader = { program: unknown; isReady?: () => boolean }
export let introFrame: ((now: number, loading: boolean, programs: readonly Shader[] | null) => void) | null = null

export function watchIntroDraw(reveal: (at: number) => void) {
  const steady = new SteadyFrames(3, 60)
  let last: number | null = null
  const frame: NonNullable<typeof introFrame> = (now, loading, programs) => {
    const elapsed = last === null ? 0 : now - last
    last = now
    // Three r162 runs synchronous program checks on first draw, even when
    // parallel compilation is unavailable. Count completed frames as well.
    if (loading || programs?.some(p => p.program && p.isReady?.() === false)) {
      steady.reset()
    } else if (steady.push(elapsed)) {
      introFrame = null
      reveal(now)
    }
  }
  introFrame = frame
  return () => { if (introFrame === frame) introFrame = null }
}

// ── The page's flag: false from a travel's start until the driver says the world draws steadily ──
let ready = true
let reason = ''
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(listener => listener())

export function isTravelReady(): boolean { return ready }
export function travelReadyReason(): string { return reason }
export function resetTravelReady(): void { if (ready) { ready = false; reason = ''; emit() } }
export function markTravelReady(why: string): void { if (!ready) { ready = true; reason = why; emit() } }
export function subscribeTravelReady(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Resolves true when ready, false at the timeout (the caller goes on either way). */
export function waitTravelReady(timeoutMs: number): Promise<boolean> {
  if (ready) return Promise.resolve(true)
  return new Promise(resolve => {
    const timer = setTimeout(() => { off(); resolve(false) }, timeoutMs)
    const off = subscribeTravelReady(() => { if (ready) { clearTimeout(timer); off(); resolve(true) } })
  })
}
