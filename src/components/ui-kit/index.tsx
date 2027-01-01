'use client'

// ░▒▓ THE OASIS UI KIT ▓▒░  (owner: Hipster; the how-to is this header)
//
// Every menu, popup, bubble, and window in the Oasis is built from these (standing rule, owner 23 Dec), so one setting
// restyles all of them: Settings (top right) switches Glass, Forged, Parchment, and Terminal (plus Glass see-through, blur,
// and colour). Never ship hardcoded slate/black default bubbles or panels — always use the kit or `useKitStyle()` +
// `data-kit-style` with rules for all four themes. Each element carries data-kit-style; its look lives in kit-css.ts.
//
//   <KitPanel title="Summon" onClose={…}>…</KitPanel>        a menu panel (the frame, the background, a ✕)
//   <KitButton variant="primary|plain|danger">Go</KitButton>  a button
//   <KitTileButton picture="/ui/…webp" icon="⚡" label="Lights" sub="…" accent="#ffd66b" />   a big picture button
//   <KitToggle checked onChange label hint />                 a switch
//   <KitSlider label value min max step onChange format />    a slider
//   <KitTabs tabs={[{id,label}]} active onChange />           tabs
//   <KitPickTile picture label selected />                   a small picture to pick (skies, grounds); tiles take selected too
//   <KitCard title>…</KitCard>  <KitProgress label value max format accent />   a box, a bar that fills
//   <KitTextField label value onChange multiline size="large" />  <KitSelectField label value onChange options />           a text box (title="…" on anything gives the Oasis tooltip)
//   <KitDialog open title onClose actions>…</KitDialog>       a modal dialog;  await kitConfirm({ title, body, confirm, danger })
//   <KitLookControls />                                       the shared style / see-through / blur / colour controls
//   <KitCopyLine line="…" />                                a line for a terminal, with Copy (never a <code> of your own)
//   <KitChip pressed tone="danger">Settings</KitChip>          a small header button (a panel's Settings, dismiss, close)
// Layers: never a z-index number of your own. `const z = useLayer(id, 'panel', open, close)` from src/lib/ui-kit/layers.ts,
// or a class z-[var(--z-place)]; with a close, Esc closes your overlay when it is the topmost thing.
// Before calling a menu done: look at it in all four styles (Settings > Experiments), and if it holds a long list or a
// thread, fill it with 100+ lines and check it still scrolls in Glass and a textured style (in a 3D screen too).

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { KIT_CSS } from './kit-css'
import { FORGED_PLATE_SLICE_URLS, PARCHMENT_BTN_URLS, PARCHMENT_SHEET_URL } from './theme-tokens'
import { MENU_BLUR_MAX, MENU_STYLES, MENU_SWATCHES, DEFAULT_MENU_LOOK, setMenuLook, useMenuLook, type MenuStyleId, type ToggleLookId } from '@/lib/ui-kit/menu-look'
import { useLayer } from '@/lib/ui-kit/layers'
import { CURSOR_SETS, type CursorSetId } from '@/lib/ui-kit/cursors'
import { keepImagesAfterWalkable } from '@/lib/ui-kit/image-pool'
import { copyText } from '@/lib/copy-text'

// ── style plumbing ─────────────────────────────────────────────────────────────────────────────

let cssInjected = false
function useKitCss() {
  if (cssInjected || typeof document === 'undefined') return
  cssInjected = true
  const el = document.getElementById('oasis-ui-kit') ?? document.head.appendChild(document.createElement('style'))
  el.id = 'oasis-ui-kit'
  el.textContent = KIT_CSS
}

/** Show a part of the screen in a style other than the one in use (the samples in Settings > Experiments). */
export const KitStyleOverride = createContext<MenuStyleId | null>(null)

export function useKitStyle(): MenuStyleId {
  useKitCss()
  const look = useMenuLook()
  return useContext(KitStyleOverride) ?? look.style
}

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ')

// ── panel ──────────────────────────────────────────────────────────────────────────────────────

