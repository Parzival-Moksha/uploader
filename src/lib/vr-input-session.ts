type Button = { pressed: boolean; touched?: boolean }
type Log = (event: string, data: Record<string, unknown>) => void

/** XR owns its input focus; window blur and desktop recording state do not own locomotion. */
export class VrInputSession {
  walking = true
  snapLatched = false
  visibility = 'hidden'
  tracked = false
  private recovered = false
  private selects = new Set<string>()
  private previous = new Map<string, Array<{ pressed: boolean; touched: boolean }>>()

  constructor(private log: Log = () => {}) {}

  start(visibility: string) {
    this.walking = true
    this.visibility = visibility
    this.tracked = false
    this.recovered = false
    this.reset('session-start')
    this.log('input-session-start', this.snapshot())
  }

  reset(reason: string) {
    this.snapLatched = false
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
    this.log('walking-toggle', this.snapshot())
  }

  sourceChanged(hand: string) {
    this.previous.delete(hand)
    this.selects.delete(hand)
    this.snapLatched = false
    this.log('controller-source-reset', { hand })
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
