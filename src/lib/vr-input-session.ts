import { vrRightStickLook, vrRunStep, type VrRunState, type VrTurnMode } from './vr-controls'

type Button = { pressed: boolean; touched?: boolean }
type Log = (event: string, data: Record<string, unknown>) => void

/** XR owns its input focus; window blur and desktop recording state do not own locomotion. */
export class VrInputSession {
  walking = true
  /** Smooth is the standing turn. Snap is the comfort option. It survives a new entry. */
  turnMode: VrTurnMode = 'smooth'
  /** Absolute stick pitch, radians. 0 is level. The headset's own neck pitch is separate. */
  pitch = 0
  snapLatched = false
  visibility = 'hidden'
  tracked = false
  /** The left stick's run (vr-controls vrRunStep); cleared with every input reset. */
  private run: VrRunState = { running: false, moved: false }
  private recovered = false
  private selects = new Set<string>()
  private previous = new Map<string, Array<{ pressed: boolean; touched: boolean }>>()

  constructor(private log: Log = () => {}) {}

  start(visibility: string) {
    this.walking = true
    this.pitch = 0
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

  setWalking(walking: boolean) {
    this.walking = walking
    // Walking off ends a run, so switching it back on cannot bring back an earlier one (VR visionary, 6 Dec).
    if (!walking) this.run = { running: false, moved: false }
    this.log('walking-toggle', this.snapshot())
  }

  setTurnMode(mode: VrTurnMode) {
    this.turnMode = mode === 'snap' ? 'snap' : 'smooth'
    this.snapLatched = false
    this.log('turn-mode', { mode: this.turnMode })
  }

  /**
   * One frame of the right stick. No look while the input is not ours (Meta menu up, tracking lost).
   * `yaw` is a delta to add the way a snap turn already moves the rig. `pitch` is absolute:
   * set the rig's pitch offset to it, do not add it again.
   */
  lookStep(x: number, y: number, delta: number, stickScrolls = false): { yaw: number; pitch: number } {
    if (!this.canInteract) return { yaw: 0, pitch: this.pitch }
    const look = vrRightStickLook({
      x, y, delta, mode: this.turnMode, snapLatched: this.snapLatched, pitch: this.pitch, stickScrolls,
    })
    this.snapLatched = look.snapLatched
    this.pitch = look.pitch
    return { yaw: look.yaw, pitch: look.pitch }
  }

  sourceChanged(hand: string) {
    this.previous.delete(hand)
    this.selects.delete(hand)
    this.snapLatched = false
    this.run = { running: false, moved: false }
    this.log('controller-source-reset', { hand })
  }

  /** Running now (the left stick was clicked and has not come back to centre). */
  get running() { return this.run.running }

  /**
   * One frame of the run: `clickRising` is the left stick's press this frame (button 3 of the xr-standard mapping, a
   * rising edge from buttons()), `stickActive` the left stick out of its dead zone. No run while the input is not ours
   * (Meta menu up, tracking lost). Returns whether to run this frame (then move at vrRunSpeed).
   */
  runStep(clickRising: boolean, stickActive: boolean): boolean {
    if (!this.canWalk) { this.run = { running: false, moved: false }; return false }
    const before = this.run.running
    this.run = vrRunStep(this.run, clickRising, stickActive)
    if (this.run.running !== before) this.log('running', { running: this.run.running })
    return this.run.running
  }

  get canInteract() { return this.visibility === 'visible' && this.tracked }
  get canWalk() { return this.canInteract && this.walking }
  armSelect(hand: string) { if (this.canInteract) this.selects.add(hand) }
  selectAllowed(hand: string) {
    const armed = this.selects.delete(hand)
    return this.canInteract && armed
  }
  get statusLine() {
    if (this.visibility !== 'visible') return 'Meta menu has the controls. Return to the Oasis to move.'
    if (!this.tracked) return 'Waiting for head tracking. Controls resume when tracking returns.'
    const ready = this.recovered ? 'Controls are back.' : 'Controls ready.'
    return `${ready} ${this.walking ? 'Left stick walks; right stick turns.' : 'Walking is off. Choose Walking: on to resume.'}`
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

  snapshot() { return { walking: this.walking, visibility: this.visibility, tracked: this.tracked, snapLatched: this.snapLatched } }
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
