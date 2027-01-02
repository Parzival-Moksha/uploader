'use client'
// One way up for a picture, video or sound from the page (the Media spell's upload, Record your mic): on his own Oasis
// the form post to /api/media/upload as always; on the deployed Oasis the file's bytes to the doorman's
// /api/demo/upload (scripts/demo/uploads.mjs: the bytes decide what it is; served back from /u/<id>), and only while
// its switch is on (the owner, 1 Dec 23:30: visitors may upload; the Innkeeper's switch, off at deploy).

import { isHostedBuild } from '../hosted-build'
import { pictureThatFits } from '../shrink-picture'
import { DEMO_PICTURE_MAX_BYTES, UPLOAD_MAX_BYTES, UPLOAD_PIECE_BYTES, uploadMaxBytes, uploadMaxMb } from './upload-limits'

export type UploadKind = 'picture' | 'video' | 'sound'
const HOSTED = isHostedBuild()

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
export async function uploadMediaFile(file: File, opts: { kind: UploadKind; take?: boolean; worldId?: string | null; signal?: AbortSignal }): Promise<{ ok: true; url: string; name: string } | { ok: false; line: string }> {
  try {
    // A phone photo is bigger than either door takes: it goes up smaller instead of being refused. One that fits goes as it is.
    const sent = opts.kind === 'picture' ? await pictureThatFits(file, HOSTED ? DEMO_PICTURE_MAX_BYTES : UPLOAD_MAX_BYTES.image) : file
    if (HOSTED) {
      const res = await fetch('/api/demo/upload', {
        method: 'POST',
        body: sent,
        signal: opts.signal,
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
    if (opts.kind === 'video' && file.size > UPLOAD_PIECE_BYTES) return await videoInPieces(file, opts.signal)
    const form = new FormData()
    form.append('file', sent)
    const res = await fetch('/api/media/upload', { method: 'POST', body: form, signal: opts.signal })
    const data = await res.json().catch(() => ({})) as { url?: string; name?: string; error?: string }
    if (!res.ok || !data.url) return { ok: false, line: data.error || 'Upload failed' }
    return { ok: true, url: data.url, name: data.name || file.name }
  } catch {
    return { ok: false, line: 'Upload failed' }
  }
}

/** A big video on his own Oasis: piece after piece, each put behind the last on the disk. */
async function videoInPieces(file: File, signal?: AbortSignal): Promise<{ ok: true; url: string; name: string } | { ok: false; line: string }> {
  if (file.size > uploadMaxBytes('video')) return { ok: false, line: `${file.name} is ${Math.round(file.size / 1024 / 1024)} MB. A video can be up to ${uploadMaxMb('video')} MB.` }
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
  for (let at = 0; at < file.size; at += UPLOAD_PIECE_BYTES) {
    const res = await fetch('/api/media/upload/part', {
      method: 'POST',
      body: file.slice(at, at + UPLOAD_PIECE_BYTES),
      signal,
      headers: { 'content-type': 'application/octet-stream', 'x-upload-id': id, 'x-upload-at': String(at), 'x-upload-size': String(file.size), 'x-upload-name': encodeURIComponent(file.name) },
    })
    const data = await res.json().catch(() => ({})) as { url?: string; error?: string }
    if (!res.ok) return { ok: false, line: data.error || 'Upload failed' }
    if (data.url) return { ok: true, url: data.url, name: file.name }
  }
  return { ok: false, line: 'Upload failed' }
}

const KIND_EXTENSIONS: Record<UploadKind, readonly string[]> = {
  picture: ['.png', '.jpg', '.jpeg', '.webp', '.gif'],
  video: ['.mp4', '.webm', '.mov', '.m4v', '.ogv'],
  sound: ['.mp3', '.ogg', '.oga', '.opus', '.wav', '.flac', '.m4a', '.aac', '.webm'],
}
const KIND_MIME_PREFIX: Record<UploadKind, string> = { picture: 'image/', video: 'video/', sound: 'audio/' }

/**
 * A file picker's accept for this kind: its type and every name fileMatchesUploadKind takes, so the picker offers what
 * the upload takes (Merge Kid on 07a45697: Browse said audio/* only, and a phone greys out an .ogg it types otherwise).
 */
export function uploadAccept(kind: UploadKind): string {
  return [`${KIND_MIME_PREFIX[kind]}*`, ...KIND_EXTENSIONS[kind]].join(',')
}

/**
 * Whether a picked file is of this kind, by its declared type or else its name: a phone often hands an .ogg over as
 * application/ogg or with no type at all, and a type-only check refused it (the owner's playtest, 14 Dec).
 */
export function fileMatchesUploadKind(file: { name: string; type: string }, kind: UploadKind): boolean {
  if (file.type.startsWith(KIND_MIME_PREFIX[kind])) return true
  if (file.type && !/^application\/(ogg|octet-stream)$/i.test(file.type)) return false
  const dot = file.name.lastIndexOf('.')
  return dot >= 0 && KIND_EXTENSIONS[kind].includes(file.name.slice(dot).toLowerCase())
}
