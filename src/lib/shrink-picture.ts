// A picture made small enough to send before it leaves the browser. A phone photo is 3 to 6 MB; the deployed Oasis
// takes 2 MB a request (its doorman), and the server keeps a 96 px and a 640 px copy anyway (the owner, 13 Dec: his
// profile picture from the phone stayed on the letter). Browser only.

/** The size a w x h picture is drawn at so its longer side is at most `max` (never made bigger). */
export function shrunkSize(w: number, h: number, max: number): { w: number; h: number } {
  if (!(w > 0) || !(h > 0)) return { w: 0, h: 0 }
  const scale = Math.min(1, max / Math.max(w, h))
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) }
}

/** The picture as a JPEG whose longer side is at most `max`; a picture the browser cannot draw is sent as it is. */
export async function shrinkPicture(file: Blob, max = 1280): Promise<Blob> {
  let bitmap: ImageBitmap | null = null
  try {
    bitmap = await createImageBitmap(file)
    const size = shrunkSize(bitmap.width, bitmap.height, max)
    const canvas = document.createElement('canvas')
    canvas.width = size.w
    canvas.height = size.h
    const context = canvas.getContext('2d')
    if (!context) return file
    // A see-through picture on white, not black (JPEG has no transparency).
    context.fillStyle = '#fff'
    context.fillRect(0, 0, size.w, size.h)
    context.drawImage(bitmap, 0, 0, size.w, size.h)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.9))
    return blob && blob.size > 0 ? blob : file
  } catch {
    return file
  } finally {
    bitmap?.close()
  }
}

/** The deployed Oasis's door takes 2 MB a request; this leaves room for the form around the file. */
export const HOSTED_PICTURE_MAX_BYTES = 1.9 * 1024 * 1024
/** An install's own route takes up to 6 MB, as before. */
export const LOCAL_PICTURE_MAX_BYTES = 6 * 1024 * 1024

/**
 * What to do with a chosen picture before it is uploaded. An install sends it as it is (up to 6 MB). The deployed
 * Oasis sends one that already fits as it is (a transparent PNG stays a PNG; Merge Kid, 13 Dec) and makes only a
 * bigger one smaller first.
 */
export function pictureUploadPlan(size: number, hosted: boolean): 'as-is' | 'shrink' | 'too-big' {
  if (!hosted) return size > LOCAL_PICTURE_MAX_BYTES ? 'too-big' : 'as-is'
  return size > HOSTED_PICTURE_MAX_BYTES ? 'shrink' : 'as-is'
}
