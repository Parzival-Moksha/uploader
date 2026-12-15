// ░▒▓ THE BOTTOM DOCK: what its parts show ▓▒░
// The owner, 12 Dec: a sleek centred dock on a desktop: a health orb, the active spell slot with a level and XP bar under it, a mana orb.
// This file holds the plain rules (how full an orb is, when it warns, which spells a chapter flyout lists, what a tooltip says), so the
// component only draws them and the rules are tested without a page.

import { SPELL_DEFS, SPELL_IDS, SPELLBOOK_PAGE_SECTIONS, type SpellbookPageId, type SpellId } from './spellbook'
import { levelProgressNumbers } from './village/character-menu'

/** How full an orb is, 0 to 100; a missing or broken number reads as empty, never as NaN in a style. */
export function dockPercent(value: number, max: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) return 0
  return Math.max(0, Math.min(100, (value / max) * 100))
}

export type VitalLevel = 'ok' | 'low' | 'critical'

/** Warning stages: low at a quarter, critical at a tenth (the orb pulses, faster the lower it is). */
export function vitalLevel(percent: number): VitalLevel {
  if (percent <= 10) return 'critical'
  if (percent <= 25) return 'low'
  return 'ok'
}

/** The spells a chapter's flyout shows, in the book's own order: its sections one after the other, else its spells in registry order. */
export function chapterSpellIds(page: SpellbookPageId): SpellId[] {
  const sections = SPELLBOOK_PAGE_SECTIONS[page]
  if (sections) return sections.flatMap(section => [...section.spells])
  return SPELL_IDS.filter(id => SPELL_DEFS[id].category === page)
}

/** The same, in groups (Media: Your Media, then Generate), so the flyout can set a thin divider between them. */
export function chapterSpellGroups(page: SpellbookPageId): SpellId[][] {
  const sections = SPELLBOOK_PAGE_SECTIONS[page]
  if (sections) return sections.map(section => [...section.spells])
  return [chapterSpellIds(page)]
}

function rateText(perSecond: number): string {
  return `+${perSecond < 0.095 ? perSecond.toFixed(2) : perSecond.toFixed(1)}/s`
}

/** The health orb's tooltip: the exact numbers. */
export function healthTooltip(hp: number, maxHp: number): string {
  return `Health ${Math.round(hp)} / ${Math.round(maxHp)}`
}

/** The mana orb's tooltip: the exact numbers and how fast it comes back (full: no rate). */
export function manaTooltip(mana: number, maxMana: number, perSecond: number, refilling: boolean): string {
  const base = `Mana ${Math.round(mana)} / ${Math.round(maxMana)}`
  if (mana >= maxMana) return base
  return `${base} · ${refilling ? 'refilling' : `regen ${rateText(perSecond)}`}`
}

/** The level bar's tooltip. */
export function levelTooltip(level: number, into: number, span: number): string {
  return `Level ${level} · ${into} / ${span} XP to level ${level + 1}`
}

/** Whether a flyout spell is greyed: the same three reasons as the book (not in this build, read-only world, hosted lock). */
export function dockSpellLocked(
  id: SpellId,
  opts: { notInBuild?: Partial<Record<SpellId, string>>; readOnly?: boolean; lockedSpellIds?: readonly SpellId[] },
): boolean {
  if (opts.notInBuild?.[id]) return true
  if (opts.readOnly && SPELL_DEFS[id].category !== 'combat') return true
  return Boolean(opts.lockedSpellIds?.includes(id))
}

/** The dock shows on a desktop only: a wide window and a fine pointer. A phone keeps its touch controls and its slim combat strip. */
export const DOCK_MEDIA = '(min-width: 701px) and (pointer: fine)'

/**
 * Whether a press that lands outside the open flyout is only a dismissal: a left press on the 3D canvas. Anything else (another button,
 * a panel) works as itself and also closes the flyout; a right press is mouse-look and is never held back.
 */
