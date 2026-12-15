// Safe fetch of a public Google Form page for a stranger (Architect, 13 Dec 2026; Innkeeper's pre-flight 1).
// Redirects are followed by hand: EVERY hop must be https on a Google Forms host, at most MAX_HOPS hops, a timeout
// for the whole walk, and a cap on the bytes read. So a forms.gle link can never lead the server anywhere else.

const FORM_HOSTS = new Set(['forms.gle', 'docs.google.com', 'forms.google.com'])
const MAX_HOPS = 4
const TIMEOUT_MS = 10_000
export const MAX_FORM_HTML_BYTES = 2_000_000

export function isFormHop(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && FORM_HOSTS.has(url.hostname) && !url.username && !url.password && (url.port === '' || url.port === '443')
  } catch { return false }
}

export type GoogleFormFetch =
  | { ok: true; html: string; finalUrl: string }
  | { ok: false; message: string }

async function readCapped(response: Response, maxBytes: number): Promise<string | null> {
  const reader = response.body?.getReader?.()
  if (!reader) {
    const text = await response.text()
    return text.length > maxBytes ? null : text
  }
  const decoder = new TextDecoder()
  let received = 0
  let text = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    received += value.byteLength
    if (received > maxBytes) { await reader.cancel().catch(() => {}); return null }
    text += decoder.decode(value, { stream: true })
  }
  return text + decoder.decode()
}

export async function fetchGoogleFormHtml(startUrl: string): Promise<GoogleFormFetch> {
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  let current = startUrl
  try {
    for (let hop = 0; hop <= MAX_HOPS; hop += 1) {
      if (!isFormHop(current)) return { ok: false, message: 'The form link leads somewhere that is not Google Forms.' }
      const response = await fetch(current, { cache: 'no-store', redirect: 'manual', signal })
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location')
        if (!location) return { ok: false, message: `Google Form fetch failed: HTTP ${response.status}.` }
        current = new URL(location, current).toString()
        continue
      }
      if (!response.ok) return { ok: false, message: `Google Form fetch failed: HTTP ${response.status}.` }
      const html = await readCapped(response, MAX_FORM_HTML_BYTES)
      if (html === null) return { ok: false, message: 'That form page is too large.' }
      return { ok: true, html, finalUrl: current }
    }
    return { ok: false, message: 'The form link redirects too many times.' }
  } catch {
    return { ok: false, message: 'Could not reach Google Forms in time. Try again.' }
  }
}
