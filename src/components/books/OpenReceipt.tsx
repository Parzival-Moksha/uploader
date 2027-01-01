'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { KitButton, KitCloseButton } from '@/components/ui-kit'
import { useLayer } from '@/lib/ui-kit/layers'
import { dayName, type BookEntry } from '@/lib/books/books'
import { pictureUrl } from './books-client'
import { bookSound } from './books-sounds'
import { CategoryIcon, SlipFace, tintOf } from './ReceiptSlip'

/** A receipt in the hand: its picture large on one side, the slip on the other. It grows out of the slip that was pressed. */
export function OpenReceipt({ entry, currency, moves, sample, onClose, onStep, onRemove }: {
  entry: BookEntry; currency: string; moves: boolean; sample: boolean; onClose: () => void; onStep: (by: 1 | -1) => void; onRemove: (entry: BookEntry) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState<{ x: number; y: number } | null>(null)
  const layer = `books-receipt-${useRef(Math.random().toString(36).slice(2, 8)).current}`
  const leave = () => {
    bookSound('shut')
    const el = box.current
    if (!moves || !el?.animate) { onClose(); return }
    el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(14px) scale(0.95)' }], { duration: 150, easing: 'ease-in', fill: 'forwards' }).onfinish = onClose
  }
  useLayer(layer, 'dialog', true, leave)

  // Out of the place where the slip lies.
  useLayoutEffect(() => {
    const el = box.current, root = el?.closest<HTMLElement>('.bk')
    el?.focus({ preventScroll: true })
    if (!moves || !el?.animate || !root) return
    const slip = root.querySelector<HTMLElement>(`[data-entry="${CSS.escape(entry.id)}"]`)
    const to = el.getBoundingClientRect(), from = slip?.getBoundingClientRect(), scale = root.offsetWidth ? root.getBoundingClientRect().width / root.offsetWidth : 1
    el.animate([from
      ? { opacity: 0.2, transform: `translate(${(from.left + from.width / 2 - to.left - to.width / 2) / scale}px, ${(from.top + from.height / 2 - to.top - to.height / 2) / scale}px) scale(${Math.min(0.9, from.width / to.width)}) rotate(-2deg)` }
      : { opacity: 0, transform: 'scale(0.9)' }, { opacity: 1, transform: 'none' }], { duration: 340, easing: 'cubic-bezier(0.2, 1.1, 0.3, 1)' })
  // Only when it opens: stepping to the next one turns the page instead.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const first = useRef(true)
  useEffect(() => {
    setNear(null)
    if (first.current) { first.current = false; return }
    if (moves) box.current?.querySelector('.bk-open-in')?.animate?.([{ opacity: 0, transform: 'translateX(26px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'ease-out' })
  }, [entry.id, moves])

  const picture = pictureUrl(entry)
  return (
    <div className="bk-over" onClick={leave}>
      <div ref={box} className="bk-open" role="dialog" aria-modal="true" aria-label={`Receipt from ${entry.shop}`} tabIndex={-1} style={tintOf(entry.category)} onClick={e => e.stopPropagation()}
        onKeyDown={e => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); onStep(e.key === 'ArrowRight' ? 1 : -1) } }}>
        <div className="bk-open-head"><span>{dayName(entry.date)}</span><KitCloseButton onClick={leave} /></div>
        <div className="bk-open-in">
          <div className="bk-photo" data-near={near ? '1' : undefined}>
            {picture && <span className="bk-photo-back" aria-hidden style={{ backgroundImage: `url(${JSON.stringify(picture)})` }} />}
            {picture ? (
              <button type="button" aria-label={near ? 'Show the whole picture' : 'Look closer'} onClick={e => { const r = e.currentTarget.getBoundingClientRect(); setNear(near ? null : { x: (e.clientX - r.left) / r.width * 100, y: (e.clientY - r.top) / r.height * 100 }) }}
                onPointerMove={e => { if (!near || e.pointerType === 'touch') return; const r = e.currentTarget.getBoundingClientRect(); setNear({ x: (e.clientX - r.left) / r.width * 100, y: (e.clientY - r.top) / r.height * 100 }) }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={picture} alt={`The receipt from ${entry.shop}`} draggable={false} style={near ? { transform: 'scale(2.4)', transformOrigin: `${near.x}% ${near.y}%` } : undefined} />
              </button>
            ) : <span className="bk-photo-none"><span className="bk-art"><CategoryIcon category={entry.category} /></span><span>No picture of this one.</span></span>}
          </div>
          <SlipFace entry={entry} currency={currency} big />
        </div>
        <div className="bk-open-foot">
          <KitButton onClick={() => onStep(-1)} aria-label="The one before">←</KitButton><KitButton onClick={() => onStep(1)} aria-label="The next one">→</KitButton>
          <span />
          {!sample && <KitButton variant="danger" onClick={() => onRemove(entry)}>Remove</KitButton>}
        </div>
      </div>
    </div>
  )
}
