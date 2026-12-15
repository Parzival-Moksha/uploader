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
  // Centred in the room right of the rail (it ends at 104 px): centred on the whole screen it lay over MENU (11 Dec).
  // On a phone held sideways it sits at the very top, clear of the three-spells bar at 56 px.
  return (
    <div
      className="pointer-events-none fixed left-[112px] right-2 top-[calc(env(safe-area-inset-top,0px)_+_10px)] flex justify-center [@media(max-height:480px)]:top-[2px]"
      style={{ zIndex: 'calc(var(--z-hud) + 70)' }}
    >
      <div
        className="pointer-events-auto flex items-center gap-2 rounded-full border border-[#c9a256] bg-[#141317]/[0.92] py-1 pl-4 pr-1 text-[14px] font-bold leading-tight text-[#f5d68a] shadow-[0_4px_16px_rgba(0,0,0,0.6)]"
        data-phone-placement-bar
      >
        <span>Tap the ground to place it</span>
        <button
          type="button"
          onClick={() => cancel()}
          className="min-h-[44px] rounded-full border border-white/25 bg-white/10 px-4 text-[13px] font-black uppercase tracking-[0.1em] text-white active:bg-white/20"
        >
          Cancel
        </button>
      </div>
    </div>
  )
}
