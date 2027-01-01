'use client'

import { useAudioManager } from '@/lib/audio-manager'
import { pauseDemo } from './pause-demo'
import type { PreviewPlan } from './station-preview'

interface Active {
  id: string
  label: string
  stop: () => void
  audio?: HTMLAudioElement
  seek?: (fraction: number) => void
  volume?: (volume: number) => void
  unsubscribe?: () => void
}
let current: Active | null = null
const listeners = new Set<() => void>()
const emit = () => { for (const fn of listeners) fn() }

export function stationPreviewPlaying(): string | null { return current?.id ?? null }
export function stationPreviewLabel(): string | null { return current?.label ?? null }
export function subscribeStationPreview(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

export function stopStationPreview(): void {
  if (!current) return
  const was = current
  current = null
  was.unsubscribe?.()
  was.stop()
  emit()
}

/** Read directly from the media clock. No React updates or texture uploads for time passing. */
export function musicProgress(id: string): number {
  const audio = current?.id === id && current.seek ? current.audio : null
  return audio && audio.duration > 0 && Number.isFinite(audio.duration) ? Math.min(1, audio.currentTime / audio.duration) : 0
}

/** Seek the station's live track. The rendered selection can lag a press and is only needed to start playback. */
export function seekMusic(id: string, plan: PreviewPlan | null, fraction: number): void {
  if (!Number.isFinite(fraction)) return
  if (current?.id !== id || !current.seek) {
    if (plan?.kind !== 'music' || !playStationPreview(id, plan)) return
  }
  current?.seek?.(Math.max(0, Math.min(1, fraction)))
}

/** One context per short demo, closed on cancellation or completion. Decode before scheduling all three
 * words so network and decoding latency never become part of a pause. */
function playCount(entry: Active, limit: number | null, volume: number, done: () => void) {
  const context = new AudioContext()
  const controller = new AbortController()
  entry.stop = () => {
    controller.abort()
    void context.close().catch(() => {})
  }
  const gain = context.createGain()
  entry.volume = v => { gain.gain.value = v * 0.75 }
  entry.volume(volume)
  gain.connect(context.destination)
  const words = pauseDemo(limit)
  const clips = words.map(async word => {
    const response = await fetch(word.url, { signal: controller.signal })
    if (!response.ok) throw Error('Missing Studio count')
    return context.decodeAudioData(await response.arrayBuffer())
  })
  void Promise.all([context.resume(), Promise.all(clips)]).then(([, decoded]) => {
    if (entry !== current) return
    const base = context.currentTime + 0.03
    words.forEach((word, i) => {
      const voice = context.createBufferSource()
      voice.buffer = decoded[i]
      voice.connect(gain)
      if (i === words.length - 1) voice.onended = done
      voice.start(base + word.at / 1000, word.start / 1000, word.length / 1000)
    })
  }).catch(done)
}

/** The one current station owns the preview. Late failures or ended events cannot stop its successor. */
export function playStationPreview(id: string, plan: PreviewPlan | null): boolean {
  stopStationPreview()
  if (!plan || typeof window === 'undefined') return false
  const { muted, volume } = useAudioManager.getState()
  if (muted || volume <= 0) return false
  const entry: Active = { id, label: plan.label, stop: () => {} }
  current = entry
  const done = () => { if (current === entry) stopStationPreview() }
  try {
    if (plan.kind === 'pacing') playCount(entry, plan.limit, volume, done)
    else {
      const audio = new Audio(plan.url)
      entry.audio = audio
      entry.stop = () => {
        audio.onended = audio.onerror = audio.onloadedmetadata = null
        audio.pause()
        audio.removeAttribute('src')
        audio.load()
      }
      entry.volume = v => { audio.volume = Math.min(1, v * plan.gain) }
      entry.volume(volume)
      audio.onended = audio.onerror = done
      if (plan.kind === 'music') {
        entry.seek = fraction => {
          const jump = () => {
            if (current !== entry || !Number.isFinite(audio.duration)) return
            audio.onloadedmetadata = null
            audio.currentTime = Math.min(fraction * audio.duration, Math.max(0, audio.duration - 0.05))
          }
          if (audio.duration > 0 && Number.isFinite(audio.duration)) jump()
          else audio.onloadedmetadata = jump
        }
      }
      void audio.play().catch(done)
    }
    entry.unsubscribe = useAudioManager.subscribe((next, prev) => {
      if (next.muted || next.volume <= 0) done()
      else if (next.volume !== prev.volume) entry.volume?.(next.volume)
    })
  } catch { done(); return false }
  emit()
  return true
}

export async function playPersonalVoice(id: string): Promise<void> {
  const { muted, volume } = useAudioManager.getState()
  if (muted || volume <= 0) return
  stopStationPreview()
  const controller = new AbortController()
  const attempt: Active = { id, label: 'My voice', stop: () => controller.abort() }
  current = attempt
  emit()
  try {
    const response = await fetch('/api/studio/voice-preview', {
      method: 'POST',
      headers: { 'x-oasis-action': 'studio-voice-preview' },
      signal: controller.signal,
    })
    if (!response.ok) throw Error('Voice preview unavailable')
    const blob = await response.blob()
    if (current !== attempt) return
    const url = URL.createObjectURL(blob)
    if (!playStationPreview(id, { kind: 'voice', label: 'My voice', url, gain: 0.8 })) {
      URL.revokeObjectURL(url)
      return
    }
    const entry = current as Active
    const stop = entry.stop
    entry.stop = () => { stop(); URL.revokeObjectURL(url) }
  } catch {
    if (current === attempt) stopStationPreview()
  }
}

export function toggleStationPreview(id: string, plan: PreviewPlan | null): boolean {
  if (current?.id === id && (!plan || current.label === plan.label)) { stopStationPreview(); return false }
  return playStationPreview(id, plan)
}
