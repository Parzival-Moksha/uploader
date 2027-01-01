'use client'
// Forms v2 front door (Architect, 13 Dec 2026): paste a public Google Form link, get a walkable 3D hall and its link.
// Works on a phone: one big field, one big button. Needs only the oasis_session cookie (/api/session/init sets it).

import { useState } from 'react'
import { type FormHallLayout } from '@/lib/google-form-hall'
import { FormLayoutPicker } from '@/components/forge/FormLayoutPicker'

type Made = { worldUrl: string; qrUrl?: string; worldName: string; fieldCount: number }

export function FormsMaker() {
  const [url, setUrl] = useState('')
  const [layout, setLayout] = useState<FormHallLayout>('hall')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [made, setMade] = useState<Made | null>(null)
  const [copied, setCopied] = useState(false)

  async function make(event: React.FormEvent) {
    event.preventDefault()
    const formUrl = url.trim()
    if (!formUrl || busy) return
    setBusy(true)
    setError('')
    setMade(null)
    try {
      await fetch('/api/session/init', { credentials: 'same-origin' })
      const response = await fetch('/api/forms/create', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ formUrl, layout }),
      })
      const result = await response.json().catch(() => null) as { ok?: boolean; message?: string; worldUrl?: string; qrUrl?: string; worldName?: string; fieldCount?: number } | null
      if (!response.ok || !result?.ok || !result.worldUrl) {
        setError(result?.message || 'Could not build the hall. Is the form public?')
        return
      }
      setMade({
        worldUrl: result.worldUrl,
        qrUrl: result.qrUrl,
        worldName: result.worldName || 'Your form',
        fieldCount: result.fieldCount ?? 0,
      })
    } catch {
      setError('The network dropped. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main style={{ minHeight: '100dvh', background: 'radial-gradient(ellipse at 50% 0%, #2a1a5e 0%, #0b0a1a 55%, #05050a 100%)', color: '#f4f4fb', fontFamily: 'system-ui, sans-serif', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div style={{ width: '100%', maxWidth: 560 }}>
        <div style={{ fontSize: 12, letterSpacing: 4, color: '#38bdf8', marginBottom: 10 }}>FORMS, WALKABLE</div>
        <h1 style={{ fontSize: 'clamp(30px, 7vw, 46px)', lineHeight: 1.05, margin: '0 0 12px', fontWeight: 700 }}>
          Walk through your Google Form.
        </h1>
        <p style={{ color: '#b4b3cc', fontSize: 17, lineHeight: 1.5, margin: '0 0 24px' }}>
          Paste a public form link. Each question becomes a glowing gate; you click your answer and walk on. At the end, send.
          Answers land in the original form.
        </p>
        <form onSubmit={make}>
          <input
            value={url}
            onChange={event => setUrl(event.target.value)}
            placeholder="https://docs.google.com/forms/d/e/.../viewform"
            inputMode="url"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            aria-label="Google Form link"
            style={{ width: '100%', boxSizing: 'border-box', padding: '16px 16px', fontSize: 16, color: '#fff', background: '#12102a', border: '1px solid #3b3566', borderRadius: 12, outline: 'none' }}
          />
          <FormLayoutPicker value={layout} onChange={setLayout} disabled={busy} />
          <button
            type="submit"
            disabled={busy || !url.trim()}
            style={{ width: '100%', marginTop: 14, padding: '16px', fontSize: 18, fontWeight: 700, color: '#0b0a1a', background: busy ? '#7dd3fc' : 'linear-gradient(90deg,#22d3ee,#a78bfa)', border: 0, borderRadius: 12, cursor: busy ? 'wait' : 'pointer', opacity: url.trim() ? 1 : 0.55 }}
          >
            {busy ? 'Building the hall...' : 'Build my 3D form'}
          </button>
        </form>
        {error ? <p role="alert" style={{ color: '#fda4af', marginTop: 16 }}>{error}</p> : null}
        {made ? (
          <div style={{ marginTop: 24, padding: 18, background: '#12102a', border: '1px solid #34d399', borderRadius: 14 }}>
            <div style={{ fontWeight: 700, fontSize: 18 }}>{made.worldName}</div>
            <div style={{ color: '#b4b3cc', margin: '4px 0 14px' }}>{made.fieldCount} gate{made.fieldCount === 1 ? '' : 's'} ready. Share the link or the code.</div>
            <div style={{ display: 'flex', gap: 10 }}>
              <a href={made.worldUrl} style={{ flex: '1 1 auto', display: 'block', textAlign: 'center', padding: '14px', fontSize: 17, fontWeight: 700, color: '#0b0a1a', background: '#34d399', borderRadius: 12, textDecoration: 'none' }}>
                Walk in
              </a>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(made.worldUrl).then(() => {
                    setCopied(true)
                    window.setTimeout(() => setCopied(false), 1800)
                  }).catch(() => { window.prompt('Copy this link', made.worldUrl) })
                }}
                style={{ padding: '14px 16px', fontSize: 15, fontWeight: 700, color: '#f4f4fb', background: '#1e1b3a', border: '1px solid #3b3566', borderRadius: 12, cursor: 'pointer' }}
              >
                {copied ? 'Copied' : 'Copy link'}
              </button>
            </div>
            <div style={{ marginTop: 12, wordBreak: 'break-all', fontSize: 14, color: '#7dd3fc' }}>{made.worldUrl}</div>
            {made.qrUrl ? <img src={made.qrUrl} alt="QR code for the world" width={160} height={160} style={{ display: 'block', marginTop: 12, borderRadius: 8, background: '#fff' }} /> : null}
          </div>
        ) : null}
        <p style={{ color: '#6f6d8c', fontSize: 13, marginTop: 28 }}>
          The form must be public (no sign-in). Works on desktop and phone.
        </p>
        <p style={{ color: '#6f6d8c', fontSize: 13, marginTop: 8 }}>
          Privacy: we keep only your form&apos;s questions and choices (as an unlisted world) so your link keeps working; there is no expiry yet.
          Answers go straight to your Google Form and we keep no copy. No accounts, no student sign-ins. The Oasis draws the QR code without sharing your link with a QR service.
        </p>
      </div>
    </main>
  )
}
