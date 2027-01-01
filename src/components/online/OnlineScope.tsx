'use client'

import { KitButton, KitCard, KitTabs } from '@/components/ui-kit'
import { cleanText } from './online-forms'
import type { OnlineControls, OnlineUI } from './online-ui'

export function ScopeSwitch({ worlds = false, online, choose, ui, controls, canPutOnline = false, onPutOnline, hideActions = false }: {
  worlds?: boolean
  online: boolean
  choose: (online: boolean) => void
  ui: OnlineUI
  controls: OnlineControls
  canPutOnline?: boolean
  onPutOnline?: () => void
  /** Hide top action buttons while the Put this world online sheet is open. */
  hideActions?: boolean
}) {
  return (
    <div className="online-scope" data-online-scope={worlds ? 'worlds' : 'missions'}>
      <KitTabs<'local' | 'online'> active={online ? 'online' : 'local'} tabs={[
        { id: 'local', label: worlds ? 'Local Worlds' : 'Local' },
        { id: 'online', label: worlds ? 'Online Worlds' : 'Online' },
      ]} onChange={tab => choose(tab === 'online')} />
      {/* Worlds: the ways online while the player stands in a local world (hidden while the import sheet itself is open). */}
      {worlds && !hideActions && (
        <div className="online-scope-actions">
          {canPutOnline && onPutOnline && (
            <KitButton
              variant={ui.to ? 'plain' : 'primary'}
              disabled={controls.busy}
              data-online-put-this=""
              onClick={onPutOnline}
            >
              Put this world online
            </KitButton>
          )}
          <KitButton
            variant={ui.to || !canPutOnline ? 'primary' : 'plain'}
            disabled={controls.busy}
            data-online-back=""
            onClick={() => {
              choose(true)
              void controls.send({ type: 'go-there' })
            }}
          >
            {ui.to ? `Back online: ${cleanText(ui.to, 32)}` : 'Go Online'}
          </KitButton>
        </div>
      )}
      {!worlds && online && !ui.connected && <KitButton variant="primary" disabled={controls.busy}
        onClick={() => void controls.send({ type: 'go-online' })}>Open the shared board</KitButton>}
      {ui.connected && !worlds && <span className="kit-hint">{online ? 'Shared across all online worlds' : 'Private on this PC'}</span>}
    </div>
  )
}

export function OnlineNotice({ controls }: { controls: OnlineControls }) {
  const { lookAgain } = controls
  return (
    <>
      <div role="status" aria-live="polite" className="online-notice">{controls.message}</div>
      {lookAgain && !controls.busy && <KitButton onClick={() => void lookAgain()}>Look again</KitButton>}
    </>
  )
}

export function OfflineNotice({ missions = false }: { missions?: boolean }) {
  if (!missions) return (
    <section className="online-section">
      <h2 className="kit-panel-title">Play together</h2>
      <p className="online-description mt-2">Go online to join friends or host a world. Your local worlds stay on this PC unless you import a copy.</p>
    </section>
  )
  return (
    <KitCard>
      <div className="kit-panel-title">Online Missions</div>
      <p className="mt-1 text-sm">Open the shared board to see the missions of all online worlds. Your local missions stay private.</p>
    </KitCard>
  )
}

