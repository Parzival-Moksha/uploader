/**
 * Which files lie only on this PC, so their paths (a file's name is private too) stay out of what an online world is made
 * from. Folders the Oasis writes the owner's own files into, minus the example files it ships in the same folders:
 * those are on every Oasis and keep their path. A test compares the list with the repository.
 */
import { isSafeStaticPath } from '../../../packages/oasis-room-server/src/collab-sanitize'

const OWN = new RegExp('^/(?:' + [
  '(?:conjured|models/imported|generated-[a-z]+|images|uploads|u|media-library|crafted-thumbs|avatars/uploads|avatars/conjured)/',
  'avatars/gallery/thumbs/conj_',
  '(?:avatars|audio)/[^/]+$',
  'thumbs/(?!av_)[^/]+$',
].join('|') + ')', 'i')

const SHIPPED: ReadonlySet<string> = new Set([
  ...['moksha-1-clyde', 'moksha-2-drew', 'moksha-3-paul'].map(n => `/audio/${n}.mp3`),
  ...['conj_mm6nig1zk5eo', 'conj_mm3uhazzrh34', 'conj_mn6ogn4ae05j'].map(n => `/conjured/${n}_thumb.jpg`),
  ...[
    'img_mmwq8v7o7suj.jpg', 'img_mmwq8v7o7suj_tile.jpg', 'img_mmws4if4gn6w.png', 'img_mmws4if4gn6w_tile.jpg',
    'img_mnb5wl7tfog1.jpg', 'img_mnb5wl7tfog1_tile.jpg', 'img_mpofgsazdcrr.png', 'img_mpogfnf984ie.jpg',
    'img_mpogk6cek7m0.png', 'img_mpogyvugxdxx.png', 'rookie-lore-first-gate.jpg', 'rookie-lore-merlin-lantern.jpg',
    'rookie-lore-openclaw-signal.jpg', 'rookie-lore-portal-zero.jpg', 'rookie-lore-shared-world.jpg',
  ].map(n => `/generated-images/${n}`),
  ...[
    'aud-1775079059280-gsg0ii.mp3', 'img-1774472522211-1c0n8i.png', 'img-1774472696082-wxwosu.png',
    'img-1774533114768-9kv3c5.png', 'img-1774534031418-exj476.jpg', 'img-1774534031443-2cm5s2.jpg',
    'img-1774537876416-cl11uv.jpg', 'img-1774539769598-lqb9dv.png', 'img-1774539884358-gufa5a.jpg',
    'vid-1774486478716-pxqyic.mp4', 'vid-1774536499903-3lr18z.mp4', 'vid-1774545365239-yhgait.mp4',
  ].map(n => `/images/${n}`),
  // Zen Workshop ships these six thumbnails in the demo.
  '/crafted-thumbs/crafted-mcp-1794212831037-7q2u.jpg',
  '/crafted-thumbs/crafted-mcp-1794212831219-qqak.jpg',
  '/crafted-thumbs/crafted-mcp-1794212958514-8u9j.jpg',
  '/crafted-thumbs/crafted-mcp-1794213656942-zwzn.jpg',
  '/crafted-thumbs/crafted-mcp-1794213657042-xu7n.jpg',
  '/crafted-thumbs/crafted-mcp-1794928682946-atuj.jpg',
  '/media-library/audio/nightingale-evening.mp3',
  ...['context-is-consciousness', 'gemini-or-chatgpt', 'mo-sri-memeothy-steinberger', 'pihkal'].map(n => `/media-library/video/${n}.mp4`),
])

/** A path of a file that is on this PC only. */
export const isOwnFile = (path: string): boolean => OWN.test(path) && !SHIPPED.has(path)

/** A picture, video or sound every visitor can load: a file the Oasis ships, and no address of any kind. */
export const goesOnline = (url: string): boolean => isSafeStaticPath(url) && !isOwnFile(url)

const TEXT = new Set(['text', 'name', 'label', 'title', 'description', 'caption'])

function strip(value: unknown): void {
  if (!value || typeof value !== 'object') return
  if (Array.isArray(value)) {
    for (let i = value.length - 1; i >= 0; i--) {
      if (typeof value[i] === 'string' && isOwnFile(value[i])) value.splice(i, 1)
      else strip(value[i])
    }
    return
  }
  const o = value as Record<string, unknown>
  for (const key of Object.keys(o)) {
    const v = o[key]
    if (typeof v === 'string' && isOwnFile(v)) {
      if (TEXT.has(key)) o[key] = ''
      else delete o[key]
    } else strip(v)
  }
}

/** Takes the paths of own files out of a world that is already a copy. The placements stay, so models can be attached. */
export function withoutOwnFiles<T extends Record<string, unknown>>(copy: T): T {
  strip(copy)
  return copy
}

/** A picture, video or sound is named after its file or the words it was made with, so what stays here loses its name too. */
export function withPlainNames(placements: unknown): unknown {
  if (!Array.isArray(placements)) return placements
  return placements.map((p: unknown) => {
    if (!p || typeof p !== 'object') return p
    const { glbPath, imageUrl, videoUrl, audioUrl } = p as Record<string, unknown>
    const stays = (v: unknown) => typeof v === 'string' && v !== '' && !goesOnline(v)
    if (stays(videoUrl)) return { ...p, name: 'Video' }
    if (stays(imageUrl)) return { ...p, name: 'Picture' }
    return stays(audioUrl) && !glbPath ? { ...p, name: 'Sound' } : p
  })
}
