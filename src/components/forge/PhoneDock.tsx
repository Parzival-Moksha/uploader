'use client'

// ░▒▓ THE PHONE BOTTOM DOCK ▓▒░
// The owner's phone playtest, 14 Dec: "HP, Mana, Active Spell and XP visible on mobile too (including Play mode), sized compactly so it never collides
// with the thumbstick or Jump/Dash." One small Forged plate at the bottom edge: the armed spell's slot on the left (a tap opens the Spells book), and
// beside it three thin lines: Health, Mana, and Level with its XP. Where it stands (the HUD layer's bottom row):
//   · a phone upright (portrait, under 560 px wide): the whole width, at the very bottom, with the joystick and the Jump/Dash column lifted by its height
//     (--oasis-dock-h on the page root, read by MobileOasisControls), because the 70 px between the stick and the buttons is no room for it;
//   · otherwise (a phone held sideways at any width, a tablet; Citizens, 14 Dec: at 540x320 the lift pushed the stick into the rail): a plate in the free middle, between the joystick (to x 132) and the buttons (from 188 px off the
//     right edge), lifting nothing;
//   · gone while the Three Spells ground or sky chooser is open (it needs that corner), the controls back at their usual place.
// It takes no taps except its spell slot; it is the desktop dock's little sibling (SpellDock.tsx), drawn from the same numbers by PlayerVitalsHud.

import { useEffect } from 'react'
import { useKitStyle } from '@/components/ui-kit'
import { dockPercent, phoneDockXpLine, vitalLevel } from '@/lib/spell-dock'
import { SPELL_DEFS, spellTileSrc, type SpellId } from '@/lib/spellbook'

export interface PhoneDockProps {
  hp: number
  maxHp: number
  mana: number
  maxMana: number
  /** Out of mana for a cast: the mana line says how to get it back. */
  manaHint?: boolean
  level: number
  levelProgress: number
  xpToNext: number
  selectedSpellId: SpellId | null
  fontFamily?: string
}

const CSS = `
:root[data-phone-dock] { --oasis-dock-h: 0px; }
@media (max-width: 559px) and (orientation: portrait) { :root[data-phone-dock] { --oasis-dock-h: 56px; } }
/* The Three Spells ground chooser (a row of eight grounds laid out above the stick and the button column of a phone without the dock) is a short choice: while it is open the dock steps aside and the controls drop back where it was designed around them (Merge Kid, c65e7b34: at 320x480 the lifted stick covered its lower-left tiles, at 540x320 the dock crossed its band). */
:root[data-phone-dock]:has([data-three-spells-grounds], [data-three-spells-skies]) { --oasis-dock-h: 0px; }
:root:has([data-three-spells-grounds], [data-three-spells-skies]) [data-phone-dock-box] { display: none; }
[data-phone-dock-box] { position: fixed; z-index: calc(var(--z-hud) + 12); pointer-events: none; user-select: none; bottom: max(6px, env(safe-area-inset-bottom)); left: 50%; transform: translateX(-50%); width: min(220px, max(150px, calc(100vw - 392px))); }
@media (max-width: 559px) and (orientation: portrait) { [data-phone-dock-box] { width: calc(100vw - 16px); max-width: 360px; } }
[data-phone-dock-plate] { display: flex; align-items: stretch; gap: 6px; box-sizing: border-box; padding: 4px 6px 4px 4px; border-radius: 8px; border: 1px solid rgba(224,183,101,0.7); background: linear-gradient(180deg, rgba(34,30,26,0.9), rgba(12,11,14,0.92)); box-shadow: 0 2px 8px rgba(0,0,0,0.55), inset 0 0 0 1px rgba(0,0,0,0.6); }
[data-phone-dock-box][data-kit-style="terminal"] [data-phone-dock-plate] { border-radius: 0; border: 1px solid #22c55e; background: rgba(5,11,7,0.96); box-shadow: inset 0 0 0 1px rgba(34,197,94,0.22), 0 4px 14px rgba(0,0,0,0.72); font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace; }
[data-phone-dock-box][data-kit-style="terminal"] [data-phone-dock-slot] { border-radius: 0; border-color: #22c55e; box-shadow: inset 0 0 0 1px rgba(34,197,94,0.3); background: #040a06; color: #4ade80; }
[data-phone-dock-box][data-kit-style="terminal"] [data-phone-dock-line] { color: #b8f8c8; }
[data-phone-dock-box][data-kit-style="terminal"] [data-phone-dock-line] > b { color: #fbbf24; }
[data-phone-dock-box][data-kit-style="parchment"] [data-phone-dock-plate] { border-radius: 4px; border: 1px solid #6e4a22; background: linear-gradient(180deg, rgba(243,228,194,0.96), rgba(216,188,134,0.97)); box-shadow: inset 0 1px 0 rgba(255,248,224,0.85), 0 4px 14px rgba(60,35,10,0.4); }
[data-phone-dock-box][data-kit-style="parchment"] [data-phone-dock-slot] { border-color: #6e4a22; box-shadow: 0 0 0 1px rgba(255,248,224,0.6); background: #ead6aa; color: #3f270c; }
[data-phone-dock-box][data-kit-style="parchment"] [data-phone-dock-line] { color: #241608; }
[data-phone-dock-box][data-kit-style="parchment"] [data-phone-dock-line] > b { color: #3f270c; }
[data-phone-dock-box][data-kit-style="parchment"] [data-phone-dock-bar] { background: rgba(63,39,12,0.22); }
[data-phone-dock-box][data-kit-style="glass"] [data-phone-dock-plate] { border-radius: 12px; border: 1px solid rgba(143,211,255,0.48); background: rgba(18,28,40,0.56); box-shadow: 0 8px 24px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.24); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); }
[data-phone-dock-box][data-kit-style="glass"] [data-phone-dock-slot] { border-color: rgba(143,211,255,0.55); box-shadow: 0 0 0 1px rgba(255,255,255,0.16); background: rgba(14,22,34,0.72); color: #d7f3ff; }
[data-phone-dock-box][data-kit-style="glass"] [data-phone-dock-line] { color: #f4fbff; }
[data-phone-dock-box][data-kit-style="glass"] [data-phone-dock-line] > b { color: #bae6fd; }
[data-phone-dock-slot] { pointer-events: auto; flex: none; position: relative; width: 42px; height: 42px; padding: 0; overflow: hidden; border-radius: 6px; border: 2px solid #5a3d16; box-shadow: 0 0 0 1px #e0b765; background: #17141a; color: #f5d68a; touch-action: manipulation; }
[data-phone-dock-slot] img { width: 100%; height: 100%; object-fit: cover; transform: scale(1.35); }
[data-phone-dock-lines] { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: space-between; gap: 2px; }
[data-phone-dock-line] { display: flex; align-items: center; gap: 4px; font-size: 9px; font-weight: 800; line-height: 1; color: rgba(245,236,214,0.92); }
[data-phone-dock-line] > b { flex: none; width: 16px; font-weight: 800; color: #e3c27a; }
[data-phone-dock-line] > span:last-child { flex: none; min-width: 38px; text-align: right; font-family: ui-monospace, monospace; font-weight: 700; }
[data-phone-dock-bar] { position: relative; flex: 1; min-width: 0; height: 8px; overflow: hidden; border-radius: 99px; background: rgba(255,255,255,0.16); }
[data-phone-dock-bar] > i { position: absolute; inset: 0 auto 0 0; border-radius: 99px; transition: width 150ms linear; }
[data-phone-dock-bar][data-tone="hp"] > i { background: linear-gradient(90deg, #8f1325, #f05a5a); }
[data-phone-dock-bar][data-tone="mana"] > i { background: linear-gradient(90deg, #1d5f9c, #6fd3ff); }
[data-phone-dock-bar][data-tone="xp"] { height: 5px; }
[data-phone-dock-bar][data-tone="xp"] > i { background: linear-gradient(90deg, #a8761a, #ffd66b); }
[data-phone-dock-bar][data-level="low"] { box-shadow: 0 0 0 1px rgba(255,160,60,0.8); }
[data-phone-dock-bar][data-level="critical"] { box-shadow: 0 0 0 1px rgba(255,60,60,0.95); animation: oasisDockWarn 0.9s ease-in-out infinite; }
@keyframes oasisDockWarn { 0%, 100% { opacity: 0.65; } 50% { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { [data-phone-dock-bar][data-level="critical"] { animation: none; } [data-phone-dock-bar] > i { transition: none; } }
@media (max-height: 480px) and (pointer: coarse) { [data-phone-dock-slot] { width: 36px; height: 36px; } [data-phone-dock-line] { font-size: 8px; } [data-phone-dock-bar] { height: 7px; } }
`

