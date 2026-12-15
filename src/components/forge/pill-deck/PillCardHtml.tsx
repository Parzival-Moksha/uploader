'use client'
// ░▒▓ THE 3D PILL DECK — one card's page: drawn into the scene by HtmlInScene (Chrome's HTML-in-canvas) when it is live ▓▒░
// Headline, source, page shot or tweet, the full text (scrolls under the mouse, or under the crosshair while the mouse
// is locked: PillDeckLayer), and "Open original". Only the glass behind the words takes the deck's colour and opacity;
// pictures keep full opacity.

import { forwardRef, type CSSProperties } from 'react'
import type { PillCard } from '@/lib/pill-deck/deck'
import { HTML_IN_SCENE_PX_PER_M } from '../HtmlInScene'
import { PILL_CARD_SIZE } from '@/lib/pill-deck/deck'

export interface PillGlass { color: string; opacity: number }

export function glassRgba(glass: PillGlass): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(glass.color.trim())
  const hex = m ? m[1] : '10131c'
  const n = parseInt(hex, 16)
  const a = Math.max(0, Math.min(1, glass.opacity))
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`
}

export function pillAssetUrl(date: string, asset: string, w?: number): string {
  const base = `${process.env.NEXT_PUBLIC_BASE_PATH || ''}/api/pill-deck/${date}/asset/${asset.split('/').map(encodeURIComponent).join('/')}`
  return w ? `${base}?w=${w}` : base
}

const paras = (t: string) => t.split(/\n\s*\n|\n/).map(p => p.trim()).filter(Boolean)
const when = (s: string) => (s && s !== 'None' ? s.slice(0, 16).replace('T', ' ') : '')

/** size: the page's CSS size (the full-screen reader lays it out to the window); its size in the scene otherwise. */
export const PillCardHtml = forwardRef<HTMLDivElement, { card: PillCard; date: string; glass: PillGlass; total: number; size?: { w: number; h: number } }>(function PillCardHtml({ card, date, glass, total, size: fit }, scrollRef) {
  const size = PILL_CARD_SIZE[card.shape]
  const W = fit ? fit.w : Math.round(size.w * HTML_IN_SCENE_PX_PER_M), H = fit ? fit.h : Math.round(size.h * HTML_IN_SCENE_PX_PER_M)
  const wide = card.shape === 'wide'
  const root: CSSProperties = {
    width: W, height: H, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', overflow: 'hidden',
    background: glassRgba(glass), color: '#eef1f7', borderRadius: 18, border: '1px solid rgba(255,255,255,0.22)',
    fontFamily: '"Segoe UI", Inter, system-ui, sans-serif', pointerEvents: 'auto',
  }
  const shown = card.text ? paras(card.text) : paras(card.storyBody)
  return (
    <div data-ui-panel="" data-pill-card={card.id} style={root} onWheel={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', fontSize: 13, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase', borderBottom: '1px solid rgba(255,255,255,0.12)' }}>
        <span style={{ color: '#e0a526' }}>{card.section}</span>
        {card.lead && <span style={{ background: '#c8102e', color: '#fff', borderRadius: 4, padding: '1px 6px', fontSize: 11 }}>Lead</span>}
        <span style={{ color: '#9fb0c8', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{card.label || card.site}</span>
        <span style={{ marginLeft: 'auto', color: '#7d8aa0', fontWeight: 600 }}>{card.index + 1} / {total}</span>
      </div>
      <div ref={scrollRef} style={{ flex: 1, overflowY: 'auto', padding: wide ? '14px 22px 24px' : '12px 16px 20px', overscrollBehavior: 'contain' }}>
        <div style={{ fontSize: 13, color: '#a7b2c4', marginBottom: 6, fontWeight: 600 }}>{card.story}</div>
        {card.kind === 'x' && card.text ? (
          <div style={{ background: 'rgba(12,14,20,0.55)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 14, padding: '14px 16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              {card.avatar && <img alt="" src={pillAssetUrl(date, card.avatar)} width={44} height={44} style={{ borderRadius: '50%' }} />}
              <div style={{ fontWeight: 700, fontSize: 16 }}>{card.author || card.title}
                <div style={{ fontWeight: 400, color: '#8d97a8', fontSize: 13 }}>@{card.handle}{when(card.when) ? ` · ${when(card.when)}` : ''}</div>
              </div>
            </div>
            <div style={{ fontSize: wide ? 20 : 17, lineHeight: 1.45, marginTop: 10, whiteSpace: 'pre-wrap' }}>{card.text}</div>
            {card.media.map(m => <img key={m} alt="" src={pillAssetUrl(date, m, 960)} style={{ width: '100%', borderRadius: 10, marginTop: 10, display: 'block' }} />)}
          </div>
        ) : (
          <>
            <div style={{ fontSize: wide ? 28 : 21, lineHeight: 1.18, fontWeight: 700, fontFamily: 'Georgia, "Times New Roman", serif', margin: '2px 0 6px' }}>{card.title || card.story}</div>
            <div style={{ fontSize: 13, color: '#8d97a8', marginBottom: 10 }}>{[card.site, card.author, when(card.when).slice(0, 10)].filter(Boolean).join(' · ')}</div>
            {card.lead && card.leadImage && <img alt={card.leadImageAlt} src={pillAssetUrl(date, card.leadImage, 960)} style={{ width: '100%', borderRadius: 8, marginBottom: 12, display: 'block' }} />}
            {card.shot && <img alt="" src={pillAssetUrl(date, card.shot, wide ? 960 : 480)} style={{ width: '100%', borderRadius: 8, marginBottom: 14, display: 'block' }} />}
            {!card.text && <div style={{ fontSize: 13, color: '#9aa3b2', borderLeft: '3px solid #555', paddingLeft: 10, margin: '6px 0 12px' }}>Not harvested ({card.verdict}): the issue&rsquo;s own words.</div>}
            <div style={{ fontFamily: 'Georgia, "Times New Roman", serif', fontSize: wide ? 18 : 16, lineHeight: 1.55 }}>
              {shown.map((p, k) => <p key={k} style={{ margin: '0 0 12px' }}>{p}</p>)}
            </div>
          </>
        )}
        {card.soWhat && <div style={{ marginTop: 12, fontSize: 14, color: '#e8d6a6', borderLeft: '3px solid #e0a526', paddingLeft: 10 }}>{card.soWhat}</div>}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 14px', borderTop: '1px solid rgba(255,255,255,0.12)' }}>
        <span style={{ fontSize: 12, color: '#7d8aa0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>{card.url}</span>
        <button
          type="button"
          onClick={e => { e.stopPropagation(); window.open(card.url, '_blank', 'noopener,noreferrer') }}
          style={{ background: '#c8102e', color: '#fff', border: 0, borderRadius: 6, padding: '7px 14px', fontWeight: 700, fontSize: 14, cursor: 'pointer' }}
        >Open original ↗</button>
      </div>
    </div>
  )
})
