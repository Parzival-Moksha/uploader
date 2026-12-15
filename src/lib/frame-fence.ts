// The door half of the browser window's sandbox (src/lib/browser-surface.ts, browserFrameSandbox).
// An https site in a world's browser window runs as itself (allow-scripts + allow-same-origin) so it keeps its own
// storage. Sandbox flags stay with the frame across navigations: if that page sent its own frame (or a frame,
// object or embed inside it) to an Oasis address, the Oasis page would load with the Oasis's origin AND scripts,
// one step from the visitor's Oasis tab. A local test on 15 Dec 2026 reached the parent's globals and storage that way.
// So the Oasis refuses to be loaded inside a frame by a request another origin started. Its own windows still
// frame its pages: the Oasis sets their address itself, a same-origin request.

const FRAME_DESTS = new Set(['iframe', 'frame', 'object', 'embed', 'fencedframe'])

export const FRAME_FENCE_MESSAGE = 'This Oasis page cannot be opened inside a frame from another site.'

/** True when a request must be refused: a page for a frame, started by another origin. Old browsers send neither header. */
export function refusedInFrame(headers: { dest: string | null; site: string | null }): boolean {
  const dest = (headers.dest || '').toLowerCase()
  const site = (headers.site || '').toLowerCase()
  if (!FRAME_DESTS.has(dest) || !site) return false
  return site !== 'same-origin'
}