export function KitPanel({ title, icon, onClose, headerExtra, children, className, style, ...rest }: {
  title?: ReactNode
  icon?: ReactNode
  onClose?: () => void
  /** Things in the header, right of the title (e.g. <KitLookControls />). */
  headerExtra?: ReactNode
  children?: ReactNode
  className?: string
  style?: React.CSSProperties
} & Omit<React.HTMLAttributes<HTMLDivElement>, 'title'>) {
  const kit = useKitStyle()
  return (
    <div {...rest} data-kit-style={kit} className={cx('kit-panel', className)} style={style}>
      {(title || onClose || headerExtra) && (
        <div className="kit-panel-head">
          {kit === 'terminal' && <span className="kit-panel-rain" aria-hidden="true">01 ﾊ 7A ﾐ 04 51 5 ﾈ 10 ｷ 9F ﾘ{'\n'}10 ﾑ 4E ﾋ 11 00 8 ｹ 01 ﾎ 3C ﾅ</span>}
          {icon}
          <div className="kit-panel-title">{title}</div>
          {headerExtra}
          {onClose && <KitCloseButton onClick={onClose} />}
        </div>
      )}
      <div className="kit-panel-body">{children}</div>
    </div>
  )
}

export function KitCloseButton({ onClick, title = 'Close' }: { onClick: () => void; title?: string }) {
  const kit = useKitStyle()
  // The press stops here: a title bar that drags its window takes the pointer on a press, and the browser then gives the click to the bar,
  // not to this button (the owner, 22 Dec: the X of the Lights window did nothing).
  return <button type="button" data-kit-style={kit} className="kit-close" onPointerDown={event => event.stopPropagation()} onClick={onClick} title={title} aria-label={title}>✕</button>
}

// ── buttons ────────────────────────────────────────────────────────────────────────────────────

export function KitButton({ variant = 'plain', className, children, ...rest }: { variant?: 'plain' | 'primary' | 'danger' } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const kit = useKitStyle()
  return <button type="button" {...rest} data-kit-style={kit} data-variant={variant} className={cx('kit-btn', className)}>{children}</button>
}

/**
 * A small header button (a panel's "Settings", "dismiss", "F screen"): a word on a plate. pressed = the page it opens
 * is shown; tone danger reddens on hover (stop, dismiss).
 */
export function KitChip({ pressed, tone, className, children, ...rest }: { pressed?: boolean; tone?: 'danger' } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const kit = useKitStyle()
  return <button type="button" aria-pressed={pressed} {...rest} data-kit-style={kit} data-pressed={pressed ? '1' : undefined} data-tone={tone} className={cx('kit-chip', className)}>{children}</button>
}

