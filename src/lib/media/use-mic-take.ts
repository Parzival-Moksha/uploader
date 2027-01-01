'use client'
// The Record-your-mic button's state and actions (lib/media/mic-take.ts says what and why). Hipster's sound window:
//   const mic = useMicTake()
//   mic.available.ok ? <button onClick={mic.recording ? mic.stop : mic.start}>{mic.recording ? `Stop ${mic.clock}` : 'Record your mic'}</button>
//                    : <span>{mic.available.line}</span>
//   mic.line: one plain line after a failure (denied, nothing recorded, could not keep). mic.state for the look.
// Stop keeps the take through /api/media/upload and hands it to placement like an uploaded sound (the radio, its
// audioUrl); the mic is released at stop, at cancel, at the cap and when the window unmounts.

import { useCallback, useEffect, useRef, useState } from 'react'
import { useOasisStore } from '@/store/oasisStore'
import { agentGetUserMedia } from '@/lib/voice/mic-device'
import { keepMicIfWanted } from '@/lib/voice/mic-still-wanted'
import { buildAudioPlacementPending } from '@/lib/forge/placement-builders'
import { uploadMediaFile, uploadsHere } from './visitor-upload'
import {
  MIC_TAKE_DENIED_LINE, MIC_TAKE_EMPTY_LINE, MIC_TAKE_MAX_SECONDS, MIC_TAKE_UPLOAD_LINE,
  micTakeAvailable, micTakeClock, micTakeFileName, micTakeMimeType, type MicTakeState,
} from './mic-take'
import { isHostedBuild } from '../hosted-build'

const HOSTED = isHostedBuild()

export function useMicTake() {
  const [state, setState] = useState<MicTakeState>('idle')
  const [seconds, setSeconds] = useState(0)
  const [line, setLine] = useState('')
  const recorder = useRef<MediaRecorder | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const chunks = useRef<Blob[]>([])
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)
  const cancelled = useRef(false)
  // The press whose question the browser is showing; 0: none. A stop, a cancel or the window closing clears it.
  const asking = useRef(0)
  const presses = useRef(0)
  // The deployed Oasis records while its uploads are open (the doorman's switch; the owner, 1 Dec 23:30), 20 s a take.
  const [hostedOpen, setHostedOpen] = useState<{ open: boolean; maxTakeSeconds: number | null } | null>(null)
  useEffect(() => {
    if (!HOSTED) return
    let live = true
    void uploadsHere().then(here => { if (live) setHostedOpen(here) })
    return () => { live = false }
  }, [])
  const maxSeconds = HOSTED ? (hostedOpen?.maxTakeSeconds ?? 20) : MIC_TAKE_MAX_SECONDS

  const available = micTakeAvailable({
    hosted: HOSTED && !hostedOpen?.open,
    hasGetUserMedia: typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia),
    hasRecorder: typeof window !== 'undefined' && typeof window.MediaRecorder === 'function',
  })

  const release = useCallback(() => {
    if (timer.current) { clearInterval(timer.current); timer.current = null }
    stream.current?.getTracks().forEach(track => track.stop())
    stream.current = null
  }, [])

  const keep = useCallback(async (blob: Blob, mimeType: string) => {
    if (!blob.size) { setState('error'); setLine(MIC_TAKE_EMPTY_LINE); return }
    setState('keeping')
    try {
      const name = micTakeFileName(mimeType || blob.type)
      const file = new File([blob], name, { type: (mimeType || blob.type || 'audio/webm').split(';')[0] })
      const up = await uploadMediaFile(file, { kind: 'sound', take: HOSTED, worldId: useOasisStore.getState().activeWorldId })
      if (!up.ok) { setState('error'); setLine(HOSTED ? up.line : MIC_TAKE_UPLOAD_LINE); return }
      const data = { url: up.url }
      // Placed like an uploaded sound (UploadPanel's audio branch): he taps where it goes.
      useOasisStore.getState().enterPlacementMode(buildAudioPlacementPending({
        name: name.replace(/\.[a-z0-9]+$/, ''),
        audioUrl: data.url,
      }))
      setState('idle')
      setLine('')
    } catch {
      setState('error')
      setLine(MIC_TAKE_UPLOAD_LINE)
    }
  }, [])

  const stop = useCallback(() => {
    if (asking.current) { asking.current = 0; setState('idle'); return }
    const r = recorder.current
    if (r && r.state !== 'inactive') r.stop()
    else release()
  }, [release])

  const start = useCallback(async () => {
    if (!available.ok || state === 'asking' || state === 'recording' || state === 'keeping') return
    setLine('')
    setSeconds(0)
    setState('asking')
    cancelled.current = false
    const press = ++presses.current
    asking.current = press
    const wanted = () => asking.current === press
    let media: MediaStream
    try {
      // The browser's own permission prompt, on this press only.
      // Through the agent mic fence: refused in a Collab Room; entering one stops the take's tracks.
      media = await agentGetUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    } catch {
      if (!wanted()) return
      asking.current = 0
      setState('error')
      setLine(MIC_TAKE_DENIED_LINE)
      return
    }
    if (!keepMicIfWanted(media, wanted, kept => { stream.current = kept })) return
    asking.current = 0
    const mimeType = micTakeMimeType(type => MediaRecorder.isTypeSupported(type))
    const r = new MediaRecorder(media, mimeType ? { mimeType, audioBitsPerSecond: 64_000 } : undefined)
    recorder.current = r
    chunks.current = []
    r.ondataavailable = event => { if (event.data && event.data.size) chunks.current.push(event.data) }
    r.onstop = () => {
      release()
      recorder.current = null
      if (cancelled.current) { setState('idle'); return }
      void keep(new Blob(chunks.current, { type: r.mimeType || mimeType || 'audio/webm' }), r.mimeType || mimeType)
    }
    const startedAt = Date.now()
    timer.current = setInterval(() => {
      const s = (Date.now() - startedAt) / 1000
      setSeconds(s)
      if (s >= maxSeconds) stop()
    }, 250)
    r.start(1000)
    setState('recording')
  }, [available.ok, keep, maxSeconds, release, state, stop])

  const cancel = useCallback(() => {
    cancelled.current = true
    stop()
  }, [stop])

  // The window closed mid-take, or while the browser still asked: the mic is let go, nothing is kept.
  useEffect(() => () => {
    cancelled.current = true
    asking.current = 0
    const r = recorder.current
    if (r && r.state !== 'inactive') { try { r.stop() } catch { /* gone */ } }
    release()
  }, [release])

  return { available, state, recording: state === 'recording', seconds, clock: micTakeClock(seconds), line, start, stop, cancel }
}
