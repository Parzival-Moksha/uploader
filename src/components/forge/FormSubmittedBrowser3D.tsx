'use client'
// The package displays the receipt locally, including for live forms.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Html } from '@react-three/drei'
import { useOasisStore } from '@/store/oasisStore'

export interface SubmittedFormBrowserPayload {
  formId: string
  submitId: string
  submittedAt: string
  sourceWorldId?: string | null
  title?: string
  embedUrl: string | null
  isSample: boolean
  rows: Array<{ question: string; answer: string }>
  position: [number, number, number]
  rotationY: number
  delayMs: number
}

/** Matches Scene.tsx displayed-world identity so hosted read-only visits clear when viewingWorldId changes. */
export function resolveDisplayedFormWorldId(state: {
  isViewMode?: boolean
  viewingWorldId?: string | null
  activeWorldId?: string | null
}): string | null {
  return (state.isViewMode ? (state.viewingWorldId || state.activeWorldId) : state.activeWorldId) ?? null
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * Local read-only HTML sheet rendered inside a sandboxed srcDoc iframe when no embeddable viewform URL is available.
 * Keeps wording strictly truthful: only sample forms say "nothing was posted to Google"; real sent forms without
 * an embeddable formUrl display a plain confirmation summary of the answers that were sent.
 */
export function buildLocalPreviewHtml(
  title: string,
  rows: Array<{ question: string; answer: string }>,
  isSample: boolean,
): string {
  const rowHtml = rows.map(r => `
    <div class="card">
      <div class="q">${escapeHtml(r.question)}</div>
      <div class="a">${escapeHtml(r.answer || '—')}</div>
    </div>
  `).join('')
  const subtitle = isSample
    ? 'Sample preview. Your answers stayed on this computer.'
    : 'Your answers were sent to Google Forms. This read-only copy stays on this computer.'
  const badge = isSample ? '✓ Answers recorded in 3D' : '✓ Sent to Google Forms'
  const footer = isSample
    ? 'Google Forms embed preview (sample mode — nothing was posted to Google)'
    : 'Local read-only copy — already sent to Google Forms'
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: "Segoe UI", Roboto, system-ui, sans-serif; background: #f0ebf8; color: #202124; padding: 14px; }
  .header { background: #fff; border-top: 8px solid #673ab7; border-radius: 8px; padding: 16px 18px; margin-bottom: 12px; box-shadow: 0 1px 3px rgba(0,0,0,0.12); }
  .header h1 { margin: 0 0 6px; font-size: 20px; font-weight: 600; }
  .header p { margin: 0; font-size: 13px; color: #5f6368; }
  .badge { display: inline-block; margin-top: 8px; background: #e6f4ea; color: #137333; font-size: 12px; font-weight: 600; padding: 4px 10px; border-radius: 999px; }
  .card { background: #fff; border-radius: 8px; padding: 14px 18px; margin-bottom: 10px; box-shadow: 0 1px 2px rgba(0,0,0,0.08); }
  .q { font-size: 13px; font-weight: 600; color: #3c4043; margin-bottom: 6px; }
  .a { font-size: 14px; color: #1a73e8; background: #f8f9fa; border: 1px solid #dadce0; border-radius: 6px; padding: 8px 10px; }
  .note { font-size: 12px; color: #5f6368; text-align: center; padding: 8px 6px 4px; }
</style>
</head>
<body>
  <div class="header">
    <h1>${escapeHtml(title || 'Google Form')}</h1>
    <p>${escapeHtml(subtitle)}</p>
    <span class="badge">${escapeHtml(badge)}</span>
  </div>
  ${rowHtml}
  <div class="note">${escapeHtml(footer)}</div>
</body>
</html>`
}

export function FormSubmittedBrowser3D() {
  const displayedWorldId = useOasisStore(s => resolveDisplayedFormWorldId(s))
  const displayedWorldIdRef = useRef<string | null>(displayedWorldId)
  displayedWorldIdRef.current = displayedWorldId
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [preview, setPreview] = useState<SubmittedFormBrowserPayload | null>(null)
  const [visible, setVisible] = useState(false)

  // Always cancel pending delayed reveals and clear any open preview when the displayed world changes
  // (covers both activeWorldId switches and hosted read-only viewingWorldId transitions).
  useEffect(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    setPreview(null)
    setVisible(false)
  }, [displayedWorldId])

  useEffect(() => {
    const onSubmitted = (event: Event) => {
      const detail = (event as CustomEvent<SubmittedFormBrowserPayload>).detail
      if (!detail || !detail.formId) return
      const currentWorld = displayedWorldIdRef.current
      const boundWorld = detail.sourceWorldId ?? currentWorld
      // Ignore stale events targeting a world that is no longer displayed.
      if (detail.sourceWorldId && currentWorld && detail.sourceWorldId !== currentWorld) return
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
      const boundPayload: SubmittedFormBrowserPayload = {
        ...detail,
        sourceWorldId: boundWorld,
      }
      setPreview(boundPayload)
      setVisible(false)
      timerRef.current = setTimeout(() => {
        timerRef.current = null
        if (boundWorld && displayedWorldIdRef.current !== boundWorld) return
        setVisible(true)
      }, Math.max(0, detail.delayMs ?? 1000))
    }
    window.addEventListener('oasis:form-submitted-preview', onSubmitted)
    return () => {
      window.removeEventListener('oasis:form-submitted-preview', onSubmitted)
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }
  }, [])

  const fallbackDoc = useMemo(() => {
    if (!preview) return undefined
    return buildLocalPreviewHtml(preview.title || 'Google Form', preview.rows, Boolean(preview.isSample))
  }, [preview])

  if (!preview || !visible) return null
  if (preview.sourceWorldId && displayedWorldId && preview.sourceWorldId !== displayedWorldId) return null

  return (
    <group position={preview.position} rotation={[0, preview.rotationY, 0]}>
      {/* Slim dark bronze stand backing so the window sits naturally in 3D space */}
      <mesh position={[0, 0, -0.04]}>
        <boxGeometry args={[2.38, 2.74, 0.05]} />
        <meshStandardMaterial color="#1f1b18" metalness={0.55} roughness={0.42} />
      </mesh>
      <mesh position={[0, 0, -0.055]}>
        <boxGeometry args={[2.48, 2.84, 0.03]} />
        <meshStandardMaterial color="#9c7a38" metalness={0.72} roughness={0.34} />
      </mesh>

      <Html
        transform
        position={[0, 0, 0.01]}
        distanceFactor={3.3}
        style={{ width: '480px', height: '550px', pointerEvents: 'auto' }}
      >
        <div
          data-form-submitted-browser=""
          className="flex h-full w-full flex-col overflow-hidden rounded-lg border border-amber-400/50 bg-slate-950 text-slate-100 shadow-2xl"
          onPointerDown={e => e.stopPropagation()}
          onWheel={e => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-2 border-b border-amber-400/30 bg-amber-950/90 px-3 py-2">
            <span className="text-[12px] font-semibold tracking-wide text-amber-100">
              Already sent — this is only to look at
            </span>
            <button
              type="button"
              onClick={() => { setVisible(false); setPreview(null) }}
              className="rounded border border-amber-300/35 bg-black/35 px-2 py-0.5 text-[11px] font-medium text-amber-100 hover:bg-amber-900/60"
            >
              Close
            </button>
          </div>
          <div className="relative flex-1 overflow-hidden bg-white">
            <iframe data-form-submitted-iframe="" srcDoc={fallbackDoc} title="Submitted Form Preview" sandbox="" className="h-full w-full border-0" />
          </div>
        </div>
      </Html>
    </group>
  )
}
