'use client'

import { KitButton, KitPanel } from '@/components/ui-kit'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useUILayer } from '@/lib/input-manager'
import { useAudioManager } from '@/lib/audio-manager'
import { useOasisStore } from '@/store/oasisStore'
import {
  buildAudioPlacementPending,
  buildOwnPicturePlacementPending,
  buildVideoPlacementPending,
} from '@/lib/forge/placement-builders'
import { fileMatchesUploadKind, uploadAccept, uploadMediaFile } from '@/lib/media/visitor-upload'

export type UploadKind = 'audio' | 'video' | 'image'

type UploadPanelDetail = {
  kind?: UploadKind
}

// ─═̷─ Per-kind size caps. Enforced client-side so we fail fast before
// burning a multi-MB POST that nginx (25M body cap) would only reject
// at the very end with a confusing 413 HTML page. Numbers chosen to
// match the openclaw.04515.xyz vhost — bump both if you bump one. ─═̷─
const MAX_BYTES: Record<UploadKind, number> = {
  image: 2 * 1024 * 1024,   // 2 MB
  audio: 10 * 1024 * 1024,  // 10 MB
  video: 20 * 1024 * 1024,  // 20 MB
}

function maxSizeLabel(kind: UploadKind): string {
  const mb = MAX_BYTES[kind] / (1024 * 1024)
  return `${mb} MB`
}

const KIND_META: Record<UploadKind, { title: string; subtitle: string; accept: string; emoji: string }> = {
  audio: {
    title: 'Upload MP3',
    subtitle: `Drop an audio file (max ${maxSizeLabel('audio')}) to add it to the world library.`,
    accept: uploadAccept('sound'),
    emoji: '🎵',
  },
  video: {
    title: 'Upload MP4',
    subtitle: `Drop a video file (max ${maxSizeLabel('video')}) to place a video panel in the world.`,
    accept: uploadAccept('video'),
    emoji: '🎬',
  },
  image: {
    title: 'Upload Image',
    subtitle: `Drop an image (max ${maxSizeLabel('image')}) to place a framed picture in the world.`,
    accept: uploadAccept('picture'),
    emoji: '🖼️',
  },
}

const UPLOAD_KIND: Record<UploadKind, 'sound' | 'video' | 'picture'> = { audio: 'sound', video: 'video', image: 'picture' }

