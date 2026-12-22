'use client'

import { useLayoutEffect, useState, type ReactNode } from 'react'
import { KitButton, KitCard, KitChip, KitSelectField, KitTextField } from '@/components/ui-kit'
import { Roll } from '@/components/ui-kit/Roll'
import { OfflineNotice, ONLINE_CSS, OnlineNotice, ScopeSwitch } from './OnlineScope'
import { useOnlineAction, type MissionStatus, type OnlineControls, type OnlineUI } from './online-ui'
import { cleanText } from './online-forms'

const statuses = [
  { value: 'open', label: 'Open' },
  { value: 'in-progress', label: 'In progress' },
  { value: 'done', label: 'Done' },
] as const

type Draft = { title: string; notes: string }
type Composer = { draft: Draft | null; write: (draft: Draft | null) => void }

function MissionForm({ controls, draft, write, close }: Composer & { controls: OnlineControls; close: () => void }) {
  const { title, notes } = draft ?? { title: '', notes: '' }
  return (
    <KitCard>
      <form className="space-y-2" autoComplete="off" onSubmit={async e => {
        e.preventDefault()
        const cleanTitle = cleanText(title, 120).trim()
        if (!cleanTitle || controls.busy) return
        if (await controls.send({ type: 'add-mission', title: cleanTitle, notes: cleanText(notes, 500).trim() })) close()
      }}>
        <KitTextField label="Mission title" required maxLength={120} value={title} disabled={controls.busy}
          onChange={e => write({ title: e.target.value, notes })} />
        <KitTextField label="Notes (optional)" multiline maxLength={500} value={notes} disabled={controls.busy}
          onChange={e => write({ title, notes: e.target.value })} hint="Plain text shared with everyone online." />
        <div className="online-actions">
          <KitButton type="submit" variant="primary" disabled={!cleanText(title, 120).trim() || controls.busy}>Add mission</KitButton>
          <KitButton disabled={controls.busy} onClick={close}>Cancel</KitButton>
        </div>
      </form>
    </KitCard>
  )
}

/** Entirely separate from the local workbook. Text nodes only, including names and notes. */
export function OnlineMissions({ ui, controls, draft, write }: Composer & { ui: OnlineUI; controls: OnlineControls }) {
  const [filter, select] = useState<'all' | MissionStatus>('all')
  const [adding, setAdding] = useState(!!draft)
  const rows = ui.missions.filter(m => filter === 'all' || filter === m.status)
  return (
    <div className="space-y-3 pb-3" data-online-missions="">
      <div className="online-row">
        <h2 className="kit-panel-title">Online Missions</h2>
        <KitButton variant="primary" disabled={controls.busy} aria-expanded={adding}
          onClick={() => setAdding(!adding)}>{adding ? 'Hide draft' : draft ? 'Resume draft' : '+ New mission'}</KitButton>
      </div>
      <Roll open={adding}>
        {adding && <MissionForm controls={controls} draft={draft} write={write}
          close={() => { write(null); setAdding(false); select('all') }} />}
      </Roll>
      <div className="online-actions" role="group" aria-label="Filter online missions">
        <KitChip pressed={filter === 'all'} onClick={() => select('all')}>All · {ui.missions.length}</KitChip>
        {statuses.map(s => <KitChip key={s.value} pressed={filter === s.value} onClick={() => select(s.value)}>{s.label}</KitChip>)}
      </div>
      {!rows.length && <KitCard>{ui.missions.length ? 'No missions with this status.' : 'No shared missions yet.'}</KitCard>}
      {rows.map(m => (
        <KitCard key={m.id} data-online-mission="">
          <div className="online-row">
            <div className="min-w-0 flex-[1_1_260px]">
              <h3 className="online-heading">{cleanText(m.title, 120)}</h3>
              <p className="kit-hint">{cleanText(m.assigneeName || '', 32) || 'Unclaimed'}</p>
            </div>
            <div className="online-actions">
              {m.canClaim && <KitChip disabled={controls.busy} aria-label={'Claim ' + cleanText(m.title, 120)}
                onClick={() => void controls.send({ type: 'claim', id: m.id })}>Claim</KitChip>}
              {m.canSetStatus ? (
                <KitSelectField aria-label={'Status of ' + cleanText(m.title, 120)} disabled={controls.busy} value={m.status}
                  onChange={e => {
                    const status = statuses.find(s => s.value === e.target.value)?.value
                    if (status && status !== m.status) void controls.send({ type: 'status', id: m.id, status })
                  }}>
                  {statuses.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                </KitSelectField>
              ) : <span className="kit-label">{statuses.find(s => s.value === m.status)?.label}</span>}
            </div>
          </div>
          {m.notes && <p className="online-description mt-2 whitespace-pre-wrap">{cleanText(m.notes, 500)}</p>}
        </KitCard>
      ))}
    </div>
  )
}

// Several Mindcraft surfaces can be open together. Keep the fence up until the last
// board closes, including while connecting. Render no shared text before it is up.
let visibleBoards = 0
function SharedBoard({ ui, controls, children }: { ui: OnlineUI; controls: OnlineControls; children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const fence = ui.setMissionsVisible
  useLayoutEffect(() => {
    if (!visibleBoards) fence(true)
    visibleBoards++
    setReady(true)
    return () => { if (--visibleBoards === 0) fence(false) }
  }, [fence])
  if (!ready) return null
  return (
    <div className="online-area min-h-0 flex-1 overflow-y-auto overscroll-contain px-1">
      <OnlineNotice controls={controls} />
      {ui.connected ? children : <OfflineNotice missions />}
    </div>
  )
}

export function MissionScopes({ ui, children }: { ui: OnlineUI; children: ReactNode }) {
  const [online, choose] = useState(false)
  const controls = useOnlineAction(ui)
  // Keep the draft in this window while it shows Local. Never persist it or share it across logins.
  const [saved, save] = useState<{ generation: number; draft: Draft } | null>(null)
  const draft = ui.connected && saved?.generation === ui.generation ? saved.draft : null
  useLayoutEffect(() => {
    if (saved && !draft) save(null)
  }, [saved, draft])
  const write = (value: Draft | null) => save(prev => value ? { generation: ui.generation, draft: value }
    : prev?.generation === ui.generation ? null : prev)
  return (
    <div className="flex h-full min-h-0 flex-col">
      <style>{ONLINE_CSS}</style>
      <div className="online-area shrink-0 pr-12">
        <ScopeSwitch ui={ui} online={online} choose={choose} controls={controls} />
      </div>
      {online ? (
        <SharedBoard ui={ui} controls={controls}>
          <OnlineMissions key={ui.generation} ui={ui} controls={controls} draft={draft} write={write} />
        </SharedBoard>
      ) : <div className="min-h-0 flex-1">{children}</div>}
    </div>
  )
}