export function KitTileButton({ picture, icon, label, sub, badge, accent, selected, className, style, ...rest }: {
  /** A painted picture (e.g. /ui/spellbook/tiles/<spell>.gpt2.webp). */
  picture?: string
  icon?: ReactNode
  label: ReactNode
  sub?: ReactNode
  /** A small corner label, e.g. "under development". */
  badge?: ReactNode
  /** Colour of the icon disc and the hover glow; pick it to rhyme with the picture. */
  accent?: string
  /** The one chosen (each style draws it). */
  selected?: boolean
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const kit = useKitStyle()
  return (
    <button type="button" {...rest} aria-pressed={selected} data-selected={selected ? '1' : '0'} data-kit-style={kit} className={cx('kit-tile', className)} style={{ ...(accent ? { ['--kit-accent' as string]: accent } : {}), ...style }}>
      {picture && <span className="kit-tile-pic" style={{ backgroundImage: `url(${picture})` }} />}
      {badge && <span className="kit-tile-badge">{badge}</span>}
      <span className="kit-tile-text">
        {icon && <span className="kit-tile-icon">{icon}</span>}
        <span className="block w-full min-w-0">
          <span className="kit-tile-label">{label}</span>
          {sub && <span className="kit-tile-sub">{sub}</span>}
        </span>
      </span>
    </button>
  )
}

/** The player's credits, always on screen on the deployed demo (the Innkeeper mounts it; pure display). */
export function KitCredits({ value, label = 'credits', className, ...rest }: { value: number | null; label?: ReactNode } & React.HTMLAttributes<HTMLSpanElement>) {
  const kit = useKitStyle()
  return (
    <span {...rest} data-kit-style={kit} className={cx('kit-credits', className)} aria-label={value === null ? 'Credits' : `${value} ${typeof label === 'string' ? label : 'credits'}`}>
      <span className="kit-coin" aria-hidden />
      <span className="kit-credits-value">{value === null ? '…' : value.toLocaleString('en-US')}</span>
      {label && <span className="kit-credits-label">{label}</span>}
    </span>
  )
}

/** What a button costs, in credits: a small tag on a model button (0 reads "free"). */
export function KitPrice({ credits, className, ...rest }: { credits: number } & React.HTMLAttributes<HTMLSpanElement>) {
  const kit = useKitStyle()
  return (
    <span {...rest} data-kit-style={kit} className={cx('kit-price', className)} title={credits > 0 ? `${credits} credits` : 'Free'}>
      {credits > 0 ? <><span className="kit-coin" aria-hidden />{credits.toLocaleString('en-US')}</> : 'free'}
    </span>
  )
}

/** A small picture to pick from a grid (a sky, a ground texture). */
export function KitPickTile({ picture, label, selected, accent, className, style, ...rest }: { picture: string; label?: ReactNode; selected?: boolean; accent?: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const kit = useKitStyle()
  return (
    <button type="button" title={typeof label === 'string' ? label : undefined} {...rest} aria-pressed={selected} data-selected={selected ? '1' : '0'} data-kit-style={kit} className={cx('kit-pick', className)} style={{ ...(accent ? { ['--kit-accent' as string]: accent } : {}), ...style }}>
      <span className="kit-pick-pic" style={{ backgroundImage: `url(${picture})` }} />
      {label && <span className="kit-pick-label">{label}</span>}
    </button>
  )
}

/** A line to paste into a terminal: shown exactly as it is typed, with a Copy button. It only copies; nothing is run. */
export function KitCopyLine({ line, className, ...rest }: { line: string } & Omit<React.HTMLAttributes<HTMLDivElement>, 'children'>) {
  const kit = useKitStyle()
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const box = useRef<HTMLElement>(null)
  useEffect(() => {
    if (state === 'idle') return
    const timer = window.setTimeout(() => setState('idle'), 2500)
    return () => window.clearTimeout(timer)
  }, [state])
  const copy = async () => {
    const ok = await copyText(line)
    // No clipboard here: mark the line, so that the keys do it.
    if (!ok && box.current) window.getSelection()?.selectAllChildren(box.current)
    setState(ok ? 'copied' : 'failed')
  }
  return (
    <div {...rest} data-kit-style={kit} className={cx('kit-copy', className)}>
      <code ref={box} className="kit-copy-line" translate="no">{line}</code>
      <KitChip onClick={event => { event.stopPropagation(); void copy() }} aria-live="polite" title={state === 'failed' ? 'The line is marked: press Ctrl+C (Cmd+C on a Mac)' : 'Copy this line'}>
        {state === 'copied' ? 'Copied' : state === 'failed' ? 'Ctrl+C' : 'Copy'}
      </KitChip>
    </div>
  )
}

/** A box inside a panel (a stat, an account, a list row group). */
export function KitCard({ title, children, className, ...rest }: { title?: ReactNode; children?: ReactNode } & Omit<React.HTMLAttributes<HTMLDivElement>, 'title'>) {
  const kit = useKitStyle()
  return (
    <div {...rest} data-kit-style={kit} className={cx('kit-card', className)}>
      {title && <span className="kit-card-title">{title}</span>}
      {children}
    </div>
  )
}

/** A bar that fills (XP to the next level, hours of a day). value and max in any unit. */
export function KitProgress({ label, value, max, format, accent }: { label?: ReactNode; value: number; max: number; format?: (value: number, max: number) => ReactNode; accent?: string }) {
  const kit = useKitStyle()
  const share = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0
  return (
    <div data-kit-style={kit} data-accent={accent ? '1' : undefined} className="kit-progress" style={accent ? { ['--kit-accent' as string]: accent } : undefined} role="progressbar" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
      {(label || format) && <span className="kit-progress-row"><span>{label}</span><span className="tabular-nums opacity-80">{format ? format(value, max) : `${Math.round(share * 100)}%`}</span></span>}
      <span className="kit-progress-track block"><span className="kit-progress-fill block" style={{ width: `${share * 100}%` }} /></span>
    </div>
  )
}

// ── inputs ─────────────────────────────────────────────────────────────────────────────────────

/** Show switches in a design other than the one in use (the samples in Settings > Experiments). */
export const KitToggleOverride = createContext<ToggleLookId | null>(null)

export function KitToggle({ checked, onChange, label, hint, disabled, accent, name, ...data }: {
  checked: boolean; onChange: (next: boolean) => void; label: ReactNode; hint?: ReactNode; disabled?: boolean; accent?: string
  /** The switch's stable accessible name, when the visible label changes with its state (a Build/Play switch is named "Play mode", on = Play). The hint is then its description. */
  name?: string
  /** data-* attributes (what tests and agents find the switch by) go on the row. */
  [attr: `data-${string}`]: string | undefined
}) {
  const kit = useKitStyle()
  const override = useContext(KitToggleOverride)
  const look = useMenuLook()
  const design = override ?? look.toggle
  const hintId = useId()
  return (
    <label {...data} data-kit-style={kit} data-toggle={design} data-on={checked ? '1' : '0'} className="kit-toggle" style={accent ? { ['--kit-accent' as string]: accent } : undefined}>
      <input type="checkbox" role="switch" aria-checked={checked} aria-label={name} aria-describedby={name && hint ? hintId : undefined} checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} className="sr-only" />
      <span className="kit-toggle-track"><span className="kit-toggle-knob" /></span>
      <span className="kit-toggle-text">{label}{hint && <span id={hintId} className="kit-hint">{hint}</span>}</span>
    </label>
  )
}

export function KitSlider({ label, value, min, max, step = 1, onChange, format, hint, width }: {
  label: ReactNode; value: number; min: number; max: number; step?: number; onChange: (value: number) => void
  /** How the value reads, e.g. v => `${v}%`. */
  format?: (value: number) => ReactNode
  hint?: ReactNode
  /** Fixed width in px (default: the full width). */
  width?: number
}) {
  const kit = useKitStyle()
  return (
    <label data-kit-style={kit} className="kit-slider" style={width ? { width } : undefined}>
      <span className="kit-slider-row"><span>{label}</span><span className="tabular-nums opacity-80">{format ? format(value) : value}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={event => onChange(Number(event.target.value))} aria-label={typeof label === 'string' ? label : undefined} />
      {hint && <span className="kit-hint">{hint}</span>}
    </label>
  )
}

export function KitTabs<T extends string>({ tabs, active, onChange }: { tabs: Array<{ id: T; label: ReactNode; title?: string }>; active: T; onChange: (id: T) => void }) {
  const kit = useKitStyle()
  return (
    <div className="kit-tabs" role="tablist">
      {tabs.map(tab => (
        <button key={tab.id} type="button" role="tab" aria-selected={tab.id === active} data-kit-style={kit} data-on={tab.id === active ? '1' : '0'} className="kit-tab" title={tab.title} onClick={() => onChange(tab.id)}>
          {tab.label}
        </button>
      ))}
    </div>
  )
}

export function KitTextField({ label, hint, multiline, rows = 3, size, ...rest }: { label?: ReactNode; hint?: ReactNode; multiline?: boolean; rows?: number; size?: 'normal' | 'large' } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> & React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const kit = useKitStyle()
  return (
    <label data-kit-style={kit} data-size={size ?? 'normal'} className="kit-field">
      {label && <span className="kit-label">{label}</span>}
      {multiline ? <textarea rows={rows} {...(rest as React.TextareaHTMLAttributes<HTMLTextAreaElement>)} /> : <input {...(rest as React.InputHTMLAttributes<HTMLInputElement>)} />}
      {hint && <span className="kit-hint">{hint}</span>}
    </label>
  )
}

/** A choice from a list, in the same field look. */
export function KitSelectField({ label, hint, size, options, children, ...rest }: {
  label?: ReactNode; hint?: ReactNode; size?: 'normal' | 'large'
  /** Shorthand for simple lists; or pass <option> children. */
  options?: Array<{ value: string; label: string }>
} & Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'size'>) {
  const kit = useKitStyle()
  return (
    <label data-kit-style={kit} data-size={size ?? 'normal'} className="kit-field">
      {label && <span className="kit-label">{label}</span>}
      <select {...rest}>{options ? options.map(o => <option key={o.value} value={o.value}>{o.label}</option>) : children}</select>
      {hint && <span className="kit-hint">{hint}</span>}
    </label>
  )
}

// ── dialog ─────────────────────────────────────────────────────────────────────────────────────

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Where Tab goes inside a modal dialog: the element to focus instead of the browser's pick, or null to let it go. The
 *  dialog is modal, so Tab from the last item wraps to the first (Shift+Tab the other way), and focus that is outside
 *  it comes back in, never out to the menus underneath. */
export function dialogTabTarget<T>(items: readonly T[], active: T | null, shift: boolean): T | null {
  if (items.length === 0) return null
  const index = active === null ? -1 : items.indexOf(active)
  if (index === -1) return shift ? items[items.length - 1] : items[0]
  if (shift && index === 0) return items[items.length - 1]
  if (!shift && index === items.length - 1) return items[0]
  return null
}

/** Where the focus goes when a dialog closes. `own` is its opener, `base` the first opener of the whole stack of dialogs,
 *  `top` the dialog still open above (its box). Another dialog is open: the focus stays inside it (the opener behind it must
 *  not take the focus back). Nothing open: the dialog's own opener, or the stack's first one if that is gone. */
export function dialogCloseFocus<T>(own: T | null, base: T | null, topRemaining: T | null, alive: (item: T) => boolean): { to: T | null; kind: 'top' | 'own' | 'base' | 'none' } {
  if (topRemaining) return { to: topRemaining, kind: 'top' }
  if (own && alive(own)) return { to: own, kind: 'own' }
  if (base && alive(base)) return { to: base, kind: 'base' }
  return { to: null, kind: 'none' }
}

// The open dialogs, oldest first; the last one opened is the top. One guard on the document keeps the focus
// inside it for as long as any is open: Tab from outside is pulled in (the helper above), and a focus that lands outside
// (a closing dialog's opener behind a higher one) is sent back.
type OpenDialog = { id: string; box: () => HTMLElement | null }
const openDialogs: OpenDialog[] = []
let baseOpener: HTMLElement | null = null

function topDialogBox(): HTMLElement | null {
  // The last one opened is the top (the dialog layer stacks by opening order; a layer's z is only set a tick after it opens).
  for (let i = openDialogs.length - 1; i >= 0; i--) {
    const box = openDialogs[i].box()
    if (box) return box
  }
  return null
}

function dialogItems(box: HTMLElement): HTMLElement[] {
  return Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE))
}

