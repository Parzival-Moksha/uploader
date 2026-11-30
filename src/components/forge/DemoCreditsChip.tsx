'use client'

// The deployed Oasis's credits, always in view (Anorak for the owner, 28 Nov: "I don't see my credits... where do I
// see my credits?"). It sat in the HP/mana panel until the phone P0 (2e2664e8, 583ec228) made that panel show only
// with a weapon armed; now it is its own chip under the rail. It takes no taps (pointer-events: none), so it can never
// stand between a finger and a button. Nothing where this Oasis has no credits (local, another hosted one).
import { KitCredits } from '@/components/ui-kit'
import { creditsComeBackLine, useDemoCredits } from '@/lib/demo-credits'

export function DemoCreditsChip() {
  const credits = useDemoCredits()
  if (!credits) return null
  const out = credits.creditsLeft <= 0
  return (
    <div
      data-demo-credits=""
      className="pointer-events-none select-none"
      title={out ? creditsComeBackLine(credits) : `Paid spells (Text to Pic, Craft) spend credits; each shows its price. ${credits.perVisitor} new every day.`}
    >
      <KitCredits value={credits.creditsLeft} className="origin-left scale-90 max-[700px]:scale-75" />
      {out && (
        <div data-demo-credits-out="" className="mt-1 max-w-[190px] text-[10px] font-bold leading-snug text-amber-100/90 [text-shadow:0_1px_2px_#000]">
          {creditsComeBackLine(credits)}
        </div>
      )}
    </div>
  )
}
