// Files going into and out of the media library, for every button that does it (the Media windows, the Wizard Console, the
// build palette). Each gives back the lines a player should read; an empty list means all went well. Three of these buttons
// used to ignore the answer: a photo too big for the upload, or a delete that failed, looked like a button that does nothing.

import { fileMatchesUploadKind, uploadMediaFile, type UploadKind } from './visitor-upload'

const KINDS: readonly UploadKind[] = ['picture', 'video', 'sound']

export async function uploadToLibrary(files: readonly File[], worldId: string | null, upload = uploadMediaFile): Promise<string[]> {
  const lines: string[] = []
  for (const file of files) {
    const kind = KINDS.find(k => fileMatchesUploadKind(file, k))
    if (!kind) { lines.push(`${file.name}: only pictures, videos and sounds go into the library.`); continue }
    const up = await upload(file, { kind, worldId })
    if (!up.ok) lines.push(`${file.name}: ${up.line}`)
  }
  return lines
}

export async function deleteFromLibrary(url: string, name: string): Promise<string[]> {
  try {
    const res = await fetch('/api/media/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) })
    if (res.ok) return []
    const why = await res.json().then((body: { error?: string }) => body?.error).catch(() => null)
    return [`${name} was not deleted: ${why || `the Oasis answered ${res.status}`}.`]
  } catch {
    return [`${name} was not deleted: no connection to the Oasis.`]
  }
}
