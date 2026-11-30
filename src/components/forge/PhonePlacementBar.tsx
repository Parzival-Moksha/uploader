'use client'

// Placing on a phone (the owner's guests, 28 Nov: "as soon as they tap the object, the text-to-3D window should just
// disappear... on the phone this entire window takes the entire screen"). Scene closes every spell window the moment
// placement starts on a phone; this bar says what to do next and gives a way out: one line and a 44 px Cancel, at the
// top, clear of the rail, the joystick and the Place button. Phones only; the desktop keeps its own placement cues.

import { useOasisStore } from '@/store/oasisStore'
import { isProbablyMobileDevice } from '@/lib/mobile-controls'
import { useState } from 'react'

export function PhonePlacementBar() {
  const [phone] = useState(() => typeof window !== 'undefined' && isProbablyMobileDevice())
  const pending = useOasisStore(s => s.placementPending)
  const cancel = useOasisStore(s => s.cancelPlacement)
  if (!phone || !pending) return null
  return (
    <div
      className="pointer-events-auto fixed left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border border-[#c9a256] bg-[#141317]/92 py-1 pl-4 pr-1 text-[14px] font-bold text-[#f5d68a] shadow-[0_4px_16px_rgba(0,0,0,0.6)]"
      style={{ top: 'calc(env(safe-area-inset-top, 0px) + 10px)', zIndex: 'calc(var(--z-hud) + 70)' }}
      data-phone-placement-bar
    >
      <span className="whitespace-nowrap">Tap the ground to place it</span>
      <button
        type="button"
        onClick={() => cancel()}
        className="min-h-[44px] rounded-full border border-white/25 bg-white/10 px-4 text-[13px] font-black uppercase tracking-[0.1em] text-white active:bg-white/20"
      >
        Cancel
      </button>
    </div>
  )
}
