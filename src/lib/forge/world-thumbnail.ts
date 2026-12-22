/** World metadata is untrusted. Only serve static, same-site raster artwork, under the Oasis base path. */
export function safeWorldThumbnail(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 384) return null
  return /^\/(?:world-thumbs|world-thumbnails|worlds|builder|images|generated-images|showcase|thumbs)\/(?:[\w-]+\/)*[\w-]+(?:\.[\w-]+)*\.(?:jpe?g|png|webp|avif)$/i.test(value) ? value : null
}
