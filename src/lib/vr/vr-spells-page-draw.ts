// ░▒▓ THE SPELLS PAGE IN VR: the bolts the controller already casts (Hipster, 7 Dec) ▓▒░
// The rail's Spells said "Not in VR yet". Casting is already there (OasisVR: the right trigger fires firebolt,
// lightning, ice, or the machine gun while it is the selected spell). Picking one was not. This page is that pick.
// A row's press is `spell:<id>`: the caller puts that spell in hand (selectedSpellId). Locked, and not-in-this-build,
// press nothing. The other six chapters of the book stay on the desktop until the headset look says otherwise.
// Draw only: rows from vrSpellRows (pure, tested), drawing from the shared list page (vr-list-page-draw.ts).
// Wizard wires the rail. Battlemage owns which ids are locked.

import { SPELL_DEFS, SPELL_IDS, type SpellId } from '@/lib/spellbook'
import { loadForgedKit } from '@/lib/ui-kit/forged-canvas'
import { drawVrListPage, vrListScroll, type VrListRow } from '@/lib/vr/vr-list-page-draw'

export type VrSpellsHitId = 'menu-back' | 'exit-vr' | 'agent-panel' | 'spells-up' | 'spells-down' | `spell:${string}`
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
  return SPELL_IDS.filter(id => SPELL_DEFS[id].category === 'combat').map(id => {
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
}

export interface VrSpellsPageState {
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
    title: 'Spells',
    rows: state.rows,
    offset: state.offset,
    notice: state.notice ?? (inHand ? undefined : 'Point at one. The right trigger casts it.'),
    empty: 'No combat spells in this build.',
    hosted: state.hosted,
    hover: state.hover,
    pressed: state.pressed,
    up: 'spells-up',
    down: 'spells-down',
  })
  return { hits: hits as VrSpellsHit[] }
}
