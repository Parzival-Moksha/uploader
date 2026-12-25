// What a Markdown link or picture in an agent's thread points at. A relative or disk path is a file beside the agent:
// the page cannot serve it, so it draws it only when the engine sent an attachment for it (the event's fileLinks).
export type ThreadTarget = 'web' | 'file' | 'other'

export function threadTarget(raw: string): ThreadTarget {
  const url = raw.trim()
  // The renderer refused it: never make it clickable here.
  if (/[\u0000-\u001f\u007f]/.test(raw)) return 'other'
  if (/^https?:\/\//i.test(url)) return 'web'
  // Antigravity writes a disk path as /C:/...; it is a file, not an address of the page server.
  if (/^\/?<?[a-z]:[\\/]/i.test(url) || /^<?file:/i.test(url)) return 'file'
  // A leading slash is an address of the Oasis page server itself; '#' an anchor; a scheme is for the renderer to judge.
  if (!url || /^[\/#?]/.test(url) || /^[a-z][a-z0-9+.-]*:/i.test(url) || /^\/?generated-/i.test(url)) return 'other'
  return 'file'
}

/** A web target the usual renderer keeps: anything written as a picture (`![..]`), and links to media files. */
export function keepsWebWidget(url: string, image: boolean): boolean {
  return image || /\.(png|jpe?g|gif|webp|svg|mp3|wav|ogg|m4a|mp4|webm|mov)(\?|#|$)/i.test(url)
}

/** The words to show for a file the thread cannot draw. */
export function threadFileName(label: string, url: string): string {
  const last = url.trim().split(/[\\/]/).filter(Boolean).pop() || url.trim()
  return label && label !== last ? `${label} (${last})` : last
}
