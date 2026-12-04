'use client'
// One way up for a picture, video or sound from the page (the Media spell's upload, Record your mic): on his own Oasis
// the form post to /api/media/upload as always; on the deployed Oasis the file's bytes to the doorman's
// /api/demo/upload (scripts/demo/uploads.mjs: the bytes decide what it is; served back from /u/<id>), and only while
// its switch is on (the owner, 1 Dec 23:30: visitors may upload; the Innkeeper's switch, off at deploy).

export type UploadKind = 'picture' | 'video' | 'sound'
const HOSTED = process.env.NEXT_PUBLIC_OASIS_MODE === 'hosted'

export interface UploadsHere { open: boolean; maxTakeSeconds: number | null }

/** Whether this Oasis takes uploads now (always on his own; the doorman's switch on the deployed one). */
export async function uploadsHere(): Promise<UploadsHere> {
  if (!HOSTED) return { open: true, maxTakeSeconds: null }
  try {
    const res = await fetch('/api/demo/upload/status', { cache: 'no-store' })
    const data = await res.json() as { open?: boolean; maxTakeSeconds?: number }
    return { open: Boolean(data.open), maxTakeSeconds: typeof data.maxTakeSeconds === 'number' ? data.maxTakeSeconds : 20 }
  } catch {
    return { open: false, maxTakeSeconds: 20 }
  }
}

/** Up it goes: the address to place, or the one plain line why not (the server's own words when it gave them). */
export async function uploadMediaFile(file: File, opts: { kind: UploadKind; take?: boolean; worldId?: string | null }): Promise<{ ok: true; url: string; name: string } | { ok: false; line: string }> {
  try {
    if (HOSTED) {
      const res = await fetch('/api/demo/upload', {
        method: 'POST',
        body: file,
        headers: {
          'x-upload-kind': opts.kind,
          ...(opts.take ? { 'x-upload-take': '1' } : {}),
          ...(opts.worldId ? { 'x-world-id': opts.worldId } : {}),
        },
      })
      const data = await res.json().catch(() => ({})) as { url?: string; error?: string }
      if (!res.ok || !data.url) {
        // A refused upload, by kind, as one count (lib/demo-hits.ts; Anorak, 2 Dec 13:04): nginx's 413 included.
        const k = res.status === 413 ? 'too-large' : res.status === 415 || res.status === 400 ? 'wrong-type' : res.status === 429 ? 'over-limit' : 'other'
        if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('oasis:demo-hit', { detail: { e: 'upfail', fields: { k } } }))
        return { ok: false, line: data.error || `Upload failed (HTTP ${res.status}).` }
      }
      return { ok: true, url: data.url, name: file.name }
    }
    const form = new FormData()
    form.append('file', file)
    const res = await fetch('/api/media/upload', { method: 'POST', body: form })
    const data = await res.json().catch(() => ({})) as { url?: string; name?: string; error?: string }
    if (!res.ok || !data.url) return { ok: false, line: data.error || 'Upload failed' }
    return { ok: true, url: data.url, name: data.name || file.name }
  } catch {
    return { ok: false, line: 'Upload failed' }
  }
}
