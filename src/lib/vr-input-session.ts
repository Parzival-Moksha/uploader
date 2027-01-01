import { vrRunStep, vrSmoothYaw, vrSnapTurn, vrTurnAxis, type VrRunState, type VrTurnMode } from './vr-controls'

type Button = { pressed: boolean; touched?: boolean }
type Log = (event: string, data: Record<string, unknown>) => void

/** XR owns its input focus; window blur and desktop recording state do not own locomotion. */
export class VrInputSession {
  alwaysSprint = false
  showFps = true
  /** Smooth is the standing turn. Snap is the comfort option. It survives a new entry. */
  turnMode: VrTurnMode = 'smooth'
  snapLatched = false
  visibility = 'hidden'
  tracked = false
  /** The left stick's run (vr-controls vrRunStep); cleared with every input reset. */
  private run: VrRunState = { running: false, moved: false }
  private recovered = false
  private selects = new Set<string>()
  private previous = new Map<string, Array<{ pressed: boolean; touched: boolean }>>()
  private showFpsSetInSession = false

  constructor(private log: Log = () => {}) {}

  start(visibility: string, options?: { defaultShowFps?: boolean }) {
    // Keep the choice in this headset browser, independent of desktop movement.
    try { this.alwaysSprint = localStorage.getItem('oasis.vr.alwaysSprint') === '1' } catch { /* session only */ }
    const defaultShowFps = options?.defaultShowFps ?? true
    try {
      const saved = localStorage.getItem('oasis.vr.showFps')
      this.showFps = saved === null ? (this.showFpsSetInSession ? this.showFps : defaultShowFps) : saved !== '0'
    } catch {
      if (!this.showFpsSetInSession) this.showFps = defaultShowFps
    }
    this.visibility = visibility
    this.tracked = false
    this.recovered = false
    this.reset('session-start')
    this.log('input-session-start', this.snapshot())
  }

  reset(reason: string) {
    this.snapLatched = false
    this.run = { running: false, moved: false }
    this.selects.clear()
    this.previous.clear()
    this.log('input-reset', { reason })
  }

  setVisibility(visibility: string) {
    if (visibility === this.visibility) return false
    const previous = this.visibility
    this.visibility = visibility
    if (visibility === 'visible') this.recovered = true
    this.reset('visibility-change')
    this.log('input-focus', { previous, ...this.snapshot(), message: this.statusLine })
    return true
  }

  setTracked(tracked: boolean) {
    if (tracked === this.tracked) return false
    this.tracked = tracked
    if (!tracked) this.reset('tracking-lost')
    this.log('input-tracking', this.snapshot())
    return true
  }

  setAlwaysSprint(enabled: boolean) {
    this.alwaysSprint = enabled
    this.run = { running: false, moved: false }
    try { localStorage.setItem('oasis.vr.alwaysSprint', enabled ? '1' : '0') } catch { /* session only */ }
    this.log('always-sprint', this.snapshot())
  }

  setShowFps(enabled: boolean) {
    this.showFps = enabled
    this.showFpsSetInSession = true
    try { localStorage.setItem('oasis.vr.showFps', enabled ? '1' : '0') } catch { /* session only */ }
  }

  setTurnMode(mode: VrTurnMode) {
    this.turnMode = mode === 'snap' ? 'snap' : 'smooth'
    this.snapLatched = false
    this.log('turn-mode', { mode: this.turnMode })
  }

  /** Return yaw only. Headset tracking owns pitch, regardless of turn mode. */
  turnStep(axes: readonly number[], delta: number, scrolling = false): number {
    if (!this.canInteract) return 0
    const x = vrTurnAxis(axes)
    // Scrolling can release an existing snap at the normal threshold, never trigger a new one.
    if (scrolling) {
      if (this.snapLatched) this.snapLatched = vrSnapTurn(x, true).latched
      return 0
    }
    if (this.turnMode === 'smooth') return vrSmoothYaw(x, delta)
    const turn = vrSnapTurn(x, this.snapLatched)
    this.snapLatched = turn.latched
    return turn.radians
  }

