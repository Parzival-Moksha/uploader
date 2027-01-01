'use client'

// ░▒▓ THE BOTTOM DOCK ▓▒░
// The owner, 12 Dec: "a sleek centred bottom dock, like an MMORPG / Diablo". Left a health orb, in the middle the active spell slot, right a
// mana orb, and under them a slim level and XP bar. The orbs fill like liquid (smoothly) and say their exact numbers on hover. The slot
// shows the armed spell (or the hand, when none is); a click opens a tight strip of the six chapters, and a chapter opens only its own
// few spells: never the whole book as a wall. The Spells button and the book stay as they are. Desktop only (see DOCK_MEDIA): a phone keeps
// its touch controls. Drawn from props by PlayerVitalsHud, which owns the vitals; the rules are in src/lib/spell-dock.ts.

import { useCallback, useEffect, useRef, useState } from 'react'
import { useKitStyle } from '@/components/ui-kit'
import type { MenuStyleId } from '@/lib/ui-kit/menu-look'
import { useUILayer } from '@/lib/input-manager'
import { useLayer } from '@/lib/ui-kit/layers'
import { useAudioManager } from '@/lib/audio-manager'
import { useFeatureKeys } from '@/lib/feature-keys-client'
import { useIsHostedOasis } from '@/lib/oasis-mode-client'
import { openKeychain } from '@/components/village/keychain-store'
import { showNotice } from '@/components/forge/GlobalNotice'
import { showFullOasisNote } from './full-oasis-note'
import { isHostedServerLockedSpell, lockedReason, spellPickAction } from '@/lib/spell-pick'
import { HOSTED_LOCKED_SPELL_LINE, SPELLBOOK_PAGES, SPELLBOOK_PAGE_ICON, SPELLBOOK_PAGE_IDS, SPELL_DEFS, spellTileSrc, type SpellbookPageId, type SpellId } from '@/lib/spellbook'
import { chapterSpellGroups, dockPercent, dockSpellLocked, healthTooltip, levelTooltip, manaTooltip, pressIsDismissOnly, swallowDismissPress, vitalLevel, type VitalLevel } from '@/lib/spell-dock'
import { levelProgressNumbers } from '@/lib/village/character-menu'
import { openCharacter } from '@/components/village/character-store'
import { useOasisStore } from '@/store/oasisStore'

export interface SpellDockProps {
  hp: number
  maxHp: number
  mana: number
  maxMana: number
  manaPerSecond: number
  recharging?: boolean
  /** Out of mana for a cast: the mana orb says how to get it back. */
  manaHint?: boolean
  level: number
  levelProgress: number
  xpToNext: number
  /** A fresh XP gain to show for a moment above the bar. */
  xpFlash?: number | null
  selectedSpellId: SpellId | null
  onCastSpell?: (spellId: SpellId) => void
  /** The Select (hand) choice. Scene cancels a pending key check and clears the armed spell; without it the dock only clears the selection. */
  onDisarmSpell?: () => void
  readOnly?: boolean
  lockedSpellIds?: readonly SpellId[]
  notInBuild?: Partial<Record<SpellId, string>>
  fontFamily?: string
  /** For a still picture of the open states. */
  initialOpen?: boolean
  initialChapter?: SpellbookPageId | null
}

const GOLD_RING = '0 0 0 2px #5a3d16, 0 0 0 3px #e0b765, 0 5px 14px rgba(0,0,0,0.65)'

