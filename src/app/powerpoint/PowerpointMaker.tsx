'use client'
// Alive 3D Halliday PowerPoint Welcome & Studio Page (/powerpoint):
// Full-viewport live 3D Halliday cosmos backdrop + huge Upload / Drop Deck hero + 1-click Demo Deck
// + 5 live World Style Presets + collapsible Studio Controls (Alignment, Sky, Transitions, 2way.space Live Audience).
// PDF/photos are still rendered into JPEGs strictly in the browser; only slide JPEGs upload via /api/slides/upload.

import { useEffect, useRef, useState } from 'react'

import { openMadeDeck } from '@/lib/open-made-deck'
import { MAX_SLIDES, leftOutMessage, planPick } from '@/lib/powerpoint-pick'
import { keepNote } from '@/lib/slide-retention'
import { HallidayWelcomeScene } from './HallidayWelcomeScene'
import {
  AUDIENCE_SLIDE_KINDS,
  HALLIDAY_PRESETS,
  STUDIO_ALIGNMENTS,
  STUDIO_SKIES,
  STUDIO_TRANSITIONS,
  buildStudioCreatePayload,
  clampTransitionSec,
  createDefaultAudienceSlide,
  defaultDemoAudienceSlides,
  generateDemoDeckFiles,
  getAlignmentById,
  getPresetById,
  loadSavedStudioFormPrefs,
  saveStudioFormPrefs,
  validateAudienceSlide,
  type AppliedSlideStudio,
  type AudienceSlideDraft,
  type AudienceSlideKind,
  type HallidayPresetId,
  type StudioAlignmentId,
  type StudioDeckConfig,
  type StudioSkyId,
  type StudioTransitionId,
} from './studio-presets'

type Photo = { id: string; file: File; thumb: string; state: 'ready' | 'working' | 'done' | 'failed' }
type Made = {
  worldUrl: string
  qrUrl?: string
  worldName: string
  slideCount: number
  galleryStyle: 'boards' | 'stars'
  galleryLayout: 'circle' | 'alley' | 'zigzag'
  isDemo: boolean
  appliedStudio?: AppliedSlideStudio
}

const MAX_JPEG_BYTES = 1_800_000
const INK = '#f8f6ff'
const MUTED = '#b9bfd8'
const FAINT = '#868daa'
const FONT = '"Inter", "Segoe UI Variable Display", "Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif'

const PAGE_CSS = `
.pp-preset-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px}
.pp-chip-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(136px,1fr));gap:8px}
.pp-hero-actions{display:grid;grid-template-columns:minmax(0,1.45fr) minmax(0,1fr);gap:12px}
.pp-studio-cols{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
@media(max-width:860px){
  .pp-preset-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
  .pp-studio-cols{grid-template-columns:minmax(0,1fr)}
}
@media(max-width:640px){
  .pp-hero-actions{grid-template-columns:minmax(0,1fr)}
  .pp-preset-grid{grid-template-columns:minmax(0,1fr)}
}
.pp-glass{background:rgba(10,12,28,.42);backdrop-filter:blur(2px);-webkit-backdrop-filter:blur(2px);border:1px solid rgba(255,255,255,.14);box-shadow:0 24px 64px -24px rgba(0,0,0,.78)}
.pp-preset-btn{position:relative;text-align:left;padding:12px 12px 13px;border-radius:14px;cursor:pointer;color:${INK};background:rgba(12,14,32,.68);border:1.5px solid rgba(255,255,255,.14);transition:transform .16s ease,border-color .16s ease,box-shadow .16s ease,background .16s ease}
.pp-preset-btn:hover{transform:translateY(-2px);border-color:rgba(243,195,122,.65);background:rgba(18,22,48,.82)}
.pp-preset-btn[data-on="1"]{background:rgba(22,26,56,.90);border-color:var(--pp-accent,#f3c37a);box-shadow:0 0 0 1px var(--pp-accent,#f3c37a),0 14px 36px -14px rgba(243,195,122,.5)}
.pp-chip{text-align:left;padding:9px 11px;border-radius:11px;cursor:pointer;color:${INK};background:rgba(14,17,36,.64);border:1px solid rgba(255,255,255,.14);transition:border-color .14s ease,background .14s ease}
.pp-chip:hover{border-color:rgba(255,255,255,.35)}
.pp-chip[data-on="1"]{background:rgba(28,34,68,.92);border-color:var(--pp-accent,#f3c37a);box-shadow:0 0 0 1px var(--pp-accent,#f3c37a)}
.pp-drop-hero{transition:transform .18s ease,box-shadow .18s ease,border-color .18s ease,filter .18s ease}
.pp-drop-hero:hover:not(:disabled){transform:translateY(-2px);filter:brightness(1.06)}
.pp-demo-btn{transition:transform .16s ease,border-color .16s ease,background .16s ease}
.pp-demo-btn:hover:not(:disabled){transform:translateY(-2px);border-color:rgba(243,195,122,.72);background:rgba(243,195,122,.16)}
@media(prefers-reduced-motion:reduce){.pp-preset-btn,.pp-drop-hero,.pp-demo-btn{transition:none}.pp-preset-btn:hover,.pp-drop-hero:hover,.pp-demo-btn:hover{transform:none}}
`

type PdfPage = { getViewport(o: { scale: number }): { width: number; height: number }; render(o: { canvasContext: CanvasRenderingContext2D; viewport: unknown }): { promise: Promise<void> }; cleanup(): void }
type PdfDoc = { numPages: number; getPage(n: number): Promise<PdfPage>; destroy(): Promise<void> }
type PdfLoad = { promise: Promise<PdfDoc>; destroy(): Promise<void> }
type PdfJs = { GlobalWorkerOptions: { workerSrc: string }; getDocument(o: Record<string, unknown>): PdfLoad }

