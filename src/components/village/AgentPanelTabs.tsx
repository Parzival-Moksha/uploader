'use client'

// ░▒▓ AGENT PANEL TABS — the agent's panel has three pages: its thread, its missions for the owner, its settings ▓▒░
// 2026-11-22, the owner: Settings back in the header as a word (next to F screen, dismiss and ✕), and a Mindcraft
// page with the agent's own missions; the thread is the default and needs no button: clicking Settings (or
// Mindcraft) again shows the thread. Same in the side panel (E) and on the full screen (F).
// The owner (2026-11-20 play-through, 0:22 to 1:25): the strip of controls on top (model, mode and the rest) "could
// just become an alternative page, a different tab of the agent panel. Same thing with F screen", with model and mode
// at its top, and a font-size control for the text. The tab chosen is the same in the side panel (E) and on the full
// screen (F). Built from the shared UI kit (Hipster's); the panel's frame and colours are the kit's, not set here.

import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { KitSlider, KitChip } from '@/components/ui-kit'

export type AgentPanelTab = 'thread' | 'settings' | 'mindcraft' | 'build'

const TAB_KEY = 'oasis.village.panelTab.v1'
// The page shown survives a reload of this tab (with the panel Debugger's reload-resume.ts opens again).
let tab: AgentPanelTab = (() => {
  try {
    const saved = typeof window === 'undefined' ? null : window.sessionStorage.getItem(TAB_KEY)
    return saved === 'settings' || saved === 'mindcraft' ? saved : 'thread'
  } catch {
    return 'thread'
  }
})()
const listeners = new Set<() => void>()