const DOCK_THEME: Record<MenuStyleId, {
  ring: string
  slotBg: string
  slotText: string
  selectBg: string
  itemRing: string
  itemActiveRing: string
  xpTrackBg: string
  xpTrackShadow: string
  xpFill: string
  levelClass: string
  levelStyle?: React.CSSProperties
}> = {
  forged: {
    ring: GOLD_RING,
    slotBg: 'linear-gradient(180deg, #2a2016, #0e0a06)',
    slotText: '#fef3c7',
    selectBg: 'rgba(20,14,8,0.8)',
    itemRing: '0 0 0 1px rgba(201,162,86,0.55)',
    itemActiveRing: '0 0 0 2px #f5c96a, 0 0 12px rgba(245,201,106,0.65)',
    xpTrackBg: 'rgba(255,255,255,0.15)',
    xpTrackShadow: 'inset 0 0 0 1px rgba(0,0,0,0.5), 0 0 0 1px rgba(224,183,101,0.45)',
    xpFill: 'linear-gradient(90deg, #b8801f, #ffd66b)',
    levelClass: 'text-amber-100',
  },
  terminal: {
    ring: '0 0 0 2px #050b07, 0 0 0 3px #22c55e, 0 5px 14px rgba(0,0,0,0.75)',
    slotBg: '#050b07',
    slotText: '#4ade80',
    selectBg: '#07140c',
    itemRing: '0 0 0 1px #22c55e',
    itemActiveRing: '0 0 0 2px #fbbf24, 0 0 12px rgba(251,191,36,0.5)',
    xpTrackBg: '#030805',
    xpTrackShadow: 'inset 0 0 0 1px #22c55e',
    xpFill: 'repeating-linear-gradient(90deg, #22c55e 0 8px, #050b07 8px 10px)',
    levelClass: 'text-[#4ade80]',
    levelStyle: { fontFamily: "var(--font-jetbrains-mono), ui-monospace, Consolas, monospace" },
  },
  parchment: {
    ring: '0 0 0 2px #6e4a22, 0 0 0 3px #e8d3a4, 0 4px 12px rgba(60,35,10,0.45)',
    slotBg: 'linear-gradient(180deg, #f3e4c2, #d8bc86)',
    slotText: '#3f270c',
    selectBg: '#f3e4c2',
    itemRing: '0 0 0 1px #6e4a22',
    itemActiveRing: '0 0 0 2px #9b2a1c, 0 0 8px rgba(155,42,28,0.4)',
    xpTrackBg: '#c8b083',
    xpTrackShadow: 'inset 0 1px 2px rgba(60,35,10,0.5), 0 0 0 1px #6e4a22',
    xpFill: 'linear-gradient(90deg, #8b5a1e, #c8913a)',
    levelClass: 'text-[#3f270c]',
    levelStyle: { background: 'rgba(243,228,194,0.94)', boxShadow: '0 0 0 1px #6e4a22', borderRadius: 3, padding: '0 4px' },
  },
  glass: {
    ring: '0 0 0 1.5px rgba(143,211,255,0.7), 0 6px 18px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.28)',
    slotBg: 'rgba(18,28,40,0.58)',
    slotText: '#d7f3ff',
    selectBg: 'rgba(18,28,40,0.68)',
    itemRing: '0 0 0 1px rgba(143,211,255,0.45)',
    itemActiveRing: '0 0 0 2px #8fd3ff, 0 0 14px rgba(143,211,255,0.6)',
    xpTrackBg: 'rgba(18,28,40,0.55)',
    xpTrackShadow: 'inset 0 0 0 1px rgba(143,211,255,0.45)',
    xpFill: 'linear-gradient(90deg, #38bdf8, #8fd3ff)',
    levelClass: 'text-[#e0f2fe]',
  },
}

const ORB_LOOK: Record<'hp' | 'mana', { liquid: string; surface: string; glow: string; warn: string; well: string }> = {
  hp: {
    liquid: 'linear-gradient(180deg, #ff5a5a 0%, #d01f2e 38%, #7d0c1c 100%)',
    surface: 'linear-gradient(90deg, transparent, #ffb3b3, transparent)',
    glow: 'rgba(255,70,70,0.55)',
    warn: '255,60,60',
    well: 'radial-gradient(circle at 35% 30%, #2b1418, #0b0608 72%)',
  },
  mana: {
    liquid: 'linear-gradient(180deg, #7fe6ff 0%, #2a9bea 40%, #123f9a 100%)',
    surface: 'linear-gradient(90deg, transparent, #d6f7ff, transparent)',
    glow: 'rgba(90,200,255,0.55)',
    warn: '90,200,255',
    well: 'radial-gradient(circle at 35% 30%, #12202c, #050a10 72%)',
  },
}

