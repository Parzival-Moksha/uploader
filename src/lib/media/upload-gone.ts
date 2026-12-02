'use client'
// A visitor's upload removed on the insights page (the Innkeeper's Remove: /u/<id> answers 404 for everyone at once):
// its object in the world draws nothing, no error box, no spinner, its loudspeaker gone with it (the Innkeeper, 1 Dec:
// then one click is enough). Each such object asks its address once when it is drawn and again every minute.

import { useEffect, useState } from 'react'

const UPLOAD_PATH = /^\/u\/[A-Za-z0-9_-]{24,64}$/
export const UPLOAD_RECHECK_MS = 60_000

/** An address of a visitor's upload on the deployed Oasis (scripts/demo/uploads.mjs serves them at /u/<id>). */
export function isVisitorUpload(url: unknown): url is string {
  return typeof url === 'string' && UPLOAD_PATH.test(url)
}

/** Gone: the server says 404 or 410. A network blink is not gone. */
export async function uploadGone(url: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  try {
    const res = await fetcher(url, { method: 'HEAD', cache: 'no-store' })
    return res.status === 404 || res.status === 410
  } catch {
    return false
  }
}

// One check per address per page, shared by every object that shows it (Merge Goat: a thousand copies of one upload
// were a thousand HEADs a minute per viewer): answered from here for a minute, one request at a time.
const shared = new Map<string, { gone: boolean; at: number; pending: Promise<boolean> | null }>()

/** Gone? Asked at most once a minute per address on this page, whatever number of objects ask. */
export function uploadGoneShared(url: string, now = Date.now(), fetcher: typeof fetch = fetch): Promise<boolean> {
  const seen = shared.get(url)
  if (seen?.pending) return seen.pending
  if (seen && now - seen.at < UPLOAD_RECHECK_MS) return Promise.resolve(seen.gone)
  const pending = uploadGone(url, fetcher).then(gone => {
    shared.set(url, { gone, at: Date.now(), pending: null })
    return gone
  })
  shared.set(url, { gone: seen?.gone ?? false, at: seen?.at ?? 0, pending })
  return pending
}

/** Tests only. */
export function resetUploadGoneShared(): void {
  shared.clear()
}

/** True once any of these addresses (the upload ones) answers gone; rechecked every minute while drawn. */
export function useUploadGone(urls: Array<string | null | undefined>): boolean {
  const uploads = urls.filter(isVisitorUpload)
  const key = uploads.join('|')
  const [gone, setGone] = useState(false)
  useEffect(() => {
    if (!key) return
    let live = true
    const check = async () => {
      for (const url of key.split('|')) {
        if (await uploadGoneShared(url)) { if (live) setGone(true); return }
      }
    }
    void check()
    const timer = setInterval(() => { void check() }, UPLOAD_RECHECK_MS)
    return () => { live = false; clearInterval(timer) }
  }, [key])
  return gone
}
