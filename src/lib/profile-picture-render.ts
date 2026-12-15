// The profile picture's two sizes (the round thumb and the wide one), made from a visitor's file.
// Merge Goat, 13 Dec: on the public demo this runs on a stranger's file, and sharp's own pixel limit (~268 MP) lets a
// few hundred KB of one-colour PNG decode to about 1 GB on the small host. The limit here is 40 MP (about 6300 x 6300),
// far past any phone photo; the header is read first, so an oversized picture is refused before it is decoded.

import sharp from 'sharp'

export const PROFILE_PICTURE_MAX_PIXELS = 40_000_000
const THUMB_SIZE = 96
const WIDE_MAX_WIDTH = 640
const WIDE_MAX_HEIGHT = 360

export class PictureTooLargeError extends Error {
  constructor() { super('Picture too large') }
}

/** Both sizes, as WebP. Throws PictureTooLargeError past the pixel limit, any other error for a file that is not a picture. */
export async function renderProfilePicture(buffer: Buffer): Promise<{ thumb: Buffer; wide: Buffer }> {
  const image = sharp(buffer, { animated: false, limitInputPixels: PROFILE_PICTURE_MAX_PIXELS })
  const meta = await image.metadata().catch(() => null)
  if (meta?.width && meta?.height && meta.width * meta.height > PROFILE_PICTURE_MAX_PIXELS) throw new PictureTooLargeError()
  try {
    const turned = image.rotate()
    const thumb = await turned.clone().resize(THUMB_SIZE, THUMB_SIZE, { fit: 'cover', position: 'attention' }).webp({ quality: 68 }).toBuffer()
    const wide = await turned.clone().resize(WIDE_MAX_WIDTH, WIDE_MAX_HEIGHT, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 88 }).toBuffer()
    return { thumb, wide }
  } catch (err) {
    if (err instanceof Error && /pixel limit/i.test(err.message)) throw new PictureTooLargeError()
    throw err
  }
}
