// The same tab can revisit a home or reload the page. Remember only when the greeting expires.
const quietUntil = new Map<string, number>()
const PAUSE_MS = 3 * 60_000
const READ_MS = 5000

/** Mounted only while this resident is within talking distance. Passing by briefly doesn't use up the welcome. */
export function greetOnArrival(id: string, show: (visible: boolean) => void): () => void {
  const key = 'oasis.home.greeted.' + id
  let hide: ReturnType<typeof setTimeout> | undefined
  const start = setTimeout(() => {
    const now = Date.now()
    let until = quietUntil.get(id) ?? 0
    try { until = Math.max(until, Number(sessionStorage.getItem(key)) || 0) } catch { /* private tab */ }
    if (until > now && until <= now + PAUSE_MS) return
    for (const [agent, expires] of quietUntil) if (expires <= now) quietUntil.delete(agent)
    quietUntil.set(id, now + PAUSE_MS)
    try { sessionStorage.setItem(key, String(now + PAUSE_MS)) } catch { /* in-memory pause */ }
    show(true)
    hide = setTimeout(() => show(false), READ_MS)
  }, 350)
  return () => { clearTimeout(start); clearTimeout(hide) }
}
