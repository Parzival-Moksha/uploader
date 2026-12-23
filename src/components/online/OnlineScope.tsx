'use client'

import { KitButton, KitCard, KitTabs } from '@/components/ui-kit'
import type { OnlineControls, OnlineUI } from './online-ui'

export function ScopeSwitch({ worlds = false, online, choose, ui, controls }: {
  worlds?: boolean
  online: boolean
  choose: (online: boolean) => void
  ui: OnlineUI
  controls: OnlineControls
}) {
  return (
    <div className="online-scope" data-online-scope={worlds ? 'worlds' : 'missions'}>
      <KitTabs<'local' | 'online'> active={online ? 'online' : 'local'} tabs={[
        { id: 'local', label: worlds ? 'Local Worlds' : 'Local' },
        { id: 'online', label: worlds ? 'Online Worlds' : 'Online' },
      ]} onChange={tab => choose(tab === 'online')} />
      {/* Worlds: the way in, for as long as the player stands in a local world. Nothing here says "online" before they are. */}
      {worlds && <KitButton variant="primary" disabled={controls.busy} onClick={() => {
        choose(true)
        void controls.send({ type: 'go-there' })
      }}>Go Online</KitButton>}
      {!worlds && online && !ui.connected && <KitButton variant="primary" disabled={controls.busy}
        onClick={() => void controls.send({ type: 'go-online' })}>Open the shared board</KitButton>}
      {ui.connected && !worlds && <span className="kit-hint">{online ? 'Shared across all online worlds' : 'Private on this PC'}</span>}
    </div>
  )
}

export function OnlineNotice({ controls }: { controls: OnlineControls }) {
  return <div role="status" aria-live="polite" className="online-notice">{controls.message}</div>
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
.online-scope,.online-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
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
@media (max-width: 540px) {
  .online-invite { flex-direction: column; align-items: start; gap: 4px; }
  .online-qr { display: flex; align-items: center; width: auto; }
  .online-qr svg { width: 48px; }
  .online-qr .kit-label { margin: 0; }
  .online-entry .kit-btn { flex: 1 1 190px; }
  .online-entry .kit-btn[data-kit-style="forged"] { font-size: 11px; letter-spacing: .07em; text-wrap: balance; }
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
