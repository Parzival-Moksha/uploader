'use client'
// /powerpoint front door (Architect, 13 Dec 2026): give it a PDF of slides, pick a look, get a 3D gallery and its link.
// The PDF is drawn into pictures IN THE BROWSER (vendored pdf.js, /vendor/pdfjs); only small JPEGs are uploaded, one per
// request (/api/slides/upload), then /api/slides/create builds the world. The server never opens the PDF.

import { useEffect, useRef, useState } from 'react'

import { MAX_SLIDES, leftOutMessage, planPick } from '@/lib/powerpoint-pick'
import { keepNote } from '@/lib/slide-retention'

type Style = 'boards' | 'stars'
type Layout = 'circle' | 'alley' | 'zigzag'
/** One picked photo: its thumbnail and where it stands in the upload. */
type Photo = { id: string; file: File; thumb: string; state: 'ready' | 'working' | 'done' | 'failed' }
type Made = { worldUrl: string; qrUrl?: string; worldName: string; slideCount: number }

const MAX_JPEG_BYTES = 1_800_000

const LAYOUTS: Array<{ id: Layout; title: string; text: string }> = [
  { id: 'circle', title: 'Hemisphere Circle', text: 'A curved amphitheatre around you.' },
  { id: 'alley', title: 'Arched Alley', text: 'A straight corridor, slides on both walls.' },
  { id: 'zigzag', title: '45\u00b0 Zig-Zag Gallery', text: 'A museum walk: left 45\u00b0, right 45\u00b0, left...' },
]

type PdfPage = { getViewport(o: { scale: number }): { width: number; height: number }; render(o: { canvasContext: CanvasRenderingContext2D; viewport: unknown }): { promise: Promise<void> }; cleanup(): void }
type PdfDoc = { numPages: number; getPage(n: number): Promise<PdfPage>; destroy(): Promise<void> }
type PdfLoad = { promise: Promise<PdfDoc>; destroy(): Promise<void> }
type PdfJs = { GlobalWorkerOptions: { workerSrc: string }; getDocument(o: Record<string, unknown>): PdfLoad }

const UPLOAD_TIMEOUT_MS = 60_000
const CREATE_TIMEOUT_MS = 45_000

class Stopped extends Error {}

/** One request whose deadline covers the answer's body too, and that the Stop button ends. Returns the status and the JSON (or null). */
async function boundedJson<T>(url: string, init: RequestInit, ms: number, stop: AbortController): Promise<{ status: number; ok: boolean; body: T | null }> {
  const timer = setTimeout(() => stop.abort(new Error('timeout')), ms)
  try {
    const response = await fetch(url, { ...init, credentials: 'same-origin', signal: stop.signal })
    // An abort (Stop or the deadline) while the body is still arriving must say so, not look like a bad answer.
    const body = await response.json().catch(() => { if (stop.signal.aborted) throw stopError(null, stop); return null }) as T | null
    return { status: response.status, ok: response.ok, body }
  } catch (caught) {
    throw stopError(caught, stop)
  } finally {
    clearTimeout(timer)
  }
}

function stopError(caught: unknown, stop: AbortController): unknown {
  if (!stop.signal.aborted) return caught
  const reason = (stop.signal as AbortSignal & { reason?: unknown }).reason
  return reason instanceof Error && reason.message === 'timeout'
    ? new Error('The server took too long. Press Build to carry on where it stopped.')
    : new Stopped('Stopped. Press Build to carry on where it stopped.')
}

/** Lets the Stop button end a wait on work that has no abort of its own (reading the PDF, drawing a page). */
function orStop<T>(work: Promise<T>, stop: AbortController): Promise<T> {
  if (stop.signal.aborted) return Promise.reject(stopError(null, stop))
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(stopError(null, stop))
    stop.signal.addEventListener('abort', onAbort, { once: true })
    work.then(
      value => { stop.signal.removeEventListener('abort', onAbort); resolve(value) },
      error => { stop.signal.removeEventListener('abort', onAbort); reject(error) },
    )
  })
}

async function pageToJpeg(page: PdfPage): Promise<Blob> {
  const base = page.getViewport({ scale: 1 })
  const scale = Math.min(4, 1600 / base.width, 1920 / base.height)
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(viewport.width))
  canvas.height = Math.max(1, Math.round(viewport.height))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('no canvas')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  await page.render({ canvasContext: context, viewport }).promise
  for (const quality of [0.86, 0.75, 0.62, 0.5]) {
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality))
    if (blob && blob.size <= MAX_JPEG_BYTES) return blob
  }
  throw new Error('a slide is too detailed to send')
}

