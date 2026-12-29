// ░▒▓ BODY RETRY — an agent whose body broke off on the way gets it a little later ▓▒░
// One dropped connection used to leave an agent as a grey shape until the page was loaded again: the loader keeps a failed
// file as failed (Perf, 28 Dec). Now the file is asked for again after 2, 5 and 15 s, and once more whenever the line comes
// back, never more often. Counted per file: agents who share a body share its tries. No React here.

/** The wait before each new try, in ms. */
export const BODY_RETRY_MS: readonly number[] = [2000, 5000, 15000]

interface Broken { tries: number; timer: ReturnType<typeof setTimeout> | undefined; trying: boolean; waiting: Set<() => void> }

type Line = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>

export class BodyRetries {
  private broken = new Map<string, Broken>()

  /** `forget` drops the failed file from the loader's cache; without that it would only fail again from there. */
  constructor(private readonly forget: (file: string) => void, private readonly line: () => Line | undefined = () => typeof window === 'undefined' ? undefined : window) {}

  /** This body could not be loaded. `again` is called at every new try, until `leave`. */
  failed(file: string, again: () => void): void {
    let entry = this.broken.get(file)
    if (!entry) {
      entry = { tries: 0, timer: undefined, trying: false, waiting: new Set() }
      this.broken.set(file, entry)
      if (this.broken.size === 1) this.line()?.addEventListener('online', this.online)
    }
    entry.waiting.add(again)
    entry.trying = false
    if (entry.timer !== undefined || entry.tries >= BODY_RETRY_MS.length) return
    entry.timer = setTimeout(() => { entry.tries++; this.retry(file, entry) }, BODY_RETRY_MS[entry.tries])
  }

  /** The agent left, or changed its body. The last one to leave takes the count along: whoever comes later starts fresh. */
  leave(file: string, again: () => void): void {
    const entry = this.broken.get(file)
    if (!entry?.waiting.delete(again) || entry.waiting.size > 0) return
    clearTimeout(entry.timer)
    this.broken.delete(file)
    if (!entry.trying) this.forget(file)
    if (this.broken.size === 0) this.line()?.removeEventListener('online', this.online)
  }

  private online = (): void => {
    for (const [file, entry] of this.broken) if (!entry.trying) this.retry(file, entry)
  }

  private retry(file: string, entry: Broken): void {
    clearTimeout(entry.timer)
    entry.timer = undefined
    entry.trying = true
    this.forget(file)
    for (const again of [...entry.waiting]) again()
  }
}
