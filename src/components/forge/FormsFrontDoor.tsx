'use client'

// ░▒▓ FORMS FRONT DOOR — the lobby's one nudge and its paste dialog (Architect, 15 Dec 2026) ▓▒░
// forms.04515.xyz opens in a clean 3D lobby (src/lib/forms-front-door.ts). This is the only DOM on top of it:
//   - a pill that says what to do (walk to the glowing altar; then, in reach, paste your link). It is a button too, so a
//     phone user can skip the walk;
//   - the paste dialog (the Oasis's stock KitDialog, so it follows the menu look and the Forged polish): one field, one
//     button; then the result: Walk in, Copy link, Share, and the QR.
// The altar (E, the action button, a click or a tap on it) asks for the dialog with the FORMS_DOOR_OPEN_EVENT window event.

import { useCallback, useEffect, useRef, useState } from 'react'
import { KitButton, KitDialog, KitTextField } from '@/components/ui-kit'
import { getPlayerAvatarPose } from '@/lib/player-avatar-runtime'
import { getCameraSnapshot } from '@/lib/camera-bridge'
import { FORMS_DOOR_OPEN_EVENT, isFormsFrontDoorAltar } from '@/lib/spatial-web'
import { isPublicGoogleFormUrl } from '@/lib/forms-url'
import { formsDoorHint, formsDoorInReach } from '@/lib/forms-front-door-hint'
import { FORMS_TEMPLATES, FORMS_TEMPLATE_IDS, type FormsTemplateId } from '@/lib/forms-templates'
import { type FormHallLayout } from '@/lib/google-form-hall'
import { FormLayoutPicker } from '@/components/forge/FormLayoutPicker'
import { FormsTemplatePreview } from '@/components/forge/FormsTemplatePreview'
import { useOasisStore } from '@/store/oasisStore'

type Made = { worldUrl: string; qrUrl?: string; worldName: string; fieldCount: number; showcase?: boolean; template?: FormsTemplateId }

