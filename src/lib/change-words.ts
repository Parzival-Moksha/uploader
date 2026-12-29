// What a control says when a change it sent did not come back as done. Refused and unanswered are two things: a change
// whose answer was lost may well have been kept (Merge Kid, line 5965), so only a refusal says that nothing changed.

/** A change was sent and no answer came (a timeout, a lost connection): it may be done, it may not. */
export class NoAnswerError extends Error {}

const words = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function changeFailedLine(what: string, error: unknown): string {
  return error instanceof NoAnswerError
    ? `${what}: no answer came, so it is not certain whether the change was kept. Look here again in a moment.`
    : `${what} did not change: ${words(error)}`
}

/** A change sent to one of the page's own routes. Throws the server's own words when it refused, NoAnswerError when it broke or never answered. */
export async function sendChange(url: string, body: unknown): Promise<void> {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    .catch(() => { throw new NoAnswerError('no answer') })
  if (res.ok) return
  if (res.status >= 500) throw new NoAnswerError(`answer ${res.status}`)
  const why = await res.json().then((answer: { error?: string }) => answer?.error).catch(() => null)
  throw new Error(why || `it was refused (${res.status})`)
}