function dialogGuardKey(event: KeyboardEvent) {
  if (event.key !== 'Tab') return
  const box = topDialogBox()
  if (!box) return
  const active = document.activeElement
  if (active instanceof HTMLElement && box.contains(active)) return // the dialog's own handler wraps inside it
  const target = dialogTabTarget(dialogItems(box), null, event.shiftKey)
  event.preventDefault()
  event.stopPropagation()
  target?.focus()
}

function dialogGuardFocus(event: FocusEvent) {
  const box = topDialogBox()
  if (!box || !(event.target instanceof Node) || box.contains(event.target)) return
  // Anything outside the top dialog is sent back: the page behind it, and a lower dialog too (it is not modal any more).
  const items = dialogItems(box)
  ;(box.querySelector<HTMLElement>('[data-kit-autofocus], button[data-variant="primary"], button[data-variant="danger"]') ?? items[0])?.focus()
}

function registerDialog(entry: OpenDialog) {
  if (openDialogs.length === 0) {
    baseOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    document.addEventListener('keydown', dialogGuardKey, true)
    document.addEventListener('focusin', dialogGuardFocus, true)
  }
  openDialogs.push(entry)
}

function unregisterDialog(id: string): HTMLElement | null {
  const index = openDialogs.findIndex(entry => entry.id === id)
  if (index !== -1) openDialogs.splice(index, 1)
  const top = topDialogBox()
  if (openDialogs.length === 0) {
    document.removeEventListener('keydown', dialogGuardKey, true)
    document.removeEventListener('focusin', dialogGuardFocus, true)
  }
  return top
}