export function FormsFrontDoor({ mobile }: { mobile: boolean }) {
  const altar = useOasisStore(s => s.spatialWebObjects.find(isFormsFrontDoorAltar) ?? null)
  const altarId = altar?.id ?? null
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState('')
  const [layout, setLayout] = useState<FormHallLayout>('hall')
  const [layoutPicked, setLayoutPicked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [made, setMade] = useState<Made | null>(null)
  const [copied, setCopied] = useState(false)
  const [near, setNear] = useState(false)
  const altarRef = useRef(altar)
  altarRef.current = altar

  useEffect(() => {
    if (!altarId) return
    const show = () => setOpen(true)
    window.addEventListener(FORMS_DOOR_OPEN_EVENT, show)
    return () => window.removeEventListener(FORMS_DOOR_OPEN_EVENT, show)
  }, [altarId])

  // Near the altar or not: twice a second is plenty for a label.
  useEffect(() => {
    if (!altarId) return
    const tick = () => {
      const target = altarRef.current
      const actor = getPlayerAvatarPose()?.position ?? getCameraSnapshot()?.position ?? null
      setNear(Boolean(target && formsDoorInReach(actor, target, useOasisStore.getState().transforms)))
    }
    tick()
    const timer = window.setInterval(tick, 400)
    return () => window.clearInterval(timer)
  }, [altarId])

  const close = useCallback(() => { if (!busy) setOpen(false) }, [busy])

  const selectLayout = useCallback((next: FormHallLayout) => {
    setLayout(next)
    setLayoutPicked(true)
  }, [])

  // One runner for all doors: a pasted Google Form link, the built-in showcase, or a sample template.
  const run = useCallback(async (payload: { formUrl: string; layout: FormHallLayout } | { showcase: true; layout: FormHallLayout } | { template: FormsTemplateId; layout?: FormHallLayout }) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await fetch('/api/session/init', { credentials: 'same-origin' }).catch(() => null)
      const response = await fetch('/api/forms/create', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const result = await response.json().catch(() => null) as { ok?: boolean; message?: string; worldUrl?: string; qrUrl?: string; worldName?: string; fieldCount?: number } | null
      if (!response.ok || !result?.ok || !result.worldUrl) {
        setError(result?.message || ('formUrl' in payload ? 'Could not build the hall. Is the form public?' : 'Could not build the sample. Try again in a moment.'))
        return
      }
      setMade({ worldUrl: result.worldUrl, qrUrl: result.qrUrl, worldName: result.worldName || 'Your form', fieldCount: result.fieldCount ?? 0, showcase: 'showcase' in payload, template: 'template' in payload ? payload.template : undefined })
    } catch {
      setError('The network dropped. Try again.')
    } finally {
      setBusy(false)
    }
  }, [busy])

  const build = useCallback(async (event?: React.FormEvent) => {
    event?.preventDefault()
    const formUrl = url.trim()
    if (busy) return
    if (!isPublicGoogleFormUrl(formUrl)) {
      setError('Paste a public Google Forms link: docs.google.com/forms/... or forms.gle/...')
      return
    }
    await run({ formUrl, layout })
  }, [url, busy, layout, run])

  const buildShowcase = useCallback(() => { void run({ showcase: true, layout }) }, [layout, run])
  const buildTemplate = useCallback((template: FormsTemplateId) => {
    void run(layoutPicked ? { template, layout } : { template })
  }, [layout, layoutPicked, run])

  const pasteFromClipboard = useCallback(async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim()
      if (text) { setUrl(text); setError('') }
    } catch { /* the browser said no: the field is right there */ }
  }, [])

  const copyLink = useCallback(async () => {
    if (!made) return
    try {
      await navigator.clipboard.writeText(made.worldUrl)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      window.prompt('Copy this link', made.worldUrl)
    }
  }, [made])

  const share = useCallback(() => {
    if (!made) return
    void navigator.share?.({ title: made.worldName, url: made.worldUrl }).catch(() => null)
  }, [made])

  const again = useCallback(() => { setMade(null); setUrl(''); setError(''); setCopied(false) }, [])

  if (!altarId) return null
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'
  const hint = formsDoorHint(near, mobile)
  const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches

  return (
    <>
      {!open && (
        <div data-forms-door-hint data-mobile={mobile ? '1' : undefined} className="pointer-events-none fixed inset-x-0 top-3 z-[calc(var(--z-hud)_+_11)] flex justify-center px-3">
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="pointer-events-auto flex max-w-full flex-col items-center gap-1 rounded-2xl border-2 border-white bg-[#070b1a] px-7 py-3.5 text-center text-white shadow-[0_0_34px_rgba(255,255,255,0.35)]"
            style={{ animation: 'formsDoorPulse 1.6s ease-in-out infinite' }}
          >
            <span className="text-[22px] font-black uppercase leading-tight tracking-[0.1em] text-white">{hint.title}</span>
            <span className="text-[15px] font-semibold tracking-wide text-[#9fd8ff]">{hint.sub}</span>
          </button>
          <style>{'@keyframes formsDoorPulse{0%,100%{box-shadow:0 0 22px rgba(255,255,255,.3)}50%{box-shadow:0 0 46px rgba(255,255,255,.75)}}/* Desktop: low and centred, over the walk, so it never covers the sign on the entrance arch. */[data-forms-door-hint]:not([data-mobile]){top:auto;bottom:36px}/* Phones: the menu column (left) and Fullscreen (right) own the top corners and the altar is ahead, so portrait puts the pill low, over the aisle and above the thumbs; landscape keeps it low between the thumbstick and the jump/dash buttons, so it never covers the sign on the entrance arch. */[data-forms-door-hint][data-mobile]{top:auto;bottom:calc(env(safe-area-inset-bottom,0px) + 205px)}[data-forms-door-hint][data-mobile] button{padding:10px 18px}[data-forms-door-hint][data-mobile] button span:first-child{font-size:18px}[data-forms-door-hint][data-mobile] button span:last-child{font-size:13px}@media (orientation:landscape){[data-forms-door-hint][data-mobile]{top:auto;bottom:10px;padding-left:150px;padding-right:190px}}@media (prefers-reduced-motion:reduce){[data-forms-door-hint] button{animation:none!important}}'}</style>
        </div>
      )}
      <KitDialog
        open={open}
        onClose={close}
        wide
        title={made ? 'Your hall is ready' : 'Paste your Google Form'}
        actions={made ? (
          <KitButton variant="primary" onClick={() => { window.location.assign(made.worldUrl) }}>Walk in</KitButton>
        ) : (
          <>
            <KitButton onClick={close} disabled={busy}>Not now</KitButton>
            <KitButton variant="primary" onClick={() => void build()} disabled={busy || !url.trim()}>{busy ? 'Building…' : 'Build my hall'}</KitButton>
          </>
        )}
      >
        <div data-forms-door-dialog>
          {made ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'flex-start' }}>
              {made.qrUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={made.qrUrl} alt="QR code for your hall" width={132} height={132} style={{ borderRadius: 8, background: '#fff', flex: '0 0 auto' }} />
              ) : null}
              <div style={{ flex: '1 1 190px', minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: 16, overflowWrap: 'anywhere' }}>{made.worldName}</div>
                <div style={{ opacity: 0.8, margin: '2px 0 10px' }}>{made.fieldCount} gate{made.fieldCount === 1 ? '' : 's'} to walk through. Share the link or let someone scan the code.</div>
                <div style={{ fontSize: 12, wordBreak: 'break-all', opacity: 0.75, marginBottom: 10 }}>{made.worldUrl}</div>
                {made.showcase ? <div style={{ fontSize: 12.5, opacity: 0.85, marginBottom: 10 }}>This is a showcase: every question type is here to try. Its Send button keeps nothing.</div> : null}
                {made.template ? <div data-forms-template-note={made.template} style={{ fontSize: 12.5, opacity: 0.85, marginBottom: 10 }}>{made.template === 'quiz' ? 'A sample: Send has the Oasis check your answers and tell you which you missed. It does not save them or send them to Google or Gemini.' : 'A sample to look around: Send keeps nothing.'}</div> : null}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <KitButton onClick={() => void copyLink()}>{copied ? 'Copied' : 'Copy link'}</KitButton>
                  {canShare && <KitButton onClick={share}>Share</KitButton>}
                  <KitButton onClick={again}>Another form</KitButton>
                </div>
              </div>
            </div>
          ) : (
            <form onSubmit={event => void build(event)}>
              <KitTextField
                size="large"
                label="Form link"
                value={url}
                onChange={event => { setUrl(event.target.value); if (error) setError('') }}
                placeholder="https://forms.gle/…"
                inputMode="url"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                disabled={busy}
                {...(coarse ? {} : { 'data-kit-autofocus': '' })}
              />
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8, flexWrap: 'wrap' }}>
                {typeof navigator !== 'undefined' && typeof navigator.clipboard?.readText === 'function' && (
                  <KitButton type="button" onClick={() => void pasteFromClipboard()} disabled={busy}>Paste</KitButton>
                )}
                <span style={{ opacity: 0.75, fontSize: 12.5 }}>The form must be public (no sign-in).</span>
              </div>
              <FormLayoutPicker value={layout} onChange={selectLayout} disabled={busy} />
              <div data-forms-templates style={{ margin: '14px 0 0', borderTop: '1px solid rgba(255,255,255,0.14)', paddingTop: 12 }}>
                <div style={{ fontWeight: 800, fontSize: 13.5, marginBottom: 2 }}>No form handy? Start from a sample</div>
                <div style={{ opacity: 0.75, fontSize: 12, marginBottom: 8 }}>Same kind of form, a different kind of world. One click builds it.</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
                  {FORMS_TEMPLATE_IDS.map(id => {
                    const template = FORMS_TEMPLATES[id]
                    return (
                      <button
                        key={id}
                        type="button"
                        data-forms-template={id}
                        onClick={() => buildTemplate(id)}
                        disabled={busy}
                        style={{ textAlign: 'left', cursor: busy ? 'default' : 'pointer', color: 'inherit', font: 'inherit', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.18)', borderRadius: 12, padding: 8, display: 'flex', flexDirection: 'column', gap: 6, opacity: busy ? 0.6 : 1 }}
                      >
                        <FormsTemplatePreview id={id} />
                        <span style={{ fontWeight: 800, fontSize: 13.5 }}>{template.title}</span>
                        <span style={{ fontSize: 12, opacity: 0.85 }}>{template.blurb}</span>
                        <span style={{ fontSize: 11.5, opacity: 0.6 }}>{template.look}</span>
                      </button>
                    )
                  })}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
                  <KitButton type="button" data-forms-door-showcase onClick={buildShowcase} disabled={busy}>Every question type</KitButton>
                  <span style={{ opacity: 0.75, fontSize: 12, flex: '1 1 160px' }}>A desert hall with one of each kind of question.</span>
                </div>
              </div>
              {error ? <p role="alert" style={{ color: '#fda4af', margin: '10px 0 0' }}>{error}</p> : null}
              {busy ? <p role="status" style={{ margin: '10px 0 0', opacity: 0.85 }}>Building your hall…</p> : null}
              <button type="submit" hidden aria-hidden tabIndex={-1} />
              <p style={{ opacity: 0.6, fontSize: 11.5, margin: '12px 0 0' }}>
                We keep only the questions and choices, as an unlisted world, so your link keeps working. Answers to your own form go straight to your Google Form. The Oasis draws the QR code without sharing your link with a QR service.
              </p>
            </form>
          )}
        </div>
      </KitDialog>
    </>
  )
}
