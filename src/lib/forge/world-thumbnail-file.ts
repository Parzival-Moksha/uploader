/**
 * Local PC world thumbnail contract (shared between browser cards, capture, and the local-only API route).
 * Stored only on this PC under `data/world-thumbs/<worldId>.jpg` (gitignored, never in `public/` or releases).
 */

export const SAFE_WORLD_THUMB_ID = /^[A-Za-z0-9_-]{1,128}$/
/** Comfortably fits both live postcard captures and 640x360 batch JPEGs while bounding disk usage. */
export const LOCAL_WORLD_THUMB_MAX_BYTES = 256 * 1024

export function isSafeWorldThumbId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_WORLD_THUMB_ID.test(value)
}

/** `version` changes when this page saved a new file, so a picture on screen is read again. */
export function localWorldThumbUrl(worldId: string, basePath = '', version = 0): string | null {
  if (!isSafeWorldThumbId(worldId)) return null
  return `${basePath}/api/worlds/${encodeURIComponent(worldId)}/thumbnail${version ? `?v=${version}` : ''}`
}

export function isJpegBytes(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
}

const JPEG_DATA_URL = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+=*)$/

/** Decodes a JPEG data URL into raw bytes, enforcing magic bytes and the size cap. */
export function decodeJpegDataUrl(dataUrl: unknown): Uint8Array | null {
  if (typeof dataUrl !== 'string') return null
  // Base64 expands bytes by 4/3; reject huge strings before decoding.
  if (dataUrl.length > Math.ceil((LOCAL_WORLD_THUMB_MAX_BYTES * 4) / 3) + 64) return null
  const match = JPEG_DATA_URL.exec(dataUrl)
  if (!match) return null
  const buf = Buffer.from(match[1], 'base64')
  if (buf.byteLength === 0 || buf.byteLength > LOCAL_WORLD_THUMB_MAX_BYTES) return null
  if (!isJpegBytes(buf)) return null
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
}
