'use client'
// /powerpoint front door (Architect, 13 Dec 2026): give it a PDF of slides, pick a look, get a 3D gallery and its link.
// The PDF is drawn into pictures IN THE BROWSER (vendored pdf.js, /vendor/pdfjs); only small JPEGs are uploaded, one per
// request (/api/slides/upload), then /api/slides/create builds the world. The server never opens the PDF.

import { useEffect, useRef, useState } from 'react'

import { MAX_SLIDES, leftOutMessage, planPick } from '@/lib/powerpoint-pick'
import { keepNote } from '@/lib/slide-retention'
import { LayoutPreview } from './LayoutPreview'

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

const STYLES: Array<{ id: Style; title: string; text: string }> = [
  { id: 'boards', title: 'Standing boards', text: 'Framed boards on wooden legs, on the ground, in daylight.' },
  { id: 'stars', title: 'Starry sky', text: 'Slides float in a night sky over a small glowing platform.' },
]

const INK = '#f5f6ff'
const MUTED = '#a9accb'
const FAINT = '#7a7d9f'
const FONT = '"Inter", "Segoe UI Variable Display", "Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif'

/** The page's own rules: the responsive grids, the hover lift, the focus ring (inline styles cannot say any of these). */
const PAGE_CSS = `
.pp-grid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
.pp-grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
@media(max-width:700px){.pp-grid3{grid-template-columns:minmax(0,1fr)}.pp-grid2{grid-template-columns:minmax(0,1fr)}}
.pp-card{position:relative;display:block;padding:10px 10px 14px;border-radius:16px;cursor:pointer;background:rgba(18,17,44,.72);border:1.5px solid rgba(124,128,196,.28);transition:transform .16s ease,border-color .16s ease,box-shadow .16s ease,background .16s ease}
.pp-card:hover{transform:translateY(-3px);border-color:rgba(125,211,252,.6)}
.pp-card[data-on]{background:rgba(27,24,66,.92);border-color:#38bdf8;box-shadow:0 0 0 1px rgba(56,189,248,.5),0 12px 40px -12px rgba(56,189,248,.45)}
.pp-card:focus-within{outline:2px solid #a5f3fc;outline-offset:2px}
.pp-card input{position:absolute;opacity:0;pointer-events:none}
.pp-drop:hover:not(:disabled){border-color:#38bdf8}
.pp-build:hover:not(:disabled){filter:brightness(1.08)}
@media(prefers-reduced-motion:reduce){.pp-card{transition:none}.pp-card:hover{transform:none}}
`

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

  const sectionHead = (n: string, title: string, hint?: string) => (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, margin: '34px 0 14px' }}>
      <span style={{ fontSize: 12, fontWeight: 800, letterSpacing: 2, color: '#0b0a1a', background: 'linear-gradient(90deg,#22d3ee,#a78bfa)', borderRadius: 999, padding: '3px 10px' }}>{n}</span>
      <h2 style={{ margin: 0, fontSize: 21, fontWeight: 700, letterSpacing: -0.2 }}>{title}</h2>
      {hint ? <span style={{ color: FAINT, fontSize: 14 }}>{hint}</span> : null}
    </div>
  )

  const optionCard = (name: 'style' | 'layout', value: string, on: boolean, change: () => void, title: string, text: string, preview: React.ReactNode) => (
    <label className="pp-card" data-on={on ? '1' : undefined} key={value}>
      <input type="radio" name={name} value={value} checked={on} onChange={change} />
      <div style={{ overflow: 'hidden', borderRadius: 11, border: '1px solid rgba(255,255,255,0.08)' }}>{preview}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '12px 4px 0' }}>
        <span aria-hidden style={{ width: 16, height: 16, borderRadius: '50%', flex: 'none', border: `2px solid ${on ? '#38bdf8' : '#5b5f93'}`, background: on ? 'radial-gradient(circle,#38bdf8 0 45%,transparent 50%)' : 'transparent' }} />
        <b style={{ fontSize: 16, letterSpacing: -0.1 }}>{title}</b>
      </div>
      <div style={{ color: MUTED, fontSize: 14, lineHeight: 1.4, margin: '4px 4px 0 28px' }}>{text}</div>
    </label>
  )

  return (
    <main style={{
      position: 'fixed', inset: 0, overflowY: 'auto', overflowX: 'hidden', color: INK, fontFamily: FONT, padding: '56px 20px 64px',
      background: [
        'radial-gradient(900px 520px at 12% -8%, rgba(99,102,241,.38), transparent 62%)',
        'radial-gradient(760px 480px at 92% 6%, rgba(34,211,238,.20), transparent 60%)',
        'linear-gradient(rgba(148,163,255,.045) 1px, transparent 1px) 0 0 / 44px 44px',
        'linear-gradient(90deg, rgba(148,163,255,.045) 1px, transparent 1px) 0 0 / 44px 44px',
        'linear-gradient(180deg, #0a0a1c 0%, #070716 60%, #04040c 100%)',
      ].join(', '),
    }}>
      <style>{PAGE_CSS}</style>
      <div style={{ width: '100%', maxWidth: 880, margin: '0 auto', position: 'relative' }}>
        <div style={{ display: 'inline-block', fontSize: 12, fontWeight: 700, letterSpacing: 3.5, color: '#7dd3fc', border: '1px solid rgba(125,211,252,.35)', borderRadius: 999, padding: '6px 14px', marginBottom: 18, background: 'rgba(14,30,60,.5)' }}>SLIDES, WALKABLE</div>
        <h1 style={{ fontSize: 'clamp(38px, 7.2vw, 66px)', lineHeight: 1.02, margin: '0 0 16px', fontWeight: 800, letterSpacing: -1.4, textWrap: 'balance' } as React.CSSProperties}>
          Walk through your{' '}
          <span style={{ background: 'linear-gradient(90deg,#22d3ee 0%,#a78bfa 60%,#f0abfc 100%)', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}>presentation.</span>
        </h1>
        <p style={{ color: MUTED, fontSize: 19, lineHeight: 1.55, margin: 0, maxWidth: 640 }}>
          Give it a PDF of your slides, or a handful of photos. They hang in a 3D gallery around you: stroll along them, or press <kbd style={{ fontFamily: 'inherit', fontSize: 14, fontWeight: 700, color: INK, background: 'rgba(255,255,255,.1)', border: '1px solid rgba(255,255,255,.22)', borderRadius: 6, padding: '1px 7px' }}>PageDown</kbd> to step from slide to slide.
        </p>
        <form onSubmit={make}>
          {sectionHead('1', 'Your slides')}
          <input ref={input} type="file" multiple accept="application/pdf,.pdf,image/*" hidden onChange={event => { pick(Array.from(event.target.files || [])); event.target.value = '' }} />
          <button type="button" className="pp-drop" onClick={() => input.current?.click()} disabled={busy}
            onDragOver={event => { event.preventDefault(); if (!busy) setOver(true) }}
            onDragLeave={() => setOver(false)}
            onDrop={event => { event.preventDefault(); setOver(false); if (!busy) pick(Array.from(event.dataTransfer.files || [])) }}
            style={{ width: '100%', padding: '30px 18px', fontFamily: 'inherit', fontSize: 17, fontWeight: 600, color: INK, background: over ? 'rgba(27,24,66,.95)' : 'rgba(18,17,44,.6)', border: `2px dashed ${over ? '#38bdf8' : 'rgba(124,128,196,.5)'}`, borderRadius: 16, cursor: 'pointer', transition: 'border-color .16s ease, background .16s ease' }}>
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

          {sectionHead('2', 'The look', 'day or night')}
          <div className="pp-grid2" role="radiogroup" aria-label="Look">
            {STYLES.map(option => optionCard('style', option.id, style === option.id, () => setStyle(option.id), option.title, option.text, <LayoutPreview layout={layout} style={option.id} />))}
          </div>

          {sectionHead('3', 'The route', 'how the slides stand')}
          <div className="pp-grid3" role="radiogroup" aria-label="Layout">
            {LAYOUTS.map(option => optionCard('layout', option.id, layout === option.id, () => setLayout(option.id), option.title, option.text, <LayoutPreview layout={option.id} style={style} />))}
          </div>

          <button type="submit" className="pp-build" disabled={busy || (!file && photos.length === 0)}
            style={{ width: '100%', marginTop: 30, padding: '19px', fontFamily: 'inherit', fontSize: 19, fontWeight: 800, letterSpacing: -0.1, color: '#0b0a1a', background: busy ? '#7dd3fc' : 'linear-gradient(90deg,#22d3ee,#a78bfa)', border: 0, borderRadius: 14, cursor: busy ? 'wait' : 'pointer', opacity: file || photos.length > 0 ? 1 : 0.5, boxShadow: file || photos.length > 0 ? '0 14px 40px -14px rgba(99,102,241,.8)' : 'none' }}>
            {busy ? progress || 'Working...' : photos.length > 0 ? 'Build my 3D photo gallery' : 'Build my 3D gallery'}
          </button>
          {busy ? (
            <button type="button" onClick={() => stopper.current?.abort(new Stopped())}
              style={{ width: '100%', marginTop: 10, padding: '12px', fontFamily: 'inherit', fontSize: 15, color: '#fda4af', background: 'transparent', border: '1px solid #7f1d3a', borderRadius: 12, cursor: 'pointer' }}>
              Stop
            </button>
          ) : null}
        </form>
        {error ? <p role="alert" style={{ color: '#fda4af', marginTop: 16 }}>{error}</p> : null}
        {made ? (
          <div style={{ marginTop: 24, padding: 20, background: 'rgba(18,17,44,.85)', border: '1px solid #34d399', borderRadius: 16 }}>
            <div style={{ fontWeight: 700, fontSize: 19 }}>{made.worldName}</div>
            <div style={{ color: MUTED, margin: '4px 0 14px' }}>{made.slideCount} slide{made.slideCount === 1 ? '' : 's'} hung. Share the link or the code.</div>
            <a href={made.worldUrl} style={{ display: 'block', textAlign: 'center', padding: '14px', fontSize: 17, fontWeight: 700, color: '#0b0a1a', background: '#34d399', borderRadius: 12, textDecoration: 'none' }}>Walk in</a>
            <div style={{ marginTop: 12, wordBreak: 'break-all', fontSize: 14, color: '#7dd3fc' }}>{made.worldUrl}</div>
            {made.qrUrl ? <img src={made.qrUrl} alt="QR code for the gallery" width={160} height={160} style={{ display: 'block', marginTop: 12, borderRadius: 8, background: '#fff' }} /> : null}
          </div>
        ) : null}
        <p style={{ color: FAINT, fontSize: 14, marginTop: 34 }}>
          Have a .pptx or Google Slides? File → Export as PDF and drop it here. Up to {MAX_SLIDES} slides. Works on desktop and phone.
        </p>
        <p style={{ color: FAINT, fontSize: 13, lineHeight: 1.55, marginTop: 8 }}>
          Privacy: your PDF is drawn into pictures in your own browser and never sent. Only those slide pictures are kept on our server, as an unlisted world. {keepNote(keepMs)}{' '}
          If you stop before the world is built, those pictures are not shown to anyone after 3 hours and are deleted by a cleanup that runs while the site is in use. Anyone with the link can see the slides, so leave out anything private. No accounts. The QR picture is drawn by api.qrserver.com, which sees your world link.
        </p>
      </div>
    </main>
  )
}
