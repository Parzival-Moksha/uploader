'use client'

// The small picture of a slide in the presenter's strip. A slide is up to 1920 px wide and a deck has up to 40 of them:
// the strip shows a 240 px copy, made once per picture, two at a time.

import { useEffect, useState } from 'react'

import { localMediaUrl } from './local-media-url'

const THUMB_WIDTH = 240
const KEEP = 120
const made = new Map<string, Promise<string>>()
let running = 0
const waiting: Array<() => void> = []

async function turn<T>(work: () => Promise<T>): Promise<T> {
  if (running >= 2) await new Promise<void>(resolve => waiting.push(resolve))
  running += 1
  try {
    return await work()
  } finally {
    running -= 1
    waiting.shift()?.()
  }
}

async function shrink(url: string): Promise<string> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`slide thumb ${response.status}`)
  const bitmap = await createImageBitmap(await response.blob(), { resizeWidth: THUMB_WIDTH, resizeQuality: 'medium' })
  try {
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('no canvas')
    context.drawImage(bitmap, 0, 0)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.8))
    if (!blob) throw new Error('no thumb')
    return URL.createObjectURL(blob)
  } finally {
    bitmap.close()
  }
}

/** The address to show for this slide: the small copy, or the picture itself where a copy can't be made (another origin). */
export function slideThumb(imageUrl: string): Promise<string> {
  const url = localMediaUrl(imageUrl)
  const known = made.get(url)
  if (known) return known
  const job = turn(() => shrink(url)).catch(() => url)
  made.set(url, job)
  if (made.size > KEEP) {
    const [oldest, old] = made.entries().next().value as [string, Promise<string>]
    made.delete(oldest)
    // Whoever still shows it keeps the decoded picture; only a later mount asks again.
    void old.then(value => { if (value.startsWith('blob:')) URL.revokeObjectURL(value) })
  }
  return job
}

export function useSlideThumb(imageUrl: string | undefined): string | null {
  const [shown, setShown] = useState<{ of: string; src: string } | null>(null)
  useEffect(() => {
    if (!imageUrl) return
    let alive = true
    void slideThumb(imageUrl).then(src => { if (alive) setShown({ of: imageUrl, src }) })
    return () => { alive = false }
  }, [imageUrl])
  return shown && shown.of === imageUrl ? shown.src : null
}