export function pressIsDismissOnly(target: unknown, button: number): boolean {
  if (button !== 0) return false
  return typeof HTMLCanvasElement !== 'undefined' && target instanceof HTMLCanvasElement
}

/**
 * Hold back the rest of one left press (Merge Kid, 12 Dec: the click that dismissed the flyout still reached the canvas and placed the
 * pending object). Called from a capture listener on pointerdown, with that press's own event. The guard belongs to that one pointer:
 *   - it stops the press itself, the left mouse events that go with it, its release, and the click that comes right after the release;
 *   - it lasts as long as the press is held (a long hold is still the same press), with no timer running from the press;
 *   - the release (its pointerup, or a left mouseup) starts a short wait for its click (a click comes in the same moment; if none does, as
 *     after a drag, the wait ends); in a left/right chord the browser sends no left release at all, only the left click, and that ends it too;
 *   - the click it waits for is a mouse click of that pointer: a keyboard click (no detail, another pointer id) passes and changes nothing;
 *   - any NEW press, a cancel, or the window losing focus ends it at once, and that new press is not touched: it is the player's own;
 *   - only the left button's mouse events are stopped, so a right button (mouse-look) is never held back.
 */
export function swallowDismissPress(down: PointerEvent, win: Window = window): void {
  const id = down.pointerId
  let waiting = false
  let timer = 0
  const stop = (event: Event) => {
    event.stopImmediatePropagation()
    event.preventDefault()
  }
  const off = () => {
    win.clearTimeout(timer)
    win.removeEventListener('pointerdown', onNewPress, true)
    win.removeEventListener('pointerup', onUp, true)
    win.removeEventListener('pointercancel', onCancel, true)
    win.removeEventListener('mousedown', onMouseDown, true)
    win.removeEventListener('mouseup', onMouseUp, true)
    win.removeEventListener('click', onClick, true)
    win.removeEventListener('blur', off)
  }
  /** The left button is up: its click, if there is one, comes now. */
  const released = () => {
    if (waiting) return
    waiting = true
    timer = win.setTimeout(off, 120)
  }
  const onNewPress = () => off()
  const onUp = (event: PointerEvent) => {
    if (event.pointerId !== id || event.button !== 0) return
    stop(event)
    released()
  }
  const onCancel = (event: PointerEvent) => { if (event.pointerId === id) off() }
  const onMouseDown = (event: MouseEvent) => { if (event.button === 0) stop(event) }
  const onMouseUp = (event: MouseEvent) => {
    if (event.button !== 0) return
    stop(event)
    released()
  }
  const onClick = (event: MouseEvent) => {
    // This press's click comes after its release (waiting), or, in a left/right chord, at the left release while the right is still down (Chrome
    // sends no left pointerup or mouseup then, only this click with buttons=2). A keyboard click has no detail and another pointer id: not this press's.
    const pointerId = (event as PointerEvent).pointerId
    if (event.detail === 0 || (typeof pointerId === 'number' && pointerId !== id)) return
    stop(event)
    off()
  }
  // The press itself is travelling now: stop it, then watch the rest. (A listener added during dispatch is not called for this event.)
  stop(down)
  win.addEventListener('pointerdown', onNewPress, true)
  win.addEventListener('pointerup', onUp, true)
  win.addEventListener('pointercancel', onCancel, true)
  win.addEventListener('mousedown', onMouseDown, true)
  win.addEventListener('mouseup', onMouseUp, true)
  win.addEventListener('click', onClick, true)
  win.addEventListener('blur', off)
}

/** The phone dock's Level line: XP into this level, the level's span, and the short text at the end of the line ("120 XP" to go is too long for 38 px: "120 to go"). */
export function phoneDockXpLine(levelProgress: number, xpToNext: number): { into: number; span: number; text: string } {
  const { into, span, left } = levelProgressNumbers(0, Number.isFinite(levelProgress) ? levelProgress : 0, Number.isFinite(xpToNext) ? xpToNext : 1)
  return { into, span, text: `${left} to go` }
}
