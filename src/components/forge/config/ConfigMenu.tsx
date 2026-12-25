'use client'

// ═══════════════════════════════════════════════════════════════════════════════
// CONFIG MENU — tabbed game-style settings panel. Mounted inside SettingsMenu
// in Scene.tsx. Replaces the old monolithic SettingsContent pile.
// ═══════════════════════════════════════════════════════════════════════════════

import { parchmentInkCss, settingsSelectCss, settingsTextCss } from './settings-text'
import { SettingsTextSizeControl, useSettingsZoom } from '@/components/village/AgentPanelTabs'
import { useEffect, useState } from 'react'
import { CONFIG_TABS, type ConfigTabId } from './types'
import { GraphicsTab } from './tabs/GraphicsTab'
import { FontsTab } from './tabs/FontsTab'
import { SoundTab } from './tabs/SoundTab'
import { ControlsTab } from './tabs/ControlsTab'
import { WorldVfxTab } from './tabs/WorldVfxTab'
import { AgentsTab } from './tabs/AgentsTab'
import { ExperimentsTab } from './tabs/ExperimentsTab'
import { MiscTab } from './tabs/MiscTab'
import { CONFIG_TAB_EVENT, takeRequestedConfigTab } from './config-tab-request'
import { SettingsLookControls } from './SettingsLookControls'
import { useIsHostedOasis } from '@/lib/oasis-mode-client'

export interface ConfigMenuProps {
  /** Settings menu opacity slider (lives in Scene.tsx state). */
  menuOpacity: number
  onMenuOpacityChange: (opacity: number) => void
  /** Optional admin-only console hook (rendered in Misc). */
  consoleControl?: React.ReactNode
  /** Optional initial active tab. */
  initialTab?: ConfigTabId
}

// Wide panel (the owner, 2026-11-18: "twice as wide would be fine"): once the panel is wide enough the tabs share
// the top row and each tab's sections flow into two columns, like two of the old panels side by side. A container
// query, so it follows the panel's own width (a narrow window or a phone keeps one column).
const WIDE_CSS = `
.oasis-settings { container-type: inline-size; }
@container (min-width: 760px) {
  .oasis-settings-tabs > button { flex: 1 1 0; justify-content: center; padding-top: 8px; padding-bottom: 8px; }
  .oasis-settings-tabs > button > span:last-child { display: inline; font-size: 11px; white-space: nowrap; }
  .oasis-settings-body[data-flow="columns"] > div { columns: 2; column-gap: 32px; column-rule: 1px solid rgba(255,255,255,0.06); }
  .oasis-settings-body[data-flow="columns"] > div > section,
  .oasis-settings-body[data-flow="columns"] > div > :not(section) > * { break-inside: avoid; }
  .oasis-settings-body[data-flow="columns"] > div > * { margin-top: 0 !important; margin-bottom: 14px; }
  .oasis-settings-body { padding: 16px 22px 24px; }
}
@media (max-width: 700px) {
  /* Portrait phone: balanced 4x2 grid for the 8 tabs (never a 7+1 orphan row at Medium/Large text). */
  .oasis-settings .oasis-settings-tabs { display: grid !important; grid-template-columns: repeat(4, minmax(0, 1fr)) !important; gap: 4px; overflow-x: visible !important; }
  .oasis-settings .oasis-settings-tabs > button { flex: none !important; justify-content: center; min-width: 0; padding: 6px 4px; }
}
@media (max-height: 500px) and (orientation: landscape) {
  /* Landscape phone: compact single-row header + single scrollable tab strip so the 390px viewport stays generous for settings content. */
  .oasis-settings .oasis-settings-head { padding: 6px 8px 5px !important; }
  .oasis-settings .oasis-settings-head-row { margin-bottom: 4px !important; gap: 6px !important; }
  .oasis-settings .oasis-settings-crest, .oasis-settings .oasis-settings-subtitle { display: none !important; }
  .oasis-settings .oasis-settings-tabs { display: flex !important; flex-wrap: nowrap !important; overflow-x: auto !important; gap: 4px; }
  .oasis-settings .oasis-settings-tabs > button { flex: 0 0 auto !important; padding: 4px 7px !important; }
  .oasis-settings .oasis-settings-tabs > button > span:last-child { font-size: 10px !important; }
}
`

