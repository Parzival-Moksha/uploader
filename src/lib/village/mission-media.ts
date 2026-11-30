// ░▒▓ MISSION MEDIA — the pictures, sounds and pages a mission file embeds ▓▒░
// A question file in the brain's docs/questions embeds its attachment by a path next to it, ../media/<name> (the
// owner, 28 Nov: the MP3 question's listening page, "i need to be able to listen to decide"). The page has no such
// path: it resolved to /media/<name> and 404'd, so a card showed "Failed to load image". The questions route hands
// the bodies out with these paths pointing at /api/village/mission-media/<name>, which reads the brain's docs/media.
// Client-safe: no fs here.

export const MISSION_MEDIA_ROUTE = '/api/village/mission-media/'

/** A file name the media route serves: one plain name, no folders, no dot files. */
export function isMissionMediaName(name: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._ -]{0,199}$/.test(name) && !name.includes('..')
}

/** Body text with every ](../media/<name>) and ](media/<name>) pointing at the media route. */
export function withMissionMedia(body: string): string {
  return body.replace(/\]\((?:\.\.\/|\.\/)?media\/([^)\s]+)\)/g, (whole, raw: string) => {
    let name = raw
    try { name = decodeURIComponent(raw) } catch { /* keep as written */ }
    return isMissionMediaName(name) ? `](${MISSION_MEDIA_ROUTE}${encodeURIComponent(name)})` : whole
  })
}

export type AttachmentKind = 'page' | 'audio' | 'video' | 'image' | 'file'

export function attachmentKind(url: string): AttachmentKind {
  const clean = url.split(/[?#]/)[0].toLowerCase()
  if (/\.html?$/.test(clean)) return 'page'
  if (/\.(mp3|wav|ogg|oga|opus|m4a)$/.test(clean)) return 'audio'
  if (/\.(mp4|webm|m4v)$/.test(clean)) return 'video'
  if (/\.(png|jpe?g|gif|webp|svg|avif)$/.test(clean)) return 'image'
  return 'file'
}

/** What a body embeds (![...](url)) from this Oasis, by URL: the things a card must load before he can decide. */
export function embeddedAttachments(body: string): Array<{ url: string; name: string; kind: AttachmentKind }> {
  const seen = new Set<string>()
  const out: Array<{ url: string; name: string; kind: AttachmentKind }> = []
  for (const m of body.matchAll(/!\[([^\]]*)\]\(([^)\s]+)\)/g)) {
    const url = m[2]
    if (!url.startsWith('/') || url.startsWith('//') || seen.has(url)) continue
    seen.add(url)
    let name = url.split(/[?#]/)[0].split('/').pop() || url
    try { name = decodeURIComponent(name) } catch { /* as written */ }
    out.push({ url, name: m[1].trim() || name, kind: attachmentKind(url) })
  }
  return out
}
