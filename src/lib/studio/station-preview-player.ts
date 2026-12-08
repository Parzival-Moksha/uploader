'use client'
// The one station preview playing now (station-preview.ts has what plays): one at a time, his volume and mute
// (the audio manager's), stopped by the same key or click that started it, by another station's, or when it ends.

import { useAudioManager } from '@/lib/audio-manager'
import type { PreviewPlan } from './station-preview'

let current: { id: string; label: string; stop: () => void } | null = null
const listeners = new Set<() => void>()
const emit = () => { for (const fn of listeners) fn() }

/** The station whose preview plays now, or null. */
export function stationPreviewPlaying(): string | null { return current?.id ?? null }
/** The setting it plays (a bed's name, a level). */
export function stationPreviewLabel(): string | null { return current?.label ?? null }
export function subscribeStationPreview(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

export function stopStationPreview(): void {
  if (!current) return
  const was = current
  current = null
  was.stop()
  emit()
}

/** Plays a station's preview (stopping any other). False when nothing can play: no plan, muted, the volume at 0. */
export function playStationPreview(id: string, plan: PreviewPlan | null): boolean {
  stopStationPreview()
  if (!plan || typeof window === 'undefined' || typeof Audio === 'undefined') return false
  const { muted, volume } = useAudioManager.getState()
  if (muted || volume <= 0) return false
  const audios: HTMLAudioElement[] = []
  const timers: number[] = []
  const start = (url: string, gain: number) => {
    const audio = new Audio(url)
    audio.volume = Math.max(0, Math.min(1, volume * gain))
    audios.push(audio)
    void audio.play().catch(() => { /* a file that will not play ends the preview with its timer */ })
  }
  const stop = () => {
    for (const t of timers) window.clearTimeout(t)
    for (const a of audios) { try { a.pause(); a.src = '' } catch { /* gone */ } }
  }
  const entry = { id, label: plan.label, stop }
  current = entry
  if (plan.kind === 'music') start(plan.url, plan.gain)
  else for (const step of plan.steps) timers.push(window.setTimeout(() => start(step.url, step.gain), step.atMs))
  // It ends by itself: a bed after its window, a level after its last sound.
  timers.push(window.setTimeout(() => { if (current === entry) stopStationPreview() }, plan.maxMs))
  emit()
  return true
}

/** The same key or click: plays it, or stops it when this station's preview of the same setting is playing. */
export function toggleStationPreview(id: string, plan: PreviewPlan | null): boolean {
  if (current?.id === id && (!plan || current.label === plan.label)) { stopStationPreview(); return false }
  return playStationPreview(id, plan)
}