/** A photo drawn into a slide-sized JPEG in the browser (the original never leaves the device). */
async function photoToJpeg(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    const scale = Math.min(1, 1600 / bitmap.width, 1920 / bitmap.height)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('no canvas')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    for (const quality of [0.86, 0.75, 0.62, 0.5]) {
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality))
      if (blob && blob.size <= MAX_JPEG_BYTES) return blob
    }
    throw new Error('a photo is too detailed to send')
  } finally {
    bitmap.close()
  }
}

export function PowerpointMaker({ keepMs = 0 }: { keepMs?: number }) {
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [style, setStyle] = useState<Style>('boards')
  const [layout, setLayout] = useState<Layout>('circle')
  const [photos, setPhotos] = useState<Photo[]>([])
  const photosRef = useRef<Photo[]>([])
  photosRef.current = photos
  useEffect(() => () => { photosRef.current.forEach(photo => URL.revokeObjectURL(photo.thumb)) }, [])
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [made, setMade] = useState<Made | null>(null)
  const [over, setOver] = useState(false)
  // The deck the server issued and how many slides already arrived, so a retry carries on instead of starting a new deck.
  const pending = useRef<{ key: string; deck: string; total: number; done: number } | null>(null)
  const stopper = useRef<AbortController | null>(null)

  function setPhotoState(id: string, state: Photo['state']) {
    setPhotos(list => list.map(photo => photo.id === id ? { ...photo, state } : photo))
  }

  function clearPhotos() {
    photosRef.current.forEach(photo => URL.revokeObjectURL(photo.thumb))
    setPhotos([])
  }

  function removePhoto(id: string) {
    if (busy) return
    pending.current = null
    const gone = photosRef.current.find(photo => photo.id === id)
    if (gone) URL.revokeObjectURL(gone.thumb)
    setPhotos(list => list.filter(photo => photo.id !== id))
  }

  /** The picker and the drop both end here: one PDF, or any number of photos (never both). planPick (lib/powerpoint-pick.ts) decides. */
  function pick(picked: File[]) {
    setError('')
    const plan = planPick(picked, { finished: made !== null, albumSize: photosRef.current.length })
    // A pick that is turned away changes nothing: the album, the finished link and the retry stay as they were.
    if (plan.kind === 'turned-away') return setError(plan.message)
    setMade(null)
    pending.current = null
    if (plan.kind === 'clear') { setFile(null); return clearPhotos() }
    if (plan.kind === 'pdf') { clearPhotos(); return setFile(plan.file) }
    if (plan.fresh) clearPhotos()
    setFile(null)
    // Built outside the updater: it must stay pure (StrictMode runs it twice, and the extra object URLs would never be revoked).
    const stamp = Date.now()
    const base = plan.fresh ? 0 : photosRef.current.length
    const added = plan.add.map((next, index): Photo => ({ id: `${stamp}-${base + index}-${next.name}`, file: next, thumb: URL.createObjectURL(next), state: 'ready' }))
    setPhotos(plan.fresh ? added : list => [...list, ...added])
    if (plan.skipped > 0) setError(leftOutMessage(plan.skipped))
  }

  async function make(event: React.FormEvent) {
    event.preventDefault()
    if ((!file && photos.length === 0) || busy) return
    setBusy(true)
    setError('')
    setMade(null)
    const stop = new AbortController()
    stopper.current = stop
    let doc: PdfDoc | null = null
    let load: PdfLoad | null = null
    try {
      const album = photos.slice(0, MAX_SLIDES)
      setProgress('Starting...')
      await boundedJson('/api/session/init', {}, CREATE_TIMEOUT_MS, stop)
      let total: number
      let key: string
      let slideBlob: (n: number) => Promise<Blob>
      let cleanName: string
      if (album.length > 0) {
        total = album.length
        key = album.map(photo => `${photo.file.name}:${photo.file.size}:${photo.file.lastModified}`).join('|')
        cleanName = 'Photo album'
        slideBlob = async n => { const photo = album[n - 1]; setPhotoState(photo.id, 'working'); return orStop(photoToJpeg(photo.file), stop) }
      } else {
        const pdfFile = file as File
        const moduleUrl: string = '/vendor/pdfjs/pdf.min.mjs'
        const pdfjs = await orStop(import(/* webpackIgnore: true */ moduleUrl), stop) as PdfJs
        pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs'
        const data = new Uint8Array(await orStop(pdfFile.arrayBuffer(), stop))
        load = pdfjs.getDocument({ data, isEvalSupported: false, enableXfa: false })
        // If Stop (or the deadline) wins while pdf.js is still opening the file, the document that arrives later is closed at once.
        void load.promise.then(opened => { if (stop.signal.aborted) void opened.destroy().catch(() => undefined) }, () => undefined)
        const opened = await orStop(load.promise, stop)
        doc = opened
        total = Math.min(opened.numPages, MAX_SLIDES)
        key = `${pdfFile.name}:${pdfFile.size}:${pdfFile.lastModified}`
        cleanName = pdfFile.name.replace(/\.pdf$/i, '')
        slideBlob = async n => {
          const page = await orStop(opened.getPage(n), stop)
          const blob = await orStop(pageToJpeg(page), stop)
          page.cleanup()
          return blob
        }
      }
      if (!pending.current || pending.current.key !== key || pending.current.total !== total) {
        setProgress('Getting a place for your slides...')
        const started = await boundedJson<{ ok?: boolean; message?: string; deck?: string }>('/api/slides/start', { method: 'POST' }, CREATE_TIMEOUT_MS, stop)
        const issued = started.body
        if (!started.ok || !issued?.ok || !issued.deck) throw new Error(issued?.message || 'Could not start. Try again.')
        pending.current = { key, deck: issued.deck, total, done: 0 }
      }
      // A retry carries on: what already arrived shows its tick, the rest start over.
      album.forEach((photo, index) => setPhotoState(photo.id, index < pending.current!.done ? 'done' : 'ready'))
      const deck = pending.current.deck
      for (let n = pending.current.done + 1; n <= total; n += 1) {
        setProgress(`Slide ${n} of ${total}${!album.length && doc && doc.numPages > total ? ` (first ${MAX_SLIDES} only)` : ''}...`)
        const photo = album[n - 1]
        try {
          const blob = await slideBlob(n)
          const response = await boundedJson<{ message?: string }>(`/api/slides/upload?deck=${deck}&n=${n}`, { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: blob }, UPLOAD_TIMEOUT_MS, stop)
          if (!response.ok) {
            if (response.status === 403 || response.status === 409) pending.current = null
            throw new Error(response.body?.message || `slide ${n} did not upload`)
          }
        } catch (caught) {
          if (photo) setPhotoState(photo.id, 'failed')
          throw caught
        }
        if (photo) setPhotoState(photo.id, 'done')
        pending.current.done = n
      }
      setProgress('Building the gallery...')
      const created = await boundedJson<{ ok?: boolean; message?: string; code?: string; worldUrl?: string; qrUrl?: string; worldName?: string; slideCount?: number }>('/api/slides/create', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ deck, count: total, style, layout, name: cleanName.slice(0, 80) }),
      }, CREATE_TIMEOUT_MS, stop)
      const result = created.body
      if (!created.ok || !result?.ok || !result.worldUrl) {
        // 'incomplete': some pictures are missing, send them all again into the same deck. 'invalid' (gone, not ours): start over.
        // Anything else (the builder failed, busy, a lost answer): keep the deck and retry only Create.
        if (result?.code === 'incomplete' && pending.current) pending.current.done = 0
        else if (result?.code === 'invalid') pending.current = null
        throw new Error(result?.message || 'Could not build the gallery. Press Build to try again.')
      }
      pending.current = null
      setMade({ worldUrl: result.worldUrl, qrUrl: result.qrUrl, worldName: result.worldName || 'Your presentation', slideCount: result.slideCount ?? total })
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : ''
      setError(/password|encrypt/i.test(message) ? 'That PDF is password protected. Export one without a password.' : message || 'Something went wrong. Try again.')
    } finally {
      if (doc) void doc.destroy().catch(() => undefined)
      else if (load) void load.destroy().catch(() => undefined)
      stopper.current = null
      setProgress('')
      setBusy(false)
    }
  }

  const card = (id: Style, title: string, text: string) => (
    <label style={{ display: 'block', padding: 14, borderRadius: 12, cursor: 'pointer', background: style === id ? '#1b1740' : '#12102a', border: `2px solid ${style === id ? '#38bdf8' : '#3b3566'}` }}>
      <input type="radio" name="style" value={id} checked={style === id} onChange={() => setStyle(id)} style={{ marginRight: 8 }} />
      <b>{title}</b>
      <div style={{ color: '#b4b3cc', fontSize: 14, marginTop: 4 }}>{text}</div>
    </label>
  )

  return (
    <main style={{ minHeight: '100dvh', background: 'radial-gradient(ellipse at 50% 0%, #2a1a5e 0%, #0b0a1a 55%, #05050a 100%)', color: '#f4f4fb', fontFamily: 'system-ui, sans-serif', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div style={{ width: '100%', maxWidth: 560 }}>
        <div style={{ fontSize: 12, letterSpacing: 4, color: '#38bdf8', marginBottom: 10 }}>SLIDES, WALKABLE</div>
        <h1 style={{ fontSize: 'clamp(30px, 7vw, 46px)', lineHeight: 1.05, margin: '0 0 12px', fontWeight: 700 }}>
          Walk through your presentation.
        </h1>
        <p style={{ color: '#b4b3cc', fontSize: 17, lineHeight: 1.5, margin: '0 0 24px' }}>
          Give it a PDF of your slides, or a handful of photos. They hang in a wide curve around you; stroll along them, or press PageDown to step from slide to slide.
        </p>
        <form onSubmit={make}>
          <input ref={input} type="file" multiple accept="application/pdf,.pdf,image/*" hidden onChange={event => { pick(Array.from(event.target.files || [])); event.target.value = '' }} />
          <button type="button" onClick={() => input.current?.click()} disabled={busy}
            onDragOver={event => { event.preventDefault(); if (!busy) setOver(true) }}
            onDragLeave={() => setOver(false)}
            onDrop={event => { event.preventDefault(); setOver(false); if (!busy) pick(Array.from(event.dataTransfer.files || [])) }}
            style={{ width: '100%', padding: '18px 16px', fontSize: 16, color: '#fff', background: over ? '#1b1740' : '#12102a', border: `2px dashed ${over ? '#38bdf8' : '#3b3566'}`, borderRadius: 12, cursor: 'pointer' }}>
            {file ? `${file.name} (${(file.size / 1048576).toFixed(1)} MB)` : photos.length > 0 ? `${photos.length} photo${photos.length === 1 ? '' : 's'} (add more, or drop them here)` : 'Choose a PDF or your photos (or drop them here)'}
          </button>
          {photos.length > 0 ? (
            <div data-photo-grid="" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 12 }}>
              {photos.map(photo => (
                <div key={photo.id} data-photo-state={photo.state} style={{ position: 'relative', width: 160, height: 120, borderRadius: 10, overflow: 'hidden', background: '#12102a', border: `2px solid ${photo.state === 'done' ? '#34d399' : photo.state === 'failed' ? '#f43f5e' : '#3b3566'}` }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photo.thumb} alt={photo.file.name} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                  {photo.state === 'working' ? (
                    <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 6, background: 'rgba(0,0,0,0.55)' }}>
                      <div style={{ width: '60%', height: '100%', background: '#22d3ee', animation: 'photobar 1.1s ease-in-out infinite alternate' }} />
                    </div>
                  ) : null}
                  {photo.state === 'done' ? (
                    <div aria-label="uploaded" style={{ position: 'absolute', right: 6, bottom: 6, width: 26, height: 26, borderRadius: '50%', background: '#34d399', color: '#04210f', fontWeight: 900, fontSize: 16, lineHeight: '26px', textAlign: 'center' }}>{'✓'}</div>
                  ) : null}
                  {photo.state === 'failed' ? (
                    <div aria-label="failed" style={{ position: 'absolute', right: 6, bottom: 6, width: 26, height: 26, borderRadius: '50%', background: '#f43f5e', color: '#fff', fontWeight: 900, fontSize: 16, lineHeight: '26px', textAlign: 'center' }}>!</div>
                  ) : null}
                  {!busy ? (
                    <button type="button" onClick={() => removePhoto(photo.id)} aria-label={`Remove ${photo.file.name}`} style={{ position: 'absolute', right: 4, top: 4, width: 24, height: 24, borderRadius: '50%', border: 0, background: 'rgba(0,0,0,0.6)', color: '#fff', cursor: 'pointer', lineHeight: '24px' }}>{'×'}</button>
                  ) : null}
                </div>
              ))}
              <style>{'@keyframes photobar{from{margin-left:0}to{margin-left:40%}}'}</style>
            </div>
          ) : null}
          <div style={{ display: 'grid', gap: 10, marginTop: 14 }}>
            {card('boards', 'Standing boards', 'Framed boards on wooden legs, on the ground, in daylight.')}
            {card('stars', 'Starry sky', 'Slides float in a night sky over a small glowing platform.')}
          </div>
          <div role="radiogroup" aria-label="Layout" style={{ display: 'grid', gap: 10, marginTop: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
            {LAYOUTS.map(option => (
              <label key={option.id} style={{ display: 'block', padding: 12, borderRadius: 12, cursor: 'pointer', background: layout === option.id ? '#1b1740' : '#12102a', border: `2px solid ${layout === option.id ? '#38bdf8' : '#3b3566'}` }}>
                <input type="radio" name="layout" value={option.id} checked={layout === option.id} onChange={() => setLayout(option.id)} style={{ marginRight: 8 }} />
                <b>{option.title}</b>
                <div style={{ color: '#b4b3cc', fontSize: 13, marginTop: 4 }}>{option.text}</div>
              </label>
            ))}
          </div>
          <button type="submit" disabled={busy || (!file && photos.length === 0)}
            style={{ width: '100%', marginTop: 14, padding: '16px', fontSize: 18, fontWeight: 700, color: '#0b0a1a', background: busy ? '#7dd3fc' : 'linear-gradient(90deg,#22d3ee,#a78bfa)', border: 0, borderRadius: 12, cursor: busy ? 'wait' : 'pointer', opacity: file || photos.length > 0 ? 1 : 0.55 }}>
            {busy ? progress || 'Working...' : photos.length > 0 ? 'Build my 3D photo gallery' : 'Build my 3D gallery'}
          </button>
          {busy ? (
            <button type="button" onClick={() => stopper.current?.abort(new Stopped())}
              style={{ width: '100%', marginTop: 10, padding: '12px', fontSize: 15, color: '#fda4af', background: 'transparent', border: '1px solid #7f1d3a', borderRadius: 12, cursor: 'pointer' }}>
              Stop
            </button>
          ) : null}
        </form>
        {error ? <p role="alert" style={{ color: '#fda4af', marginTop: 16 }}>{error}</p> : null}
        {made ? (
          <div style={{ marginTop: 24, padding: 18, background: '#12102a', border: '1px solid #34d399', borderRadius: 14 }}>
            <div style={{ fontWeight: 700, fontSize: 18 }}>{made.worldName}</div>
            <div style={{ color: '#b4b3cc', margin: '4px 0 14px' }}>{made.slideCount} slide{made.slideCount === 1 ? '' : 's'} hung. Share the link or the code.</div>
            <a href={made.worldUrl} style={{ display: 'block', textAlign: 'center', padding: '14px', fontSize: 17, fontWeight: 700, color: '#0b0a1a', background: '#34d399', borderRadius: 12, textDecoration: 'none' }}>Walk in</a>
            <div style={{ marginTop: 12, wordBreak: 'break-all', fontSize: 14, color: '#7dd3fc' }}>{made.worldUrl}</div>
            {made.qrUrl ? <img src={made.qrUrl} alt="QR code for the gallery" width={160} height={160} style={{ display: 'block', marginTop: 12, borderRadius: 8, background: '#fff' }} /> : null}
          </div>
        ) : null}
        <p style={{ color: '#6f6d8c', fontSize: 13, marginTop: 28 }}>
          Have a .pptx or Google Slides? File → Export as PDF and drop it here. Up to {MAX_SLIDES} slides. Works on desktop and phone.
        </p>
        <p style={{ color: '#6f6d8c', fontSize: 13, marginTop: 8 }}>
          Privacy: your PDF is drawn into pictures in your own browser and never sent. Only those slide pictures are kept on our server, as an unlisted world. {keepNote(keepMs)}
          If you stop before the world is built, those pictures are not shown to anyone after 3 hours and are deleted by a cleanup that runs while the site is in use. Anyone with the link can see the slides, so leave out anything private. No accounts. The QR picture is drawn by api.qrserver.com, which sees your world link.
        </p>
      </div>
    </main>
  )
}
