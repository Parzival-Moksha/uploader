'use client'

// The deployed Oasis's credits, always in view (Anorak for the owner, 28 Nov: "I don't see my credits... where do I
// see my credits?"). It sat in the HP/mana panel until the phone P0 (2e2664e8, 583ec228) made that panel show only
// with a weapon armed; now it is its own chip under the rail. Only the coin chip itself takes a tap (the owner's phone playtest, 14 Dec:
// "make 100 Credits clickable"): it opens the Character menu at its Credits card; the words around it take none, so nothing else is covered.
// Nothing where this Oasis has no credits (local, another hosted one).
import { KitCredits } from '@/components/ui-kit'
import { creditsComeBackLine, useDemoCredits } from '@/lib/demo-credits'
import { isPowerpointSite } from '@/lib/powerpoint-host'
import { openCharacter } from '@/components/village/character-store'

export function DemoCreditsChip() {
  const credits = useDemoCredits()
  if (isPowerpointSite() || !credits) return null
  const out = credits.creditsLeft <= 0
  return (
    <div
      data-demo-credits=""
      data-phone-hud-chrome=""
      className="pointer-events-none select-none"
      title={out ? creditsComeBackLine(credits) : `Paid spells (Text to Pic, Craft) spend credits; each shows its price. ${credits.perVisitor} new every day.`}
    >
      <button
        type="button"
        data-demo-credits-open=""
        aria-label={`${credits.creditsLeft} credits. Open your credits`}
        onClick={() => openCharacter('character', { section: 'credits' })}
        className="pointer-events-auto block cursor-pointer select-none rounded-full border-0 bg-transparent p-0 text-left"
        style={{ WebkitTapHighlightColor: 'transparent' }}
      >
        <KitCredits value={credits.creditsLeft} className="origin-left scale-90 max-[700px]:scale-75" />
      </button>
      {out && (
        <div data-demo-credits-out="" className="mt-1 max-w-[190px] text-[10px] font-bold leading-snug text-amber-100/90 [text-shadow:0_1px_2px_#000]">
          {creditsComeBackLine(credits)}
        </div>
      )}
    </div>
  )
}
