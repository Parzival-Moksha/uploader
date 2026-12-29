'use client'

import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { useUILayer } from '@/lib/input-manager'
import { useAudioManager } from '@/lib/audio-manager'
import { useOasisStore } from '@/store/oasisStore'
import { useRailMenuExclusion } from '@/hooks/useRailMenuExclusion'
import { SettingsContext } from '@/components/scene-lib/contexts'
import { resolveFontFamily } from '@/lib/fonts'
import { useFeatureKeys } from '@/lib/feature-keys-client'
import { openKeychain } from '@/components/village/keychain-store'
import { showNotice } from '@/components/forge/GlobalNotice'
import { useLayer } from '@/lib/ui-kit/layers'
import { useIsHostedOasis } from '@/lib/oasis-mode-client'
import { showFullOasisNote } from './full-oasis-note'
import { matchesControl } from '@/lib/controls/keybindings'
import { PooledImage, keepImages } from '@/lib/ui-kit/image-pool'
import { spellPickAction } from '@/lib/spell-pick'
import { getFirstQuests } from '@/lib/first-quests/state'
import {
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
function SpellArt({ spellId, name }: { spellId: SpellId; name: string }) {
  return (
    <div data-spell-art="" className="mb-2 aspect-[3/4] w-full overflow-hidden rounded-md border border-[#6b4a1e]/60 bg-gradient-to-b from-black/30 to-black/70">
      <PooledImage
        url={spellTileSrc(spellId)}
        alt={name}
        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
        fallback={<div
          data-spell-face=""
          className="flex h-full w-full items-center justify-center p-2 text-center"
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
}: PlayerSpellbookPanelProps) {
  const hosted = useIsHostedOasis()
  const visiblePages = useMemo(
    () => (hosted ? SPELLBOOK_PAGE_IDS.filter(p => p !== 'agent') : SPELLBOOK_PAGE_IDS),
    [hosted],
  )
  const [activePage, setActivePage] = useState<SpellbookPageId>(SPELLBOOK_PAGE_IDS[0])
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
  // While the first quest asks to put something down, the book opens on Build with the Object Gallery lit, not on the
  // weapons (Onlin0r, 26 Dec, played as a stranger). Before the first paint, so Combat never flashes by.
  useLayoutEffect(() => {
    if (!visible || !isOpen || getFirstQuests().current !== 'place-thing') return
    setActivePage('recipe-catalog')
    setHighlightSpellId('catalog-place')
    return () => setHighlightSpellId(null)
  }, [visible, isOpen])
  const featureKeys = useFeatureKeys(Boolean(visible && isOpen))
  const selectedSpellId = useOasisStore(s => s.selectedSpellId)
  const { settings } = useContext(SettingsContext)
  const spellbookFont = resolveFontFamily(settings.uiFont)
  useUILayer('spellbook-menu', Boolean(visible && isOpen))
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

  const effectivePage: SpellbookPageId = hosted && activePage === 'agent' ? visiblePages[0] : activePage
  const activeSpells = spellsByPage.get(effectivePage) || []
  // A chapter with sections shows each under its own small heading (Media: Your Media, then Generate).
  const sections: { title: string | null; spells: readonly SpellDefinition[] }[] = SPELLBOOK_PAGE_SECTIONS[effectivePage]
    ? SPELLBOOK_PAGE_SECTIONS[effectivePage]!.map(section => ({ title: section.title, spells: section.spells.map(id => SPELL_DEFS[id]) }))
    : [{ title: null, spells: activeSpells }]

  return (
    <div
      data-ui-panel
      data-spellbook-menu-panel
      // A column: the header and the chapters take what they need and the spells scroll in what is left, to the last one
      // (the owner, 28 Nov, on his phone: "I cannot scroll all the way down to where I would see the ice bolt"). On a
      // phone the book reaches the bottom of the visible screen (100dvh, above the browser's bar).
      className="fixed left-[10.25rem] top-4 z-[var(--z-place)] flex w-[min(760px,calc(100vw-11.5rem))] max-h-[calc(100dvh-2rem)] flex-col overflow-hidden bg-[#050403]/82 text-white max-[700px]:bottom-[calc(env(safe-area-inset-bottom,0px)+8px)] max-[700px]:left-2 max-[700px]:right-2 max-[700px]:top-[max(8px,env(safe-area-inset-top,0px))] max-[700px]:w-auto max-[700px]:max-h-none [@media(max-height:500px)_and_(orientation:landscape)]:bottom-[102px] [@media(max-height:500px)_and_(orientation:landscape)]:left-[128px] [@media(max-height:500px)_and_(orientation:landscape)]:right-[132px] [@media(max-height:500px)_and_(orientation:landscape)]:top-2 [@media(max-height:500px)_and_(orientation:landscape)]:w-auto [@media(max-height:500px)_and_(orientation:landscape)]:max-h-none"
      style={{
        fontFamily: spellbookFont,
        // No border (the owner, 2026-11-19 and 20): the page fades into the world over its last 16 px.
        WebkitMaskImage: 'linear-gradient(to right, transparent 0, #000 16px, #000 calc(100% - 16px), transparent 100%), linear-gradient(to bottom, transparent 0, #000 16px, #000 calc(100% - 16px), transparent 100%)',
        WebkitMaskComposite: 'source-in',
        maskImage: 'linear-gradient(to right, transparent 0, #000 16px, #000 calc(100% - 16px), transparent 100%), linear-gradient(to bottom, transparent 0, #000 16px, #000 calc(100% - 16px), transparent 100%)',
        maskComposite: 'intersect',
        padding: '6px 6px 10px',
      }}
      onMouseDown={event => event.stopPropagation()}
    >
      <style>{`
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
      `}</style>
      {/* The chapter's background: the kept picture itself (no request on a chapter change). */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" data-spellbook-bg="">
        <PooledImage url={`/ui/spellbook/frame/page-bg-${effectivePage}.jpg`} className="h-full w-full object-cover" />
      </div>
      <div className="pointer-events-none absolute inset-0 bg-black/50" />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/16 via-transparent to-black/24" />
      <div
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
        <div className="relative min-w-0">
          <div className="text-[10px] font-black uppercase tracking-[0.24em] text-white/75">Spells</div>
          <div className="mt-1 truncate text-lg font-black tracking-[0.02em] text-white">Spellbook</div>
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
                className="block h-14 w-14 overflow-hidden rounded-full max-[700px]:h-10 max-[700px]:w-10 max-[380px]:h-9 max-[380px]:w-9 [@media(max-height:700px)]:h-10 [@media(max-height:700px)]:w-10 [@media(max-height:500px)_and_(orientation:landscape)]:h-7 [@media(max-height:500px)_and_(orientation:landscape)]:w-7"
                style={{ boxShadow: selected ? '0 0 0 2px #f5c96a, 0 0 14px rgba(245,201,106,0.55)' : '0 0 0 1px rgba(201,162,86,0.55)' }}
              >
                <PooledImage url={spellTileSrc(SPELLBOOK_PAGE_ICON[pageId])} alt="" className="h-full w-full object-cover object-[50%_35%]" />
              </span>
              <span className="text-[11px] font-black uppercase leading-tight tracking-[0.08em] max-[700px]:text-[9.5px] [@media(max-height:500px)_and_(orientation:landscape)]:text-[9.5px]">{page.shortName}</span>
            </button>
          )
        })}
      </div>

      <div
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
        <div className="relative mb-3 flex items-center justify-between gap-3">
          <h3 className="text-[12px] font-black uppercase tracking-[0.18em] text-white/90">
            {SPELLBOOK_PAGES[activePage].name}
          </h3>
          <span className="rounded border border-white/10 bg-white/6 px-2 py-1 font-mono text-[10px] text-white/55">
            {activeSpells.length}
          </span>
        </div>

        {/* The spells in centred rows (the owner, 28 Nov: "the spells underneath are also aligned center"). */}
        {sections.map(section => (
        <div key={section.title ?? 'all'} className="relative mb-3 last:mb-0" data-spellbook-section={section.title ?? undefined}>
        {section.title && <h4 className="mb-1.5 text-[11px] font-black uppercase tracking-[0.2em] text-amber-100/70">{section.title}</h4>}
        <div className="relative flex flex-wrap justify-center gap-2" data-spellbook-spells>
          {section.spells.map(definition => {
            const highlighted = highlightSpellId === definition.id
            const selected = selectedSpellId === definition.id
            const notYet = notInBuild?.[definition.id]
            const locked = Boolean(notYet) || (readOnly && !isCombatSpell(definition.id)) || lockedSpellIds.includes(definition.id)
            // A generation spell whose service key is not on this machine: greyed, and its tab says what to add.
            const needsKey = featureKeys[definition.id]?.ready === false
            const animation = highlighted
              ? 'oasisSpellLearnedPulse 1300ms ease-in-out 2'
              : selected
                ? 'oasisSpellSelectPulse 520ms ease-out 1'
                : undefined
            return (
              <article
                key={definition.id}
                data-spell-card={definition.id}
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
                  handleCardClick(definition.id)
                }}
                className={[
                  'group relative w-[calc(50%-4px)] cursor-pointer overflow-hidden rounded-lg border p-2 transition-all duration-200 sm:w-[calc(33.333%-6px)] lg:w-[calc(25%-6px)]',
                  'hover:scale-[1.025] hover:border-amber-500/80 hover:shadow-[0_0_22px_rgba(251,191,36,0.32)]',
                  'active:scale-[0.985]',
                  selected
                    ? 'border-amber-500/90 bg-gradient-to-br from-amber-900/42 via-orange-950/62 to-black/92 shadow-[0_0_22px_rgba(251,191,36,0.42)]'
                    : 'border-[#6b4a1e]/70 bg-gradient-to-br from-orange-950/44 via-black/60 to-black/88',
                  locked || needsKey ? 'opacity-55 grayscale' : '',
                ].join(' ')}
                title={needsKey ? featureKeys[definition.id]?.line : undefined}
                style={animation ? { animation } : undefined}
              >
                <SpellArt spellId={definition.id} name={definition.name} />
                <div className="text-[12px] font-black leading-tight text-orange-50 sm:text-[13px]">
                  {definition.name}
                </div>
                <div className="mt-0.5 line-clamp-2 text-[10px] leading-4 text-white/60 sm:text-[11px]">
                  {notYet || definition.summary}
                </div>
                {needsKey && !locked && (
                  <div className="pointer-events-none absolute right-1.5 top-1.5 rounded-md border border-amber-200/60 bg-black/80 px-1.5 py-1 text-[8px] font-black uppercase tracking-[0.12em] text-amber-100 shadow-[0_0_8px_rgba(0,0,0,0.6)]">
                    needs a key
                  </div>
                )}
                {locked && (
                  <div
                    className="pointer-events-none absolute right-1.5 top-1.5 rounded-md border border-amber-200/60 bg-black/80 px-1.5 py-1 text-[8px] font-black uppercase tracking-[0.12em] text-amber-100 shadow-[0_0_8px_rgba(0,0,0,0.6)]"
                    title={notYet || definition.lockedSummary || 'Locked'}
                  >
                    {notYet ? 'not yet' : '🔒'}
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
  )
}