export function KitDialog({ open, title, children, actions, onClose, danger, wide }: {
  open: boolean; title: ReactNode; children?: ReactNode
  /** Buttons along the bottom (KitButton). */
  actions?: ReactNode
  /** Esc, a click outside, or ✕. */
  onClose: () => void
  /** A destructive choice: a red edge and a slow red pulse. */
  danger?: boolean
  /** A window to work in (a list, a picker): wider, never taller than the screen; what is inside scrolls itself. */
  wide?: boolean
}) {
  const kit = useKitStyle()
  const boxRef = useRef<HTMLDivElement>(null)
  // The dialog layer (src/lib/ui-kit/layers.ts): above every menu and window; Esc closes it first, even from a field.
  const reactId = useId()
  const id = `kit-dialog-${reactId}`
  const titleId = `${id}-title`
  const z = useLayer(id, 'dialog', open, onClose)
  // Who had the focus when it opened gets it back on close, if still on the page, and only when no other dialog is open.
  const openerRef = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (!open) return
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    registerDialog({ id, box: () => boxRef.current })
    boxRef.current?.querySelector<HTMLElement>('[data-kit-autofocus], button[data-variant="primary"], button[data-variant="danger"]')?.focus()
    return () => {
      const own = openerRef.current
      openerRef.current = null
      const base = baseOpener
      const top = unregisterDialog(id)
      if (!top) baseOpener = null
      const { to, kind } = dialogCloseFocus<HTMLElement>(own, base, top, item => item.isConnected)
      if (kind === 'top') {
        // Another dialog is still open: the focus stays in it (its own control, or its first if the focus was lost).
        if (!(document.activeElement instanceof HTMLElement && to!.contains(document.activeElement))) {
          (to!.querySelector<HTMLElement>('[data-kit-autofocus], button[data-variant="primary"], button[data-variant="danger"]') ?? dialogItems(to!)[0])?.focus()
        }
      } else to?.focus()
    }
  }, [open, id])
  const trapTab = (event: React.KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation()
    if (event.key !== 'Tab' || !boxRef.current) return
    const items = Array.from(boxRef.current.querySelectorAll<HTMLElement>(FOCUSABLE))
    const active = document.activeElement instanceof HTMLElement && boxRef.current.contains(document.activeElement) ? document.activeElement : null
    const target = dialogTabTarget(items, active, event.shiftKey)
    if (target) { event.preventDefault(); target.focus() } else if (items.length === 0) event.preventDefault()
  }
  if (!open || typeof document === 'undefined') return null
  return createPortal(
    <div className="kit-dialog-backdrop" style={{ zIndex: z }} data-kit-dialog onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
      <div ref={boxRef} role="dialog" aria-modal="true" aria-labelledby={titleId} data-kit-style={kit} data-danger={danger ? '1' : '0'} data-wide={wide ? '1' : undefined} className="kit-dialog kit-panel" onKeyDown={trapTab}>
        <div className="kit-panel-head">
          {kit === 'terminal' && <span className="kit-panel-rain" aria-hidden="true">01 ﾊ 7A ﾐ 04 51 5 ﾈ 10 ｷ 9F ﾘ{'\n'}10 ﾑ 4E ﾋ 11 00 8 ｹ 01 ﾎ 3C ﾅ</span>}
          <div id={titleId} className="kit-panel-title">{title}</div>
          <KitCloseButton onClick={onClose} />
        </div>
        <div className="kit-dialog-body">{children}</div>
        {actions && <div className="kit-dialog-actions">{actions}</div>}
      </div>
    </div>,
    document.body,
  )
}

