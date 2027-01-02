'use client'

// The keys that matter in a PowerPoint world, always in the bottom right corner (the owner, 1 Jan: "a permanent hotkey thing,
// it doesn't need to be big"). The same keys in the same place, whether presenting or walking; what does nothing now is dim.

import { GAME_HUD_TEXT, GameKeycap } from '@/components/forge/GameKeycap'
import { useControlCodes } from '@/lib/controls/use-keybindings'
import { keyShort } from '@/lib/controls/keybindings'
import { useInputManager } from '@/lib/input-manager'
import { presentationToggleKey } from '@/lib/presentation-mode'

export function KeyStrip({ presenting, panelOpen }: { presenting: boolean; panelOpen: boolean }) {
  const codes = useControlCodes()
  const input = useInputManager(s => s.inputState)
  // In free flight this key flies down instead (presentationToggleKey), so it is dim there.
  const toggles = presentationToggleKey(codes.use, input)
  const word = (text: string, dim = false) => <span className="whitespace-nowrap text-[9.5px]" style={{ ...GAME_HUD_TEXT, letterSpacing: '0.06em', opacity: dim ? 0.45 : 0.95 }}>{text}</span>
  const cap = (code: string) => keyShort(code)
  return (
    <div className="deck-keys pointer-events-none" data-presentation-keys="">
      <span><GameKeycap dim={!presenting}>←</GameKeycap><GameKeycap dim={!presenting}>→</GameKeycap>{word('slides', !presenting)}</span>
      <span><GameKeycap dim={!toggles}>{cap(codes.use)}</GameKeycap>{word(presenting ? 'let go' : 'present', !toggles)}</span>
      <span>{(['walk-forward', 'walk-left', 'walk-back', 'walk-right'] as const).map(id => <GameKeycap key={id} dim={presenting} style={{ minWidth: 17, padding: '0 3px' }}>{cap(codes[id])}</GameKeycap>)}{word('walk', presenting)}</span>
      <span><GameKeycap>⇧ {cap(codes['camera-mode'])}</GameKeycap>{word('camera')}</span>
      <span><GameKeycap>Esc</GameKeycap>{word(panelOpen ? 'close' : 'menu')}</span>
    </div>
  )
}