const STYLES = `
@keyframes oasisDockPulseLow { 0%, 100% { box-shadow: var(--ring), 0 0 0 rgba(var(--warn), 0); } 50% { box-shadow: var(--ring), 0 0 16px 3px rgba(var(--warn), 0.65); } }
@keyframes oasisDockPulseCritical { 0%, 100% { box-shadow: var(--ring), 0 0 0 rgba(var(--warn), 0); } 50% { box-shadow: var(--ring), 0 0 20px 5px rgba(var(--warn), 0.9); } }
@keyframes oasisDockXp { from { opacity: 0; transform: translate(-50%, 4px); } 20% { opacity: 1; } to { opacity: 0; transform: translate(-50%, -14px); } }
@keyframes oasisDockSlosh { 0%, 100% { transform: translateX(-6%) scaleY(1); } 50% { transform: translateX(6%) scaleY(1.25); } }
@keyframes oasisDockHint { 0%, 100% { opacity: 0.7; } 50% { opacity: 1; } }
[data-spell-dock] [data-dock-orb][data-vital-level="low"] [data-orb-glass] { animation: oasisDockPulseLow 1.6s ease-in-out infinite; }
[data-spell-dock] [data-dock-orb][data-vital-level="critical"] [data-orb-glass] { animation: oasisDockPulseCritical 0.8s ease-in-out infinite; }
/* The dock's own buttons. Not the shared kit-tile: that is a 120px-tall picture card (min-height 120, column flex) and stretched every slot on the real page. Strict sizes come from the h-/w- classes; nothing here may change them. */
/* The flyout bars (the chapters and a chapter's spells): follow the active kit style while keeping exact button sizes. */
[data-spell-dock] .dock-bar { border: 3px solid transparent; border-image: url(/ui/rail/plate-gold.png) 46 / 14px / 2px stretch; background: linear-gradient(180deg, rgba(14,15,20,0.96), rgba(8,9,13,0.98)); padding: 9px; box-shadow: 0 8px 26px rgba(0,0,0,0.6); }
[data-spell-dock][data-kit-style="terminal"] .dock-bar { border: 1px solid #22c55e; border-image: none; border-radius: 0; background: rgba(5,11,7,0.97); box-shadow: 0 10px 26px rgba(0,0,0,0.75), inset 0 0 0 1px rgba(34,197,94,0.22); padding: 11px; }
[data-spell-dock][data-kit-style="parchment"] .dock-bar { border: 2px solid #6e4a22; border-image: none; border-radius: 4px; background: linear-gradient(180deg, rgba(243,228,194,0.97), rgba(216,188,134,0.98)); box-shadow: inset 0 1px 0 rgba(255,248,224,0.85), 0 8px 22px rgba(60,35,10,0.42); padding: 10px; }
[data-spell-dock][data-kit-style="glass"] .dock-bar { border: 1px solid rgba(143,211,255,0.42); border-image: none; border-radius: 12px; background: rgba(18,28,40,0.58); box-shadow: 0 14px 36px rgba(0,0,0,0.48), inset 0 1px 0 rgba(255,255,255,0.22); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); padding: 11px; }
[data-spell-dock] .dock-sep { width: 1px; height: 28px; background: rgba(185,138,58,0.55); }
[data-spell-dock][data-kit-style="terminal"] .dock-sep { background: rgba(34,197,94,0.45); }
[data-spell-dock][data-kit-style="parchment"] .dock-sep { background: rgba(110,74,34,0.45); }
[data-spell-dock][data-kit-style="glass"] .dock-sep { background: rgba(143,211,255,0.35); }
[data-spell-dock][data-kit-style="terminal"] [data-dock-tip] { border-radius: 0; border-color: #22c55e; background: #050b07; color: #b8f8c8; font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace; }
[data-spell-dock][data-kit-style="parchment"] [data-dock-tip] { border-color: #6e4a22; background: #f3e4c2; color: #34230f; }
[data-spell-dock][data-kit-style="glass"] [data-dock-tip] { border-color: rgba(143,211,255,0.45); background: rgba(18,28,40,0.88); color: #f4fbff; border-radius: 6px; }
[data-spell-dock] .dock-btn { flex: none; min-width: 0; min-height: 0; padding: 0; margin: 0; box-sizing: border-box; cursor: pointer; transition: filter 120ms ease-out, opacity 120ms ease-out; }
[data-spell-dock] .dock-btn:hover { filter: brightness(1.2) drop-shadow(0 0 7px #f5c96a); }
[data-spell-dock] .dock-btn:active { opacity: 0.8; }
@media (prefers-reduced-motion: reduce) { [data-spell-dock] * { animation: none !important; transition: none !important; } }
`