/** By type, or by name when a phone gives an .ogg no audio type (lib/media/visitor-upload.ts). */
function fileMatchesKind(file: File, kind: UploadKind): boolean {
  return fileMatchesUploadKind(file, UPLOAD_KIND[kind])
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** The panel's words in each look: pale on the dark panels (Forged, Rune, Glass), the panel's own ink on Parchment's light wood interior. */
const UPLOAD_CSS = `
[data-upload-panel] .up-sub { color: rgba(255,255,255,0.62); }
[data-upload-panel] .up-drop { color: #fff8e6; }
[data-upload-panel] .up-hint { color: rgba(255,255,255,0.5); }
[data-upload-panel] .up-status { color: rgba(167,243,208,0.9); }
[data-upload-panel] .up-error { color: rgba(254,205,211,0.9); }
[data-upload-panel][data-kit-style="parchment"] .up-sub, [data-upload-panel][data-kit-style="parchment"] .up-hint { color: #3f2a10; }
[data-upload-panel][data-kit-style="parchment"] .up-drop { color: #2b1a08; }
[data-upload-panel][data-kit-style="parchment"] .up-status { color: #12502a; font-weight: 700; }
[data-upload-panel][data-kit-style="parchment"] .up-error { color: #8a1a14; font-weight: 700; }
[data-upload-panel][data-kit-style="parchment"] .up-zone:not([data-dragging]) { border-color: rgba(63,42,16,0.55); background: rgba(255,248,226,0.35); }
`

export function UploadPanel() {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<UploadKind>('image')
  const [dragging, setDragging] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useUILayer('upload-panel', open)

  const meta = KIND_META[kind]

  const close = useCallback(() => {
    useAudioManager.getState().play('buttonClick')
    setOpen(false)
    setStatus(null)
    setError(null)
    setUploading(false)
    setDragging(false)
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<UploadPanelDetail>).detail
      if (detail?.kind) setKind(detail.kind)
      setOpen(true)
      setStatus(null)
      setError(null)
      useAudioManager.getState().play('buttonClick')
    }
    window.addEventListener('oasis:open-upload-panel', onOpen)
    return () => window.removeEventListener('oasis:open-upload-panel', onOpen)
  }, [])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'Escape') close()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [close, open])

  const handleFiles = useCallback(async (fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter(f => fileMatchesKind(f, kind))
    if (files.length === 0) {
      setError(`No matching ${kind} files`)
      return
    }
    const file = files[0]
    if (file.size > MAX_BYTES[kind]) {
      setError(`${file.name} is ${formatBytes(file.size)} — ${kind} cap is ${maxSizeLabel(kind)}.`)
      setStatus(null)
      return
    }
    if (files.length > 1) {
      setStatus(`Uploading ${file.name} (extra files ignored — one at a time)…`)
    } else {
      setStatus(`Uploading ${file.name}…`)
    }
    setUploading(true)
    setError(null)

    let uploadedUrl: string | null = null
    let uploadedName: string | null = null
    try {
      // One way up (lib/media/visitor-upload.ts): the doorman's /api/demo/upload on the deployed Oasis, where
      // /api/media/upload is shut (the owner's phone playtest, 14 Dec), and the server's own words when it refuses.
      const up = await uploadMediaFile(file, { kind: UPLOAD_KIND[kind], worldId: useOasisStore.getState().activeWorldId })
      if (!up.ok) {
        setUploading(false)
        setStatus(null)
        setError(up.line)
        return
      }
      uploadedUrl = up.url
      uploadedName = up.name
    } catch (err) {
      console.error('[UploadPanel] Error uploading:', err)
      setUploading(false)
      setStatus(null)
      setError('Upload failed')
      return
    }

    setUploading(false)

    const store = useOasisStore.getState()
    if (kind === 'image') {
      store.enterPlacementMode(buildOwnPicturePlacementPending(uploadedName, uploadedUrl))
    } else if (kind === 'video') {
      store.enterPlacementMode(buildVideoPlacementPending({
        name: uploadedName,
        videoUrl: uploadedUrl,
        frameStyle: 'baroque',
        frameThickness: 7,
      }))
    } else {
      store.enterPlacementMode(buildAudioPlacementPending({
        catalogId: 'kf_radio',
        name: uploadedName,
        path: '/models/kenney-furniture/radio.glb',
        defaultScale: 2,
        audioUrl: uploadedUrl,
      }))
    }

    // Close the panel — placement happens via tap/click in the world.
    setOpen(false)
    setStatus(null)
    setDragging(false)
  }, [kind])

  if (!open) return null

  return (
    <div
      data-ui-panel
      className="fixed right-4 top-4 z-[var(--z-panel)] flex max-h-[calc(100dvh-2rem)] w-[min(420px,calc(100vw-2rem))] flex-col max-[700px]:right-2 max-[700px]:top-[58px] max-[700px]:max-h-[calc(100dvh-66px)] max-[700px]:w-[min(320px,calc(100vw-1rem))] [@media(max-height:480px)]:top-2 [@media(max-height:480px)]:max-h-[calc(100dvh-16px)]"
      onMouseDown={event => event.stopPropagation()}
    >
      <style>{UPLOAD_CSS}</style>
      <KitPanel
        data-upload-panel=""
        className="min-h-0 flex-1"
        title={
          <span className="block min-w-0">
            <span className="block text-[10px] font-black uppercase tracking-[0.24em] opacity-70">{meta.emoji} Upload</span>
            <span className="mt-0.5 block truncate">{meta.title}</span>
          </span>
        }
        onClose={close}
      >
        <p className="up-sub mb-3 text-xs leading-5 [@media(max-height:480px)]:mb-2 [@media(max-height:480px)]:truncate">{meta.subtitle}</p>

        <div
          className={[
            'up-zone flex aspect-[3/2] w-full cursor-pointer [@media(max-height:480px)]:aspect-auto [@media(max-height:480px)]:h-16 items-center justify-center rounded-[3px] border-2 border-dashed p-4 [@media(max-height:480px)]:p-1.5 text-center transition',
            dragging
              ? 'border-amber-300/80 bg-amber-300/10 shadow-[0_0_30px_rgba(251,191,36,0.35)]'
              : 'border-amber-200/30 bg-black/30 hover:border-amber-200/55 hover:bg-black/20',
          ].join(' ')}
          data-dragging={dragging ? '1' : undefined}
          onClick={() => !uploading && inputRef.current?.click()}
          onDragOver={event => {
            event.preventDefault()
            event.stopPropagation()
            if (!dragging) setDragging(true)
          }}
          onDragEnter={event => {
            event.preventDefault()
            event.stopPropagation()
            setDragging(true)
          }}
          onDragLeave={event => {
            event.preventDefault()
            event.stopPropagation()
            setDragging(false)
          }}
          onDrop={event => {
            event.preventDefault()
            event.stopPropagation()
            setDragging(false)
            if (event.dataTransfer?.files?.length) {
              void handleFiles(event.dataTransfer.files)
            }
          }}
        >
          <div>
            <div className="text-3xl [@media(max-height:480px)]:hidden">{meta.emoji}</div>
            <div className="up-drop mt-2 text-[11px] font-black uppercase tracking-[0.16em] [@media(max-height:480px)]:mt-0">
              {uploading ? 'Uploading…' : 'Drop file here'}
            </div>
            <div className="up-hint mt-1 text-[10px] [@media(max-height:480px)]:mt-0.5">
              {uploading ? 'Hang tight' : 'or tap to browse'}
            </div>
          </div>
        </div>

        <input
          ref={inputRef}
          type="file"
          accept={meta.accept}
          multiple
          className="hidden"
          onChange={event => {
            const files = event.target.files
            if (files && files.length > 0) void handleFiles(files)
            event.target.value = ''
          }}
        />

        <div className="mt-3 flex items-center justify-between gap-2">
          <KitButton variant="primary" disabled={uploading} onClick={() => inputRef.current?.click()}>
            Browse…
          </KitButton>
          <KitButton onClick={close}>
            Cancel
          </KitButton>
        </div>

        {status && (
          <p className="up-status mt-3 text-[11px] leading-5">{status}</p>
        )}
        {error && (
          <p className="up-error mt-3 text-[11px] leading-5">{error}</p>
        )}
      </KitPanel>
    </div>
  )
}