/** Tabs whose content is wide by itself (grids of pictures) keep one column. */
const ONE_COLUMN_TABS = new Set<ConfigTabId>(['experiments'])

/** The emblem in the top left: a gilded gear on a dark medallion, drawn (no font or emoji to go missing). */
function SettingsCrest() {
  const teeth = 10
  let d = ''
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * Math.PI * 2
    for (const [r, da] of [[11.5, -0.17], [15.5, -0.1], [15.5, 0.1], [11.5, 0.17]] as const) {
      d += `${d ? 'L' : 'M'}${(20 + Math.cos(a + da) * r).toFixed(2)} ${(20 + Math.sin(a + da) * r).toFixed(2)}`
    }
  }
  d += 'Z'
  return (
    <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden className="shrink-0 drop-shadow-[0_2px_4px_rgba(0,0,0,0.6)]">
      <defs>
        <radialGradient id="settingsCrestBg" cx="0.5" cy="0.4" r="0.6"><stop offset="0" stopColor="#2c2f38" /><stop offset="1" stopColor="#0d0e12" /></radialGradient>
        <linearGradient id="settingsCrestGold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff1c6" /><stop offset="0.55" stopColor="#e2b85e" /><stop offset="1" stopColor="#9a6a24" /></linearGradient>
      </defs>
      <circle cx="20" cy="20" r="19" fill="url(#settingsCrestBg)" stroke="#c9a256" strokeWidth="1.2" />
      <circle cx="20" cy="20" r="17" fill="none" stroke="#c9a256" strokeOpacity="0.35" strokeWidth="0.6" strokeDasharray="1.4 2.2" />
      <path d={d} fill="url(#settingsCrestGold)" stroke="#5a3d12" strokeWidth="0.6" />
      <circle cx="20" cy="20" r="5.2" fill="#14161b" stroke="#5a3d12" strokeWidth="0.8" />
      <circle cx="20" cy="20" r="2" fill="#8fd3ff" />
    </svg>
  )
}

