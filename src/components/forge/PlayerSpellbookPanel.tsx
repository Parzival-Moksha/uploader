'use client'

import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useUILayer } from '@/lib/input-manager'
import { usePhoneFullPanel } from '@/lib/phone-panel-lock'
import { useAudioManager } from '@/lib/audio-manager'
import { useOasisStore } from '@/store/oasisStore'
import { useRailMenuExclusion } from '@/hooks/useRailMenuExclusion'
import { SettingsContext } from '@/components/scene-lib/contexts'
import { resolveFontFamily } from '@/lib/fonts'
import { useFeatureKeys } from '@/lib/feature-keys-client'
import { openKeychain } from '@/components/village/keychain-store'
import { showNotice } from '@/components/forge/GlobalNotice'
import { useLayer } from '@/lib/ui-kit/layers'
import { useKitStyle } from '@/components/ui-kit'
import { GLASS_FONT_STACK, PARCHMENT_SHEET_URL } from '@/components/ui-kit/theme-tokens'
import { useIsHostedOasis } from '@/lib/oasis-mode-client'
import { showFullOasisNote } from './full-oasis-note'
import { matchesControl } from '@/lib/controls/keybindings'
import { PooledImage, keepImages } from '@/lib/ui-kit/image-pool'
import { isHostedServerLockedSpell, spellPickAction } from '@/lib/spell-pick'
import { getFirstQuests } from '@/lib/first-quests/state'
import {
  HOSTED_LOCKED_SPELL_LINE,
  ONLINE_COMBAT_OFF_LINE,
  SPELLBOOK_PAGE_ICON,
  SPELLBOOK_PAGE_IDS,
  SPELLBOOK_PAGE_SECTIONS,
  SPELLBOOK_PAGES,
  SPELL_DEFS,
  SPELL_IDS,
  isSpellId,
  spellTileSrc,
  type SpellDefinition,
  type SpellId,
  type SpellbookPageId,
} from '@/lib/spellbook'

type SpellbookOpenDetail = {
  spellId?: string
}

type PlayerSpellbookPanelProps = {
  visible: boolean
  isOpen: boolean
  onOpenChange: (open: boolean) => void
  onCastSpell?: (spellId: SpellId) => void
  /** When true, every non-combat spell shows a 🔒 overlay. The card stays
   *  clickable — the cast handler shows a notice — so players can read
   *  the rule, not just see a dead tile. */
  readOnly?: boolean
  lockedSpellIds?: readonly SpellId[]
  /** Spells unavailable in this profile: greyed, their reason instead of their summary;
   *  a click says the reason and casts nothing. */
  notInBuild?: Partial<Record<SpellId, string>>
  /** The Wizard console exists for this visitor: show the button that opens it. */
  canOpenWizard?: boolean
  /** Makes a fresh world for this visitor and takes them there (shown when they tap a read-only-locked spell). */
  onMakeOwnWorld?: () => void
  /** For tests: start with the read-only build prompt open. */
  initialReadOnlyPrompt?: boolean
  /** Initial chapter when mounted (tests / deep links); defaults to Combat. */
  initialPage?: SpellbookPageId
}

export function resetSpellbookScroll(
  el: { scrollLeft: number; scrollTop: number } | null,
): void {
  if (!el) return
  el.scrollLeft = 0
  el.scrollTop = 0
}

export function isReadOnlyBuildLock(opts: {
  spellId: SpellId
  readOnly: boolean
  lockedSpellIds: readonly SpellId[]
  notYet?: string
}): boolean {
  return opts.readOnly && !opts.notYet && !isCombatSpell(opts.spellId) && !opts.lockedSpellIds.includes(opts.spellId)
}

function isCombatSpell(spellId: SpellId): boolean {
  return SPELL_DEFS[spellId].category === 'combat'
}

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el) return false
  const tag = el.tagName
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type
    return !['range', 'color', 'checkbox', 'radio', 'file', 'button', 'image', 'reset', 'submit'].includes(type)
  }
  return tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable
}

/**
 * Every picture the book shows: the chapters' backgrounds, every spell's card, the button plate. Loaded once when the
 * book first opens and kept for the session (ui-kit/image-pool.ts), so a chapter change shows them at once (the owner,
 * 2026-11-24: "I go back to Agents again from Own... the textures are gone again. It's so ridiculous").
 */
const SPELLBOOK_PICTURES: string[] = [
  ...SPELLBOOK_PAGE_IDS.map(page => `/ui/spellbook/frame/page-bg-${page}.jpg`),
  ...SPELL_IDS.map(spellTileSrc),
  '/ui/textures-extracted/buttons-red/red-4-rect-lg.png',
]

/** A card's picture: at once when the book has it; until then the card's plain face with the spell's name, never an empty box. */
function SpellArt({ spellId, name, dimmed = false }: { spellId: SpellId; name: string; dimmed?: boolean }) {
  return (
    <div data-spell-art="" className="mb-2 aspect-[3/4] w-full overflow-hidden rounded-md border border-[#6b4a1e]/60 bg-gradient-to-b from-black/30 to-black/70">
      <PooledImage
        url={spellTileSrc(spellId)}
        alt={name}
        className={`h-full w-full object-cover transition-transform duration-300 group-hover:scale-105 ${dimmed ? 'opacity-45 grayscale' : ''}`}
        fallback={<div
          data-spell-face=""
          className={`flex h-full w-full items-center justify-center p-2 text-center ${dimmed ? 'opacity-45 grayscale' : ''}`}
          style={{ background: 'radial-gradient(circle at 50% 40%, rgba(120,78,30,0.35), rgba(12,9,6,0.92) 70%)', boxShadow: 'inset 0 0 0 1px rgba(214,178,116,0.25), inset 0 0 24px rgba(0,0,0,0.6)' }}
        >
          <span className="text-[11px] font-black uppercase leading-tight tracking-[0.12em] text-amber-100/75">{name}</span>
        </div>}
      />
    </div>
  )
}

