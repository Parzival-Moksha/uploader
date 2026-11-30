// One held (dropped) seat per person (Merge Goat, 28 Nov: one visitor joining and dropping again and again could fill a
// 24-seat room with frozen ghost avatars, each seat held 20 s). A newer drop or a fresh join by the same user releases
// their older held seat; the room then cleans that seat up as if its time had run out.
export class HeldSeats {
  private readonly byUser = new Map<string, { sessionId: string; release: () => void }>()

  /** Hold a seat for this user; any seat they already had held is released first. */
  hold(userId: string, sessionId: string, release: () => void): void {
    this.release(userId)
    this.byUser.set(userId, { sessionId, release })
  }

  /** Release this user's held seat, if any. */
  release(userId: string): void {
    const held = this.byUser.get(userId)
    if (!held) return
    this.byUser.delete(userId)
    held.release()
  }

  /** The hold ended (back, timed out, or released): forget it, unless a newer hold replaced it. */
  done(userId: string, sessionId: string): void {
    if (this.byUser.get(userId)?.sessionId === sessionId) this.byUser.delete(userId)
  }

  get size(): number {
    return this.byUser.size
  }
}