// The Oasis's own dialogs, instead of the browser's grey boxes (the owner, 2026-11-24: "could look cooler, better, like in
// a game, not a browser popup"). One host (KitConfirmHost, mounted in Scene.tsx) shows one at a time on the dialog
// layer: Enter is yes (the focus is on it, or in the field), Esc is no (also from the field).
type DialogRequest =
  | { kind: 'confirm'; title: ReactNode; body?: ReactNode; confirm?: string; cancel?: string; danger?: boolean; resolve: (ok: boolean) => void }
  | { kind: 'alert'; title: ReactNode; body?: ReactNode; ok?: string; danger?: boolean; resolve: () => void }
  | { kind: 'prompt'; title: ReactNode; body?: ReactNode; label?: ReactNode; defaultValue?: string; placeholder?: string; confirm?: string; cancel?: string; resolve: (value: string | null) => void }
  | { kind: 'choose'; title: ReactNode; body?: ReactNode; confirm: string; alternative: string; cancel?: string; danger?: boolean; resolve: (choice: 'confirm' | 'alternative' | null) => void }
let pending: DialogRequest | null = null
const confirmListeners = new Set<() => void>()

/** The 'no' of a request (a newer one replaces it, or Esc). */
function dismiss(request: DialogRequest) {
  if (request.kind === 'confirm') request.resolve(false)
  else if (request.kind === 'alert') request.resolve()
  else request.resolve(null)
}

function ask(request: DialogRequest) {
  if (pending) dismiss(pending)
  pending = request
  confirmListeners.forEach(fn => fn())
}

/** A yes/no question in the Oasis's own dialog (instead of window.confirm). */
export function kitConfirm(options: { title: ReactNode; body?: ReactNode; confirm?: string; cancel?: string; danger?: boolean }): Promise<boolean> {
  return new Promise(resolve => ask({ kind: 'confirm', ...options, resolve }))
}

/**
 * Two ways forward and a cancel: 'alternative' (the primary, safer button), 'confirm' (the second, danger-coloured
 * when `danger`), or null for Cancel / Esc. The engine's Restart: "Restart when everyone is idle" or "Restart now".
 */
export function kitChoose(options: { title: ReactNode; body?: ReactNode; confirm: string; alternative: string; cancel?: string; danger?: boolean }): Promise<'confirm' | 'alternative' | null> {
  return new Promise(resolve => ask({ kind: 'choose', ...options, resolve }))
}

/** A message with one OK (instead of window.alert). */
export function kitAlert(options: { title: ReactNode; body?: ReactNode; ok?: string; danger?: boolean }): Promise<void> {
  return new Promise(resolve => ask({ kind: 'alert', ...options, resolve }))
}

/** A line of text to type (instead of window.prompt): the text, or null for Cancel / Esc. */
export function kitPrompt(options: { title: ReactNode; body?: ReactNode; label?: ReactNode; defaultValue?: string; placeholder?: string; confirm?: string; cancel?: string }): Promise<string | null> {
  return new Promise(resolve => ask({ kind: 'prompt', ...options, resolve }))
}

