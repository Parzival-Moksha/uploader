// ░▒▓ COMPANY MINDCRAFT, the page's reads and edits in order ▓▒░
// The tab reads the book every 30 s and edits it on a click. One sync for the whole page (CompanyMindcraft keeps it at
// module level), so leaving the tab and coming back keeps the same queue (Merge Kid, 18 Dec): whichever panel is shown
// listens to it.
// - Edits go out one at a time, each after the one before has answered, so the book keeps them in the order made and
//   the screen shows the last one.
// - A read shows only when nothing newer has shown and it cannot be older than an edit: a read that started before an
//   edit, or answered while one was queued or on its way, is dropped (a removed card never comes back from a slow read),
//   and the read is made again once the queue is empty.

export interface CompanyListener<S> {
  onState: (state: S) => void
  onLoadError: (message: string) => void
  onNote: (message: string) => void
}

export interface CompanySync<S> {
  load: () => Promise<void>
  post: (body: unknown) => Promise<boolean>
  /** The shown panel listens; returns the undo. */
  listen: (listener: CompanyListener<S>) => () => void
  /** The last state shown, for a panel that opens while nothing new is coming. */
  last: () => S | null
}

type Answer<S> = { ok: boolean; status: number; body: (S & { error?: string }) | null }

export function createCompanySync<S>(request: (init?: { method: 'POST'; body: string }) => Promise<Answer<S>>): CompanySync<S> {
  let counter = 0
  let shown = 0
  let lastEdit = 0
  let editsWaiting = 0
  let readOwed = false
  let lastState: S | null = null
  let editQueue: Promise<unknown> = Promise.resolve()
  const listeners = new Set<CompanyListener<S>>()

  const show = (state: S) => { lastState = state; for (const l of listeners) l.onState(state) }
  const note = (message: string) => { for (const l of listeners) l.onNote(message) }
  const stale = (seq: number) => seq <= lastEdit || seq <= shown || editsWaiting > 0

  const load = async () => {
    const seq = ++counter
    try {
      const answer = await request()
      if (stale(seq)) { if (editsWaiting > 0) readOwed = true; return }
      if (!answer.ok || !answer.body) throw new Error(answer.body?.error || `answered ${answer.status}`)
      shown = seq
      show(answer.body)
    } catch (problem) {
      if (stale(seq)) { if (editsWaiting > 0) readOwed = true; return }
      const message = problem instanceof Error ? problem.message : String(problem)
      for (const l of listeners) l.onLoadError(message)
    }
  }

  const send = async (seq: number, body: unknown): Promise<boolean> => {
    try {
      const answer = await request({ method: 'POST', body: JSON.stringify(body) })
      if (!answer.ok || !answer.body) { note(answer.body?.error || `answered ${answer.status}`); return false }
      if (seq > shown) {
        shown = seq
        show(answer.body)
      }
      note('')
      return true
    } catch (problem) {
      note(problem instanceof Error ? problem.message : String(problem))
      return false
    } finally {
      editsWaiting -= 1
      if (editsWaiting === 0 && readOwed) {
        readOwed = false
        void load()
      }
    }
  }

  const post = (body: unknown): Promise<boolean> => {
    const seq = ++counter
    lastEdit = seq
    editsWaiting += 1
    const sent = editQueue.then(() => send(seq, body))
    editQueue = sent.catch(() => undefined)
    return sent
  }

  const listen = (listener: CompanyListener<S>) => {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }

  return { load, post, listen, last: () => lastState }
}

/** After a successful send, the draft left in a field: empty if it is still what was sent, else the newer draft. */
export function draftAfterSend(current: string, sent: string): string {
  return current === sent ? '' : current
}
