'use client'

// The Credits card on the Character tab (the owner's phone playtest, 14 Dec: "make 100 Credits clickable ... remaining credits, a credit spend
// log, and a spell costs button showing real prices"). Only where this Oasis has credits (the deployed demo): the doorman's numbers, the
// real price list it sells by, and this device's list of the balance changes the page has seen (src/lib/credit-log.ts: no spell names, see there). The credits chip under the HUD
// rail opens the menu scrolled to this card. Owned by Hipster.
import { useEffect, useRef, useState } from 'react'
import { KitCard, KitChip, KitCredits, KitPrice, KitProgress } from '../ui-kit'
import { creditsComeBackLine, useCreditLog, useDemoCredits } from '@/lib/demo-credits'
import { creditLogNewestFirst, priceRows } from '@/lib/credit-log'
import { clearCharacterFocus, type CharacterSection } from './character-store'

function whenText(at: number, now = Date.now()): string {
  const d = new Date(at)
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return new Date(now).toDateString() === d.toDateString() ? time : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${time}`
}

export function CreditsCard({ focusSection }: { focusSection: CharacterSection | null }) {
  const credits = useDemoCredits()
  const log = creditLogNewestFirst(useCreditLog())
  const [showPrices, setShowPrices] = useState(false)
  const card = useRef<HTMLDivElement>(null)

  // The chip under the rail asked for this card: bring it into view once, then forget the request.
  useEffect(() => {
    if (focusSection !== 'credits' || !credits) return
    card.current?.scrollIntoView({ block: 'start', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    clearCharacterFocus()
  }, [focusSection, credits])

  if (!credits) return null
  const rows = priceRows(credits.prices)
  const groups = ['Text to Pic', 'Craft'] as const
  return (
    <div ref={card} data-character-credits="" className="scroll-mt-1">
      <KitCard title="Credits">
        <div className="flex items-center justify-between gap-3">
          <KitCredits value={credits.creditsLeft} />
          <KitChip type="button" pressed={showPrices} data-credits-prices-toggle="" onClick={() => setShowPrices(shown => !shown)}>Spell costs</KitChip>
        </div>
        <div className="mt-2">
          <KitProgress value={Math.max(0, credits.creditsLeft)} max={Math.max(1, credits.perVisitor)} format={(value, max) => `${value} / ${max} today`} accent="#ffd66b" />
        </div>
        <div className="mt-1 text-[12px] opacity-70">{credits.creditsLeft <= 0 ? creditsComeBackLine(credits) : `${credits.perVisitor} new credits every day. Free spells never cost any.`}</div>

        {showPrices && (
          <div data-credits-prices="" className="mt-3 flex flex-col gap-2">
            {groups.map(group => {
              const list = rows.filter(row => row.group === group)
              if (list.length === 0) return null
              return (
                <div key={group}>
                  <div className="kit-label mb-0.5">{group}</div>
                  {list.map(row => (
                    <div key={row.id} className="flex items-center justify-between gap-3 py-0.5 text-[13px]">
                      <span className="min-w-0 truncate">{row.label}</span>
                      <KitPrice credits={row.credits} />
                    </div>
                  ))}
                </div>
              )
            })}
          </div>
        )}

        <div className="kit-label mb-0.5 mt-3">Balance changes</div>
        {log.length === 0
          ? <div className="text-[12px] opacity-70" data-credits-log-empty="">No change in your credits seen yet. A paid spell shows its price on its button.</div>
          : (
            <ul data-credits-log="" className="m-0 flex max-h-[180px] list-none flex-col overflow-y-auto p-0 pr-1">
              {log.map(entry => (
                <li key={`${entry.at}-${entry.left}`} className="flex items-baseline justify-between gap-2 py-0.5 text-[13px]">
                  <span className="min-w-0 flex-1 truncate opacity-60">{whenText(entry.at)}</span>
                  <span className="shrink-0 font-bold">{entry.spent > 0 ? `−${entry.spent}` : `+${-entry.spent}`}</span>
                  <span className="w-12 shrink-0 text-right text-[12px] opacity-60">{entry.left} left</span>
                </li>
              ))}
            </ul>
          )}
        <div className="mt-1 text-[11px] opacity-50">What this page saw on this device: a spell, a spell in another tab, or a refund can all move the number.</div>
      </KitCard>
    </div>
  )
}
