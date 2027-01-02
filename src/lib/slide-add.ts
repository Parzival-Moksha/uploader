'use client'

// What Plus can add to a running PowerPoint world (the owner, 1 Jan: "with plus I get a file selection prompt where I could
// select a PDF or a JPEG or anything"). One row per kind of slide. A kind turns what was picked into slides; the strip does
// the rest. A later kind (an object from the library, a live question) is one more row with its own `collect`.

import { fileMatchesUploadKind, uploadAccept, uploadMediaFile } from './media/visitor-upload'
import type { FreshSlide } from './slide-manage'

export type SlideKindId = 'pdf' | 'picture' | 'video'

export interface AddProgress { done: number; total: number }
export interface Collected { slides: FreshSlide[]; note?: string }

export interface SlideKind {
  id: SlideKindId
  /** For the tooltip and a screen reader; the tile shows a pictogram. */
  name: string
  accept: string
  matches: (file: File) => boolean
  collect: (files: File[], room: number, worldId: string | null, report: (progress: AddProgress) => void) => Promise<Collected>
}

const JPEG_MAX_BYTES = 1_850_000
const LONG_EDGE = 1920

interface PdfPage { getViewport(options: { scale: number }): { width: number; height: number }; render(options: unknown): { promise: Promise<void> }; cleanup(): void }
interface PdfDoc { numPages: number; getPage(n: number): Promise<PdfPage>; destroy(): Promise<void> }
interface PdfJs { GlobalWorkerOptions: { workerSrc: string }; getDocument(options: unknown): { promise: Promise<PdfDoc> } }

async function toJpeg(width: number, height: number, draw: (context: CanvasRenderingContext2D) => void | Promise<void>): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('This browser cannot draw the picture.')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  await draw(context)
  for (const quality of [0.88, 0.76, 0.62, 0.5]) {
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality))
    if (blob && blob.size <= JPEG_MAX_BYTES) return blob
  }
  throw new Error('That picture is too detailed to add.')
}

async function send(blob: Blob, name: string, worldId: string | null, signal?: AbortSignal): Promise<string> {
  const sent = await uploadMediaFile(new File([blob], name, { type: 'image/jpeg' }), { kind: 'picture', worldId, signal })
  if (!sent.ok) throw new Error(sent.line)
  return sent.url
}

async function pictureSlide(file: Blob, name: string, worldId: string | null): Promise<FreshSlide> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => { throw new Error(`${name} is not a picture this browser can read.`) })
  try {
    const scale = Math.min(1, LONG_EDGE / bitmap.width, LONG_EDGE / bitmap.height)
    const blob = await toJpeg(bitmap.width * scale, bitmap.height * scale, context => context.drawImage(bitmap, 0, 0, context.canvas.width, context.canvas.height))
    return { imageUrl: await send(blob, name.replace(/\.[^.]+$/, '') + '.jpg', worldId), aspect: bitmap.width / bitmap.height }
  } finally {
    bitmap.close()
  }
}

/** Pages on their way to the library at the same time. Drawing stays one by one; waiting for each answer made a long PDF slow. */
const PAGES_AT_ONCE = 4

/** Draws one after the other and sends up to `atOnce` side by side. What comes back keeps the order it was drawn in. */
export async function sideBySide<T>(total: number, atOnce: number, draw: (index: number) => Promise<(signal: AbortSignal) => Promise<T>>, report: (progress: AddProgress) => void): Promise<T[]> {
  const out: T[] = new Array(total)
  const onTheWay = new Set<Promise<void>>()
  const controller = new AbortController()
  let failure: unknown
  const fail = (error: unknown) => {
    if (controller.signal.aborted) return
    failure = error
    controller.abort()
  }
  let done = 0
  report({ done, total })
  try {
    for (let index = 0; index < total && !controller.signal.aborted; index += 1) {
      const sendIt = await draw(index)
      if (controller.signal.aborted) break
      const sending: Promise<void> = Promise.resolve().then(() => sendIt(controller.signal))
        .then(value => { out[index] = value; done += 1; if (!controller.signal.aborted && done < total) report({ done, total }) })
        .catch(fail)
        .finally(() => { onTheWay.delete(sending) })
      onTheWay.add(sending)
      if (onTheWay.size >= atOnce) await Promise.race(onTheWay)
    }
  } catch (caught) {
    fail(caught)
  } finally {
    await Promise.all(onTheWay)
  }
  if (controller.signal.aborted) throw failure
  return out
}

