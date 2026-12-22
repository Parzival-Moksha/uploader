'use client'

import { useState } from 'react'
import { KitButton, KitCard, KitChip, KitTextField, KitToggle } from '@/components/ui-kit'
import type { OnlineControls, OnlineWorld, Visibility, WorldOptions } from './online-ui'
import { cleanText, roomPassword, worldCommand } from './online-forms'

const visibilityHint: Record<Visibility, string> = {
  private: 'Only you and guests you invite can enter.',
  unlisted: 'Anyone with the code or link can find this world.',
  public: 'Everyone can find this world in Public.',
}

export function OnlineWorldSettings({ world, controls, close }: {
  world?: OnlineWorld
  controls: OnlineControls
  close: () => void
}) {
  const [name, setName] = useState(cleanText(world?.name ?? '', 64))
  const [visibility, setVisibility] = useState<Visibility>(world?.visibility ?? 'private')
  const [anyoneCanEdit, setEdit] = useState(world?.anyoneCanEdit ?? false)
  const [pvpEnabled, setPvp] = useState(world?.pvpEnabled ?? false)
  const [remove, setRemove] = useState(false)
  const [invalid, mark] = useState(false)
  const [original] = useState(world)
  if (world && !world.owned) return null
  if (world && original && (original.name !== world.name || original.visibility !== world.visibility ||
    original.hasPassword !== world.hasPassword || original.pvpEnabled !== world.pvpEnabled ||
    original.anyoneCanEdit !== world.anyoneCanEdit)) {
    return (
      <KitCard role="status" className="space-y-2">
        <p>These settings changed while the panel was open. Reopen Settings to see the latest values.</p>
        <KitButton onClick={close}>Close settings</KitButton>
      </KitCard>
    )
  }
  return (
    <KitCard data-online-settings={world ? 'edit' : 'create'} className="space-y-3">
      <form autoComplete="off" className="space-y-3" onSubmit={async event => {
        event.preventDefault()
        if (controls.busy) return
        const options: WorldOptions = { name, visibility, anyoneCanEdit, pvpEnabled }
        const field = event.currentTarget.querySelector<HTMLInputElement>('input[type=password]')
        if (field && roomPassword(field.value) === null) { mark(true); field.focus(); return }
        const action = worldCommand(options, world, field?.value ?? '', remove)
        // A failed save must not make the next click create an unprotected world.
        // Keep the secret in this input only. Closing the drawer unmounts it.
        if (action && await controls.send(action)) {
          if (field) field.value = ''
          close()
        }
      }}>
        <div className="kit-panel-title">{world ? 'Online World Settings' : 'New Online World'}</div>
        <fieldset disabled={controls.busy} className="min-w-0 space-y-3">
          <div className="online-pair">
            <KitTextField label="World name" maxLength={64} value={name} onChange={e => setName(e.target.value)} required />
            {!remove && <KitTextField label={world?.hasPassword ? 'Replace password' : 'Room password (optional)'}
              type="password" autoComplete="new-password" placeholder={world?.hasPassword ? 'Leave blank to keep it' : 'No password'}
              aria-invalid={invalid} onChange={() => mark(false)} hint="8 to 128 characters" />}
          </div>
          {invalid && <div role="alert">Use 8 to 128 characters for the password.</div>}
          {world?.hasPassword && <KitToggle name="Remove password" label="Remove password" checked={remove}
            onChange={next => { mark(false); setRemove(next) }} />}
          <div>
            <span className="kit-label">Who can find this world?</span>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Visibility">
              {(['private', 'unlisted', 'public'] as const).map(v =>
                <KitChip key={v} pressed={visibility === v} onClick={() => setVisibility(v)}>{v[0].toUpperCase() + v.slice(1)}</KitChip>)}
            </div>
            <div className="kit-hint">{visibilityHint[visibility]}</div>
          </div>
          <div className="online-pair">
            <KitToggle checked={anyoneCanEdit} onChange={setEdit} name="Anyone can edit" label="Anyone can edit"
              hint={anyoneCanEdit ? 'Visitors can change this world.' : 'Only you can build here.'} />
            <KitToggle checked={pvpEnabled} onChange={setPvp} name="PvP" label="PvP" hint="Players can fight each other when on." />
          </div>
          <div className="flex flex-wrap gap-2">
            <KitButton type="submit" variant="primary" disabled={!cleanText(name, 64).trim()}>{world ? 'Save changes' : 'Create world'}</KitButton>
            <KitButton onClick={close}>Cancel</KitButton>
          </div>
        </fieldset>
      </form>
      {world && <OwnerTools world={world} controls={controls} close={close} />}
    </KitCard>
  )
}

function OwnerTools({ world, controls, close }: { world: OnlineWorld; controls: OnlineControls; close: () => void }) {
  const [confirm, select] = useState<number | 'rotate' | null>(null)
  const [show, setShow] = useState(false)
  const revisions = world.revisions?.slice(0, 5)
  const selected = revisions?.find(r => r.rev === confirm)
  if (!world.owned) return null
  const canRotate = world.visibility !== 'private' && world.code && /^[A-HJ-NP-Z2-9]{6}$/.test(world.code)
  return (
    <div className="space-y-2" data-owner-tools="">
      <div className="online-actions">
        {canRotate && <>
          <strong className="select-text tracking-widest">{world.code}</strong>
          <KitChip disabled={controls.busy} onClick={() => select('rotate')}>Replace code</KitChip>
        </>}
        <KitChip disabled={controls.busy} pressed={show} onClick={async () => {
          select(null)
          if (show) setShow(false)
          else if (await controls.send({ type: 'list-revisions', id: world.id })) setShow(true)
        }}>History</KitChip>
      </div>
      {show && <div className="space-y-1">
        <div className="kit-label">Recent versions</div>
        {!revisions?.length && <span className="kit-hint">No saved versions yet.</span>}
        {revisions?.map(r => (
          <div className="online-row" key={r.rev}>
            <span className="online-description">{new Date(r.at).toLocaleString()} · #{r.rev}</span>
            <KitChip disabled={controls.busy} pressed={confirm === r.rev} onClick={() => select(r.rev)}>Restore</KitChip>
          </div>
        ))}
      </div>}
      {(selected || (canRotate && confirm === 'rotate')) && <div role="group" className="space-y-1">
        <p className="online-description">{selected
          ? 'Replace the current online world for everyone with version #' + selected.rev + '?'
          : 'Replace the code? The old code will stop working.'}</p>
        <div className="online-actions">
          <KitButton disabled={controls.busy} variant="danger" onClick={async () => {
            if (await controls.send(selected ? { type: 'restore-revision', id: world.id, rev: selected.rev }
              : { type: 'rotate-code', id: world.id })) close()
          }}>{selected ? 'Restore version' : 'Confirm replacement'}</KitButton>
          <KitChip disabled={controls.busy} onClick={() => select(null)}>Keep current</KitChip>
        </div>
      </div>}
    </div>
  )
}