const UPLOAD_TIMEOUT_MS = 60_000
const CREATE_TIMEOUT_MS = 45_000

class Stopped extends Error {}

async function boundedJson<T>(url: string, init: RequestInit, ms: number, stop: AbortController): Promise<{ status: number; ok: boolean; body: T | null }> {
  const timer = setTimeout(() => stop.abort(new Error('timeout')), ms)
  try {
    const response = await fetch(url, { ...init, credentials: 'same-origin', signal: stop.signal })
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
    ? new Error('The server took too long. Press Launch to carry on where it stopped.')
    : new Stopped('Stopped. Press Launch to carry on where it stopped.')
}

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
  const [photos, setPhotos] = useState<Photo[]>([])
  const photosRef = useRef<Photo[]>([])
  photosRef.current = photos
  useEffect(() => () => { photosRef.current.forEach(photo => URL.revokeObjectURL(photo.thumb)) }, [])

  // Halliday Studio controls (IDs match Architect 40eefe7af + persisted via /api/slides/create)
  const [preset, setPreset] = useState<HallidayPresetId>('halliday-vault')
  const [alignment, setAlignment] = useState<StudioAlignmentId>('places')
  const [sky, setSky] = useState<StudioSkyId>('auto')
  const [transition, setTransition] = useState<StudioTransitionId>('fly-through')
  const [transitionSec, setTransitionSec] = useState<number>(1.25)
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false)

  // 2way.space Live Audience Slides builder (Euler 28dc25f1a schema — persisted on world & loaded by PollStage)
  const [audienceEnabled, setAudienceEnabled] = useState<boolean>(true)
  const [audienceSlides, setAudienceSlides] = useState<AudienceSlideDraft[]>(() => defaultDemoAudienceSlides())

  // Load saved form preferences on client mount (purely form UI convenience; actual world settings are persisted server-side)
  useEffect(() => {
    const saved = loadSavedStudioFormPrefs()
    if (!saved) return
    if (saved.preset && HALLIDAY_PRESETS.some(p => p.id === saved.preset)) setPreset(saved.preset)
    if (saved.alignment && STUDIO_ALIGNMENTS.some(a => a.id === saved.alignment)) setAlignment(saved.alignment)
    if (saved.sky && STUDIO_SKIES.some(s => s.id === saved.sky)) setSky(saved.sky)
    if (String(saved.transition) === 'crossfade') setTransition('cut')
    else if (saved.transition && STUDIO_TRANSITIONS.some(t => t.id === saved.transition)) setTransition(saved.transition)
    if (typeof saved.transitionSec === 'number') setTransitionSec(clampTransitionSec(saved.transitionSec))
    if (typeof saved.audienceEnabled === 'boolean') setAudienceEnabled(saved.audienceEnabled)
    if (Array.isArray(saved.audienceSlides) && saved.audienceSlides.length > 0) setAudienceSlides(saved.audienceSlides)
  }, [])

  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [made, setMade] = useState<Made | null>(null)
  const [windowDragDepth, setWindowDragDepth] = useState(0)

  const pending = useRef<{ key: string; deck: string; total: number; done: number } | null>(null)
  const stopper = useRef<AbortController | null>(null)
  const buildingRef = useRef(false)

  const activePreset = getPresetById(preset)
  const activeAlignment = getAlignmentById(alignment)
  const galleryStyleLabel = activePreset.apiStyle === 'stars' ? 'Stars' : 'Boards'
  const galleryLayoutLabel = activeAlignment.apiLayout === 'alley'
    ? 'Alley'
    : activeAlignment.apiLayout === 'zigzag'
      ? 'Zigzag'
      : 'Circle'
  const dragActive = windowDragDepth > 0 && !busy

  // Full-window drag-and-drop portal listeners so dropping anywhere on the screen works immediately
  useEffect(() => {
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files')
    const onDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      setWindowDragDepth(d => d + 1)
    }
    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
    }
    const onDragLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      setWindowDragDepth(d => Math.max(0, d - 1))
    }
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      setWindowDragDepth(0)
      if (!buildingRef.current && !busy) pick(Array.from(e.dataTransfer?.files || []))
    }
    window.addEventListener('dragenter', onDragEnter)
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragenter', onDragEnter)
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('dragleave', onDragLeave)
      window.removeEventListener('drop', onDrop)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, made])

  function setPhotoState(id: string, state: Photo['state']) {
    setPhotos(list => list.map(photo => photo.id === id ? { ...photo, state } : photo))
  }

  function clearPhotos() {
    photosRef.current.forEach(photo => URL.revokeObjectURL(photo.thumb))
    setPhotos([])
  }

  function removePhoto(id: string) {
    if (buildingRef.current || busy) return
    pending.current = null
    const gone = photosRef.current.find(photo => photo.id === id)
    if (gone) URL.revokeObjectURL(gone.thumb)
    setPhotos(list => list.filter(photo => photo.id !== id))
  }

  function pick(picked: File[]) {
    if (buildingRef.current || busy) return
    setError('')
    const plan = planPick(picked, { finished: made !== null && !made.isDemo, albumSize: photosRef.current.length })
    if (plan.kind === 'turned-away') return setError(plan.message)
    setMade(null)
    pending.current = null
    if (plan.kind === 'clear') { setFile(null); return clearPhotos() }
    if (plan.kind === 'pdf') { clearPhotos(); return setFile(plan.file) }
    if (plan.fresh) clearPhotos()
    setFile(null)
    const stamp = Date.now()
    const base = plan.fresh ? 0 : photosRef.current.length
    const added = plan.add.map((next, index): Photo => ({
      id: `${stamp}-${base + index}-${next.name}`,
      file: next,
      thumb: URL.createObjectURL(next),
      state: 'ready',
    }))
    setPhotos(plan.fresh ? added : list => [...list, ...added])
    if (plan.skipped > 0) setError(leftOutMessage(plan.skipped))
  }

  function currentConfig(): StudioDeckConfig {
    return { preset, alignment, sky, transition, transitionSec, audienceEnabled, audienceSlides }
  }

  function addAudienceSlide(kind: AudienceSlideKind) {
    const after = Math.max(1, Math.min(Math.max(photos.length, 5), audienceSlides.length + 1))
    setAudienceSlides(prev => [...prev, createDefaultAudienceSlide(kind, after)])
    setAudienceEnabled(true)
  }

  function updateAudienceSlide(id: string, patch: Partial<AudienceSlideDraft>) {
    setAudienceSlides(prev => prev.map(s => (s.id === id ? { ...s, ...patch } : s)))
  }

  function removeAudienceSlide(id: string) {
    setAudienceSlides(prev => prev.filter(s => s.id !== id))
  }

  async function buildDeck(
    overrideAlbum?: Photo[],
    overrideName?: string,
    opts?: { lockHeld?: boolean; stop?: AbortController },
  ) {
    const isOverride = Boolean(overrideAlbum)
    const useAlbum = overrideAlbum ?? photos.slice(0, MAX_SLIDES)
    const useFile = isOverride ? null : file
    if (!useFile && useAlbum.length === 0) return
    if (!opts?.lockHeld) {
      if (buildingRef.current || busy) return
      buildingRef.current = true
      setBusy(true)
      setError('')
      setMade(null)
    }
    const stop = opts?.stop ?? new AbortController()
    stopper.current = stop
    let doc: PdfDoc | null = null
    let load: PdfLoad | null = null
    try {
      setProgress('Opening the 3D studio...')
      await boundedJson('/api/session/init', {}, CREATE_TIMEOUT_MS, stop)
      let total: number
      let key: string
      let slideBlob: (n: number) => Promise<Blob>
      let cleanName: string
      if (useAlbum.length > 0) {
        total = useAlbum.length
        key = useAlbum.map(photo => `${photo.file.name}:${photo.file.size}:${photo.file.lastModified}`).join('|')
        cleanName = overrideName || '3D Presentation Deck'
        slideBlob = async n => {
          const photo = useAlbum[n - 1]
          if (!isOverride) setPhotoState(photo.id, 'working')
          return orStop(photoToJpeg(photo.file), stop)
        }
      } else {
        const pdfFile = useFile as File
        const moduleUrl: string = '/vendor/pdfjs/pdf.min.mjs'
        const pdfjs = await orStop(import(/* webpackIgnore: true */ moduleUrl), stop) as PdfJs
        pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs'
        const data = new Uint8Array(await orStop(pdfFile.arrayBuffer(), stop))
        load = pdfjs.getDocument({ data, isEvalSupported: false, enableXfa: false })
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

      // Demo runs stay completely isolated from pending.current so a real paused upload is never clobbered.
      let deck: string
      let startFrom = 0
      if (isOverride) {
        setProgress('Preparing your 3D stage...')
        const started = await boundedJson<{ ok?: boolean; message?: string; deck?: string }>('/api/slides/start', { method: 'POST' }, CREATE_TIMEOUT_MS, stop)
        const issued = started.body
        if (!started.ok || !issued?.ok || !issued.deck) throw new Error(issued?.message || 'Could not start. Try again.')
        deck = issued.deck
      } else {
        if (!pending.current || pending.current.key !== key || pending.current.total !== total) {
          setProgress('Preparing your 3D stage...')
          const started = await boundedJson<{ ok?: boolean; message?: string; deck?: string }>('/api/slides/start', { method: 'POST' }, CREATE_TIMEOUT_MS, stop)
          const issued = started.body
          if (!started.ok || !issued?.ok || !issued.deck) throw new Error(issued?.message || 'Could not start. Try again.')
          pending.current = { key, deck: issued.deck, total, done: 0 }
        }
        useAlbum.forEach((photo, index) => setPhotoState(photo.id, index < pending.current!.done ? 'done' : 'ready'))
        deck = pending.current.deck
        startFrom = pending.current.done
      }

      for (let n = startFrom + 1; n <= total; n += 1) {
        setProgress(`Rendering slide ${n} of ${total}${!useAlbum.length && doc && doc.numPages > total ? ` (first ${MAX_SLIDES} only)` : ''}...`)
        const photo = useAlbum[n - 1]
        try {
          const blob = await slideBlob(n)
          const response = await boundedJson<{ message?: string }>(
            `/api/slides/upload?deck=${deck}&n=${n}`,
            { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: blob },
            UPLOAD_TIMEOUT_MS,
            stop,
          )
          if (!response.ok) {
            if (!isOverride && (response.status === 403 || response.status === 409)) pending.current = null
            throw new Error(response.body?.message || `slide ${n} did not upload`)
          }
        } catch (caught) {
          if (!isOverride && photo) setPhotoState(photo.id, 'failed')
          throw caught
        }
        if (!isOverride && photo) setPhotoState(photo.id, 'done')
        if (!isOverride && pending.current) pending.current.done = n
      }
      setProgress(`Building ${activePreset.title} (${galleryLayoutLabel})...`)
      const config = currentConfig()
      const payload = buildStudioCreatePayload({ deck, count: total, name: cleanName, config })
      saveStudioFormPrefs(config)
      const created = await boundedJson<{
        ok?: boolean
        message?: string
        code?: string
        worldUrl?: string
        qrUrl?: string
        worldName?: string
        slideCount?: number
        appliedStudio?: AppliedSlideStudio
      }>('/api/slides/create', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      }, CREATE_TIMEOUT_MS, stop)
      const result = created.body
      if (!created.ok || !result?.ok || !result.worldUrl) {
        if (!isOverride) {
          if (result?.code === 'incomplete' && pending.current) pending.current.done = 0
          else if (result?.code === 'invalid') pending.current = null
        }
        throw new Error(result?.message || 'Could not build the gallery. Press Build to try again.')
      }
      if (!isOverride) pending.current = null
      setMade({
        worldUrl: result.worldUrl,
        qrUrl: result.qrUrl,
        worldName: result.worldName || cleanName,
        slideCount: result.slideCount ?? total,
        galleryStyle: payload.style,
        galleryLayout: payload.layout,
        isDemo: isOverride,
        appliedStudio: result.appliedStudio,
      })
      openMadeDeck(result.worldUrl)
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : ''
      setError(/password|encrypt/i.test(message) ? 'That PDF is password protected. Export one without a password.' : message || 'Something went wrong. Try again.')
    } finally {
      if (doc) void doc.destroy().catch(() => undefined)
      else if (load) void load.destroy().catch(() => undefined)
      stopper.current = null
      buildingRef.current = false
      setProgress('')
      setBusy(false)
    }
  }

  async function handleTryDemoDeck() {
    // Reserve the single build slot synchronously before the first await so no parallel upload can overlap
    // or have its selected files clobbered while demo slides are being generated.
    if (buildingRef.current || busy) return
    buildingRef.current = true
    setBusy(true)
    setError('')
    setMade(null)
    const stop = new AbortController()
    stopper.current = stop
    let handedOff = false
    try {
      setProgress('Generating 5-slide 3D demo deck...')
      const demoFiles = await orStop(generateDemoDeckFiles(), stop)
      const stamp = Date.now()
      const demoPhotos: Photo[] = demoFiles.map((f, idx) => ({
        id: `demo-${stamp}-${idx}`,
        file: f,
        thumb: '',
        state: 'ready',
      }))
      handedOff = true
      await buildDeck(demoPhotos, 'Oasis Interactive 3D Demo', { lockHeld: true, stop })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not build the demo deck.')
    } finally {
      if (!handedOff) {
        stopper.current = null
        buildingRef.current = false
        setProgress('')
        setBusy(false)
      }
    }
  }

  function onSubmit(event: React.FormEvent) {
    event.preventDefault()
    void buildDeck()
  }

  const validAudienceCount = audienceEnabled
    ? audienceSlides.filter(s => validateAudienceSlide(s).ok).length
    : 0

  return (
    <main
      style={{
        position: 'fixed',
        inset: 0,
        overflowY: 'auto',
        overflowX: 'hidden',
        color: INK,
        fontFamily: FONT,
        padding: '36px 18px 64px',
        ['--pp-accent' as string]: activePreset.palette.accentHex,
      }}
    >
      <style dangerouslySetInnerHTML={{ __html: PAGE_CSS }} />

      {/* Alive 3D Halliday cosmos/vault scene responding live to preset, alignment, sky, pointer, and file drag */}
      <HallidayWelcomeScene presetId={preset} alignmentId={alignment} skyId={sky} dragActive={dragActive} />

      {/* Full-window drag-and-drop portal overlay */}
      {dragActive ? (
        <div
          data-drop-portal=""
          style={{
            position: 'fixed',
            inset: 16,
            zIndex: 50,
            pointerEvents: 'none',
            borderRadius: 24,
            border: `2.5px dashed ${activePreset.palette.accentHex}`,
            background: 'rgba(6, 10, 26, 0.78)',
            backdropFilter: 'blur(2px)',
            WebkitBackdropFilter: 'blur(2px)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            textAlign: 'center',
            padding: 24,
          }}
        >
          <div style={{ fontSize: 13, fontWeight: 800, letterSpacing: 3, color: activePreset.palette.accentHex }}>DROP PORTAL OPEN</div>
          <div style={{ fontSize: 'clamp(26px, 4.5vw, 44px)', fontWeight: 800 }}>Release to bring your slides into 3D</div>
          <div style={{ fontSize: 15, color: MUTED }}>PDF slide decks or PNG / JPG / WebP slide images (up to {MAX_SLIDES} slides)</div>
        </div>
      ) : null}

      <div style={{ width: '100%', maxWidth: 960, margin: '0 auto', position: 'relative', zIndex: 2 }}>
        {/* Top bar */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 22, flexWrap: 'wrap' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, fontSize: 11.5, fontWeight: 800, letterSpacing: 2.6, color: activePreset.palette.accentHex, border: `1px solid ${activePreset.palette.accentHex}55`, borderRadius: 999, padding: '6px 14px', background: 'rgba(8,12,28,.66)', backdropFilter: 'blur(2px)', WebkitBackdropFilter: 'blur(2px)' }}>
            <span>THE OASIS · 3D PRESENTATIONS</span>
            <span style={{ opacity: 0.45 }}>•</span>
            <span>2WAY.SPACE STUDIO</span>
          </div>
          <div style={{ fontSize: 12.5, color: MUTED, background: 'rgba(8,12,28,.55)', border: '1px solid rgba(255,255,255,.12)', borderRadius: 999, padding: '5px 12px', backdropFilter: 'blur(2px)', WebkitBackdropFilter: 'blur(2px)' }}>
            Live 3D Stage: <strong style={{ color: INK }}>{activePreset.title}</strong>
          </div>
        </div>

        {/* Hero Headline */}
        <header style={{ textAlign: 'center', maxWidth: 740, margin: '0 auto 26px' }}>
          <h1 style={{ fontSize: 'clamp(34px, 6.4vw, 60px)', lineHeight: 1.04, margin: '0 0 12px', fontWeight: 800, letterSpacing: -1.4, textShadow: '0 10px 36px rgba(0,0,0,0.55)' }}>
            Step inside your{' '}
            <span style={{ backgroundImage: `linear-gradient(90deg, ${activePreset.palette.accentHex} 0%, #38bdf8 55%, #e879f9 100%)`, WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}>
              presentation.
            </span>
          </h1>
          <p style={{ color: MUTED, fontSize: 'clamp(15px, 2.2vw, 18px)', lineHeight: 1.5, margin: 0, textShadow: '0 2px 14px rgba(0,0,0,0.65)' }}>
            Drop a slide deck or photos anywhere, pick from five live 3D worlds with tunable alignments &amp; transitions, and save private{' '}
            <strong style={{ color: INK }}>2way.space</strong> polls, word clouds, ratings, quizzes &amp; Q&amp;A for Live Poll.
          </p>
        </header>

        <form onSubmit={onSubmit}>
          {/* Main Upload / Drop Portal Hero Card */}
          <section className="pp-glass" style={{ borderRadius: 22, padding: 20, marginBottom: 16 }}>
            <input
              ref={input}
              type="file"
              multiple
              accept="application/pdf,.pdf,.pptx,image/*"
              hidden
              disabled={busy}
              onChange={event => { pick(Array.from(event.target.files || [])); event.target.value = '' }}
            />

            <div className="pp-hero-actions">
              <button
                type="button"
                data-upload-hero=""
                className="pp-drop-hero"
                onClick={() => input.current?.click()}
                disabled={busy}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  padding: '26px 20px',
                  borderRadius: 16,
                  border: `2px dashed ${activePreset.palette.accentHex}`,
                  background: `linear-gradient(135deg, ${activePreset.palette.accentHex}2a, rgba(16, 20, 44, 0.88))`,
                  color: INK,
                  fontFamily: 'inherit',
                  cursor: busy ? 'wait' : 'pointer',
                  boxShadow: `0 18px 44px -18px ${activePreset.palette.accentHex}80`,
                }}
              >
                <span style={{ fontSize: 12, fontWeight: 800, letterSpacing: 2.2, color: activePreset.palette.accentHex }}>
                  {file || photos.length > 0 ? 'DECK READY — CLICK TO CHANGE OR DROP MORE' : 'DRAG & DROP ANYWHERE OR CLICK'}
                </span>
                <span style={{ fontSize: 'clamp(19px, 2.8vw, 24px)', fontWeight: 800, letterSpacing: -0.3 }}>
                  {file
                    ? `${file.name} (${(file.size / 1048576).toFixed(1)} MB)`
                    : photos.length > 0
                      ? `${photos.length} slide${photos.length === 1 ? '' : 's'} queued`
                      : 'Upload / Drop Your Slides'}
                </span>
                <span style={{ fontSize: 13.5, color: MUTED }}>
                  PDF deck or PNG / JPG / WebP slide images · .pptx tip: Export as PDF · up to {MAX_SLIDES} slides
                </span>
              </button>

              <button
                type="button"
                data-demo-deck=""
                className="pp-demo-btn"
                onClick={() => void handleTryDemoDeck()}
                disabled={busy}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  padding: '22px 18px',
                  borderRadius: 16,
                  border: '1.5px solid rgba(255,255,255,0.2)',
                  background: 'rgba(18, 22, 46, 0.72)',
                  color: INK,
                  fontFamily: 'inherit',
                  cursor: busy ? 'wait' : 'pointer',
                }}
              >
                <span style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: 2, color: '#38bdf8' }}>NO FILE HANDY?</span>
                <span style={{ fontSize: 19, fontWeight: 800 }}>Try 3D Demo Deck</span>
                <span style={{ fontSize: 13, color: MUTED }}>5 sample slides in {activePreset.title} ({galleryLayoutLabel})</span>
              </button>
            </div>

            {/* Uploaded photo thumbnails */}
            {photos.length > 0 ? (
              <div data-photo-grid="" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 14 }}>
                {photos.map(photo => (
                  <div key={photo.id} data-photo-state={photo.state} style={{ position: 'relative', width: 132, height: 84, borderRadius: 10, overflow: 'hidden', background: '#12102a', border: `2px solid ${photo.state === 'done' ? '#34d399' : photo.state === 'failed' ? '#f43f5e' : 'rgba(255,255,255,0.2)'}` }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={photo.thumb} alt={photo.file.name} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                    {photo.state === 'done' ? (
                      <div aria-label="uploaded" style={{ position: 'absolute', right: 5, bottom: 5, width: 22, height: 22, borderRadius: '50%', background: '#34d399', color: '#04210f', fontWeight: 900, fontSize: 14, lineHeight: '22px', textAlign: 'center' }}>{'✓'}</div>
                    ) : null}
                    {photo.state === 'failed' ? (
                      <div aria-label="failed" style={{ position: 'absolute', right: 5, bottom: 5, width: 22, height: 22, borderRadius: '50%', background: '#f43f5e', color: '#fff', fontWeight: 900, fontSize: 14, lineHeight: '22px', textAlign: 'center' }}>!</div>
                    ) : null}
                    {!busy ? (
                      <button type="button" onClick={() => removePhoto(photo.id)} aria-label={`Remove ${photo.file.name}`} style={{ position: 'absolute', right: 4, top: 4, width: 22, height: 22, borderRadius: '50%', border: 0, background: 'rgba(0,0,0,0.65)', color: '#fff', cursor: 'pointer', lineHeight: '22px' }}>{'×'}</button>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : null}

            {/* Primary Launch button when a deck is picked (or busy) */}
            {file || photos.length > 0 || busy ? (
              <div style={{ display: 'flex', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
                <button
                  type="submit"
                  disabled={busy || (!file && photos.length === 0)}
                  style={{
                    flex: '1 1 260px',
                    padding: '16px 20px',
                    borderRadius: 13,
                    border: 0,
                    fontFamily: 'inherit',
                    fontSize: 17,
                    fontWeight: 800,
                    color: '#090b18',
                    background: `linear-gradient(90deg, ${activePreset.palette.accentHex}, #38bdf8)`,
                    cursor: busy ? 'wait' : 'pointer',
                  }}
                >
                  {busy ? progress || 'Building 3D gallery...' : `Build ${activePreset.title} (${galleryStyleLabel} · ${galleryLayoutLabel})`}
                </button>
                {busy ? (
                  <button
                    type="button"
                    onClick={() => stopper.current?.abort(new Stopped())}
                    style={{ padding: '16px 22px', borderRadius: 13, border: '1px solid #fb7185', background: 'rgba(127,29,58,.45)', color: '#fda4af', fontFamily: 'inherit', fontSize: 15, fontWeight: 700, cursor: 'pointer' }}
                  >
                    Stop
                  </button>
                ) : null}
              </div>
            ) : null}
          </section>

          {/* 5 World Style Presets — live 3D backdrop + saved 5-world place deck */}
          <section className="pp-glass" style={{ borderRadius: 20, padding: 16, marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
              <div style={{ fontSize: 13, fontWeight: 800, letterSpacing: 1.6, color: activePreset.palette.accentHex }}>1 · WORLD STYLE PRESETS (LIVE 3D PREVIEW)</div>
              <div style={{ fontSize: 12.5, color: MUTED }}>Builds a live 3D place deck in <strong style={{ color: INK }}>{activePreset.title}</strong> (switchable anytime inside)</div>
            </div>
            <div className="pp-preset-grid" role="radiogroup" aria-label="World Style Presets">
              {HALLIDAY_PRESETS.map(p => {
                const on = preset === p.id
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    data-preset-card={p.id}
                    data-on={on ? '1' : undefined}
                    className="pp-preset-btn"
                    onClick={() => setPreset(p.id)}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 6 }}>
                      <span style={{ width: 12, height: 12, borderRadius: '50%', background: p.palette.accentHex, boxShadow: `0 0 12px ${p.palette.accentHex}` }} />
                      <span style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: 1.2, textTransform: 'uppercase', color: on ? p.palette.accentHex : FAINT }}>{p.apiStyle === 'stars' ? 'Stars' : 'Boards'}</span>
                    </div>
                    <div style={{ fontSize: 14, fontWeight: 800, lineHeight: 1.2, marginBottom: 4 }}>{p.title}</div>
                    <div style={{ fontSize: 12, color: MUTED, lineHeight: 1.35 }}>{p.subtitle}</div>
                  </button>
                )
              })}
            </div>
          </section>

          {/* Collapsible Studio Controls Drawer: Alignment, Preview-Only Sky/Transitions & 2way.space Drafts */}
          <section className="pp-glass" style={{ borderRadius: 20, overflow: 'hidden' }}>
            <button
              type="button"
              data-studio-drawer-toggle=""
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen(v => !v)}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '15px 18px',
                background: 'transparent',
                border: 0,
                color: INK,
                fontFamily: 'inherit',
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <div>
                <div style={{ fontSize: 13, fontWeight: 800, letterSpacing: 1.4, color: activePreset.palette.accentHex }}>
                  2 · STUDIO CONTROLS &amp; 2WAY.SPACE AUDIENCE CARDS
                </div>
                <div style={{ fontSize: 13, color: MUTED, marginTop: 2 }}>
                  Alignment: <strong style={{ color: INK }}>{STUDIO_ALIGNMENTS.find(a => a.id === alignment)?.title}</strong>
                  {' · '}Sky: <strong style={{ color: INK }}>{STUDIO_SKIES.find(s => s.id === sky)?.title}</strong>
                  {' · '}Transition: <strong style={{ color: INK }}>{STUDIO_TRANSITIONS.find(t => t.id === transition)?.title}{transition !== 'cut' && ` (${transitionSec.toFixed(2)}s)`}</strong>
                  {' · '}2way.space: <strong style={{ color: validAudienceCount > 0 ? '#34d399' : MUTED }}>{validAudienceCount > 0 ? `${validAudienceCount} private card${validAudienceCount === 1 ? '' : 's'} for Live Poll` : 'Off'}</strong>
                </div>
              </div>
              <span style={{ fontSize: 13, fontWeight: 800, padding: '6px 12px', borderRadius: 999, border: '1px solid rgba(255,255,255,0.2)', background: 'rgba(255,255,255,0.06)', whiteSpace: 'nowrap' }}>
                {drawerOpen ? 'Hide Controls ▲' : 'Customize ▼'}
              </span>
            </button>

            {drawerOpen ? (
              <div data-studio-drawer-body="" style={{ borderTop: '1px solid rgba(255,255,255,0.12)', padding: '18px 18px 20px', display: 'flex', flexDirection: 'column', gap: 18 }}>
                <div className="pp-studio-cols">
                  {/* Slide Alignment */}
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: 1.4, color: MUTED, marginBottom: 8 }}>SLIDE ALIGNMENT · BUILDS {galleryLayoutLabel.toUpperCase()} GALLERY</div>
                    <div className="pp-chip-grid" role="radiogroup" aria-label="Slide Alignment">
                      {STUDIO_ALIGNMENTS.map(a => (
                        <button key={a.id} type="button" role="radio" aria-checked={alignment === a.id} data-on={alignment === a.id ? '1' : undefined} className="pp-chip" onClick={() => setAlignment(a.id)}>
                          <div style={{ fontSize: 13.5, fontWeight: 700 }}>{a.title}</div>
                          <div style={{ fontSize: 11.5, color: MUTED }}>{a.hint} · {a.apiLayout}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Sky / Background */}
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: 1.4, color: MUTED, marginBottom: 8 }}>SKY / BACKGROUND (APPLIED TO WORLD)</div>
                    <div className="pp-chip-grid" role="radiogroup" aria-label="Sky Background">
                      {STUDIO_SKIES.map(s => (
                        <button key={s.id} type="button" role="radio" aria-checked={sky === s.id} data-on={sky === s.id ? '1' : undefined} className="pp-chip" onClick={() => setSky(s.id)} style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                          <span style={{ width: 20, height: 20, borderRadius: 6, flex: 'none', background: `linear-gradient(180deg, ${s.top}, ${s.bottom})`, border: '1px solid rgba(255,255,255,0.28)' }} />
                          <span style={{ fontSize: 13.5, fontWeight: 700 }}>{s.title}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Transitions & Speed (persisted & active in place mode) */}
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 8 }}>
                    <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: 1.4, color: MUTED }}>TRANSITION STYLE &amp; SPEED (SAVED ON DECK)</div>
                    {transition !== 'cut' && <label style={{ display: 'inline-flex', alignItems: 'center', gap: 10, fontSize: 13, color: INK }}>
                      <span>Speed: <strong>{transitionSec.toFixed(2)} s</strong></span>
                      <input
                        type="range"
                        min={0}
                        max={4}
                        step={0.25}
                        value={transitionSec}
                        onChange={e => setTransitionSec(clampTransitionSec(Number(e.target.value)))}
                        style={{ width: 140, accentColor: activePreset.palette.accentHex }}
                      />
                    </label>}
                  </div>
                  <div className="pp-chip-grid" role="radiogroup" aria-label="Transition Style">
                    {STUDIO_TRANSITIONS.map(t => (
                      <button key={t.id} type="button" role="radio" aria-checked={transition === t.id} data-on={transition === t.id ? '1' : undefined} className="pp-chip" onClick={() => setTransition(t.id)}>
                        <div style={{ fontSize: 13.5, fontWeight: 700 }}>{t.title}</div>
                        <div style={{ fontSize: 11.5, color: MUTED }}>{t.hint}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* 2way.space Live Audience Slides Builder (persisted on world state & loaded into Live Poll) */}
                <div data-2way-builder="" style={{ borderTop: '1px solid rgba(255,255,255,0.12)', paddingTop: 16 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 10 }}>
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 800, letterSpacing: 1.4, color: '#e879f9' }}>2WAY.SPACE · PRESENTER AUDIENCE CARDS</div>
                      <div style={{ fontSize: 12.5, color: MUTED }}>Saved privately for the presenter (quiz answers stay hidden from visitors) and pre-loaded when you open Live Poll (requires the local poll room).</div>
                    </div>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13.5, fontWeight: 700, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={audienceEnabled}
                        onChange={e => setAudienceEnabled(e.target.checked)}
                        style={{ width: 18, height: 18, accentColor: '#e879f9' }}
                      />
                      <span>Save cards with deck</span>
                    </label>
                  </div>

                  {audienceEnabled ? (
                    <>
                      {/* 6 quick-add buttons matching Euler's exact 6 interactive kinds */}
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                        {AUDIENCE_SLIDE_KINDS.map(k => (
                          <button
                            key={k.id}
                            type="button"
                            data-add-audience-kind={k.id}
                            onClick={() => addAudienceSlide(k.id)}
                            style={{ padding: '7px 12px', borderRadius: 999, border: '1px solid rgba(232,121,249,0.45)', background: 'rgba(232,121,249,0.12)', color: '#f5d0fe', fontFamily: 'inherit', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}
                          >
                            + {k.title} <span style={{ opacity: 0.7, fontWeight: 500 }}>({k.short})</span>
                          </button>
                        ))}
                      </div>

                      {audienceSlides.length === 0 ? (
                        <div style={{ fontSize: 13, color: MUTED, padding: '10px 12px', borderRadius: 10, background: 'rgba(255,255,255,0.04)' }}>
                          No interactive slides added yet. Click any button above to insert a Live Poll, Word Cloud, Rating Scale, Quiz, Q&amp;A, or Open Text slide.
                        </div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                          {audienceSlides.map((slide, idx) => {
                            const kindDef = AUDIENCE_SLIDE_KINDS.find(k => k.id === slide.kind) ?? AUDIENCE_SLIDE_KINDS[0]
                            const check = validateAudienceSlide(slide)
                            return (
                              <div key={slide.id} data-audience-slide-card={slide.kind} style={{ padding: 12, borderRadius: 12, background: 'rgba(12,14,34,0.8)', border: `1px solid ${check.ok ? 'rgba(232,121,249,0.3)' : '#fb7185'}` }}>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
                                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                                    <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1, textTransform: 'uppercase', color: '#f0abfc', background: 'rgba(232,121,249,0.18)', borderRadius: 6, padding: '3px 8px' }}>
                                      #{idx + 1} · {kindDef.title}
                                    </span>
                                    <label style={{ fontSize: 12, color: MUTED, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                                      <span>After slide</span>
                                      <input
                                        type="number"
                                        min={1}
                                        max={MAX_SLIDES}
                                        value={slide.afterSlide}
                                        onChange={e => updateAudienceSlide(slide.id, { afterSlide: Math.max(1, Number(e.target.value) || 1) })}
                                        style={{ width: 52, padding: '3px 6px', borderRadius: 6, border: '1px solid rgba(255,255,255,0.2)', background: 'rgba(0,0,0,0.4)', color: INK, fontSize: 12 }}
                                      />
                                    </label>
                                  </div>
                                  <button type="button" onClick={() => removeAudienceSlide(slide.id)} style={{ border: 0, background: 'transparent', color: '#fda4af', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>
                                    Remove
                                  </button>
                                </div>

                                <input
                                  type="text"
                                  maxLength={80}
                                  value={slide.question}
                                  onChange={e => updateAudienceSlide(slide.id, { question: e.target.value })}
                                  placeholder="Audience question (max 80 chars)"
                                  style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.18)', background: 'rgba(0,0,0,0.35)', color: INK, fontSize: 13.5, fontFamily: 'inherit', marginBottom: kindDef.needsOptions ? 8 : 0 }}
                                />

                                {kindDef.needsOptions ? (
                                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                                    {slide.options.map((opt, oi) => (
                                      <div key={oi} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: 'rgba(255,255,255,0.06)', borderRadius: 8, padding: '3px 6px' }}>
                                        {kindDef.needsCorrect ? (
                                          <input
                                            type="radio"
                                            name={`correct-${slide.id}`}
                                            checked={slide.correct === oi}
                                            onChange={() => updateAudienceSlide(slide.id, { correct: oi })}
                                            title="Mark as correct answer"
                                          />
                                        ) : null}
                                        <input
                                          type="text"
                                          maxLength={30}
                                          value={opt}
                                          onChange={e => {
                                            const next = slide.options.slice()
                                            next[oi] = e.target.value
                                            updateAudienceSlide(slide.id, { options: next })
                                          }}
                                          style={{ width: 120, padding: '4px 6px', borderRadius: 6, border: '1px solid rgba(255,255,255,0.15)', background: 'rgba(0,0,0,0.35)', color: INK, fontSize: 12.5, fontFamily: 'inherit' }}
                                        />
                                        {slide.options.length > 2 ? (
                                          <button type="button" onClick={() => updateAudienceSlide(slide.id, { options: slide.options.filter((_, k) => k !== oi), correct: 0 })} style={{ border: 0, background: 'transparent', color: MUTED, cursor: 'pointer', fontSize: 14 }}>×</button>
                                        ) : null}
                                      </div>
                                    ))}
                                    {slide.options.length < 4 ? (
                                      <button type="button" onClick={() => updateAudienceSlide(slide.id, { options: [...slide.options, `Choice ${slide.options.length + 1}`] })} style={{ padding: '5px 10px', borderRadius: 8, border: '1px dashed rgba(255,255,255,0.28)', background: 'transparent', color: MUTED, fontSize: 12, cursor: 'pointer' }}>
                                        + Choice
                                      </button>
                                    ) : null}
                                  </div>
                                ) : null}

                                {!check.ok ? (
                                  <div style={{ marginTop: 6, fontSize: 12, color: '#fda4af' }}>{check.reason}</div>
                                ) : null}
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </>
                  ) : null}
                </div>
              </div>
            ) : null}
          </section>
        </form>

        {error ? <p role="alert" style={{ color: '#fda4af', marginTop: 14, padding: '10px 14px', borderRadius: 12, background: 'rgba(127,29,58,0.55)', border: '1px solid rgba(251,113,133,0.45)' }}>{error}</p> : null}

        {made ? (
          <div className="pp-glass" style={{ marginTop: 18, padding: 20, border: '1px solid #34d399', borderRadius: 18 }}>
            <div style={{ fontWeight: 800, fontSize: 20 }}>{made.worldName}</div>
            <div style={{ color: MUTED, margin: '4px 0 8px', fontSize: 14.5 }}>
              {made.slideCount} slide{made.slideCount === 1 ? '' : 's'} ready in{' '}
              <strong style={{ color: INK }}>
                {made.appliedStudio ? getPresetById(made.appliedStudio.preset).title : `${made.galleryStyle === 'stars' ? 'Stars' : 'Boards'} gallery`}
              </strong>
              {made.appliedStudio
                ? ` · ${STUDIO_ALIGNMENTS.find(a => a.id === made.appliedStudio!.alignment)?.title ?? made.galleryLayout} · ${STUDIO_TRANSITIONS.find(t => t.id === made.appliedStudio!.transition)?.title ?? made.appliedStudio.transition}${made.appliedStudio.transition === 'cut' ? '' : ` (${made.appliedStudio.transitionSec.toFixed(2)}s)`}`
                : ` (${made.galleryLayout} layout)`}
              {made.appliedStudio && made.appliedStudio.audienceCardCount > 0
                ? ` · ${made.appliedStudio.audienceCardCount} private 2way.space card${made.appliedStudio.audienceCardCount === 1 ? '' : 's'} saved for Live Poll`
                : ''}.
            </div>
            {made.appliedStudio ? (
              <div style={{ color: FAINT, margin: '0 0 14px', fontSize: 12.5 }}>
                All {made.appliedStudio.placeCount} 3D slide places, world preset, alignment, sky, and transition timing are saved on this deck and can also be switched live inside.
                {made.appliedStudio.audienceCardCount > 0
                  ? ' Your 2way.space cards are stored privately for the presenter and pre-load when you open Live Poll (with the local poll room active).'
                  : ''}
              </div>
            ) : null}
            <a href={made.worldUrl} style={{ display: 'block', textAlign: 'center', padding: '14px', fontSize: 17, fontWeight: 800, color: '#081018', background: '#34d399', borderRadius: 12, textDecoration: 'none' }}>
              Step into 3D Presentation →
            </a>
            <div style={{ marginTop: 12, wordBreak: 'break-all', fontSize: 13.5, color: '#7dd3fc' }}>{made.worldUrl}</div>
            {made.qrUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={made.qrUrl} alt="QR code for the gallery" width={156} height={156} style={{ display: 'block', marginTop: 12, borderRadius: 8, background: '#fff' }} />
            ) : null}
          </div>
        ) : null}

        <footer style={{ color: FAINT, fontSize: 12.5, lineHeight: 1.55, marginTop: 22, textAlign: 'center' }}>
          Privacy: PDFs are rendered into slide images locally in your browser and never sent. {keepNote(keepMs)}{' '}
          No accounts required; QR codes are generated locally on-device.
        </footer>
      </div>
    </main>
  )
}
