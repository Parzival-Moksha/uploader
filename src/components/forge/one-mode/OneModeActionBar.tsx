'use client'

// ░▒▓ ONE MODE — the action bar (specs/one-mode-input.md, "The page in one mode") ▓▒░
// Bottom centre: the name of what the keys act on now and its keys, each drawn with the key Settings > Controls has for
// it. The input side decides (Debugger's keysTarget, lib/one-mode/keys-target.ts, filled by a 250 ms tick); this only
// draws, never re-derives the rules. Only with the one-mode switch on (Settings > Experiments > One mode); null target
// (nothing in reach, an agent view open, a menu up) hides it. No bar on phones: the big button says the action there.

import { useIsMobileOasis } from '@/components/forge/MobileOasisControls'
import { GAME_HUD_TEXT, GameKeycap } from '@/components/forge/GameKeycap'
import { PromptBanner } from '@/components/village/VillageHud'
import { keyShort } from '@/lib/controls/keybindings'
import { useControlCodes } from '@/lib/controls/use-keybindings'
import { useKeysTarget, useOneMode } from '@/lib/one-mode/use-one-mode'
import type { KeysTarget } from '@/lib/one-mode/keys-target'

/** One accent per kind, the village's prompt colours. */
const ACCENT: Record<KeysTarget['kind'], string> = {
  agent: '#34d399',
  video: '#38bdf8',
  functional: '#fbbf24',
  window: '#c084fc',
  object: '#f5c96a',
}

/** At most five keys in the bar (E, the arrows, F, G, X / Delete, T in the target's order). */
const MAX_KEYS = 5

export function OneModeActionBar() {
  const on = useOneMode()
  const target = useKeysTarget()
  const codes = useControlCodes()
  const mobile = useIsMobileOasis()
  if (!on || !target || mobile || target.keys.length === 0) return null
  const accent = ACCENT[target.kind] ?? '#f5c96a'
  const title = target.selected ? `${target.name} · selected` : target.name
  return (
    <div data-one-mode-bar data-one-mode-kind={target.kind}>
      <PromptBanner accent={accent} title={title}>
        {target.keys.slice(0, MAX_KEYS).map((action, index) => (
          <span key={`${action.controls.join('+')}-${index}`} className="flex items-center gap-2" data-one-mode-key={action.controls.join('+')}>
            <span className="flex items-center gap-1">
              {action.controls.map(id => (
                <GameKeycap key={id} size="md" accent={accent} pulse={index === 0}>{keyShort(codes[id])}</GameKeycap>
              ))}
            </span>
            <span className={index === 0 ? 'text-[13px]' : 'text-[11.5px]'} style={{ ...GAME_HUD_TEXT, opacity: index === 0 ? 1 : 0.88 }}>{action.word}</span>
          </span>
        ))}
      </PromptBanner>
    </div>
  )
}