/** Layout only. The active kit supplies surfaces, type, button states and accents. */
export const ONLINE_CSS = `
.online-scope,.online-scope-actions,.online-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.online-scope { justify-content: space-between; padding: 6px 0 10px; }
.online-scope .kit-tabs { flex: 1 1 205px; max-width: 430px; display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); }
.online-scope .kit-tab { padding-inline: 3px; white-space: normal; min-width: 0; min-height: 36px; }
.online-scope[data-online-scope="worlds"] .kit-tabs { gap: 0; }
.online-scope[data-online-scope="worlds"] .kit-tabs .kit-tab {
  background: none; border: 0; border-radius: 0; box-shadow: none; filter: none;
  border-bottom: 2px solid color-mix(in srgb, var(--world-mark) 22%, transparent);
}
.online-scope[data-online-scope="worlds"] .kit-tab[aria-selected="true"] {
  border-color: var(--world-mark); color: var(--world-mark);
  background: linear-gradient(transparent, var(--world-wash));
}
.online-scope[data-online-scope="worlds"] .kit-tab:hover { border-color: var(--world-mark); }
.online-entry .kit-btn[data-kit-style="forged"] { padding-inline: 38px; }
.online-area { min-width: 0; overflow-wrap: anywhere; }
.online-area .kit-field,.online-area .kit-field select { min-width: 0; max-width: 100%; }
.online-area .kit-hint { font-size: 13px; opacity: .85; font-family: var(--font-space-grotesk), 'Segoe UI', sans-serif; }
.online-area .kit-chip { min-height: 30px; }
.online-area :is(.kit-btn,.kit-chip) { white-space: normal; max-width: 100%; }
.online-area .kit-toggle { min-width: 0; }
.online-pair { display: grid; gap: 8px 14px; grid-template-columns: repeat(auto-fit,minmax(min(223px,100%),1fr)); }
.online-notice:not(:empty) { padding: 6px 0 10px; font-size: 14px; font-weight: 600; }
.online-area .online-heading { font-size: 18px; font-weight: 700; line-height: 1.2; }
.online-area .online-row > h2 { flex: 1 1 210px; overflow-wrap: normal; }
.online-area [data-online-world] .online-heading { font-family: var(--font-space-grotesk), 'Segoe UI', sans-serif; font-size: 16px; }
.online-area .online-row { display: flex; gap: 10px; align-items: center; justify-content: space-between; flex-wrap: wrap; }
.online-area .kit-field :is(input,textarea,select) { font-family: var(--font-space-grotesk), 'Segoe UI', sans-serif; font-size: 15px; }
.online-area .online-description { font-family: var(--font-space-grotesk), 'Segoe UI', sans-serif; font-size: 14px; line-height: 1.5; }
/* Online worlds share the menu's frame and accent. Separate groups with a rule instead of framing every control. */
.online-area .online-section {
  min-width: 0; border-top: 1px solid color-mix(in srgb, var(--world-mark,currentColor) 28%, transparent);
  padding-top: 14px;
}
.online-room .online-section { margin-top: 16px; }
.online-header > :first-child { flex: 1 1 220px; }
.online-header-actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: stretch; }
.online-area .kit-btn.online-action-lg {
  display: inline-flex; align-items: center; justify-content: center; gap: 9px;
  min-height: 54px; min-width: 156px; padding: 12px 24px;
  font-size: 14.5px; font-weight: 800; letter-spacing: 0.08em; line-height: 1.15;
  text-transform: uppercase; white-space: nowrap;
  transition: transform 120ms ease-out, filter 140ms ease-out, box-shadow 140ms ease-out, border-color 140ms ease-out;
}
.online-area .kit-btn.online-action-lg:hover:not(:disabled) { filter: brightness(1.12); transform: translateY(-1px); }
.online-area .kit-btn.online-action-lg:active:not(:disabled) { transform: scale(0.98); }
/* Theme-tailored prominence for Settings & Go Local across Glass, Forged, Parchment, and Terminal */
.online-area .kit-btn.online-action-lg[data-kit-style="glass"] {
  border-radius: 12px;
  border: 1.5px solid color-mix(in srgb, var(--kit-accent, #8fd3ff) 58%, rgba(255,255,255,0.28));
  background: color-mix(in srgb, var(--kit-glass-bg, rgba(20, 24, 34, 0.72)) 22%, rgba(10, 13, 20, 0.94));
  color: #f4f8fc;
  box-shadow: 0 8px 22px rgba(0,0,0,0.4), inset 0 1px 0 rgba(255,255,255,0.18);
}
.online-area .kit-btn.online-action-settings[data-kit-style="glass"][data-pressed] {
  border-color: var(--kit-accent, #8fd3ff);
  box-shadow: 0 0 0 1px var(--kit-accent, #8fd3ff), 0 0 20px -4px var(--kit-accent, #8fd3ff);
}
.online-area .kit-btn.online-action-local[data-kit-style="glass"] {
  border-color: rgba(251, 191, 36, 0.68);
  color: #fef3c7;
  box-shadow: 0 8px 22px rgba(0,0,0,0.42), 0 0 16px -6px rgba(251, 191, 36, 0.4), inset 0 1px 0 rgba(254, 243, 199, 0.2);
}
.online-area .kit-btn.online-action-lg[data-kit-style="forged"] {
  padding-inline: 30px;
  border-radius: 6px;
  font-size: 14.5px;
  color: #fff3cf;
  text-shadow: 0 1px 2px rgba(0,0,0,0.95);
  box-shadow: 0 8px 22px rgba(0,0,0,0.58), inset 0 1px 0 rgba(255, 236, 190, 0.24);
}
.online-area .kit-btn.online-action-settings[data-kit-style="forged"][data-pressed] {
  filter: brightness(1.18) drop-shadow(0 0 10px rgba(245, 201, 106, 0.65));
}
.online-area .kit-btn.online-action-local[data-kit-style="forged"] {
  box-shadow: 0 8px 22px rgba(0,0,0,0.6), 0 0 14px -4px rgba(251, 146, 60, 0.45), inset 0 1px 0 rgba(255, 236, 190, 0.28);
}
.online-area .kit-btn.online-action-lg[data-kit-style="parchment"] {
  border-radius: 5px;
  border: 2px solid #6e4a22;
  background: linear-gradient(180deg, #f6ead0 0%, #dfc48e 100%);
  color: #2f1e0b;
  box-shadow: 0 5px 14px rgba(48, 28, 8, 0.34), inset 0 1px 0 rgba(255, 250, 232, 0.9);
}
.online-area .kit-btn.online-action-settings[data-kit-style="parchment"][data-pressed] {
  border-color: #9b2a1c;
  background: linear-gradient(180deg, #f8e4bc 0%, #e5be74 100%);
  color: #4a150b;
}
.online-area .kit-btn.online-action-local[data-kit-style="parchment"] {
  border-color: #8b3a1a;
  background: linear-gradient(180deg, #f8e7c2 0%, #e3bd7d 100%);
  color: #3f1909;
}
.online-area .kit-btn.online-action-lg[data-kit-style="terminal"] {
  border-radius: 0;
  border: 1px solid #22c55e;
  background: #07140c;
  color: #b8f8c8;
  font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace;
  box-shadow: 0 8px 22px rgba(0,0,0,0.72), inset 0 0 0 1px rgba(34, 197, 94, 0.22);
}
.online-area .kit-btn.online-action-settings[data-kit-style="terminal"][data-pressed] {
  border-color: #86efac;
  background: #22c55e;
  color: #041108;
  box-shadow: 0 8px 22px rgba(0,0,0,0.72), 0 0 16px -3px rgba(34, 197, 94, 0.55);
}
.online-area .kit-btn.online-action-local[data-kit-style="terminal"] {
  border-color: #fbbf24;
  color: #fde68a;
}
@media (prefers-reduced-motion: reduce) {
  .online-area .kit-btn.online-action-lg { transition: none; }
  .online-area .kit-btn.online-action-lg:hover:not(:disabled),
  .online-area .kit-btn.online-action-lg:active:not(:disabled) { transform: none; }
}
.world-menu .online-header .kit-panel-title { font-size: clamp(18px,2vw,24px); letter-spacing: .08em; line-height: 1.25; }
.online-room[data-collab-status="live"] > .online-row .online-heading::before {
  content: ""; display: inline-block; vertical-align: middle; width: 7px; height: 7px; margin-right: 8px;
  border-radius: 50%; background: var(--world-mark,currentColor);
}
.online-invite { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.online-code {
  display: block; font-family: var(--font-space-grotesk), 'Segoe UI', sans-serif;
  font-size: clamp(30px,5vw,48px); line-height: 1.15; font-weight: 700; letter-spacing: .16em;
  font-variant-numeric: lining-nums tabular-nums; color: var(--world-mark,currentColor); white-space: nowrap;
}
.online-code-small { font-size: 19px; letter-spacing: .1em; }
.online-invite .online-code { margin: 3px 0 12px; }
.online-qr { display: grid; flex: none; width: 126px; gap: 8px; place-items: center; cursor: zoom-in; }
.online-qr svg { height: auto; }
.online-qr[aria-expanded=true] { cursor: zoom-out; }
.online-qr:is(:hover,:focus-visible) .kit-label { text-decoration: underline; text-underline-offset: 4px; }
.online-area .online-actions .kit-chip.online-link {
  color: var(--world-mark,currentColor); background: transparent; box-shadow: none; border-color: transparent;
  text-shadow: none; padding-inline: 5px;
}
.online-area .online-link:is(:hover,:focus-visible,[data-pressed]) { text-decoration: underline; text-underline-offset: 4px; }
.online-room .online-pair { align-items: start; }
.online-talk { margin-top: 8px; }
.online-talk > span { margin-right: 6px; }
.online-talk .kit-chip[data-pressed] { opacity: 1; }
.online-talk .kit-chip[data-pressed]::before {
  content: ""; width: 9px; height: 5px; border: solid currentColor; border-width: 0 0 2px 2px;
  transform: translateY(-1px) rotate(-45deg); margin-right: 2px;
}
.online-listing { min-width: 0; padding-block: 6px; }
.online-area { --online-warning: #ffb185; }
.world-menu[data-kit-style="parchment"] .online-area { --online-warning: #902c13; }
.online-listing:has(> .online-warning) {
  padding: 10px; border-radius: 5px; border-inline-start: 3px solid var(--online-warning);
  background: color-mix(in srgb, var(--online-warning) 9%, transparent);
}
.online-warning {
  margin-top: 8px; color: var(--online-warning); font: 600 13px/1.4 var(--font-space-grotesk, 'Segoe UI'), sans-serif;
}
.online-summary { display: flex; align-items: center; gap: 12px; }
.online-listing .online-section { margin-top: 12px; }
.online-area .online-listing .world-picture { width: min(33%,126px); }
.online-area [data-online-settings] .kit-label { margin-bottom: 6px; }
.online-area [data-owner-tools] .kit-label { margin-bottom: 0; }
.online-voice-volume { margin-bottom: 6px; }
.online-voice-volume .kit-slider { max-width: 100%; }
.online-progress {
  position: relative; overflow: hidden; padding: 12px 14px; display: flex; flex-direction: column; gap: 10px;
}
.online-progress-head { display: flex; align-items: center; gap: 12px; min-width: 0; }
.online-progress-orb {
  position: relative; flex: none; width: 40px; height: 40px; display: grid; place-items: center;
}
.online-progress-ring {
  position: absolute; inset: 0; border-radius: 50%; border: 2px solid transparent;
}
.online-progress-ring-outer { animation: onlineSpin 1.15s linear infinite; }
.online-progress-ring-inner { inset: 5px; animation: onlineSpinReverse 1.7s linear infinite; }
.online-progress-icon { position: relative; font-size: 16px; line-height: 1; }
.online-progress-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.online-progress-title { font-size: 15px; font-weight: 800; line-height: 1.25; }
.online-progress-badge {
  font-size: 10px; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase;
  padding: 2px 7px; border-radius: 999px; white-space: nowrap; font-variant-numeric: tabular-nums;
}
.online-progress-status {
  margin-top: 2px; font-size: 13px; line-height: 1.35; opacity: 0.9;
  font-family: var(--font-space-grotesk), 'Segoe UI', system-ui, sans-serif;
}
.online-progress-track {
  position: relative; height: 8px; overflow: hidden; border-radius: 999px;
}
.online-progress-fill {
  position: relative; display: block; height: 100%; border-radius: inherit;
  transition: width 320ms cubic-bezier(0.22, 1, 0.36, 1); overflow: hidden;
}
.online-progress-fill::after {
  content: ""; position: absolute; inset: 0;
  background: linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.48) 50%, transparent 100%);
  transform: translateX(-100%); animation: onlineSheen 1.35s ease-in-out infinite;
}
@keyframes onlineSpin { to { transform: rotate(360deg); } }
@keyframes onlineSpinReverse { to { transform: rotate(-360deg); } }
@keyframes onlineSheen { 0% { transform: translateX(-100%); } 100% { transform: translateX(100%); } }
@media (prefers-reduced-motion: reduce) {
  .online-progress-ring-outer, .online-progress-ring-inner, .online-progress-fill::after { animation: none; }
  .online-progress-fill { transition: none; }
}
/* Glass (contrast-safe over white scenes and solid white Glass tint) */
.online-progress[data-kit-style="glass"] {
  border-radius: 12px;
  border: 1px solid color-mix(in srgb, var(--kit-accent, #8fd3ff) 52%, rgba(255,255,255,0.22));
  background: color-mix(in srgb, var(--kit-glass-bg, rgba(20, 24, 34, 0.72)) 22%, rgba(10, 13, 20, 0.94));
  -webkit-backdrop-filter: var(--kit-glass-blur, blur(6px));
  backdrop-filter: var(--kit-glass-blur, blur(6px));
  box-shadow: 0 12px 28px rgba(0,0,0,0.42), 0 0 22px -8px var(--kit-accent, #8fd3ff), inset 0 1px 0 rgba(255,255,255,0.14);
  color: #f4f8fc;
}
.online-progress[data-kit-style="glass"] .online-progress-ring-outer {
  border-top-color: var(--kit-accent, #8fd3ff); border-right-color: color-mix(in srgb, var(--kit-accent, #8fd3ff) 45%, transparent);
}
.online-progress[data-kit-style="glass"] .online-progress-ring-inner {
  border-bottom-color: #fde68a; border-left-color: rgba(253,230,138,0.35);
}
.online-progress[data-kit-style="glass"] .online-progress-badge {
  background: rgba(143,211,255,0.18); border: 1px solid rgba(143,211,255,0.45); color: #e0f2fe;
}
.online-progress[data-kit-style="glass"] .online-progress-track { background: rgba(255,255,255,0.16); }
.online-progress[data-kit-style="glass"] .online-progress-fill {
  background: linear-gradient(90deg, color-mix(in srgb, var(--kit-accent, #8fd3ff) 70%, #38bdf8), #fde68a);
  box-shadow: 0 0 12px -2px var(--kit-accent, #8fd3ff);
}
/* Forged */
.online-progress[data-kit-style="forged"] {
  border-radius: 6px; border: 1px solid #c9a256;
  background: linear-gradient(180deg, #2b292e 0%, #17161a 58%, #0d0c10 100%);
  box-shadow: 0 10px 24px rgba(0,0,0,0.6), 0 0 18px -6px rgba(245,201,106,0.4), inset 0 1px 0 rgba(255,236,190,0.2);
  color: #f1dca8;
}
.online-progress[data-kit-style="forged"] .online-progress-title {
  font-family: var(--font-cinzel), 'Palatino Linotype', Palatino, Georgia, serif; letter-spacing: 0.04em; color: #fff3cf;
}
.online-progress[data-kit-style="forged"] .online-progress-ring-outer {
  border-top-color: #f5c96a; border-right-color: rgba(245,201,106,0.4);
}
.online-progress[data-kit-style="forged"] .online-progress-ring-inner {
  border-bottom-color: #e3c27a; border-left-color: rgba(185,138,58,0.4);
}
.online-progress[data-kit-style="forged"] .online-progress-badge {
  background: rgba(245,201,106,0.16); border: 1px solid rgba(201,162,86,0.75); color: #fff3cf;
  font-family: var(--font-cinzel), Georgia, serif;
}
.online-progress[data-kit-style="forged"] .online-progress-track {
  border-radius: 3px; background: #0b0907; box-shadow: inset 0 1px 3px #000, 0 0 0 1px rgba(201,162,86,0.55);
}
.online-progress[data-kit-style="forged"] .online-progress-fill {
  background: linear-gradient(90deg, #9a6a24, #f5c96a);
}
/* Parchment */
.online-progress[data-kit-style="parchment"] {
  border-radius: 4px; border: 1.5px solid #6e4a22;
  background: linear-gradient(180deg, #f4e6c2 0%, #e0c792 100%);
  box-shadow: 0 6px 16px rgba(48,28,8,0.34), inset 0 1px 0 rgba(255,250,232,0.85);
  color: #34230f;
}
.online-progress[data-kit-style="parchment"] .online-progress-title {
  font-family: var(--font-cinzel), 'Palatino Linotype', Palatino, Georgia, serif; color: #3f270c;
}
.online-progress[data-kit-style="parchment"] .online-progress-ring-outer {
  border-top-color: #9b2a1c; border-right-color: rgba(155,42,28,0.35);
}
.online-progress[data-kit-style="parchment"] .online-progress-ring-inner {
  border-bottom-color: #6e4a22; border-left-color: rgba(110,74,34,0.35);
}
.online-progress[data-kit-style="parchment"] .online-progress-badge {
  background: rgba(155,42,28,0.12); border: 1px solid rgba(110,74,34,0.65); color: #5e120a;
  font-family: var(--font-cinzel), Georgia, serif;
}
.online-progress[data-kit-style="parchment"] .online-progress-track {
  border-radius: 3px; background: #c8b083; box-shadow: inset 0 1px 2px rgba(60,35,10,0.45);
}
.online-progress[data-kit-style="parchment"] .online-progress-fill {
  background: linear-gradient(90deg, #8a5a26, #9b2a1c);
}
/* Terminal */
.online-progress[data-kit-style="terminal"] {
  border-radius: 0; border: 1px solid #22c55e;
  background: #050b07;
  box-shadow: 0 10px 24px rgba(0,0,0,0.75), inset 0 0 0 1px rgba(34,197,94,0.22);
  color: #b8f8c8;
  font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace;
}
.online-progress[data-kit-style="terminal"] .online-progress-title {
  font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace; letter-spacing: 0.06em; color: #4ade80;
}
.online-progress[data-kit-style="terminal"] .online-progress-ring-outer {
  border-top-color: #4ade80; border-right-color: rgba(74,222,128,0.4);
}
.online-progress[data-kit-style="terminal"] .online-progress-ring-inner {
  border-bottom-color: #fbbf24; border-left-color: rgba(251,191,36,0.4);
}
.online-progress[data-kit-style="terminal"] .online-progress-badge {
  border-radius: 0; background: rgba(251,191,36,0.14); border: 1px solid #fbbf24; color: #fde68a;
  font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace;
}
.online-progress[data-kit-style="terminal"] .online-progress-track {
  border-radius: 0; background: #030805; box-shadow: inset 0 0 0 1px #22c55e;
}
.online-progress[data-kit-style="terminal"] .online-progress-fill {
  background: repeating-linear-gradient(90deg, #22c55e 0 8px, #050b07 8px 10px);
}
.online-import-sheet { display: flex; flex-direction: column; min-height: 0; }
.online-import-form { display: flex; flex-direction: column; min-height: 0; flex: 1 1 auto; }
.online-import-body { flex: 1 1 auto; min-height: 0; padding-bottom: 14px; }
.online-picked-card {
  display: flex; align-items: center; gap: 12px; padding: 8px 10px;
}
.online-picked-card .world-picture { width: clamp(92px, 24%, 138px); flex-shrink: 0; }
.online-picked-card .world-picture img,
.online-picker-item .world-picture img { width: 100%; height: 100%; object-fit: cover; display: block; }
.online-picker-grid {
  display: grid; gap: 8px;
  grid-template-columns: repeat(auto-fill, minmax(min(152px, 100%), 1fr));
  max-height: 260px; overflow-y: auto; padding: 2px;
}
.online-picker-item {
  display: flex; flex-direction: column; gap: 6px; padding: 6px; text-align: left;
  cursor: pointer; color: inherit; min-width: 0;
}
.online-picker-item .world-picture { width: 100%; }
.online-picker-item:is(:hover, :focus-visible, [data-picked="1"]) {
  border-color: var(--world-mark);
  box-shadow: inset 0 0 0 1px var(--world-mark), inset 0 0 0 100vh var(--world-wash);
}
.online-picker-name {
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  font-family: var(--font-space-grotesk), 'Segoe UI', sans-serif;
  font-size: 13px; font-weight: 700; line-height: 1.2; overflow-wrap: anywhere;
}
.online-import-footer {
  position: sticky; bottom: -12px; z-index: 4;
  display: flex; flex-wrap: nowrap; gap: 10px; align-items: center;
  margin: 0 -12px -12px; padding: 10px 12px 12px;
  border-top: 1px solid color-mix(in srgb, var(--world-mark,currentColor) 32%, transparent);
}
.online-import-footer .kit-chip.online-link {
  color: var(--world-mark,currentColor); background: transparent; box-shadow: none; border-color: transparent;
  text-shadow: none; padding-inline: 8px;
}
.online-import-footer[data-kit-style="forged"] {
  background: linear-gradient(180deg, rgba(16, 15, 19, 0.94) 0%, #100f13 28%);
  box-shadow: 0 -10px 22px rgba(0, 0, 0, 0.55);
}
.online-import-footer[data-kit-style="glass"] {
  background: color-mix(in srgb, var(--kit-glass-bg, rgba(16, 20, 30, 0.85)) 40%, rgba(10, 13, 20, 0.94));
  -webkit-backdrop-filter: var(--kit-glass-blur, blur(8px));
  backdrop-filter: var(--kit-glass-blur, blur(8px));
  box-shadow: 0 -8px 20px rgba(0, 0, 0, 0.36);
}
.online-import-footer[data-kit-style="parchment"] {
  background: linear-gradient(180deg, rgba(238, 219, 179, 0.96) 0%, #e4ca95 30%);
  box-shadow: 0 -8px 16px rgba(48, 28, 8, 0.22);
}
.online-import-footer[data-kit-style="terminal"] {
  background: rgba(5, 11, 7, 0.96);
  border-top-color: rgba(34, 197, 94, 0.45);
  box-shadow: 0 -10px 22px rgba(0, 0, 0, 0.72);
}
/* Give wide Forged plate buttons enough horizontal inset so text clears the side gems cleanly. */
.online-area .kit-btn.online-import-wide-btn[data-kit-style="forged"] {
  padding-inline: 46px;
}
@media (max-width: 540px) {
  .online-header-actions { width: 100%; display: grid; grid-template-columns: repeat(auto-fit, minmax(136px, 1fr)); }
  .online-area .kit-btn.online-action-lg { min-height: 56px; min-width: 0; padding: 12px 14px; font-size: 13.5px; }
  .online-area .kit-btn.online-action-lg[data-kit-style="forged"] { padding: 12px 22px; }
  .online-invite { flex-direction: column; align-items: start; gap: 4px; }
  .online-qr { display: flex; align-items: center; width: auto; }
  .online-qr svg { width: 48px; }
  .online-qr .kit-label { margin: 0; }
  .online-entry .kit-btn { flex: 1 1 190px; }
  .online-entry .kit-btn[data-kit-style="forged"] { font-size: 11px; letter-spacing: .07em; text-wrap: balance; }
  .online-area .kit-btn.online-import-wide-btn[data-kit-style="forged"] { font-size: 10.5px; letter-spacing: .05em; padding-inline: 36px; text-wrap: balance; }
  .online-import-footer { bottom: -8px; margin: 0 -8px -8px; padding: 8px 8px 10px; gap: 6px; justify-content: space-between; }
  .online-import-footer .online-import-wide-btn { min-width: 0; flex: 1 1 auto; }
  .online-talk > span { width: 100%; }
  .online-summary { gap: 8px; }
}
@media (max-width: 700px) {
  .online-area .kit-field :is(input,textarea,select) { font-size: 16px; }
  .online-area .kit-chip { min-height: 36px; }
  .online-scope .kit-tab { min-height: 40px; font-size: 11px; letter-spacing: .05em; }
}
@media (max-width: 360px) {
  .online-scope .kit-tabs .kit-tab { font-size: 10px; letter-spacing: .025em; }
  [data-online-missions] [aria-label="Filter online missions"] { display: grid; grid-template-columns: repeat(2, 1fr); }
  [data-online-missions] [aria-label="Filter online missions"] .kit-chip { justify-content: center; }
}
`
