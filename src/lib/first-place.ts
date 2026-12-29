/**
 * Where a newcomer's body is first drawn (Citizens' films, 27 Dec: it came up a few steps from the landing and slid there).
 * A room seats everybody at 0, 0, 0 facing 0 and learns the real place with their first message. Drawn from the room's
 * start, the body glided across the world. So it stays unseen until its place is known and is put there at once.
 */
type Place = readonly [number, number, number]

/** Somebody may really stand at 0, 0, 0, or never send a place: after this they are drawn where the room has them. */
export const UNPLACED_MS = 3000

/** The place a room gives everybody who has not sent one. */
export const isRoomStart = ([x, y, z]: Place, yaw: number): boolean => x === 0 && y === 0 && z === 0 && yaw === 0

export class FirstPlace {
  private known = false
  private since: number | null = null

  /** `waits` false: an agent, whose card always comes with its place. */
  constructor(private readonly waits = true) {}

  /**
   * One look at what the room says. 'unseen': draw nothing yet. 'put': draw it here at once, without a glide.
   * 'glide': the first place is behind us.
   */
  next(position: Place, yaw: number, now: number): 'unseen' | 'put' | 'glide' {
    if (this.known) return 'glide'
    if (!this.waits || !isRoomStart(position, yaw)) { this.known = true; return 'put' }
    this.since ??= now
    return now - this.since < UNPLACED_MS ? 'unseen' : 'put'
  }
}
