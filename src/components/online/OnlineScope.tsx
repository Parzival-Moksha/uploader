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
      {!ui.connected && (worlds || online) && (
        <KitButton variant="primary" disabled={controls.busy} onClick={() => {
          choose(true)
          void controls.send({ type: 'go-online' })
        }}>Go Online</KitButton>
      )}
      {ui.connected && worlds && !online && <span className="kit-label">Connected</span>}
      {ui.connected && !worlds && <span className="kit-hint">{online ? 'Shared across all online worlds' : 'Private on this PC'}</span>}
    </div>
  )
}

export function OnlineNotice({ controls }: { controls: OnlineControls }) {
  return <div role="status" aria-live="polite" className="online-notice">{controls.message}</div>
}

export function OfflineNotice({ missions = false }: { missions?: boolean }) {
  return (
    <KitCard>
      <div className="kit-panel-title">{missions ? 'Online Missions' : 'Online Worlds'}</div>
      <p className="mt-1 text-sm">{missions
        ? 'Go online to see the shared mission board. Your local missions stay private.'
        : 'Go online to join a room or create a world. You choose which local worlds to copy.'}</p>
    </KitCard>
  )
}

/** Layout only. The active kit supplies surfaces, type, button states and accents. */
export const ONLINE_CSS = `
.online-scope,.online-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.online-scope { justify-content: space-between; padding: 6px 0 10px; }
.online-scope .kit-tabs { flex: 1 1 205px; max-width: 430px; display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); }
.online-scope .kit-tab { padding-inline: 3px; white-space: normal; min-width: 0; min-height: 36px; }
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