/** Mounted once (Scene.tsx); shows what kitConfirm, kitAlert and kitPrompt ask. */
/** Every picture the kit's styles draw (public/ui/rail). */
const KIT_PICTURES = [
  ...['banner', 'divider-1', 'divider-2', 'divider-3', 'divider-4', 'frame-9', 'frame-large', 'frame-ornament-bottom', 'frame-ornament-top', 'parchment-gold', 'parchment-slate', 'parchment-stone', 'parchment-vine', 'parchment-wood', 'plate-blue', 'plate-ember', 'plate-gold', 'plate-green', 'plate-red', 'plate-silver', 'plate-violet'].map(name => `/ui/rail/${name}.png`),
  ...FORGED_PLATE_SLICE_URLS,
  PARCHMENT_SHEET_URL,
  ...PARCHMENT_BTN_URLS,
]

export function KitConfirmHost() {
  const request = useSyncExternalStore(fn => { confirmListeners.add(fn); return () => { confirmListeners.delete(fn) } }, () => pending, () => null)
  const [text, setText] = useState('')
  useEffect(() => { if (request?.kind === 'prompt') setText(request.defaultValue ?? '') }, [request])
  // The kit's plates and frames (the rail, the main menu, Mindcraft, these dialogs) are loaded at page start and kept for
  // the session (image-pool.ts): a CSS picture is otherwise asked for only when first drawn, and can be dropped and asked
  // for again later, which on a slow server shows bare buttons for seconds.
  // Kept once the world is walkable (image-pool.ts; Perf, 4 Dec): the rail's own plates load when drawn anyway.
  useEffect(() => { keepImagesAfterWalkable(KIT_PICTURES) }, [])
  const finish = useCallback((yes: boolean, value?: string) => {
    const current = pending
    pending = null
    confirmListeners.forEach(fn => fn())
    if (!current) return
    if (!yes) { dismiss(current); return }
    if (current.kind === 'confirm') current.resolve(true)
    else if (current.kind === 'choose') current.resolve('confirm')
    else if (current.kind === 'alert') current.resolve()
    else current.resolve(value ?? '')
  }, [])
  return (
    <KitDialog
      open={!!request}
      title={request?.title}
      danger={request?.kind !== 'prompt' ? request?.danger : false}
      onClose={() => finish(false)}
      actions={request && (request.kind === 'choose' ? (
        <>
          <KitButton onClick={() => finish(false)}>{request.cancel ?? 'Cancel'}</KitButton>
          <KitButton variant={request.danger ? 'danger' : undefined} onClick={() => finish(true)}>{request.confirm}</KitButton>
          <KitButton variant="primary" onClick={() => { const current = pending; pending = null; confirmListeners.forEach(fn => fn()); if (current?.kind === 'choose') current.resolve('alternative') }}>{request.alternative}</KitButton>
        </>
      ) : request.kind === 'alert' ? (
        <KitButton variant={request.danger ? 'danger' : 'primary'} onClick={() => finish(true)}>{request.ok ?? 'OK'}</KitButton>
      ) : (
        <>
          <KitButton onClick={() => finish(false)}>{request.cancel ?? 'Cancel'}</KitButton>
          <KitButton variant={request.kind === 'confirm' && request.danger ? 'danger' : 'primary'} onClick={() => finish(true, text)}>{request.confirm ?? 'OK'}</KitButton>
        </>
      ))}
    >
      {request?.body}
      {request?.kind === 'prompt' && (
        <div className={request.body ? 'mt-2' : undefined}>
          <KitTextField
            label={request.label ?? ''}
            value={text}
            placeholder={request.placeholder}
            onChange={event => setText(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); finish(true, text) } }}
            data-kit-autofocus=""
          />
        </div>
      )}
    </KitDialog>
  )
}

// ── the shared look controls ───────────────────────────────────────────────────────────────────

