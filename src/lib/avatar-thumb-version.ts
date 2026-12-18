/**
 * Version query appended to shipped avatar thumbnail URLs (`/avatars/gallery/thumbs/*.jpg` and
 * `/thumbs/catalog/av_*.webp`), which `next.config.mjs` serves with a 1-year `immutable` cache header.
 * Bump whenever shipped avatar thumbnails are re-rendered so returning browsers and VR headsets fetch them.
 */
export const AVATAR_THUMB_STYLE = 3

export function withAvatarThumbVersion(url: string): string {
  const clean = url.split('?')[0]
  return `${clean}?v=${AVATAR_THUMB_STYLE}`
}