export function PlayerSpellbookPanel({
  visible,
  isOpen,
  onOpenChange,
  onCastSpell,
  readOnly = false,
  lockedSpellIds = [],
  notInBuild,
  canOpenWizard = false,
  onMakeOwnWorld,
  initialReadOnlyPrompt = false,
  initialPage = SPELLBOOK_PAGE_IDS[0],
}: PlayerSpellbookPanelProps) {
  const hosted = useIsHostedOasis()
  const visiblePages = useMemo(
    () => (hosted ? SPELLBOOK_PAGE_IDS.filter(p => p !== 'agent') : SPELLBOOK_PAGE_IDS),
    [hosted],
  )
  const [activePage, setActivePage] = useState<SpellbookPageId>(initialPage)
  const effectivePage: SpellbookPageId = hosted && activePage === 'agent' ? visiblePages[0] : activePage
  const scrollRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!visible || !isOpen) return
    resetSpellbookScroll(scrollRef.current)
  }, [effectivePage, visible, isOpen])
  // oasis:open-spellbook can name the page to open on (the first-minute prototype opens it on Combat).
  useEffect(() => {
    const onOpen = (event: Event) => {
      const page = (event as CustomEvent<{ page?: string }>).detail?.page
      if (page && (visiblePages as readonly string[]).includes(page)) setActivePage(page as SpellbookPageId)
    }
    window.addEventListener('oasis:open-spellbook', onOpen)
    return () => window.removeEventListener('oasis:open-spellbook', onOpen)
  }, [visiblePages])
  const [highlightSpellId, setHighlightSpellId] = useState<SpellId | null>(null)
  const [readOnlyPromptOpen, setReadOnlyPromptOpen] = useState(initialReadOnlyPrompt)
  useEffect(() => {
    if (!isOpen || !readOnly) setReadOnlyPromptOpen(false)
  }, [isOpen, readOnly])
  // While the first quest asks to put something down, the book opens on Build with the Object Gallery lit, not on the
  // weapons (Onlin0r, 26 Dec, played as a stranger). Before the first paint, so Combat never flashes by.
  useLayoutEffect(() => {
    if (!visible || !isOpen || getFirstQuests().current !== 'place-thing') return
    setActivePage('recipe-catalog')
    setHighlightSpellId('catalog-place')
    return () => setHighlightSpellId(null)
  }, [visible, isOpen])
  const featureKeys = useFeatureKeys(Boolean(visible && isOpen))
  const kit = useKitStyle()
  const selectedSpellId = useOasisStore(s => s.selectedSpellId)
  const { settings } = useContext(SettingsContext)
  const spellbookFont = resolveFontFamily(settings.uiFont)
  useUILayer('spellbook-menu', Boolean(visible && isOpen))
  usePhoneFullPanel(Boolean(visible && isOpen), 'spellbook')
  // Rail-menu mutual exclusion: opening any other rail menu (CONFIG/AGENTS/etc)
  // closes the spellbook; opening the spellbook closes them.
  const closeSpellbook = useCallback(() => onOpenChange(false), [onOpenChange])
  useRailMenuExclusion('spellbook', isOpen, closeSpellbook)
  // The place layer (src/lib/ui-kit/layers.ts): Esc closes the spell book when it is the topmost thing.
  useLayer('spellbook', 'place', Boolean(visible && isOpen), closeSpellbook)
  // Its pictures: loaded once, the first time it opens, and kept (see SPELLBOOK_PICTURES).
  useEffect(() => { if (visible && isOpen) keepImages(SPELLBOOK_PICTURES, 'high') }, [visible, isOpen])

  const playMenuHover = useCallback(() => {
    useAudioManager.getState().play('buttonHover')
  }, [])

  const handlePageClick = useCallback((pageId: SpellbookPageId) => {
    useAudioManager.getState().play('buttonClick')
    setActivePage(pageId)
  }, [])

  const handleCardClick = useCallback((spellId: SpellId) => {
    if (spellId !== 'text-to-pic') useAudioManager.getState().play('buttonClick') // Text to Pic: no sound in any context (the owner, 14 Dec)
    onCastSpell?.(spellId)
  }, [onCastSpell])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<SpellbookOpenDetail>).detail
      if (detail?.spellId && isSpellId(detail.spellId)) {
        const category = SPELL_DEFS[detail.spellId].category
        if (!(hosted && category === 'agent')) {
          setActivePage(category)
          setHighlightSpellId(detail.spellId)
          window.setTimeout(() => setHighlightSpellId(null), 2600)
        }
      }
      onOpenChange(true)
    }
    window.addEventListener('oasis:spellbook-open', onOpen)
    return () => {
      window.removeEventListener('oasis:spellbook-open', onOpen)
    }
  }, [hosted, onOpenChange])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onKeyDown = (event: KeyboardEvent) => {
      if (!visible || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return
      if (!matchesControl(event.code, 'spellbook')) return
      if (isTypingTarget(event.target)) return
      event.preventDefault()
      onOpenChange(!isOpen)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, onOpenChange, visible])

  const spellsByPage = useMemo(() => {
    const map = new Map<SpellbookPageId, SpellDefinition[]>()
    for (const spellId of SPELL_IDS) {
      const definition = SPELL_DEFS[spellId]
      const pageSpells = map.get(definition.category) || []
      pageSpells.push(definition)
      map.set(definition.category, pageSpells)
    }
    return map
  }, [])

  if (!visible || !isOpen) return null

  const activeSpells = spellsByPage.get(effectivePage) || []
  // A chapter with sections shows each under its own small heading (Media: Your Media, then Generate).
  const sections: { title: string | null; spells: readonly SpellDefinition[] }[] = SPELLBOOK_PAGE_SECTIONS[effectivePage]
    ? SPELLBOOK_PAGE_SECTIONS[effectivePage]!.map(section => ({ title: section.title, spells: section.spells.map(id => SPELL_DEFS[id]) }))
    : [{ title: null, spells: activeSpells }]

  return (
    <>
    <div
      data-spellbook-backdrop=""
      data-kit-style={kit}
      className="fixed inset-0 z-[var(--z-place)] hidden bg-[#0a0806] max-[700px]:block [@media(pointer:coarse)]:block"
      onMouseDown={event => event.stopPropagation()}
    />
    <div
      data-ui-panel
      data-spellbook-menu-panel
      data-kit-style={kit}
      // A column: the header and the chapters take what they need and the spells scroll in what is left, to the last one
      // (the owner, 28 Nov, on his phone: "I cannot scroll all the way down to where I would see the ice bolt"). On a
      // phone the book reaches the bottom of the visible screen (100dvh, above the browser's bar).
      className="fixed left-[10.25rem] top-4 z-[var(--z-place)] flex w-[min(760px,calc(100vw-11.5rem))] max-h-[calc(100dvh-2rem)] flex-col overflow-hidden bg-[#050403]/82 text-white max-[700px]:bottom-[calc(env(safe-area-inset-bottom,0px)+8px)] max-[700px]:left-2 max-[700px]:right-2 max-[700px]:top-[max(8px,env(safe-area-inset-top,0px))] max-[700px]:w-auto max-[700px]:max-h-none [@media(max-height:500px)_and_(orientation:landscape)]:bottom-[102px] [@media(max-height:500px)_and_(orientation:landscape)]:left-[128px] [@media(max-height:500px)_and_(orientation:landscape)]:right-[132px] [@media(max-height:500px)_and_(orientation:landscape)]:top-2 [@media(max-height:500px)_and_(orientation:landscape)]:w-auto [@media(max-height:500px)_and_(orientation:landscape)]:max-h-none"
      style={{
        fontFamily: spellbookFont,
        // No border (the owner, 2026-11-19 and 20): the page fades into the world over its last 16 px in Forged.
        ...(kit === 'forged' ? {
          WebkitMaskImage: 'linear-gradient(to right, transparent 0, #000 16px, #000 calc(100% - 16px), transparent 100%), linear-gradient(to bottom, transparent 0, #000 16px, #000 calc(100% - 16px), transparent 100%)',
          WebkitMaskComposite: 'source-in',
          maskImage: 'linear-gradient(to right, transparent 0, #000 16px, #000 calc(100% - 16px), transparent 100%), linear-gradient(to bottom, transparent 0, #000 16px, #000 calc(100% - 16px), transparent 100%)',
          maskComposite: 'intersect',
          padding: '6px 6px 10px',
        } : {
          padding: '0',
        }),
      }}
      onMouseDown={event => event.stopPropagation()}
    >
      <style>{`
        @media (max-width: 700px), (pointer: coarse) {
          [data-spellbook-menu-panel] {
            -webkit-mask-image: none !important;
            mask-image: none !important;
            background: #0c0907 !important;
          }
        }
        /* Sideways phone (e.g. 844x390, 740x360, 915x412): HUD chrome is hidden by usePhoneFullPanel.
           Fill the full screen up to safe areas (no black border), narrow left column with all five chapters
           (each >= 44px high), slim top-right bar (chapter name + count, Wizard, Close; big Spellbook title hidden),
           and one sideways-swiping row showing >= 3 whole cards with titles + next card peeking.
           Upright portrait phones and desktop stay completely untouched. */
        @media (max-height: 500px) and (orientation: landscape) and (pointer: coarse) {
          [data-spellbook-menu-panel] {
            display: grid !important;
            grid-template-columns: 142px minmax(0, 1fr) !important;
            grid-template-rows: auto auto minmax(0, 1fr) !important;
            inset: 0 !important;
            width: auto !important;
            max-height: none !important;
            padding: max(4px, env(safe-area-inset-top, 0px)) max(10px, env(safe-area-inset-right, 0px)) max(4px, env(safe-area-inset-bottom, 0px)) max(10px, env(safe-area-inset-left, 0px)) !important;
          }
          [data-spellbook-chapters] {
            grid-column: 1 !important;
            grid-row: 1 / -1 !important;
            display: flex !important;
            flex-direction: column !important;
            flex-wrap: nowrap !important;
            justify-content: space-between !important;
            gap: 6px !important;
            padding: 6px 8px !important;
            border-bottom: 0 !important;
            border-right: 1px solid rgba(107, 74, 30, 0.5) !important;
            overflow-y: auto !important;
          }
          [data-spellbook-chapter] {
            flex: 1 1 0 !important;
            min-height: 44px !important;
            width: 100% !important;
            max-width: none !important;
            flex-direction: row !important;
            justify-content: flex-start !important;
            align-items: center !important;
            gap: 8px !important;
            padding: 4px 8px !important;
          }
          [data-spellbook-chapter-icon] {
            width: 28px !important;
            height: 28px !important;
            flex-shrink: 0 !important;
          }
          [data-spellbook-chapter] > span:last-child {
            font-size: 11px !important;
            text-align: left !important;
            white-space: nowrap !important;
          }
          [data-spellbook-header] {
            grid-column: 2 !important;
            grid-row: 1 !important;
            padding: 4px 10px !important;
            gap: 8px !important;
            min-height: 52px !important;
          }
          [data-spellbook-brand] {
            display: none !important;
          }
          [data-spellbook-sideways-heading] {
            display: flex !important;
            align-items: center !important;
            gap: 8px !important;
            min-width: 0 !important;
            margin-right: auto !important;
          }
          [data-spellbook-action="wizard-console"] {
            min-height: 44px !important;
            height: 44px !important;
            margin-left: 0 !important;
            margin-right: 0 !important;
            padding: 0 12px !important;
          }
          [data-spellbook-close] {
            min-height: 44px !important;
            height: 44px !important;
            min-width: 88px !important;
            padding: 0 12px !important;
          }
          .oasis-spellbook-readonly-prompt {
            grid-column: 2 !important;
            grid-row: 2 !important;
            padding: 4px 10px !important;
          }
          [data-spellbook-scroll] {
            grid-column: 2 !important;
            grid-row: 3 !important;
            display: flex !important;
            flex-direction: row !important;
            flex-wrap: nowrap !important;
            align-items: stretch !important;
            gap: 10px !important;
            overflow-x: auto !important;
            overflow-y: hidden !important;
            -webkit-overflow-scrolling: touch;
            scroll-snap-type: x proximity;
            scroll-padding-inline: 10px;
            padding: 8px 10px 10px !important;
          }
          [data-spellbook-heading] {
            display: none !important;
          }
          .oasis-spellbook-section {
            display: contents !important;
          }
          .oasis-spellbook-section > h4 {
            display: none !important;
          }
          [data-spellbook-spells] {
            display: contents !important;
          }
          [data-spellbook-menu-panel] [data-spell-card] {
            flex: 0 0 clamp(160px, calc((100% - 20px) / 3.28), 210px) !important;
            width: clamp(160px, calc((100% - 20px) / 3.28), 210px) !important;
            height: 100% !important;
            display: flex !important;
            flex-direction: column !important;
            padding: 7px !important;
            scroll-snap-align: start;
          }
          [data-spellbook-menu-panel] [data-spell-art] {
            flex: 1 1 0 !important;
            min-height: 0 !important;
            aspect-ratio: auto !important;
            width: 100% !important;
            margin-bottom: 6px !important;
          }
          [data-spellbook-menu-panel] [data-spell-title] {
            flex-shrink: 0 !important;
            font-size: 13px !important;
            line-height: 1.15 !important;
          }
          [data-spellbook-menu-panel] [data-spell-summary] {
            flex-shrink: 0 !important;
            font-size: 10.5px !important;
            line-height: 1.25 !important;
            -webkit-line-clamp: 1 !important;
            margin-top: 2px !important;
          }
        }
        @keyframes oasisSpellLearnedPulse {
          0%, 100% { box-shadow: 0 0 24px rgba(251,146,60,0.26); transform: translateY(0); }
          35% { box-shadow: 0 0 58px rgba(251,191,36,0.72); transform: translateY(-2px); }
        }
        @keyframes oasisSpellSelectPulse {
          0% { box-shadow: 0 0 0 rgba(251,191,36,0.0); }
          50% { box-shadow: 0 0 38px rgba(251,191,36,0.65); }
          100% { box-shadow: 0 0 18px rgba(251,191,36,0.32); }
        }
        @keyframes oasisChapterShimmer {
          0% { transform: translateX(-125%) skewX(-18deg); opacity: 0; }
          18% { opacity: 0.95; }
          100% { transform: translateX(132%) skewX(-18deg); opacity: 0; }
        }
        @keyframes oasisChapterRune {
          0% { opacity: 0; transform: translate(-50%, -50%) scale(0.35) rotate(0deg); }
          42% { opacity: 0.95; transform: translate(-50%, -50%) scale(1.16) rotate(64deg); }
          100% { opacity: 0; transform: translate(-50%, -50%) scale(1.82) rotate(112deg); }
        }
        @keyframes oasisChapterSelectedPulse {
          0%, 100% { opacity: 0.52; transform: scaleX(0.72); }
          50% { opacity: 1; transform: scaleX(1); }
        }
        .oasis-spellbook-chapter {
          position: relative;
          isolation: isolate;
          transform: translateZ(0);
          transition: border-color 180ms ease, color 180ms ease, background 180ms ease, box-shadow 180ms ease, transform 180ms ease, filter 180ms ease;
        }
        .oasis-spellbook-chapter::before {
          content: '';
          position: absolute;
          inset: -1px;
          z-index: -1;
          opacity: 0;
          border-radius: inherit;
          background:
            radial-gradient(circle at 18% 10%, rgba(255,255,255,0.45), transparent 22%),
            radial-gradient(circle at 82% 82%, rgba(45,212,191,0.34), transparent 24%),
            linear-gradient(135deg, rgba(251,191,36,0.24), rgba(236,72,153,0.15) 46%, rgba(14,165,233,0.18));
          transition: opacity 180ms ease;
        }
        .oasis-spellbook-chapter::after {
          content: '';
          position: absolute;
          inset: -35% -55%;
          z-index: 1;
          pointer-events: none;
          opacity: 0;
          background: linear-gradient(90deg, transparent, rgba(255,255,255,0.58), rgba(251,191,36,0.5), transparent);
          mix-blend-mode: screen;
        }
        .oasis-spellbook-chapter:hover {
          transform: translateY(-1px) scale(1.035);
          filter: saturate(1.14);
        }
        .oasis-spellbook-chapter:hover::before {
          opacity: 1;
        }
        .oasis-spellbook-chapter:hover::after {
          animation: oasisChapterShimmer 760ms cubic-bezier(0.16, 1, 0.3, 1);
        }
        .oasis-spellbook-chapter:active {
          transform: translateY(1px) scale(0.972);
        }
        .oasis-spellbook-chapter[data-selected="true"] {
          border-color: rgba(251,191,36,0.78);
          box-shadow: 0 0 0 1px rgba(251,191,36,0.18), 0 0 26px rgba(251,191,36,0.28), inset 0 0 20px rgba(251,191,36,0.08);
        }
        .oasis-spellbook-chapter[data-selected="true"]::before {
          opacity: 0.82;
        }
        .oasis-chapter-rune {
          position: absolute;
          left: 50%;
          top: 50%;
          z-index: 2;
          width: 2.25rem;
          height: 2.25rem;
          pointer-events: none;
          opacity: 0;
          border-radius: 999px;
          border: 1px solid rgba(255,255,255,0.65);
          box-shadow: 0 0 18px rgba(251,191,36,0.66), inset 0 0 14px rgba(14,165,233,0.26);
        }
        .oasis-chapter-rune::before,
        .oasis-chapter-rune::after {
          content: '';
          position: absolute;
          inset: 50% auto auto 50%;
          width: 1.45rem;
          height: 1px;
          background: rgba(255,255,255,0.8);
          transform-origin: center;
        }
        .oasis-chapter-rune::before { transform: translate(-50%, -50%) rotate(45deg); }
        .oasis-chapter-rune::after { transform: translate(-50%, -50%) rotate(-45deg); }
        .oasis-spellbook-chapter:active .oasis-chapter-rune {
          animation: oasisChapterRune 420ms cubic-bezier(0.16, 1, 0.3, 1);
        }
        .oasis-chapter-bar {
          transform-origin: center;
        }
        .oasis-spellbook-chapter:hover .oasis-chapter-bar {
          opacity: 0.82;
          transform: scaleX(1);
        }
        .oasis-spellbook-chapter[data-selected="true"] .oasis-chapter-bar {
          animation: oasisChapterSelectedPulse 1500ms ease-in-out infinite;
        }
        /* ── 4-THEME SPELLBOOK LOOK (Forged stays pixel-for-pixel except readable text on locked cards) ── */
        [data-spellbook-backdrop][data-kit-style="terminal"] { background: rgba(2, 6, 4, 0.84) !important; }
        [data-spellbook-backdrop][data-kit-style="parchment"] { background: #24170a !important; }
        [data-spellbook-backdrop][data-kit-style="glass"] { background: rgba(6, 10, 18, 0.56) !important; }

        [data-spellbook-menu-panel]:not([data-kit-style="forged"]) [data-spellbook-bg],
        [data-spellbook-menu-panel]:not([data-kit-style="forged"]) [data-spellbook-scrim] { display: none !important; }

        /* ── TERMINAL: phosphor green & amber ASCII TUI grimoire ── */
        [data-spellbook-menu-panel][data-kit-style="terminal"] {
          background: #050b07 !important;
          border: 1px solid #22c55e;
          border-radius: 0;
          box-shadow: inset 0 0 0 1px rgba(34,197,94,0.2), 0 0 0 1px #020503, 0 18px 42px rgba(0,0,0,0.78);
          color: #b8f8c8;
          font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace;
        }
        [data-spellbook-menu-panel][data-kit-style="terminal"] [data-spellbook-header] {
          border-bottom-color: rgba(34,197,94,0.52);
          background: repeating-linear-gradient(0deg, transparent 0px, transparent 2px, rgba(0,0,0,0.16) 2px, rgba(0,0,0,0.16) 4px), linear-gradient(90deg, #050b07 0%, #050b07 40%, rgba(6,28,14,0.72) 100%);
        }
        [data-spellbook-menu-panel][data-kit-style="terminal"] [data-spellbook-kicker] {
          color: #fbbf24;
          font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace;
        }
        [data-spellbook-menu-panel][data-kit-style="terminal"] [data-spellbook-title],
        [data-spellbook-menu-panel][data-kit-style="terminal"] [data-spellbook-sideways-heading] h3,
        [data-spellbook-menu-panel][data-kit-style="terminal"] [data-spellbook-heading] h3,
        [data-spellbook-menu-panel][data-kit-style="terminal"] .oasis-spellbook-section > h4 {
          color: #4ade80;
          font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace;
        }
        [data-spellbook-menu-panel][data-kit-style="terminal"] [data-spellbook-heading] span,
        [data-spellbook-menu-panel][data-kit-style="terminal"] [data-spellbook-sideways-heading] span {
          border-color: rgba(34,197,94,0.52);
          border-radius: 0;
          background: #07140c;
          color: #fbbf24;
        }
        [data-spellbook-menu-panel][data-kit-style="terminal"] [data-spellbook-action="wizard-console"] {
          border-radius: 0;
          border: 1px solid #22c55e;
          background: #07140c;
          color: #b8f8c8;
          font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace;
        }
        [data-spellbook-menu-panel][data-kit-style="terminal"] [data-spellbook-action="wizard-console"]:hover {
          border-color: #86efac;
          background: #22c55e;
          color: #041108;
        }
        [data-spellbook-menu-panel][data-kit-style="terminal"] [data-spellbook-close] {
          background-image: none !important;
          background: #230909 !important;
          border: 1px solid #f87171;
          border-radius: 0;
          color: #fecaca;
          font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace;
        }
        [data-spellbook-menu-panel][data-kit-style="terminal"] [data-spellbook-chapters] {
          border-bottom-color: rgba(34,197,94,0.45);
          background: #040a06;
        }
        [data-spellbook-menu-panel][data-kit-style="terminal"] [data-spellbook-chapter] {
          border-color: rgba(34,197,94,0.38);
          background: #07140c;
          color: #86efac;
          border-radius: 0;
          font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace;
        }
        [data-spellbook-menu-panel][data-kit-style="terminal"] [data-spellbook-chapter][data-selected="true"] {
          border-color: #86efac;
          background: #10321d;
          color: #dcfce7;
          box-shadow: inset 0 0 0 1px rgba(134,239,172,0.45), 0 0 14px rgba(34,197,94,0.32);
        }
        [data-spellbook-menu-panel][data-kit-style="terminal"] [data-spellbook-scroll] {
          background: transparent;
        }
        [data-spellbook-menu-panel][data-kit-style="terminal"] [data-spell-card] {
          border-color: rgba(34,197,94,0.48);
          background: #07120a;
          border-radius: 0;
          box-shadow: inset 0 0 0 1px rgba(34,197,94,0.14);
        }
        [data-spellbook-menu-panel][data-kit-style="terminal"] [data-spell-card][data-spell-selected="1"] {
          border-color: #fbbf24;
          background: #0c2214;
          box-shadow: inset 0 0 0 1px rgba(251,191,36,0.45), 0 0 18px rgba(251,191,36,0.28);
        }
        [data-spellbook-menu-panel][data-kit-style="terminal"] [data-spell-card][data-spell-locked="1"] {
          border-color: rgba(34,197,94,0.35);
          background: #050d08;
        }
        [data-spellbook-menu-panel][data-kit-style="terminal"] [data-spell-art] {
          border-color: rgba(34,197,94,0.55);
          border-radius: 0;
        }
        [data-spellbook-menu-panel][data-kit-style="terminal"] [data-spell-title] {
          color: #dcfce7;
          font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace;
          overflow-wrap: anywhere;
          word-break: break-word;
        }
        [data-spellbook-menu-panel][data-kit-style="terminal"] [data-spell-summary] {
          color: #9bf6b8;
        }
        [data-spellbook-menu-panel][data-kit-style="terminal"] [data-spell-badge] {
          border-color: #fbbf24;
          border-radius: 0;
          background: #050b07;
          color: #fde68a;
        }
        [data-spellbook-menu-panel][data-kit-style="terminal"] .oasis-spellbook-readonly-prompt {
          border-bottom-color: rgba(34,197,94,0.5);
          background: #08180e;
          color: #b8f8c8;
        }
        [data-spellbook-menu-panel][data-kit-style="terminal"] .oasis-spellbook-readonly-prompt button {
          border-color: #86efac;
          border-radius: 0;
          background: #22c55e;
          color: #041108;
        }

        /* ── PARCHMENT: antique burnt-edge papyrus sheet with organic torn edges (zero green side bars) ── */
        [data-spellbook-menu-panel][data-kit-style="parchment"] {
          background: url(${PARCHMENT_SHEET_URL}) center / 100% 100% no-repeat transparent !important;
          border: 0;
          border-radius: 0;
          box-shadow: none;
          filter: drop-shadow(0 16px 26px rgba(18,10,4,0.65));
          color: #241608;
        }
        [data-spellbook-menu-panel][data-kit-style="parchment"] [data-spellbook-header] {
          border-bottom: 1.5px solid rgba(110,74,34,0.45);
          background: rgba(255,248,226,0.45);
        }
        [data-spellbook-menu-panel][data-kit-style="parchment"] [data-spellbook-kicker] {
          color: #6e4418;
          font-family: var(--font-cinzel), 'Palatino Linotype', Georgia, serif;
        }
        [data-spellbook-menu-panel][data-kit-style="parchment"] [data-spellbook-title],
        [data-spellbook-menu-panel][data-kit-style="parchment"] [data-spellbook-sideways-heading] h3,
        [data-spellbook-menu-panel][data-kit-style="parchment"] [data-spellbook-heading] h3,
        [data-spellbook-menu-panel][data-kit-style="parchment"] .oasis-spellbook-section > h4 {
          color: #241608;
          font-family: var(--font-cinzel), 'Palatino Linotype', Georgia, serif;
        }
        [data-spellbook-menu-panel][data-kit-style="parchment"] [data-spellbook-heading] span,
        [data-spellbook-menu-panel][data-kit-style="parchment"] [data-spellbook-sideways-heading] span {
          border-color: rgba(110,74,34,0.5);
          background: rgba(255,248,226,0.78);
          color: #241608;
          font-weight: 700;
        }
        [data-spellbook-menu-panel][data-kit-style="parchment"] [data-spellbook-action="wizard-console"] {
          border-radius: 3px;
          border: 1px solid #6e4a22;
          background: linear-gradient(180deg, #f7ebd0, #dec28a);
          color: #241608;
          font-family: var(--font-cinzel), 'Palatino Linotype', Georgia, serif;
          box-shadow: inset 0 1px 0 rgba(255,250,235,0.85);
        }
        [data-spellbook-menu-panel][data-kit-style="parchment"] [data-spellbook-action="wizard-console"]:hover {
          background: linear-gradient(180deg, #fff5dc, #e7cd98);
          border-color: #4a2e0e;
        }
        [data-spellbook-menu-panel][data-kit-style="parchment"] [data-spellbook-close] {
          background-image: linear-gradient(180deg, #8e2419, #6b170f) !important;
          border: 1px solid #59140d;
          border-radius: 3px;
          color: #fbecc8;
          font-family: var(--font-cinzel), 'Palatino Linotype', Georgia, serif;
          box-shadow: inset 0 1px 0 rgba(255,215,190,0.35);
        }
        [data-spellbook-menu-panel][data-kit-style="parchment"] [data-spellbook-chapters] {
          border-bottom: 1.5px solid rgba(110,74,34,0.4);
          background: rgba(110,74,34,0.08);
        }
        [data-spellbook-menu-panel][data-kit-style="parchment"] [data-spellbook-chapter] {
          border-color: rgba(110,74,34,0.42);
          background: rgba(255,249,232,0.75);
          color: #3f270c;
          border-radius: 4px;
          font-family: var(--font-cinzel), 'Palatino Linotype', Georgia, serif;
        }
        [data-spellbook-menu-panel][data-kit-style="parchment"] [data-spellbook-chapter]:hover {
          border-color: #6e4a22;
          background: rgba(255,252,240,0.92);
          color: #241608;
        }
        [data-spellbook-menu-panel][data-kit-style="parchment"] [data-spellbook-chapter][data-selected="true"] {
          border-color: #52310f;
          background: linear-gradient(180deg, #6e4418, #52310f);
          color: #fbecc8;
          box-shadow: 0 3px 10px rgba(60,35,10,0.28);
        }
        [data-spellbook-menu-panel][data-kit-style="parchment"] [data-spellbook-scroll] {
          background: transparent;
        }
        [data-spellbook-menu-panel][data-kit-style="parchment"] [data-spell-card] {
          border-color: #8a612d;
          background: rgba(255,249,234,0.88);
          border-radius: 4px;
          box-shadow: inset 0 1px 0 rgba(255,255,255,0.7), 0 2px 6px rgba(60,35,10,0.12);
        }
        [data-spellbook-menu-panel][data-kit-style="parchment"] [data-spell-card]:hover {
          border-color: #6e4418;
          box-shadow: 0 4px 14px rgba(60,35,10,0.22);
        }
        [data-spellbook-menu-panel][data-kit-style="parchment"] [data-spell-card][data-spell-selected="1"] {
          border-color: #9a3412;
          background: linear-gradient(180deg, #fff6df, #f1d9a4);
          box-shadow: 0 0 0 1px rgba(154,52,18,0.45), 0 4px 14px rgba(154,52,18,0.24);
        }
        [data-spellbook-menu-panel][data-kit-style="parchment"] [data-spell-card][data-spell-locked="1"] {
          border-color: rgba(110,74,34,0.55);
          background: rgba(232,214,176,0.9);
        }
        [data-spellbook-menu-panel][data-kit-style="parchment"] [data-spell-art] {
          border-color: #6e4a22;
          border-radius: 3px;
        }
        [data-spellbook-menu-panel][data-kit-style="parchment"] [data-spell-title] {
          color: #241608;
          font-family: var(--font-cinzel), 'Palatino Linotype', Georgia, serif;
        }
        [data-spellbook-menu-panel][data-kit-style="parchment"] [data-spell-summary] {
          color: #3f270c;
          font-weight: 600;
        }
        [data-spellbook-menu-panel][data-kit-style="parchment"] [data-spell-badge] {
          border-color: #3d2309;
          background: #4a2c0e;
          color: #fbecc8;
          box-shadow: 0 2px 6px rgba(34,20,6,0.35);
        }
        [data-spellbook-menu-panel][data-kit-style="parchment"] .oasis-spellbook-readonly-prompt {
          border-bottom-color: rgba(110,74,34,0.45);
          background: rgba(180,83,9,0.14);
          color: #241608;
          font-weight: 600;
        }
        [data-spellbook-menu-panel][data-kit-style="parchment"] .oasis-spellbook-readonly-prompt button {
          border-color: #3d2309;
          background: linear-gradient(180deg, #6e4418, #52310f);
          color: #fbecc8;
        }

        /* ── GLASS: frosted translucent midnight glass ── */
        [data-spellbook-menu-panel][data-kit-style="glass"] {
          background: rgba(16, 24, 36, 0.68) !important;
          -webkit-backdrop-filter: blur(12px);
          backdrop-filter: blur(12px);
          border: 1px solid rgba(143, 211, 255, 0.42);
          border-radius: 14px;
          box-shadow: 0 20px 48px rgba(0,0,0,0.52), inset 0 1px 0 rgba(255,255,255,0.22);
          color: #f4fbff;
        }
        [data-spellbook-menu-panel][data-kit-style="glass"] [data-spellbook-header] {
          border-bottom-color: rgba(255,255,255,0.14);
          background: rgba(10,16,26,0.34);
        }
        [data-spellbook-menu-panel][data-kit-style="glass"] [data-spellbook-kicker] {
          color: #bae6fd;
        }
        [data-spellbook-menu-panel][data-kit-style="glass"] [data-spellbook-title],
        [data-spellbook-menu-panel][data-kit-style="glass"] [data-spellbook-sideways-heading] h3 {
          color: #ffffff;
          text-shadow: 0 1px 4px rgba(0,0,0,0.55);
        }
        [data-spellbook-menu-panel][data-kit-style="glass"] [data-spellbook-heading] h3,
        [data-spellbook-menu-panel][data-kit-style="glass"] .oasis-spellbook-section > h4 {
          color: #e0f2fe;
        }
        [data-spellbook-menu-panel][data-kit-style="glass"] [data-spellbook-heading] span,
        [data-spellbook-menu-panel][data-kit-style="glass"] [data-spellbook-sideways-heading] span {
          border-color: rgba(255,255,255,0.2);
          background: rgba(255,255,255,0.08);
          color: #e0f2fe;
        }
        [data-spellbook-menu-panel][data-kit-style="glass"] [data-spellbook-action="wizard-console"] {
          border-radius: 8px;
          border: 1px solid rgba(143,211,255,0.42);
          background: rgba(143,211,255,0.14);
          color: #e0f2fe;
        }
        [data-spellbook-menu-panel][data-kit-style="glass"] [data-spellbook-action="wizard-console"]:hover {
          border-color: rgba(143,211,255,0.75);
          background: rgba(143,211,255,0.24);
          color: #ffffff;
        }
        [data-spellbook-menu-panel][data-kit-style="glass"] [data-spellbook-close] {
          background-image: linear-gradient(180deg, rgba(185,28,28,0.62), rgba(153,27,27,0.72)) !important;
          border: 1px solid rgba(252,165,165,0.55);
          border-radius: 8px;
          color: #ffffff;
        }
        [data-spellbook-menu-panel][data-kit-style="glass"] [data-spellbook-chapters] {
          border-bottom-color: rgba(255,255,255,0.12);
          background: rgba(8,14,24,0.28);
        }
        [data-spellbook-menu-panel][data-kit-style="glass"] [data-spellbook-chapter] {
          border-color: rgba(255,255,255,0.14);
          background: rgba(255,255,255,0.06);
          color: rgba(244,251,255,0.88);
          border-radius: 10px;
        }
        [data-spellbook-menu-panel][data-kit-style="glass"] [data-spellbook-chapter][data-selected="true"] {
          border-color: rgba(143,211,255,0.75);
          background: rgba(143,211,255,0.22);
          color: #ffffff;
          box-shadow: 0 0 18px rgba(143,211,255,0.3);
        }
        [data-spellbook-menu-panel][data-kit-style="glass"] [data-spellbook-scroll] {
          background: transparent;
        }
        [data-spellbook-menu-panel][data-kit-style="glass"] [data-spell-card] {
          border-color: rgba(255,255,255,0.18);
          background: rgba(12,20,32,0.58);
          border-radius: 10px;
          box-shadow: inset 0 1px 0 rgba(255,255,255,0.1);
        }
        [data-spellbook-menu-panel][data-kit-style="glass"] [data-spell-card][data-spell-selected="1"] {
          border-color: rgba(251,191,36,0.85);
          background: rgba(34,28,22,0.74);
          box-shadow: 0 0 20px rgba(251,191,36,0.32), inset 0 1px 0 rgba(255,255,255,0.18);
        }
        [data-spellbook-menu-panel][data-kit-style="glass"] [data-spell-card][data-spell-locked="1"] {
          border-color: rgba(255,255,255,0.16);
          background: rgba(10,16,26,0.66);
        }
        [data-spellbook-menu-panel][data-kit-style="glass"] [data-spell-art] {
          border-color: rgba(255,255,255,0.22);
          border-radius: 7px;
        }
        [data-spellbook-menu-panel][data-kit-style="glass"] [data-spell-title] {
          color: #ffffff;
          text-shadow: 0 1px 3px rgba(0,0,0,0.7);
        }
        [data-spellbook-menu-panel][data-kit-style="glass"] [data-spell-summary] {
          color: #d7eefb;
        }
        [data-spellbook-menu-panel][data-kit-style="glass"] [data-spell-badge] {
          border-color: rgba(186,230,253,0.65);
          background: rgba(10,16,26,0.88);
          color: #f0f9ff;
        }
        [data-spellbook-menu-panel][data-kit-style="glass"] .oasis-spellbook-readonly-prompt {
          border-bottom-color: rgba(251,191,36,0.45);
          background: rgba(245,158,11,0.18);
          color: #fef3c7;
        }
        [data-spellbook-menu-panel][data-kit-style="glass"] .oasis-spellbook-readonly-prompt button {
          border-color: rgba(143,211,255,0.65);
          background: rgba(56,189,248,0.26);
          color: #ffffff;
        }
        /* Sideways phone divider tint per theme without touching the layout block above */
        @media (max-height: 500px) and (orientation: landscape) and (pointer: coarse) {
          [data-spellbook-menu-panel][data-kit-style="terminal"] [data-spellbook-chapters] { border-right-color: rgba(34,197,94,0.45) !important; }
          [data-spellbook-menu-panel][data-kit-style="parchment"] [data-spellbook-chapters] { border-right-color: rgba(110,74,34,0.42) !important; }
          [data-spellbook-menu-panel][data-kit-style="glass"] [data-spellbook-chapters] { border-right-color: rgba(255,255,255,0.16) !important; }
          [data-spellbook-menu-panel][data-kit-style="terminal"] [data-spell-title] { font-size: 11.5px !important; line-height: 1.2 !important; }
        }
        /* Narrow upright phones: keep Terminal monospace titles cleanly wrapped without clipping */
        @media (max-width: 700px) {
          [data-spellbook-menu-panel][data-kit-style="terminal"] [data-spell-title] { font-size: 11px; line-height: 1.22; letter-spacing: 0.01em; }
        }
      `}</style>
      {/* The chapter's background: the kept picture itself (no request on a chapter change). */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" data-spellbook-bg="">
        <PooledImage url={`/ui/spellbook/frame/page-bg-${effectivePage}.jpg`} className="h-full w-full object-cover" />
      </div>
      <div data-spellbook-scrim="" className="pointer-events-none absolute inset-0 bg-black/50" />
      <div data-spellbook-scrim="" className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/16 via-transparent to-black/24" />
      <div
        data-spellbook-header=""
        className="relative flex items-center justify-between gap-3 border-b border-[#6b4a1e]/50 bg-black/18 px-4 py-3 max-[700px]:px-2.5 max-[700px]:py-2 [@media(max-height:500px)_and_(orientation:landscape)]:px-3 [@media(max-height:500px)_and_(orientation:landscape)]:py-1.5"
        style={{
          // ─═̷─ Match the page texture so the header doesn't look like
          // dead chrome above a richly textured page. Same bg as the
          // content scroll area below. ─═̷─
          backgroundImage: 'none',
          backgroundSize: 'auto',
          backgroundPosition: 'center',
          backgroundRepeat: 'no-repeat',
        }}
      >
        <div className="pointer-events-none absolute inset-0 bg-black/0" />
        <div data-spellbook-brand="" className="relative min-w-0">
          <div data-spellbook-kicker="" className="text-[10px] font-black uppercase tracking-[0.24em] text-white/75">Spells</div>
          <div data-spellbook-title="" className="mt-1 truncate text-lg font-black tracking-[0.02em] text-white">Spellbook</div>
        </div>
        <div data-spellbook-sideways-heading="" className="relative hidden min-w-0 items-center gap-2">
          <h3 className="truncate text-[13px] font-black uppercase tracking-[0.16em] text-white/95">
            {SPELLBOOK_PAGES[effectivePage].name}
          </h3>
          <span className="shrink-0 rounded border border-white/15 bg-white/8 px-2 py-0.5 font-mono text-[11px] text-white/75">
            {activeSpells.length}
          </span>
        </div>
        {/* ─═̷─ Demo: red ornate plate from the GPT-image-2 atlas. Background
            stretches across the whole button (caps + middle in one png).
            Tweak texture/sizing here; rest of the app's pattern is the
            same — `style={{ backgroundImage: ... }}` + size to fit. ─═̷─ */}
        {/* The Wizard console left the rail (2026-11-16): it opens from here. */}
        {canOpenWizard && (<button
          type="button"
          data-spellbook-action="wizard-console"
          title="The Wizard console: conjure, craft and the asset library"
          className="relative ml-auto mr-2 h-10 rounded-md border border-orange-300/40 bg-black/40 px-3 text-[11px] font-black uppercase tracking-[0.16em] text-orange-100 transition hover:border-orange-200/80 hover:bg-orange-300/15"
          onPointerEnter={playMenuHover}
          onClick={() => {
            useAudioManager.getState().play('buttonClick')
            onOpenChange(false)
            window.dispatchEvent(new CustomEvent('oasis:open-wizard'))
          }}
        >
          Wizard
        </button>)}
        <button
          type="button"
          data-spellbook-close=""
          className="relative h-10 min-w-24 bg-no-repeat px-4 max-[700px]:h-11 text-[11px] font-black uppercase tracking-[0.16em] text-amber-50 transition hover:brightness-110 active:brightness-95"
          style={{
            backgroundImage: 'url(/ui/textures-extracted/buttons-red/red-4-rect-lg.png)',
            backgroundSize: '100% 100%',
          }}
          onPointerEnter={playMenuHover}
          onClick={() => onOpenChange(false)}
        >
          Close
        </button>
      </div>

      {/* The chapters as icons (the owner, 28 Nov: "turn those seven categories into icons... aligned center", six since 12 Dec):
          each a round crop of one of its spells' paintings with its name; one row on a wide screen, two centred rows of
          three on a phone, and never scrolling sideways. */}
      <div className="relative grid grid-cols-3 justify-items-center gap-2 max-[700px]:gap-1.5 min-[701px]:flex min-[701px]:flex-nowrap min-[701px]:justify-center border-b border-[#6b4a1e]/50 bg-black/22 px-2 py-2.5 [@media(max-height:500px)_and_(orientation:landscape)]:py-1.5" role="tablist" data-spellbook-chapters>
        {visiblePages.map(pageId => {
          const page = SPELLBOOK_PAGES[pageId]
          const selected = pageId === effectivePage
          return (
            <button
              key={pageId}
              type="button"
              role="tab"
              aria-selected={selected}
              className={[
                'flex w-full max-w-[104px] min-w-0 min-[701px]:w-auto min-[701px]:min-w-0 min-[701px]:flex-1 flex-col items-center gap-1 rounded-lg border px-1 pb-1.5 pt-2 [@media(max-height:500px)_and_(orientation:landscape)]:py-1 transition',
                selected
                  ? 'border-amber-200/60 bg-amber-200/14 text-white shadow-[0_0_20px_rgba(251,191,36,0.18)]'
                  : 'border-white/10 bg-black/24 text-white/75 hover:border-white/30 hover:text-white',
              ].join(' ')}
              data-selected={selected ? 'true' : 'false'}
              data-spellbook-chapter={pageId}
              onPointerEnter={playMenuHover}
              onClick={() => handlePageClick(pageId)}
            >
              <span
                data-spellbook-chapter-icon=""
                className="block h-14 w-14 overflow-hidden rounded-full max-[700px]:h-10 max-[700px]:w-10 max-[380px]:h-9 max-[380px]:w-9 [@media(max-height:700px)]:h-10 [@media(max-height:700px)]:w-10 [@media(max-height:500px)_and_(orientation:landscape)]:h-7 [@media(max-height:500px)_and_(orientation:landscape)]:w-7"
                style={{
                  boxShadow: kit === 'glass'
                    ? (selected ? '0 0 0 2px #8fd3ff, 0 0 14px rgba(143,211,255,0.65)' : '0 0 0 1.5px rgba(255,255,255,0.32)')
                    : kit === 'parchment'
                      ? (selected ? '0 0 0 2px #f5d896' : '0 0 0 1.5px #6e4a22')
                      : kit === 'terminal'
                        ? (selected ? '0 0 0 2px #fbbf24, 0 0 12px rgba(251,191,36,0.5)' : '0 0 0 1.5px #22c55e')
                        : (selected ? '0 0 0 2px #f5c96a, 0 0 14px rgba(245,201,106,0.55)' : '0 0 0 1px rgba(201,162,86,0.55)'),
                }}
              >
                <PooledImage url={spellTileSrc(SPELLBOOK_PAGE_ICON[pageId])} alt="" className="h-full w-full object-cover object-[50%_35%]" />
              </span>
              <span className="text-[11px] font-black uppercase leading-tight tracking-[0.08em] max-[700px]:text-[9.5px] [@media(max-height:500px)_and_(orientation:landscape)]:text-[9.5px]">{page.shortName}</span>
            </button>
          )
        })}
      </div>

      {readOnly && readOnlyPromptOpen && (
        <div
          data-spellbook-readonly-prompt=""
          role="status"
          className="oasis-spellbook-readonly-prompt relative flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-amber-300/35 bg-amber-950/90 px-3 py-2 text-[12px] text-amber-50"
        >
          <span className="min-w-0 leading-snug">
            This world isn&apos;t yours to build in.
          </span>
          {onMakeOwnWorld && (
            <button
              type="button"
              data-spellbook-make-world=""
              onClick={() => {
                useAudioManager.getState().play('buttonClick')
                setReadOnlyPromptOpen(false)
                onMakeOwnWorld()
              }}
              className="shrink-0 rounded-md border border-amber-300/75 bg-amber-500/25 px-3 py-1.5 text-[11px] font-black uppercase tracking-[0.12em] text-amber-50 transition hover:bg-amber-400/35 active:scale-[0.98]"
            >
              Make my world
            </button>
          )}
        </div>
      )}

      <div
        ref={scrollRef}
        className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain bg-black/8 p-4 pb-8 max-[700px]:p-2 max-[700px]:pb-4"
        data-spellbook-scroll
        style={{
          backgroundImage: 'none',
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          backgroundRepeat: 'no-repeat',
        }}
      >
        <div className="pointer-events-none absolute inset-0 bg-black/0" />
        <div data-spellbook-heading="" className="relative mb-3 flex items-center justify-between gap-3">
          <h3 className="text-[12px] font-black uppercase tracking-[0.18em] text-white/90">
            {SPELLBOOK_PAGES[activePage].name}
          </h3>
          <span className="rounded border border-white/10 bg-white/6 px-2 py-1 font-mono text-[10px] text-white/55">
            {activeSpells.length}
          </span>
        </div>

        {/* The spells in centred rows (the owner, 28 Nov: "the spells underneath are also aligned center"). */}
        {sections.map(section => (
        <div key={section.title ?? 'all'} className="oasis-spellbook-section relative mb-3 last:mb-0" data-spellbook-section={section.title ?? undefined}>
        {section.title && <h4 className="mb-1.5 text-[11px] font-black uppercase tracking-[0.2em] text-amber-100/70">{section.title}</h4>}
        <div className="relative flex flex-wrap justify-center gap-2" data-spellbook-spells>
          {section.spells.map(definition => {
            const highlighted = highlightSpellId === definition.id
            const selected = selectedSpellId === definition.id
            const notYet = notInBuild?.[definition.id]
            const keyState = featureKeys[definition.id]
            const hostedServerLocked = isHostedServerLockedSpell(hosted, keyState)
            const locked = Boolean(notYet) || (readOnly && !isCombatSpell(definition.id)) || lockedSpellIds.includes(definition.id) || hostedServerLocked
            // A generation spell whose service key is not on this machine: greyed, and its tab says what to add.
            const needsKey = keyState?.ready === false && !hostedServerLocked
            const animation = highlighted
              ? 'oasisSpellLearnedPulse 1300ms ease-in-out 2'
              : selected
                ? 'oasisSpellSelectPulse 520ms ease-out 1'
                : undefined
            return (
              <article
                key={definition.id}
                data-spell-card={definition.id}
                data-spell-selected={selected ? '1' : undefined}
                data-spell-locked={locked || needsKey ? '1' : undefined}
                {...(definition.id === 'text-to-pic' ? { 'data-ui-sound': 'off' } : {})}
                onPointerEnter={definition.id === 'text-to-pic' ? undefined : playMenuHover}
                onClick={() => {
                  // What a click does is decided in one place, shared with the dock (src/lib/spell-pick.ts):
                  // the deployed Oasis's one note for a greyed spell (full-oasis-note.tsx); not in this build: say why and cast nothing;
                  // "needs a key": the keychain opens at that key, its field ready (the Character menu, Keys tab); else the cast.
                  const action = spellPickAction({ notYet, hosted, locked, needsKey, armLocked: true })
                  if (action === 'full-oasis-note') { void showFullOasisNote(definition.name); return }
                  if (action === 'not-in-build') {
                    if (definition.id !== 'text-to-pic') useAudioManager.getState().play('buttonClick')
                    showNotice(`${definition.name}: ${notYet}`, 'info', { hint: true })
                    return
                  }
                  if (action === 'needs-key') {
                    if (definition.id !== 'text-to-pic') useAudioManager.getState().play('buttonClick')
                    openKeychain(featureKeys[definition.id]?.keychainKey || null)
                    return
                  }
                  if (hostedServerLocked) {
                    if (definition.id !== 'text-to-pic') useAudioManager.getState().play('buttonClick')
                    onOpenChange(false)
                    showNotice(HOSTED_LOCKED_SPELL_LINE, 'warn', { hint: true })
                    return
                  }
                  if (isReadOnlyBuildLock({ spellId: definition.id, readOnly, lockedSpellIds, notYet })) {
                    if (definition.id !== 'text-to-pic') useAudioManager.getState().play('buttonClick')
                    setReadOnlyPromptOpen(true)
                    return
                  }
                  handleCardClick(definition.id)
                }}
                className={[
                  'group relative w-[calc(50%-4px)] cursor-pointer overflow-hidden rounded-lg border p-2 transition-all duration-200 sm:w-[calc(33.333%-6px)] lg:w-[calc(25%-6px)]',
                  'hover:scale-[1.025] hover:border-amber-500/80 hover:shadow-[0_0_22px_rgba(251,191,36,0.32)]',
                  'active:scale-[0.985]',
                  selected
                    ? 'border-amber-500/90 bg-gradient-to-br from-amber-900/42 via-orange-950/62 to-black/92 shadow-[0_0_22px_rgba(251,191,36,0.42)]'
                    : 'border-[#6b4a1e]/70 bg-gradient-to-br from-orange-950/44 via-black/60 to-black/88',
                ].join(' ')}
                title={needsKey ? featureKeys[definition.id]?.line : undefined}
                style={animation ? { animation } : undefined}
              >
                <SpellArt spellId={definition.id} name={definition.name} dimmed={locked || needsKey} />
                <div data-spell-title="" className="text-[12px] font-black leading-tight text-orange-50 sm:text-[13px]">
                  {definition.name}
                </div>
                <div data-spell-summary="" className={`mt-0.5 line-clamp-2 text-[10px] leading-4 sm:text-[11px] ${locked || needsKey ? 'text-white/75' : 'text-white/60'}`}>
                  {notYet || definition.summary}
                </div>
                {needsKey && !locked && (
                  <div data-spell-badge="" className="pointer-events-none absolute right-1.5 top-1.5 rounded-md border border-amber-200/60 bg-black/80 px-1.5 py-1 text-[8px] font-black uppercase tracking-[0.12em] text-amber-100 shadow-[0_0_8px_rgba(0,0,0,0.6)]">
                    needs a key
                  </div>
                )}
                {locked && (
                  <div
                    data-spell-badge=""
                    className="pointer-events-none absolute right-1.5 top-1.5 rounded-md border border-amber-200/60 bg-black/80 px-1.5 py-1 text-[8px] font-black uppercase tracking-[0.12em] text-amber-100 shadow-[0_0_8px_rgba(0,0,0,0.6)]"
                    title={notYet || (hostedServerLocked ? HOSTED_LOCKED_SPELL_LINE : undefined) || definition.lockedSummary || 'Locked'}
                  >
                    {notYet ? (notYet === ONLINE_COMBAT_OFF_LINE ? 'off here' : 'not yet') : '🔒'}
                  </div>
                )}
              </article>
            )
          })}
        </div>
        </div>
        ))}
      </div>
    </div>
    </>
  )
}
