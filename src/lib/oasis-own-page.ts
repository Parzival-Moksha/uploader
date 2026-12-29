// Whether this page server is the Oasis its supervisor runs, or another copy of it (a test page on a port of its own).
// 25 Dec 2026: a test page's "Update to the new version" button switched the owner's real page. A copy carries the same
// buttons, the supervisor's key in its copied data folder, and often a link into the real scripts folder, so the server
// asks here before it updates, builds or restarts anything.
// Two servers cannot listen on one port: the page on the Oasis's own port is the Oasis's own page.
// scripts/oasis-village-build.mjs has its own check of the folder that asks (askedFromElsewhere), for older copies.

const portOf = (value: unknown) => { const n = Number(value); return Number.isInteger(n) && n > 0 ? n : null }

/** Why this page may not update or restart the Oasis, in a sentence for the person who pressed; null when it may. */
export async function notOwnPage(): Promise<string | null> {
  const own = portOf(process.env.PORT) // next start and next dev both write the port they listen on here
  let real = portOf(process.env.OASIS_WEB_PORT) ?? 4516
  if (own === real && process.env.OASIS_WEB_PORT) {
    // The port comes from the environment, which a copy can set as it likes: the supervisor says which page is its own.
    try {
      const res = await fetch(`http://127.0.0.1:${Number(process.env.OASIS_SUPERVISOR_PORT || 4531)}/status`, { redirect: 'error', signal: AbortSignal.timeout(2000), cache: 'no-store' })
      const body = await res.json() as { services?: Array<{ name?: string; port?: unknown }> }
      real = portOf(body.services?.find(s => s.name === 'world')?.port) ?? real
    } catch { /* no supervisor: there is nothing of its to restart, and each route says so */ }
  }
  if (own === real) return null
  return `This page is a copy${own ? ` on port ${own}` : ''}, not the Oasis itself on port ${real}. It cannot update or restart the Oasis. Open the Oasis and press it there.`
}
