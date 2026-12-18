// ░▒▓ CATALOG THUMBNAILS ▓▒░
// Every placeable object in the catalog ships its own picture (the owner, 28 Nov: "We need thumbnails for every
// single object"): public/thumbs/catalog/<id>.webp, rendered once off-screen by scripts/render-catalog-thumbs.mjs,
// listed in data/catalog-thumbs.json. They ship with the package and the deployed Oasis (both made from git).
// An object with no shipped picture (one a user added to the library) keeps the picture this browser renders for it:
// public/thumbs/<id>.jpg (useUnifiedThumbnailQueue). The test catalog-thumbs.test.ts fails when one is missing.

import shipped from '../../data/catalog-thumbs.json'
import { withAvatarThumbVersion } from './avatar-thumb-version'

const SHIPPED = new Set<string>(((shipped as { ids?: string[] }).ids) || [])

/** True when the catalog object has a picture that ships (not one this browser has to render). */
export function hasShippedCatalogThumb(id: string): boolean {
  return SHIPPED.has(id)
}

/** The picture of a catalog object: the shipped one, or the one rendered in this browser. */
export function catalogThumbUrl(id: string): string {
  const base = SHIPPED.has(id) ? `/thumbs/catalog/${id}.webp` : `/thumbs/${id}.jpg`
  return id.startsWith('av_') ? withAvatarThumbVersion(base) : base
}

export function shippedCatalogThumbIds(): string[] {
  return [...SHIPPED]
}