export function KitLookControls({ showStyle = true }: { showStyle?: boolean }) {
  const look = useMenuLook()
  const [open, setOpen] = useState(false)
  const boxRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (event: PointerEvent) => { if (!boxRef.current?.contains(event.target as Node)) setOpen(false) }
    window.addEventListener('pointerdown', onDown, { capture: true })
    return () => window.removeEventListener('pointerdown', onDown, { capture: true })
  }, [open])
  const label = 'mb-0.5 text-[9px] font-bold uppercase tracking-[0.12em] opacity-60'
  const selectCls =
    look.style === 'parchment'
      ? 'h-[22px] rounded border border-[#6b4423] bg-[#faf1db] px-1.5 text-[11px] text-[#241508]'
      : look.style === 'terminal'
        ? 'h-[22px] rounded-none border border-[#22c55e] bg-[#030805] px-1.5 font-mono text-[11px] text-[#dcfce7]'
        : look.style === 'glass'
          ? 'h-[22px] rounded border border-sky-200/40 bg-[#0c1626]/70 px-1.5 text-[11px] text-[#f8fcff]'
          : 'h-[20px] rounded border border-white/25 bg-black/50 px-1 text-[11px] text-white'
  return (
    <div className="ml-auto flex shrink-0 items-end gap-3 [@media(max-width:700px)_and_(min-height:481px)]:order-4 [@media(max-width:700px)_and_(min-height:481px)]:ml-0 [@media(max-height:480px)_and_(pointer:coarse)]:hidden" data-kit-look-controls data-settings-look-controls>
      {showStyle && (
        <label className="flex flex-col" data-settings-look="style">
          <span className={label}>Menus</span>
          <select value={look.style} onChange={event => setMenuLook({ style: event.target.value as MenuStyleId })} className={selectCls} title="One style for every menu">
            {MENU_STYLES.map(style => <option key={style.id} value={style.id}>{style.label}</option>)}
          </select>
        </label>
      )}
      {/* Not on a touch screen: there is no mouse cursor to pick (Hipster, 14 Dec). */}
      <label className="flex flex-col [@media(pointer:coarse)]:hidden" data-settings-look="cursor">
        <span className={label}>Cursor</span>
        <select value={look.cursor} onChange={event => setMenuLook({ cursor: event.target.value as CursorSetId })} className={selectCls} title="The mouse cursors (all of them side by side in Experiments)">
          {CURSOR_SETS.map(set => <option key={set.id} value={set.id}>{set.label}</option>)}
        </select>
      </label>
      {look.style === 'glass' && (
        <div className="flex items-end gap-2.5 max-[700px]:hidden" data-settings-look-glass>
          <label className="flex flex-col gap-0.5" data-settings-look="blur">
            <span className={`${label} flex justify-between gap-2`}><span>Blur</span><span className="tabular-nums">{look.blur}</span></span>
            <input type="range" min={0} max={MENU_BLUR_MAX} step={1} value={look.blur} onChange={event => setMenuLook({ blur: Number(event.target.value) })} className="h-3 w-[78px] cursor-pointer accent-sky-300" aria-label="Blur" />
          </label>
          <label className="flex flex-col gap-0.5" data-settings-look="transparency">
            <span className={`${label} flex justify-between gap-2`}><span>See-through</span><span className="tabular-nums">{look.transparency}%</span></span>
            <input type="range" min={0} max={100} step={1} value={look.transparency} onChange={event => setMenuLook({ transparency: Number(event.target.value) })} className="h-3 w-[78px] cursor-pointer accent-sky-300" aria-label="See-through" />
          </label>
          <div ref={boxRef} className="relative">
            <div className={label}>Colour</div>
            <button type="button" data-settings-look="color" title="The menus' colour" onClick={() => setOpen(value => !value)} className="block h-[18px] w-[34px] rounded border border-white/35" style={{ background: look.color }} />
            {open && (
              <div className="absolute right-0 top-[calc(100%+6px)] z-10 w-[176px] rounded-md border border-white/15 bg-[#14161a] p-2 shadow-[0_12px_30px_rgba(0,0,0,0.6)]" data-settings-look-palette>
                <div className="grid grid-cols-5 gap-1.5">
                  {MENU_SWATCHES.map(color => (
                    <button key={color} type="button" title={color} onClick={() => setMenuLook({ color })} className={`h-6 w-6 rounded border ${look.color === color ? 'border-white ring-1 ring-white/70' : 'border-white/20 hover:border-white/60'}`} style={{ background: color }} />
                  ))}
                </div>
                <label className="mt-2 flex items-center justify-between gap-2 text-[10px] text-white/60">
                  Any colour
                  <input type="color" value={look.color} onChange={event => setMenuLook({ color: event.target.value })} className="h-6 w-10 cursor-pointer rounded border border-white/20 bg-transparent p-0" />
                </label>
                <button type="button" onClick={() => { setMenuLook({ blur: DEFAULT_MENU_LOOK.blur, transparency: DEFAULT_MENU_LOOK.transparency, color: DEFAULT_MENU_LOOK.color }); setOpen(false) }} className="mt-2 w-full rounded border border-white/15 px-2 py-1 text-[10px] text-white/70 hover:bg-white/10">
                  Back to the defaults
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