function Line({ tone, label, value, max, text, level }: { tone: 'hp' | 'mana' | 'xp'; label: string; value: number; max: number; text: string; level?: boolean }) {
  const percent = dockPercent(value, max)
  return (
    <div data-phone-dock-line={tone}>
      <b>{label}</b>
      <span data-phone-dock-bar="" data-tone={tone} data-level={level ? vitalLevel(percent) : undefined}><i style={{ width: `${percent}%` }} /></span>
      <span>{text}</span>
    </div>
  )
}

export function PhoneDock({ hp, maxHp, mana, maxMana, manaHint = false, level, levelProgress, xpToNext, selectedSpellId, fontFamily }: PhoneDockProps) {
  const kit = useKitStyle()
  // Tell the controls (the joystick, the button column) how much room the dock takes: the page root carries it for as long as the dock stands.
  useEffect(() => {
    document.documentElement.setAttribute('data-phone-dock', '')
    return () => document.documentElement.removeAttribute('data-phone-dock')
  }, [])
  const armed = selectedSpellId ? SPELL_DEFS[selectedSpellId] : null
  const xp = phoneDockXpLine(levelProgress, xpToNext)
  return (
    <>
      <style>{CSS}</style>
      <div data-phone-dock-box="" data-kit-style={kit} style={{ fontFamily }}>
        <div data-phone-dock-plate="">
          <button
            type="button"
            data-phone-dock-slot=""
            aria-label={armed ? `Armed spell: ${armed.name}. Open Spells` : 'No spell armed. Open Spells'}
            onClick={() => window.dispatchEvent(new CustomEvent('oasis:open-spellbook'))}
          >
            {armed && selectedSpellId
              ? <img src={spellTileSrc(selectedSpellId)} alt="" draggable={false} />
              : <svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" style={{ padding: 8, boxSizing: 'border-box' }}><path d="M5 3.5 18.5 10l-5.8 1.6L10.4 17.5 5 3.5Z" fill="currentColor" fillOpacity="0.22" /><path d="m13 12.5 4.2 5.2" /></svg>}
          </button>
          <div data-phone-dock-lines="">
            <Line tone="hp" label="HP" value={hp} max={maxHp} text={`${Math.round(hp)}/${Math.round(maxHp)}`} level />
            <Line tone="mana" label="MP" value={mana} max={maxMana} text={manaHint ? 'hold Mana' : `${Math.round(mana)}/${Math.round(maxMana)}`} level />
            <Line tone="xp" label={`Lv${level}`} value={xp.into} max={xp.span} text={xp.text} />
          </div>
        </div>
      </div>
    </>
  )
}