function notify(): void {
  listeners.forEach(listener => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function setAgentPanelTab(next: AgentPanelTab): void {
  if (tab === next) return
  tab = next
  try { window.sessionStorage.setItem(TAB_KEY, next) } catch { /* storage blocked */ }
  notify()
}

export function useAgentPanelTab(): AgentPanelTab {
  return useSyncExternalStore(subscribe, () => tab, () => 'thread' as AgentPanelTab)
}

// ─── which of an agent's builds its Build tab shows (a small figure pressed, a chip in the tab) ─────
const buildPicks: Record<string, string> = {}
let buildPickVersion = 0
const buildPickListeners = new Set<() => void>()

export function setAgentBuildPick(agentId: string, buildId: string): void {
  if (buildPicks[agentId] === buildId) return
  buildPicks[agentId] = buildId
  buildPickVersion += 1
  buildPickListeners.forEach(listener => listener())
}

export function useAgentBuildPick(agentId: string): string | null {
  useSyncExternalStore(listener => { buildPickListeners.add(listener); return () => { buildPickListeners.delete(listener) } }, () => buildPickVersion, () => 0)
  return buildPicks[agentId] ?? null
}

/** A header word: its page, or the thread again when it is the page shown. */
export function toggleAgentPanelTab(next: Exclude<AgentPanelTab, 'thread'>): void {
  setAgentPanelTab(tab === next ? 'thread' : next)
}


/**
 * "Mindcraft" (with how many of its missions wait for him; only when there are some, or while it is shown) and
 * "Settings", in the header of the side panel and of the full screen.
 */
export function AgentPanelHeaderTabs({ missions, large = false, build = null }: { missions: number; large?: boolean; build?: { state: string; observerId?: string | null } | null }) {
  const active = useAgentPanelTab()
  // The kit's header button (KitChip): its look follows the menu style; pressed while its page is shown.
  const big = large ? 'text-[11px]' : undefined
  return (
    <>
      {/* A foreman's build (Anorak, 2 Dec 08:33): its session, read-only, while it runs and a while after. */}
      {build?.observerId ? (
        <KitChip
          data-panel-tab="build"
          data-active={active === 'build' ? '1' : '0'}
          pressed={active === 'build'}
          onClick={() => toggleAgentPanelTab('build')}
          title={active === 'build' ? 'Back to its own thread' : 'The build it started, as it works: read-only'}
          className={big}
        >
          Build{build.state === 'building' ? <span className="text-emerald-300">●</span> : null}
        </KitChip>
      ) : null}
      {/* Always there (the owner, 2026-11-23: "the Mindcraft button disappeared... I think it's important"); the
          number when missions wait. */}
      {(
        <KitChip
          data-panel-tab="mindcraft"
          data-active={active === 'mindcraft' ? '1' : '0'}
          pressed={active === 'mindcraft'}
          onClick={() => toggleAgentPanelTab('mindcraft')}
          title={active === 'mindcraft' ? 'Back to the thread' : missions > 0 ? 'What it asks you: its missions, answerable here' : 'Its missions for you: none open now'}
          className={big}
        >
          Mindcraft{missions > 0 ? <span className="text-amber-300">?{missions}</span> : null}
        </KitChip>
      )}
      <KitChip
        data-panel-tab="settings"
        data-active={active === 'settings' ? '1' : '0'}
        pressed={active === 'settings'}
        onClick={() => toggleAgentPanelTab('settings')}
        title={active === 'settings' ? 'Back to the thread' : 'Model, mode, thinking, and how it works with you'}
        className={big}
      >
        Settings
      </KitChip>
    </>
  )
}

// ─── the thread's text size ───────────────────────────────────────────────────────────────────────

const FONT_KEY = 'oasis.village.threadFont.v1'
export const THREAD_FONT = { min: 0.8, max: 1.6, step: 0.05, default: 1 } as const
let fontScale: number | null = null

function clampFont(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : THREAD_FONT.default
  return Math.round(Math.min(THREAD_FONT.max, Math.max(THREAD_FONT.min, n)) * 100) / 100
}

export function getThreadFontScale(): number {
  if (fontScale === null) {
    let raw: unknown = null
    if (typeof window !== 'undefined') {
      try { raw = JSON.parse(window.localStorage.getItem(FONT_KEY) || 'null') } catch { raw = null }
    }
    fontScale = clampFont(raw)
  }
  return fontScale
}

export function setThreadFontScale(value: number): void {
  fontScale = clampFont(value)
  try { window.localStorage.setItem(FONT_KEY, JSON.stringify(fontScale)) } catch { /* storage blocked */ }
  notify()
}

export function useThreadFontScale(): number {
  return useSyncExternalStore(subscribe, getThreadFontScale, () => THREAD_FONT.default)
}

// ─── the Settings' text size: small, medium, large ───────────────────────────────────────────────
// The owner, 3 Dec: "in settings I can barely read stuff" (the old size); 4 Dec, at 1.5 x: "the text is bigger, but
// now it's too big". Anorak's call (4 Dec 10:16): medium, 1.25 x, by default, and one control at the top of Settings
// to pick small (the old size), medium or large (1.5 x), kept across restarts. The Settings menu and an agent's
// Settings tab scale their TEXT by it (settings-text.ts), never the whole layout. A phone takes gentler steps.

export type SettingsTextSize = 'small' | 'medium' | 'large'
export const SETTINGS_TEXT_SIZES: Array<{ id: SettingsTextSize; label: string; factor: number }> = [
  { id: 'small', label: 'Small', factor: 1 },
  { id: 'medium', label: 'Medium', factor: 1.25 },
  { id: 'large', label: 'Large', factor: 1.5 },
]
const SETTINGS_TEXT_KEY = 'oasis.settings.textSize.v1'
let settingsTextSize: SettingsTextSize | null = null

export function parseSettingsTextSize(raw: unknown): SettingsTextSize {
  return raw === 'small' || raw === 'medium' || raw === 'large' ? raw : 'medium'
}

export function getSettingsTextSize(): SettingsTextSize {
  if (settingsTextSize === null) {
    let raw: unknown = null
    if (typeof window !== 'undefined') {
      try { raw = window.localStorage.getItem(SETTINGS_TEXT_KEY) } catch { raw = null }
    }
    settingsTextSize = parseSettingsTextSize(raw)
  }
  return settingsTextSize
}

export function setSettingsTextSize(next: SettingsTextSize): void {
  settingsTextSize = parseSettingsTextSize(next)
  try { window.localStorage.setItem(SETTINGS_TEXT_KEY, settingsTextSize) } catch { /* storage blocked */ }
  notify()
}

export function useSettingsTextSize(): SettingsTextSize {
  return useSyncExternalStore(subscribe, getSettingsTextSize, () => 'medium' as SettingsTextSize)
}

/** The text factor for a size: 1, 1.25, 1.5 on a desktop; half the step on a phone (1, 1.13, 1.25). */
export function settingsZoomFor(size: SettingsTextSize, phone: boolean): number {
  const factor = SETTINGS_TEXT_SIZES.find(s => s.id === size)?.factor ?? 1.25
  return Math.round((phone ? 1 + (factor - 1) / 2 : factor) * 100) / 100
}

export function useSettingsZoom(): number {
  const size = useSettingsTextSize()
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && window.innerWidth <= 700)
  useEffect(() => {
    const onResize = () => setPhone(window.innerWidth <= 700)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return settingsZoomFor(size, phone)
}

/** Small / Medium / Large, at the top of Settings (and of an agent's Settings tab). */
export function SettingsTextSizeControl() {
  const size = useSettingsTextSize()
  return (
    <div className="flex shrink-0 flex-col" data-settings-text-size={size} role="group" aria-label="Text size">
      <span className="mb-0.5 text-[9px] font-bold uppercase tracking-[0.12em] opacity-60">Text size</span>
      <div className="flex gap-1">
        {SETTINGS_TEXT_SIZES.map(option => (
          <KitChip key={option.id} pressed={size === option.id} onClick={() => setSettingsTextSize(option.id)} data-settings-text-option={option.id}
            title={option.id === 'small' ? 'The old size' : option.id === 'medium' ? 'A quarter larger (the default)' : 'Half again as large'}>
            {option.label}
          </KitChip>
        ))}
      </div>
    </div>
  )
}

/** The thread at the chosen text size (one scale on the whole thread, so every part grows together). */
export function ThreadFontScale({ children }: { children: ReactNode }) {
  const scale = useThreadFontScale()
  // It must fill the space it is given (the thread inside scrolls): full height, whatever its parent is. Zoom leaves
  // a percentage height as it is (CSS zoom as Chrome 128+ does it), so 100% still ends where the space ends. Dividing
  // it by the zoom, as this did until 2026-11-22, left 60 to 120 px blank above the text box at 120 to 140% text.
  return (
    <div data-thread-font={scale} className="flex h-full min-h-0 flex-1 flex-col" style={scale === 1 ? undefined : { zoom: scale }}>
      {children}
    </div>
  )
}

export function ThreadFontSlider() {
  const scale = useThreadFontScale()
  return (
    <KitSlider
      label="Text size"
      value={Math.round(scale * 100)}
      min={THREAD_FONT.min * 100}
      max={THREAD_FONT.max * 100}
      step={THREAD_FONT.step * 100}
      onChange={value => setThreadFontScale(value / 100)}
      format={value => `${value}%`}
      hint="The thread's text, in the side panel and on the full screen"
    />
  )
}
