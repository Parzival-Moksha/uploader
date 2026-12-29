// The pictures inside a model file, unpacked in a worker. three reads each through several steps that all come back to the
// page's one thread; while a world is being built that thread is busy, and your own body's two big pictures took 3 s each
// where they need 0.1 (Perf, 28 Dec): the file was in at 2.8 s, the body read at 7.0. Here each comes back once.
import * as THREE from 'three'
import type { GLTFLoaderPlugin, GLTFParser } from 'three/examples/jsm/loaders/GLTFLoader.js'

/** A picture the worker has not answered by then is read three's way. */
const ANSWER_MS = 10_000
/** The worker is let go this long after its last picture. */
const IDLE_MS = 30_000

interface Answer { id: number; picture?: ImageBitmap; error?: string }

let worker: Worker | null = null
let idle: ReturnType<typeof setTimeout> | undefined
let nextId = 1
const waiting = new Map<number, (picture: ImageBitmap | null) => void>()

function answer(id: number, picture: ImageBitmap | null) {
  const take = waiting.get(id)
  if (!take) { picture?.close(); return } // too late: it was read three's way
  waiting.delete(id)
  if (!waiting.size) restLater()
  take(picture)
}

function letGo() {
  clearTimeout(idle)
  worker?.terminate()
  worker = null
}

function restLater() {
  clearTimeout(idle)
  idle = setTimeout(letGo, IDLE_MS)
}

/** Starts the worker, so it stands ready when the file is in. False where there are no workers. */
export function startPictureWorker(): boolean {
  if (worker) return true
  if (typeof Worker === 'undefined') return false
  try {
    const started = new Worker(new URL('../../workers/picture.worker.ts', import.meta.url), { type: 'module' })
    started.onmessage = (e: MessageEvent<Answer>) => answer(e.data.id, e.data.picture ?? null)
    started.onerror = () => {
      if (worker !== started) return
      letGo()
      for (const id of [...waiting.keys()]) answer(id, null)
      clearTimeout(idle)
    }
    worker = started
    restLater()
    return true
  } catch { return false }
}

/** The picture behind a blob address; null when the worker cannot do it. */
function unpack(url: string): Promise<ImageBitmap | null> {
  if (!startPictureWorker()) return Promise.resolve(null)
  clearTimeout(idle)
  return new Promise(resolve => {
    const id = nextId++
    const late = setTimeout(() => answer(id, null), ANSWER_MS)
    waiting.set(id, picture => { clearTimeout(late); resolve(picture) })
    worker!.postMessage({ id, url })
  })
}

class WorkerPictureLoader extends THREE.Loader {
  readonly isImageBitmapLoader = true // GLTFLoader makes the texture from what comes back
  constructor(private own: THREE.ImageBitmapLoader) { super(own.manager) }

  load(url: string, onLoad: (picture: ImageBitmap) => void, onProgress?: (event: ProgressEvent) => void, onError?: (error: unknown) => void): void {
    if (!url.startsWith('blob:')) { this.own.load(url, onLoad, onProgress, onError); return }
    this.manager.itemStart(url)
    void unpack(url).then(picture => {
      if (picture) onLoad(picture)
      else this.own.load(url, onLoad, onProgress, onError)
    }).catch(onError).finally(() => this.manager.itemEnd(url))
  }
}

/** For GLTFLoader.register: this loader's pictures are unpacked in the worker, where three itself would use bitmaps. */
export function picturesInWorker(parser: GLTFParser): GLTFLoaderPlugin {
  const owner = parser as unknown as { textureLoader: THREE.Loader & { isImageBitmapLoader?: boolean } }
  if (owner.textureLoader?.isImageBitmapLoader && startPictureWorker()) {
    owner.textureLoader = new WorkerPictureLoader(owner.textureLoader as unknown as THREE.ImageBitmapLoader)
  }
  return { name: 'OASIS_pictures_in_worker' } as GLTFLoaderPlugin
}