export function ConfigMenu({ menuOpacity, onMenuOpacityChange, consoleControl, initialTab = 'graphics' }: ConfigMenuProps) {
  const hosted = useIsHostedOasis()
  const visibleTabs = hosted ? CONFIG_TABS.filter(t => t.id !== 'agents') : CONFIG_TABS
  const [activeTab, setActiveTab] = useState<ConfigTabId>(() => {
    const requested = takeRequestedConfigTab() || initialTab
    return hosted && requested === 'agents' ? 'graphics' : requested
  })
  // Asked for a tab while open (the main menu's service lights: Misc).
  useEffect(() => {
    const onTab = (event: Event) => {
      const tab = (event as CustomEvent<{ tab?: ConfigTabId }>).detail?.tab
      if (tab) {
        takeRequestedConfigTab()
        setActiveTab(hosted && tab === 'agents' ? 'graphics' : tab)
      }
    }
    window.addEventListener(CONFIG_TAB_EVENT, onTab)
    return () => window.removeEventListener(CONFIG_TAB_EVENT, onTab)
  }, [hosted])

  const effectiveTab: ConfigTabId = hosted && activeTab === 'agents' ? 'graphics' : activeTab
  const tabProps = { menuOpacity, onMenuOpacityChange, consoleControl }
  const settingsZoom = useSettingsZoom()

  return (
    // The text at the size picked at the top (small, medium, large; settings-text.ts), the layout as it was.
    <div className="oasis-settings flex min-h-0 w-full max-h-[inherit] flex-col max-[700px]:w-full" data-settings-text={settingsZoom}>
      <style>{[settingsTextCss('.oasis-settings', settingsZoom), parchmentInkCss('.oasis-settings'), settingsSelectCss('.oasis-settings')].join(' ')}</style>
      <style>{WIDE_CSS}</style>
      {/* ─═̷─═̷─ HEADER ─═̷─═̷─ */}
      <div className="oasis-settings-head shrink-0 bg-black/20 border-b border-white/10 px-3 pt-3 pb-2 max-[700px]:px-2 max-[700px]:pt-2">
        <div className="oasis-settings-head-row flex flex-wrap items-center gap-3 mb-2">
          <div className="oasis-settings-crest shrink-0"><SettingsCrest /></div>
          <div className="min-w-0 min-w-[120px] flex-1 [@media(max-width:700px)_and_(min-height:481px)]:order-1">
            <div className="text-[12px] font-black uppercase tracking-[0.18em] text-white">Settings</div>
            <div className="oasis-settings-subtitle mt-0.5 text-[10px] uppercase tracking-[0.12em] text-white/42 truncate">
              {visibleTabs.find(t => t.id === effectiveTab)?.tooltip}
            </div>
          </div>
          {/* On a phone held upright the text size takes a row of its own under the title (it was squeezing the title to nothing and sitting behind it). */}
          <div className="contents">
            <div className="[@media(max-width:700px)_and_(min-height:481px)]:order-3 [@media(max-width:700px)_and_(min-height:481px)]:basis-full"><SettingsTextSizeControl /></div>
          </div>
          <SettingsLookControls />
          <button
            type="button"
            data-settings-close
            title="Close Settings"
            aria-label="Close Settings"
            onClick={() => window.dispatchEvent(new CustomEvent('oasis:close-config'))}
            className="ml-1 flex h-8 w-8 shrink-0 items-center justify-center self-center rounded-md border border-white/20 bg-white/5 text-[15px] font-bold text-white/80 transition hover:scale-110 hover:border-white/50 hover:bg-white/15 hover:text-white [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11 [@media(pointer:coarse)]:text-[20px] [@media(max-width:700px)_and_(min-height:481px)]:order-2"
          >
            ✕
          </button>
        </div>

        {/* ─═̷─═̷─ TAB ROW ─═̷─═̷─ */}
        <div className="oasis-settings-tabs flex items-center gap-1 overflow-x-auto" style={{ scrollbarWidth: 'thin' }}>
          {visibleTabs.map(tab => {
            const active = effectiveTab === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                data-config-tab={tab.id}
                title={tab.tooltip}
                onClick={() => setActiveTab(tab.id)}
                className={`flex-shrink-0 flex items-center gap-1.5 rounded-md border px-2 py-1.5 transition-all cursor-pointer ${
                  active
                    ? 'border-amber-300/60 bg-amber-300/10 text-amber-100 shadow-[0_0_12px_rgba(252,211,77,0.25)]'
                    : 'border-white/10 bg-black/30 text-white/55 hover:border-white/25 hover:text-white/85'
                }`}
              >
                <span className="text-sm leading-none">{tab.emoji}</span>
                <span className="hidden min-[500px]:inline text-[10px] font-bold uppercase tracking-[0.1em]">{tab.label}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* ─═̷─═̷─ CONTENT ─═̷─═̷─ */}
      <div data-flow={ONE_COLUMN_TABS.has(effectiveTab) ? 'one' : 'columns'} className="oasis-settings-body min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 pb-5 max-[700px]:p-2 max-[700px]:pb-[calc(env(safe-area-inset-bottom)+1rem)]" style={{ scrollbarWidth: 'thin' }}>
        {effectiveTab === 'graphics' && <GraphicsTab {...tabProps} />}
        {effectiveTab === 'fonts' && <FontsTab />}
        {effectiveTab === 'sound' && <SoundTab />}
        {effectiveTab === 'controls' && <ControlsTab />}
        {effectiveTab === 'vfx' && <WorldVfxTab />}
        {effectiveTab === 'agents' && !hosted && <AgentsTab />}
        {effectiveTab === 'experiments' && <ExperimentsTab />}
        {effectiveTab === 'misc' && <MiscTab {...tabProps} />}
      </div>
    </div>
  )
}
