// One Gemini Live mic start at a time, and a Stop or Close always wins (Merge Kid's page holds 4222 and 4224, Hacker,
// Merge Goat, 19 Dec). While a start is in flight the guard owns what it was granted: cancel() stops those tracks and
// closes that context at once, even while AudioContext.resume() is still pending (Chrome can hold it indefinitely).
// A second Mic on press while one start is pending does nothing.

export interface ClosableAudioContext {
  resume(): Promise<void>
  close(): Promise<void>
}

export interface MicStartTicket {
  /** False once Stop/Close cancelled this start, or a newer start replaced it. */
  live(): boolean
  /** The granted stream: from here on a cancel stops its tracks at once. A dead ticket stops them now. */
  holdStream(stream: MediaStream): void
  /** The capture's context: from here on a cancel closes it at once. A dead ticket closes it now. */
  holdContext(ctx: ClosableAudioContext): void
  /** The start has finished: whatever it handed over is the caller's now (or already released). */
  done(): void
}

export interface MicStartGuard {
  /** A ticket for a new start, or null while another start is pending or a capture is open. */
  begin(hasOpenCapture: boolean): MicStartTicket | null
  /** Stop/Close: every pending start is dead, and what it was granted is stopped and closed now. */
  cancel(): void
  readonly pending: boolean
}

function stopStream(stream: MediaStream): void {
  stream.getTracks().forEach(track => { try { track.stop() } catch { /* already stopped */ } })
}

function closeContext(ctx: ClosableAudioContext): void {
  try { ctx.close().catch(() => {}) } catch { /* already closed */ }
}

export function createMicStartGuard(): MicStartGuard {
  let token = 0
  let pending = false
  let heldStream: MediaStream | null = null
  let heldContext: ClosableAudioContext | null = null

  const releaseHeld = () => {
    const stream = heldStream
    const ctx = heldContext
    heldStream = null
    heldContext = null
    if (stream) stopStream(stream)
    if (ctx) closeContext(ctx)
  }

  return {
    begin(hasOpenCapture) {
      if (pending || hasOpenCapture) return null
      token += 1
      const mine = token
      pending = true
      const live = () => token === mine
      return {
        live,
        holdStream(stream) {
          if (!live()) { stopStream(stream); return }
          heldStream = stream
        },
        holdContext(ctx) {
          if (!live()) { closeContext(ctx); return }
          heldContext = ctx
        },
        done() {
          if (!live()) return
          pending = false
          heldStream = null
          heldContext = null
        },
      }
    },
    cancel() {
      token += 1
      pending = false
      releaseHeld()
    },
    get pending() { return pending },
  }
}

export interface GeminiMicCaptureDeps<Ctx extends ClosableAudioContext, Graph> {
  /** Opens the mic (the page passes the browser's or the agent-mic fence's opener). */
  openStream(constraints: MediaStreamConstraints): Promise<MediaStream>
  /** May throw (NotSupportedError, too many contexts): the granted stream is stopped before the error goes on. */
  createAudioContext(): Ctx | null
  /** Builds the capture graph. Runs while the ticket still owns stream and context: a throw here stops and closes both. */
  buildGraph(stream: MediaStream, ctx: Ctx): Graph
  /** Takes the finished capture into the page's own refs, synchronously, before the ticket lets go of it. */
  adopt?(capture: GeminiMicCapture<Ctx, Graph>): void
}

export interface GeminiMicCapture<Ctx extends ClosableAudioContext, Graph> {
  stream: MediaStream
  ctx: Ctx
  graph: Graph
}

export const GEMINI_MIC_CONSTRAINTS: MediaStreamConstraints = {
  audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
}

/**
 * Opens the mic, its AudioContext and the capture graph for one ticket (Merge Kid's 4224 and 4227, Hacker, 19 Dec).
 * The ticket owns stream and context from the grant until the graph is built, so a cancel at any point releases them
 * at once; any throw on the way (no Web Audio, the context constructor, the graph) stops the tracks and closes the
 * context before the error goes on. Returns null when the ticket died or the session moved on (everything released).
 * The capture goes to the caller through adopt, in the same synchronous step that ends the ticket's hold, so no
 * moment exists where neither the ticket nor the page owns a live mic.
 */
export async function openGeminiMicCapture<Ctx extends ClosableAudioContext, Graph>(
  ticket: MicStartTicket,
  deps: GeminiMicCaptureDeps<Ctx, Graph>,
  stillWanted: () => boolean = () => true,
): Promise<GeminiMicCapture<Ctx, Graph> | null> {
  let stream: MediaStream | null = null
  let ctx: Ctx | null = null
  const giveUp = () => {
    if (stream) stopStream(stream)
    if (ctx) closeContext(ctx)
    return null
  }
  try {
    stream = await deps.openStream(GEMINI_MIC_CONSTRAINTS)
    ticket.holdStream(stream)
    if (!ticket.live() || !stillWanted()) return giveUp()
    ctx = deps.createAudioContext()
    if (!ctx) throw new Error('Web Audio is unavailable in this browser.')
    ticket.holdContext(ctx)
    await ctx.resume().catch(() => {})
    if (!ticket.live() || !stillWanted()) return giveUp()
    const capture = { stream, ctx, graph: deps.buildGraph(stream, ctx) }
    deps.adopt?.(capture)
    return capture
  } catch (error) {
    giveUp()
    throw error
  } finally {
    ticket.done()
  }
}
