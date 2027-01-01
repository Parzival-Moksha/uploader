// One slide picture at a time. The current board and its neighbours go first.
// A far board waits, then loads a small copy. The board itself is already on screen.

export interface PictureRequest {
  id: number
  url: string
  sharp: boolean
  order: number
  cancelled: boolean
}

/** The next picture to load. A sharp board beats a far one. Equal sharpness keeps the nearer order. */
export function pickPictureRequest(waiting: readonly PictureRequest[]): PictureRequest | null {
  let best: PictureRequest | null = null
  for (const job of waiting) {
    if (job.cancelled) continue
    if (!best) {
      best = job
      continue
    }
    if (job.sharp !== best.sharp) {
      if (job.sharp) best = job
      continue
    }
    if (job.order < best.order) best = job
  }
  return best
}

type Deliver = (image: HTMLImageElement) => void

interface Pending extends PictureRequest {
  deliver: Deliver
}

let nextId = 1
const pending: Pending[] = []
let pumping = false

/** A waiting job leaves the list. An in-flight load stays out of the list and keeps its flag. */
function dropCancelledWaiting(): void {
  for (let index = pending.length - 1; index >= 0; index -= 1) {
    if (pending[index].cancelled) pending.splice(index, 1)
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('slide picture'))
    image.src = url
  })
}

async function pump(): Promise<void> {
  if (pumping) return
  pumping = true
  try {
    for (;;) {
      dropCancelledWaiting()
      const job = pickPictureRequest(pending)
      if (!job) break
      const index = pending.findIndex(row => row.id === job.id)
      const [taken] = index >= 0 ? pending.splice(index, 1) : []
      if (!taken || taken.cancelled) continue
      try {
        const image = await loadImage(taken.url)
        if (!taken.cancelled) taken.deliver(image)
      } catch {
        // The board stays up. The next picture still loads.
      }
    }
  } finally {
    pumping = false
    if (pickPictureRequest(pending)) void pump()
  }
}

/** Queue one picture. The returned function drops it if the board unmounts first. */
export function requestSlidePicture(url: string, sharp: boolean, order: number, deliver: Deliver): () => void {
  const job: Pending = { id: nextId, url, sharp, order, cancelled: false, deliver }
  nextId += 1
  pending.push(job)
  void pump()
  return () => {
    job.cancelled = true
    dropCancelledWaiting()
  }
}
