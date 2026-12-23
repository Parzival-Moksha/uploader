/**
 * Private lines between two people of an Online World's room (Anorakdev's rule after Hacker 1720, 23 Dec): who may write
 * to whom. The hub passes the lines on; nothing of them is kept here, only that one arrived. By key, never by seat, so a
 * new seat does not get round a mute. Keys never leave the server.
 *
 * A may write to B when A hosts the world, or both were let in while it was not public and it is not public now, or B
 * allowed A, or a line from B has reached A. When a world goes public, a line that nobody answered opens nothing any more:
 * only an Allow or a line each way does. A mute by B stops everything from A, and A is not told.
 */
const pair = (from: string, to: string) => `${from} ${to}`

export class DmBook {
  /** All of them "about, by": from the person written to. */
  private muted = new Set<string>()
  private allowed = new Set<string>()
  /** "from, to": a line that reached them. */
  private reached = new Set<string>()
  /** "from, to": asked once; "by, about": told once that they were allowed. */
  private asked = new Set<string>()
  private told = new Set<string>()
  private lastHere = new Map<string, number>()
  private public: boolean | null = null

  /** Before each line and at each change of the settings: whether the world is public now. */
  worldIs(nowPublic: boolean): void {
    if (nowPublic && this.public === false) {
      const answered = (p: string) => this.reached.has(p.split(' ').reverse().join(' '))
      for (const p of [...this.reached].filter(p => !answered(p))) this.reached.delete(p)
    }
    this.public = nowPublic
  }

  isMuted(from: string, by: string): boolean { return this.muted.has(pair(from, by)) }

  mayWrite(from: string, to: string, free: boolean): boolean {
    return free || this.allowed.has(pair(from, to)) || this.reached.has(pair(to, from))
  }

  noteReached(from: string, to: string): void { this.reached.add(pair(from, to)) }

  /** True the first time only: one question a pair. */
  ask(from: string, to: string): boolean {
    if (this.asked.has(pair(from, to))) return false
    this.asked.add(pair(from, to))
    return true
  }

  /** `by` lets `from` write, or mutes them. True when `from` is to hear that they may write (once). */
  allow(from: string, by: string, yes: boolean): boolean {
    const p = pair(from, by)
    if (!yes) {
      // What was open looks open to them still, so that nothing gives the mute away: their lines go nowhere.
      this.muted.add(p)
      return false
    }
    this.muted.delete(p)
    this.allowed.add(p)
    if (this.told.has(p)) return false
    this.told.add(p)
    return true
  }

  /** The visit is over: what was open is shut. A mute and the one question stay until they are long gone. */
  endVisit(key: string): void {
    for (const set of [this.allowed, this.reached, this.told]) this.drop(set, key)
  }

  /** Who is here now; whoever has not been for `keepMs` is forgotten whole. */
  sweep(here: ReadonlySet<string>, now: number, keepMs: number): void {
    for (const key of here) this.lastHere.set(key, now)
    for (const [key, at] of this.lastHere) {
      if (now - at <= keepMs) continue
      this.lastHere.delete(key)
      for (const set of [this.muted, this.allowed, this.reached, this.asked, this.told]) this.drop(set, key)
    }
  }

  private drop(set: Set<string>, key: string): void {
    for (const p of set) if (p.startsWith(`${key} `) || p.endsWith(` ${key}`)) set.delete(p)
  }
}