  sourceChanged(hand: string) {
    this.previous.delete(hand)
    this.selects.delete(hand)
    this.snapLatched = false
    this.run = { running: false, moved: false }
    this.log('controller-source-reset', { hand })
  }

  /** Sprinting by preference or a left stick click. */
  get running() { return this.run.running }

  /**
   * One frame of the run: `clickRising` is the left stick's press this frame (button 3 of the xr-standard mapping, a
   * rising edge from buttons()), `stickActive` the left stick out of its dead zone. No run while the input is not ours
   * (Meta menu up, tracking lost). Returns whether to run this frame (then move at vrRunSpeed).
   */
  runStep(clickRising: boolean, stickActive: boolean, gripHeld = false): boolean {
    if (!this.canWalk) { this.run = { running: false, moved: false }; return false }
    const before = this.run.running
    this.run = this.alwaysSprint
      ? { running: stickActive, moved: stickActive }
      : vrRunStep(this.run, clickRising, stickActive)
    if (this.run.running !== before) this.log('running', { running: this.run.running })
    // Grip is momentary. Releasing it must neither latch a sprint nor cancel a stick click.
    return this.run.running || (gripHeld && stickActive)
  }

  get canInteract() { return this.visibility === 'visible' && this.tracked }
  get canWalk() { return this.canInteract }
  armSelect(hand: string) { if (this.canInteract) this.selects.add(hand) }
  selectAllowed(hand: string) {
    const armed = this.selects.delete(hand)
    return this.canInteract && armed
  }
  get statusLine() {
    if (this.visibility !== 'visible') return 'Meta menu has the controls. Return to the Oasis to move.'
    if (!this.tracked) return 'Waiting for head tracking. Controls resume when tracking returns.'
    const ready = this.recovered ? 'Controls are back.' : 'Controls ready.'
    return `${ready} ${this.alwaysSprint ? 'Left stick sprints.' : 'Sprint with left grip or stick click.'}`
  }

  /** Baseline held buttons after focus/source changes; never turn that held press into a new UI action. */
  buttons(hand: string, buttons: readonly Button[]): number[] {
    const now = buttons.map(button => ({ pressed: Boolean(button.pressed), touched: Boolean(button.touched) }))
    const before = this.previous.get(hand)
    this.previous.set(hand, now)
    if (!before || !this.canInteract) return []
    const rising: number[] = []
    now.forEach((button, index) => {
      const old = before[index] || { pressed: false, touched: false }
      if (button.pressed !== old.pressed) {
        this.log('controller-button', { hand, button: index, down: button.pressed })
        if (button.pressed) rising.push(index)
      }
      if (button.touched !== old.touched) this.log('controller-touch', { hand, button: index, touched: button.touched })
    })
    return rising
  }

  snapshot() { return { alwaysSprint: this.alwaysSprint, visibility: this.visibility, tracked: this.tracked, snapLatched: this.snapLatched } }
}

/** A two-sided UI plane must not accept button clicks from inside or behind it. */
export function vrPanelCanInteract(frontDistance: number, minimum = 0.35): boolean {
  return Number.isFinite(frontDistance) && frontDistance >= minimum
}

/** Use this session's sources after Meta returns input, rather than a disconnected event's old gamepad. */
export function vrCurrentSource(previous: XRInputSource | undefined, hand: string | undefined, index: number,
  sources: Iterable<XRInputSource>): XRInputSource | undefined {
  const current = Array.from(sources)
  if (previous && current.includes(previous)) return previous
  return hand ? current.find(source => source.handedness === hand) : current[index]
}

/**
 * Three hears of a controller only from the session's inputsourceschange, and listens for that from setSession on. The
 * world is readied for some seconds before that, and a controller that came in meanwhile stayed dead for the whole visit.
 * Called right after setSession has begun: tells it of every controller already there. One it knows keeps its place.
 */
export function vrAnnounceInputSources(session: XRSession) {
  const added = Array.from(session.inputSources ?? [])
  if (added.length) session.dispatchEvent(Object.assign(new Event('inputsourceschange'), { session, added, removed: [] }))
}