async function pdfSlides(file: File, room: number, worldId: string | null, report: (progress: AddProgress) => void): Promise<Collected> {
  const moduleUrl: string = '/vendor/pdfjs/pdf.min.mjs'
  const pdfjs = await import(/* webpackIgnore: true */ moduleUrl) as PdfJs
  pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs'
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, enableXfa: false }).promise
    .catch(() => { throw new Error('That PDF could not be opened. Is it locked with a password?') })
  try {
    const total = Math.min(doc.numPages, room)
    const slides = await sideBySide<FreshSlide>(total, PAGES_AT_ONCE, async index => {
      const page = await doc.getPage(index + 1)
      const base = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: Math.min(4, LONG_EDGE / base.width, LONG_EDGE / base.height) })
      const blob = await toJpeg(viewport.width, viewport.height, context => page.render({ canvasContext: context, viewport }).promise)
      page.cleanup()
      return async signal => ({ imageUrl: await send(blob, `page-${index + 1}.jpg`, worldId, signal), aspect: base.width / base.height })
    }, report)
    return { slides, ...(doc.numPages > total ? { note: `The first ${total} of ${doc.numPages} pages came in. A deck holds 40 slides.` } : {}) }
  } finally {
    void doc.destroy().catch(() => undefined)
  }
}

/** The first moment of a video, for the strip and for a board that is far away. */
async function videoStill(file: File): Promise<{ blob: Blob; aspect: number }> {
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  try {
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    const ready = (event: string) => new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error(`${file.name} did not open in time.`)), 15_000)
      video.addEventListener(event, () => { window.clearTimeout(timer); resolve() }, { once: true })
      video.addEventListener('error', () => { window.clearTimeout(timer); reject(new Error(`${file.name} is not a video this browser can play.`)) }, { once: true })
    })
    const loaded = ready('loadeddata')
    video.src = url
    await loaded
    if (Number.isFinite(video.duration) && video.duration > 0.4) {
      const sought = ready('seeked')
      video.currentTime = Math.min(1, video.duration / 4)
      await sought
    }
    const scale = Math.min(1, 1280 / video.videoWidth, 1280 / video.videoHeight)
    const blob = await toJpeg(video.videoWidth * scale, video.videoHeight * scale, context => context.drawImage(video, 0, 0, context.canvas.width, context.canvas.height))
    return { blob, aspect: video.videoWidth / video.videoHeight }
  } finally {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}

const isPdf = (file: File) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name)

export const SLIDE_KINDS: readonly SlideKind[] = [
  {
    id: 'pdf',
    name: 'PDF: every page becomes a slide',
    accept: 'application/pdf,.pdf',
    matches: isPdf,
    collect: (files, room, worldId, report) => pdfSlides(files[0], room, worldId, report),
  },
  {
    id: 'picture',
    name: 'Picture',
    accept: uploadAccept('picture'),
    matches: file => fileMatchesUploadKind(file, 'picture'),
    collect: async (files, room, worldId, report) => {
      const slides: FreshSlide[] = []
      const chosen = files.slice(0, room)
      for (const file of chosen) {
        report({ done: slides.length, total: chosen.length })
        slides.push(await pictureSlide(file, file.name, worldId))
      }
      return { slides, ...(files.length > room ? { note: 'A deck holds 40 slides. The rest was left out.' } : {}) }
    },
  },
  {
    id: 'video',
    name: 'Video',
    accept: uploadAccept('video'),
    matches: file => fileMatchesUploadKind(file, 'video'),
    collect: async (files, room, worldId, report) => {
      const slides: FreshSlide[] = []
      for (const file of files.slice(0, room)) {
        report({ done: slides.length, total: Math.min(files.length, room) })
        const still = await videoStill(file)
        const sent = await uploadMediaFile(file, { kind: 'video', worldId })
        if (!sent.ok) throw new Error(sent.line)
        slides.push({ imageUrl: await send(still.blob, `${file.name}.jpg`, worldId), videoUrl: sent.url, aspect: still.aspect })
      }
      return { slides }
    },
  },
]

/** The kind a dropped or picked file belongs to. */
export function kindOf(file: File): SlideKind | null {
  return SLIDE_KINDS.find(kind => kind.matches(file)) ?? null
}

/** Files of any kind, in the order they were given. A PowerPoint file has to be saved as a PDF first. */
export async function collectFiles(files: File[], room: number, worldId: string | null, report: (progress: AddProgress) => void): Promise<Collected> {
  if (files.some(file => /\.(pptx?|key|odp)$/i.test(file.name))) throw new Error('Save it as a PDF first, then drop the PDF here.')
  const slides: FreshSlide[] = []
  let note: string | undefined
  for (const file of files) {
    const kind = kindOf(file)
    if (!kind) throw new Error(`${file.name}: a PDF, a picture or a video works here.`)
    if (slides.length >= room) { note = 'A deck holds 40 slides. The rest was left out.'; break }
    const got = await kind.collect([file], room - slides.length, worldId, progress => report({ done: slides.length + progress.done, total: Math.max(files.length, slides.length + progress.total) }))
    slides.push(...got.slides)
    note = got.note ?? note
  }
  return { slides, ...(note ? { note } : {}) }
}
