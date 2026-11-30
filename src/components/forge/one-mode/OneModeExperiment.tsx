'use client'

// Settings > Experiments > One mode: the switch for trying the one-mode controls (specs/one-mode-input.md) before the
// owner has decided (Anorak: nothing ships on by default before he has seen Tyler's film). Debugger's switch
// (lib/one-mode/one-mode.ts, saved per browser); this is only its row.

import { KitToggle } from '@/components/ui-kit'
import { setOneMode } from '@/lib/one-mode/one-mode'
import { useOneMode } from '@/lib/one-mode/use-one-mode'

export function OneModeExperiment() {
  const on = useOneMode()
  return (
    <section data-experiment="one-mode">
      <h3 className="text-[11px] font-black uppercase tracking-[0.16em] text-fuchsia-200">One mode</h3>
      <p className="mt-1 text-[11px] leading-relaxed text-white/60">
        The new controls, a piece at a time. On now: one bar at the bottom names what your keys act on (an agent, a
        video, a window, a thing you can use) and shows its keys, as you set them in Controls. Coming: click to select,
        hold the right button to look, G to move a thing.
      </p>
      <div className="mt-3">
        <KitToggle checked={on} onChange={setOneMode} label="One mode (try it)" hint="Off by default; only this browser." data-one-mode-toggle="" />
      </div>
    </section>
  )
}