function Tip({ children }: { children: string }) {
  return (
    <span
      role="tooltip"
      data-dock-tip=""
      className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 -translate-x-1/2 whitespace-nowrap rounded-[3px] border border-[#6b4a1e] bg-[#0e0d10]/95 px-2 py-1 text-[11px] font-bold leading-none text-[#f1dca8] opacity-0 shadow-lg transition-opacity duration-100 group-hover:opacity-100 group-focus-visible:opacity-100"
    >
      {children}
    </span>
  )
}

function Orb({ kind, percent, level, tip, hint, recharging, ring }: { kind: 'hp' | 'mana'; percent: number; level: VitalLevel; tip: string; hint?: string | null; recharging?: boolean; ring: string }) {
  const look = ORB_LOOK[kind]
  return (
    <div
      className="group relative h-[50px] w-[50px] justify-self-center"
      role="img"
      aria-label={tip}
      data-dock-orb={kind}
      data-vital-level={level}
      data-vital-percent={Math.round(percent)}
    >
      <div
        data-orb-glass=""
        className="relative h-full w-full overflow-hidden rounded-full"
        style={{ background: look.well, '--ring': ring, '--warn': look.warn, boxShadow: recharging ? `${ring}, 0 0 14px 2px ${look.glow}` : ring } as React.CSSProperties}
      >
        <div
          data-orb-liquid=""
          className="absolute inset-x-0 bottom-0 transition-[height] duration-700 ease-out"
          style={{ height: `${percent}%`, background: look.liquid }}
        >
          <div className="absolute inset-x-0 top-0 h-[3px]" style={{ background: look.surface, opacity: 0.85, animation: percent > 0 && percent < 100 ? 'oasisDockSlosh 3.2s ease-in-out infinite' : undefined }} />
        </div>
        <div
          aria-hidden="true"
          className="absolute inset-0 rounded-full"
          style={{ background: 'radial-gradient(circle at 32% 22%, rgba(255,255,255,0.42), rgba(255,255,255,0) 36%), radial-gradient(circle at 50% 125%, rgba(0,0,0,0.6), rgba(0,0,0,0) 55%)' }}
        />
      </div>
      <Tip>{tip}</Tip>
      {hint ? (
        <span
          data-dock-hint=""
          className="pointer-events-none absolute left-1/2 top-full mt-1 -translate-x-1/2 whitespace-nowrap text-[9px] font-black uppercase leading-none tracking-[0.1em] text-cyan-100"
          style={{ animation: 'oasisDockHint 1.4s ease-in-out infinite' }}
        >
          {hint}
        </span>
      ) : null}
    </div>
  )
}

/** The hand: no spell armed means Select / interact. */
function HandIcon({ className = 'h-6 w-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round">
      <path d="M5 3.5 18.5 10l-5.8 1.6L10.4 17.5 5 3.5Z" fill="currentColor" fillOpacity="0.22" />
      <path d="m13 12.5 4.2 5.2" />
    </svg>
  )
}

/** A spell's painted tile, centre-cropped: zoomed so the top and bottom ~13% fall outside the frame. */
function SpellTile({ id, className = '' }: { id: SpellId; className?: string }) {
  return (
    <img
      src={spellTileSrc(id)}
      alt=""
      draggable={false}
      className={`h-full w-full select-none object-cover ${className}`}
      style={{ transform: 'scale(1.35)' }}
    />
  )
}

export function SpellDock({
  hp, maxHp, mana, maxMana, manaPerSecond, recharging = false, manaHint = false,
  level, levelProgress, xpToNext, xpFlash = null,
  selectedSpellId, onCastSpell, onDisarmSpell, readOnly = false, lockedSpellIds, notInBuild, fontFamily,
  initialOpen = false, initialChapter = null,
}: SpellDockProps) {
  const kit = useKitStyle()
  const theme = DOCK_THEME[kit]
  const [open, setOpen] = useState(initialOpen)
  const [chapter, setChapter] = useState<SpellbookPageId | null>(initialChapter)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const hosted = useIsHostedOasis()
  // A spell whose service key is missing is greyed and opens the keychain, as in the book (the keys are asked for only while the flyout is open).
  const featureKeys = useFeatureKeys(open)
  // Open, the dock takes the mouse like a menu does (no walking while a flyout is up).
  useUILayer('spell-dock', open)

  const close = useCallback(() => { setOpen(false); setChapter(null) }, [])
  // Esc closes the flyout through the UI-kit stack (src/lib/ui-kit/layers.ts): the topmost thing that registered a close takes the key and the
  // key goes no further, so an Esc that closes the flyout does not also cancel a placement under it.
  // On the place layer while open: a spell's window that lies over the dock must not cover the tile that puts it away.
  const openZ = useLayer('spell-dock', 'place', open, close)

  useEffect(() => {
    if (!open) return
    const onDown = (event: PointerEvent) => {
      if (rootRef.current && event.target instanceof Node && rootRef.current.contains(event.target)) return
      // A press on the 3D canvas only dismisses (it must not also place or cast what is pending); a press on other UI works as itself.
      if (pressIsDismissOnly(event.target, event.button)) swallowDismissPress(event)
      close()
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [open, close])

  const hpPercent = dockPercent(hp, maxHp)
  const manaPercent = dockPercent(mana, maxMana)
  const xp = levelProgressNumbers(0, levelProgress, xpToNext)
  const armed = selectedSpellId ? SPELL_DEFS[selectedSpellId] : null

  const toggle = () => {
    if (open) { close(); return }
    setOpen(true)
    setChapter(armed ? armed.category : null)
  }
  // The same checks as a click in the book (src/lib/spell-pick.ts). A refusal says why and changes nothing: the armed tile stays.
  const pick = (id: SpellId) => {
    const def = SPELL_DEFS[id]
    const hostedServerLocked = isHostedServerLockedSpell(hosted, featureKeys[id])
    const action = spellPickAction({
      notYet: notInBuild?.[id],
      hosted,
      locked: dockSpellLocked(id, { readOnly, lockedSpellIds }) || hostedServerLocked,
      needsKey: featureKeys[id]?.ready === false && !hostedServerLocked,
      armLocked: false,
    })
    if (action === 'full-oasis-note') { void showFullOasisNote(def.name); close(); return }
    if (id !== 'text-to-pic') useAudioManager.getState().play('buttonClick') // Text to Pic: no sound in any context
    if (action === 'not-in-build') { showNotice(`${def.name}: ${notInBuild?.[id]}`, 'info', { hint: true }); close(); return }
    if (action === 'needs-key') { openKeychain(featureKeys[id]?.keychainKey || null); close(); return }
    if (action === 'locked') { showNotice(lockedReason(id, { readOnly, lockedSpellIds, hostedServerLocked, combat: def.category === 'combat' }), 'warn', { hint: true }); close(); return }
    onCastSpell?.(id)
    close()
  }
  const disarm = () => {
    if (onDisarmSpell) onDisarmSpell()
    else useOasisStore.getState().setSelectedSpellId(null)
    close()
  }

  return (
    <div
      ref={rootRef}
      data-spell-dock=""
      data-kit-style={kit}
      data-ui-panel="spell-dock"
      // Open, above the spell windows and the village prompt banner that stands over it (hud + 10); closed, below the banner.
      className="pointer-events-none fixed bottom-3 left-1/2 z-[calc(var(--z-hud)_+_6)] -translate-x-1/2 select-none"
      style={open ? { fontFamily, zIndex: openZ } : { fontFamily }}
    >
      <style>{STYLES}</style>
      <div className="relative grid grid-cols-[50px_52px_50px] items-center gap-x-[18px] gap-y-1.5">
        <div className="pointer-events-auto justify-self-center">
          <Orb kind="hp" percent={hpPercent} level={vitalLevel(hpPercent)} tip={healthTooltip(hp, maxHp)} ring={theme.ring} />
        </div>

        <div className="pointer-events-auto relative justify-self-center">
          {open ? (
            <div data-dock-flyout="" className="absolute bottom-full left-1/2 z-20 mb-2.5 flex -translate-x-1/2 flex-col items-center gap-2">
              {chapter ? (
                <div data-dock-spells={chapter} className="flex max-w-[460px] flex-wrap items-center justify-center gap-1.5 dock-bar">
                  {chapterSpellGroups(chapter).map((group, groupIndex) => (
                    <div key={groupIndex} className="flex items-center gap-1.5">
                      {groupIndex > 0 ? <span aria-hidden="true" className="dock-sep" /> : null}
                      {group.map(id => {
                        const hostedServerLocked = isHostedServerLockedSpell(hosted, featureKeys[id])
                        const needsKey = featureKeys[id]?.ready === false && !hostedServerLocked
                        const locked = dockSpellLocked(id, { notInBuild, readOnly, lockedSpellIds }) || hostedServerLocked || needsKey
                        const current = id === selectedSpellId
                        const def = SPELL_DEFS[id]
                        return (
                          <button
                            key={id}
                            type="button"
                            data-dock-spell={id}
                            {...(id === 'text-to-pic' ? { 'data-ui-sound': 'off' } : {})}
                            data-locked={locked ? 'true' : 'false'}
                            title={notInBuild?.[id] ? `${def.name}: ${notInBuild[id]}` : hostedServerLocked ? HOSTED_LOCKED_SPELL_LINE : needsKey ? (featureKeys[id]?.line || `${def.name}: needs a key`) : def.name}
                            aria-label={def.name}
                            onClick={() => pick(id)}
                            className={`dock-btn relative h-10 w-10 overflow-hidden rounded-lg ${locked ? 'opacity-40 grayscale' : ''}`}
                            style={{ boxShadow: current ? theme.itemActiveRing : theme.itemRing }}
                          >
                            <SpellTile id={id} />
                          </button>
                        )
                      })}
                    </div>
                  ))}
                </div>
              ) : null}

              <div data-dock-chapters="" className="flex items-center gap-1.5 dock-bar">
                <button
                  type="button"
                  data-dock-select=""
                  title="Select / interact (no spell)"
                  aria-label="Select / interact (no spell)"
                  onClick={disarm}
                  className={`dock-btn flex h-10 w-10 items-center justify-center rounded-full ${selectedSpellId ? '' : 'bg-amber-200/15'}`}
                  style={{ boxShadow: selectedSpellId ? theme.itemRing : theme.itemActiveRing, background: theme.selectBg, color: theme.slotText }}
                >
                  <HandIcon />
                </button>
                <span aria-hidden="true" className="dock-sep" />
                {SPELLBOOK_PAGE_IDS.map(pageId => {
                  const selected = pageId === chapter
                  return (
                    <button
                      key={pageId}
                      type="button"
                      data-dock-chapter={pageId}
                      data-selected={selected ? 'true' : 'false'}
                      title={SPELLBOOK_PAGES[pageId].name}
                      aria-label={SPELLBOOK_PAGES[pageId].name}
                      onPointerEnter={() => setChapter(pageId)}
                      onFocus={() => setChapter(pageId)}
                      onClick={() => setChapter(pageId)}
                      className="dock-btn h-10 w-10 overflow-hidden rounded-full"
                      style={{ boxShadow: selected ? theme.itemActiveRing : theme.itemRing }}
                    >
                      <img src={spellTileSrc(SPELLBOOK_PAGE_ICON[pageId])} alt="" draggable={false} className="h-full w-full object-cover object-[50%_35%]" />
                    </button>
                  )
                })}
              </div>
            </div>
          ) : null}

          <button
            type="button"
            data-dock-slot=""
            data-armed={selectedSpellId || ''}
            aria-expanded={open}
            aria-label={armed ? `Active spell: ${armed.name}. Click to change.` : 'No spell: select and interact. Click to pick a spell.'}
            title={armed ? `${armed.name} (click to change)` : 'Select / interact (click to pick a spell)'}
            onClick={toggle}
            className="dock-btn relative flex h-[52px] w-[52px] items-center justify-center overflow-hidden rounded-xl"
            style={{ boxShadow: theme.ring, background: theme.slotBg, color: theme.slotText }}
          >
            {selectedSpellId ? <SpellTile id={selectedSpellId} /> : <HandIcon className="h-7 w-7" />}
          </button>
        </div>

        <div className="pointer-events-auto justify-self-center">
          <Orb
            kind="mana"
            percent={manaPercent}
            level={vitalLevel(manaPercent)}
            tip={manaTooltip(mana, maxMana, manaPerSecond, recharging)}
            hint={manaHint ? 'Out: hold M' : null}
            recharging={recharging}
            ring={theme.ring}
          />
        </div>

        <button
          type="button"
          data-dock-xp=""
          aria-label={levelTooltip(level, xp.into, xp.span)}
          onClick={() => openCharacter('character')}
          className="group pointer-events-auto relative col-span-3 flex items-center gap-1.5 px-0.5"
        >
          <span data-dock-level="" className={`text-[11px] font-black leading-none tracking-wide ${theme.levelClass}`} style={theme.levelStyle}>Lv {level}</span>
          <span className="relative h-[7px] flex-1 overflow-hidden rounded-full" style={{ background: theme.xpTrackBg, boxShadow: theme.xpTrackShadow }}>
            <span
              data-dock-xp-fill=""
              className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-500 ease-out"
              style={{ width: `${Math.round((xp.into / xp.span) * 100)}%`, background: theme.xpFill }}
            />
          </span>
          <Tip>{levelTooltip(level, xp.into, xp.span)}</Tip>
          {xpFlash ? (
            <span data-dock-xp-flash="" className="pointer-events-none absolute -top-5 left-1/2 text-[12px] font-black leading-none text-amber-200" style={{ animation: 'oasisDockXp 900ms ease-out forwards' }}>
              +{xpFlash} XP
            </span>
          ) : null}
        </button>
      </div>
    </div>
  )
}
