// ░▒▓ RETRYING A CHANGE THE ROOM REFUSED FOR ITS RATE, IN ORDER — a refused change sent again later must never land
// after a newer change that depends on it (Merge Kid on f650bf8f: a stroke cleared while its stroke.end waited to be
// sent again came back when the old stroke.end landed). So a change is retried only while it is still the newest
// change this page sent; newer changes wait behind the retry and go out, in order, once it is settled. A change that
// stopped being the newest (another was already on its way) is not retried: the page loads the world again instead.
// The gate belongs to one room connection: once that connection is gone (Merge Kid on 1a97c7c0), nothing waiting
// is sent through it; waiting changes are dropped (the next connection's world snapshot replaces them). ▓▒░

export interface DurableRetryGate {
  /** A durable change to send: started now with its number, held behind a retry in progress, or dropped if the
   *  connection is gone. A held change that went `stale` meanwhile is dropped when its turn comes. */
  submit(start: (seq: number) => void, drop: () => void, stale?: () => boolean): void
  /** The change numbered `seq` was refused for rate: may it be sent again? (Yes holds newer changes until release.) */
  mayRetry(seq: number): boolean
  /** Whether no newer change went out since `seq` (checked again right before the retry). */
  stillNewest(seq: number): boolean
  /** Whether the connection this gate belongs to is still the live one. */
  live(): boolean
  /** The retried change is settled: the changes held behind it go out in order (or are dropped, connection gone). */
  release(): void
  /** Changes held now (tests). */
  held(): number
}

export function createDurableRetryGate(isLive: () => boolean = () => true): DurableRetryGate {
  let lastSeq = 0
  let heldStarts: Array<{ run: () => void; drop: () => void }> | null = null
  return {
    submit(start, drop, stale) {
      if (!isLive()) { drop(); return }
      const entry = { run: () => { if (stale?.()) drop(); else start(++lastSeq) }, drop }
      if (heldStarts) heldStarts.push(entry)
      else entry.run()
    },
    mayRetry(seq) {
      if (seq !== lastSeq || !isLive()) return false
      if (!heldStarts) heldStarts = []
      return true
    },
    stillNewest: seq => seq === lastSeq,
    live: isLive,
    release() {
      const list = heldStarts
      heldStarts = null
      if (!list) return
      const live = isLive()
      for (const entry of list) {
        if (live) entry.run()
        else entry.drop()
      }
    },
    held: () => heldStarts?.length ?? 0,
  }
}
