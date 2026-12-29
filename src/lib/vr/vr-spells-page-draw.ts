// The first row returns to the ordinary controller pointer. Hand is not a spellbook id.
import { SPELL_DEFS, SPELL_IDS, type SpellId } from '@/lib/spellbook'
import { loadForgedKit } from '@/lib/ui-kit/forged-canvas'
import { drawVrListPage, vrListScroll, type VrListRow } from '@/lib/vr/vr-list-page-draw'

export type VrSpellsHitId = 'menu-back' | 'exit-vr' | 'agent-panel' | 'spells-up' | 'spells-down' | 'hand' | `shelf:${string}` | `pick:${string}` | `spell:${string}`
export interface VrSpellsHit { id: VrSpellsHitId; x: number; y: number; w: number; h: number }

/** A mark in the row's square. A new combat spell falls back to its initial. */
const SPELL_MARK: Partial<Record<SpellId, string>> = {
  firebolt: '🔥',
  'lightning-bolt': '⚡',
  'ice-bolt': '❄',
  'machine-gun': '▣',
}

/** The desktop's "left click / Fire button" line is the mouse. This page is the controller. */
const MOUSE_LINE = /click|button/i

/**
 * The combat spells, in the book's order. In hand is marked; a locked one and one this build does not offer
 * press nothing. Pure. `locked` is Battlemage's: the draw does not decide who has learned what.
 */
export function vrSpellRows(options: {
  selectedId?: SpellId | null
  locked?: readonly SpellId[]
  notInBuild?: Partial<Record<SpellId, string>>
} = {}): VrListRow[] {
  const locked = new Set(options.locked ?? [])
  const hand: VrListRow = {
    hit: 'hand', name: 'Hand · Select / Interact', icon: '✋',
    sub: 'Right grip to move, twice for a floor. Stick: depth and size.',
    current: !options.selectedId, disabled: false,
    ...(!options.selectedId ? { tag: 'IN HAND', tagColor: '#67e8f9' } : {}),
  }
  // The Sky Leap is a Space press in the air: a headset has no jump, so it is not offered here.
  const spells = SPELL_IDS.filter(id => SPELL_DEFS[id].category === 'combat' && id !== 'sky-leap').map(id => {
    const def = SPELL_DEFS[id]
    const reason = options.notInBuild?.[id]
    const held = !reason && locked.has(id)
    const inHand = id === options.selectedId
    const sub = reason || def.stats.filter(line => !MOUSE_LINE.test(line)).join(' · ')
    const tag = inHand ? 'IN HAND' : reason ? 'NOT YET' : held ? 'LOCKED' : undefined
    const tagColor = inHand ? '#67e8f9' : reason ? '#fbbf24' : held ? '#fca5a5' : undefined
    return {
      hit: `spell:${id}`,
      name: def.name,
      icon: SPELL_MARK[id] || def.name.slice(0, 1),
      ...(sub ? { sub } : {}),
      ...(tag ? { tag } : {}),
      ...(tagColor ? { tagColor } : {}),
      current: inHand,
      disabled: Boolean(reason) || held,
    }
  })
  const brush: VrListRow = {
    hit: 'spell:brush-wand', name: 'Brush Wand', icon: '✎', sub: 'Choose a colour and thickness, then draw in the air.',
    current: options.selectedId === 'brush-wand', disabled: locked.has('brush-wand') || !!options.notInBuild?.['brush-wand'],
  }
  return [hand, brush, ...spells]
}

export interface VrSpellsPageState {
  title?: string
  rows: VrListRow[]
  offset?: number
  notice?: string
  hosted?: boolean
  hover?: VrSpellsHitId | null
  pressed?: VrSpellsHitId | null
}

export function vrSpellsScroll(offset: number, total: number, by: 1 | -1): number {
  return vrListScroll(offset, total, by)
}

export function loadVrSpellsPageLook(onReady?: () => void): void {
  loadForgedKit([], onReady)
}

/** Paints the Spells page into ctx (its whole canvas, VR_MENU_SIZE) and returns the press rectangles. */
export function drawVrSpellsPage(ctx: CanvasRenderingContext2D, state: VrSpellsPageState): { hits: VrSpellsHit[] } {
  const inHand = state.rows.some(row => row.current)
  const { hits } = drawVrListPage(ctx, {
    title: state.title ?? 'Spells',
    rows: state.rows,
    offset: state.offset,
    notice: state.notice ?? (inHand ? undefined : 'Point at one. The right trigger casts it.'),
    empty: 'Nothing available here.',
    hosted: state.hosted,
    hover: state.hover,
    pressed: state.pressed,
    up: 'spells-up',
    down: 'spells-down',
  })
  return { hits: hits as VrSpellsHit[] }
}
