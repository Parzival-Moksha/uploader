'use client'

import { useState } from 'react'
import { KitButton, KitCard, KitChip, KitTextField, KitToggle } from '@/components/ui-kit'
import type { OnlineControls, OnlineWorld, Visibility, WorldOptions } from './online-ui'
import { ONLINE_SPEAK, type OnlineSpeak } from '@/lib/collab/collab-online-types'
import { cleanText, passwordHint, roomPassword, worldCommand } from './online-forms'
import { ModelChoice, useModelChoice } from './ModelChoice'

const visibilityHint: Record<Visibility, string> = {
  private: 'Only you and guests you invite can enter.',
  unlisted: 'Anyone with the code or link can find this world.',
  public: 'Everyone can find this world in Public.',
}

const speakLabel: Record<OnlineSpeak, string> = { everyone: 'Everyone', owner: 'Only me', nobody: 'Nobody' }
const speakHint: Record<OnlineSpeak, string> = {
  everyone: 'Everyone can write. The visitor setting below controls who can speak.',
  owner: 'Only you and your agents can write. Only you can speak.',
  nobody: 'Nobody can write or speak here, including you.',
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
  const [visitorVoice, setVisitorVoice] = useState(world?.visitorVoice === true)
  const [speak, setSpeak] = useState(world?.speak)
  const [remove, setRemove] = useState(false)
  const [invalid, mark] = useState(false)
  const [hint, setHint] = useState(passwordHint(''))
  const [original] = useState(world)
  if (world && !world.owned) return null
  if (world && original && (original.name !== world.name || original.visibility !== world.visibility ||
    original.hasPassword !== world.hasPassword || original.pvpEnabled !== world.pvpEnabled ||
    original.anyoneCanEdit !== world.anyoneCanEdit || original.speak !== world.speak || !!original.visitorVoice !== !!world.visitorVoice)) {
    return (
      <KitCard role="status" className="space-y-2">
        <p>These settings changed while the panel was open. Reopen Settings to see the latest values.</p>
        <KitButton onClick={close}>Close settings</KitButton>
      </KitCard>
    )
  }
  return (
    <section data-online-settings={world ? 'edit' : 'create'} className="online-section space-y-3">
      <form autoComplete="off" className="space-y-3" onSubmit={async event => {
        event.preventDefault()
        if (controls.busy) return
        const options: WorldOptions = { name, visibility, anyoneCanEdit, pvpEnabled, speak, visitorVoice }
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
        <h3 className="kit-label">{world ? 'World settings' : 'New Online World'}</h3>
        <fieldset disabled={controls.busy} className="min-w-0 space-y-3">
          <div className="online-pair">
            <KitTextField label="World name" maxLength={64} value={name} onChange={e => setName(e.target.value)} required />
            {!remove && <KitTextField label={world?.hasPassword ? 'Replace password' : 'Room password (optional)'}
              type="password" autoComplete="new-password" placeholder={world?.hasPassword ? 'Leave blank to keep it' : 'No password'}
              aria-invalid={invalid} onChange={e => { mark(false); setHint(passwordHint(e.target.value)) }} hint={hint} />}
          </div>
          {invalid && <div role="alert">Use at most 128 characters for the password.</div>}
          {world && <p className="kit-hint">Changing or removing the password also makes a new code. Links with the old code stop working.</p>}
          {world?.hasPassword && <KitToggle name="Remove password" label="Remove password" checked={remove}
            onChange={next => { mark(false); setHint(passwordHint('')); setRemove(next) }} />}
          <div className="online-section space-y-1">
            <h4 className="kit-label">Visibility</h4>
            <div className="online-actions" role="group" aria-label="Visibility">
              {(['private', 'unlisted', 'public'] as const).map(v =>
                <KitChip key={v} pressed={visibility === v} onClick={() => setVisibility(v)}>{v[0].toUpperCase() + v.slice(1)}</KitChip>)}
            </div>
            <div className="kit-hint">{visibilityHint[visibility]}</div>
          </div>
          <div className="online-section">
            <h4 className="kit-label">Player permissions</h4>
            <div className="online-pair">
              <KitToggle checked={anyoneCanEdit} onChange={setEdit} name="Anyone can edit" label="Anyone can edit"
                hint={anyoneCanEdit ? 'Visitors can change this world.' : 'Only you can build here.'} />
              <KitToggle checked={pvpEnabled} onChange={setPvp} name="PvP" label="PvP"
                hint={pvpEnabled ? 'Players can fight each other.' : 'Players can’t hurt each other.'} />
            </div>
            {speak && <div className="space-y-1" data-online-speak={speak}>
              <h4 className="kit-label">Who may write and speak here</h4>
              <div className="online-actions" role="group" aria-label="Who may write and speak here">
                {ONLINE_SPEAK.map(who => <KitChip key={who} pressed={speak === who} onClick={() => setSpeak(who)}>{speakLabel[who]}</KitChip>)}
              </div>
              <div className="kit-hint">{speakHint[speak]}</div>
              <KitToggle name="Visitors may talk" label="Visitors may talk" checked={visitorVoice} onChange={setVisitorVoice}
                hint="When voice is on, people with the installed Oasis may speak; visitors in a browser only listen until you switch this on." />
            </div>}
          </div>
          <div className="flex flex-wrap gap-2">
            <KitButton type="submit" variant="primary" disabled={!cleanText(name, 64).trim()}>{world ? 'Save changes' : 'Create world'}</KitButton>
            <KitButton onClick={close}>Cancel</KitButton>
          </div>
        </fieldset>
      </form>
      {world && <OwnerTools world={world} controls={controls} close={close} />}
    </section>
  )
}

export function ChooseModels({ world, controls, close }: { world: OnlineWorld; controls: OnlineControls; close: () => void }) {
  const { models, chosen, tick } = useModelChoice(controls, 'worldId', world.id)
  return (
    <div className="space-y-2">
      <ModelChoice models={models} tick={tick} disabled={controls.busy} />
      <p className="kit-hint">Only what is ticked goes. A model that is online already stays there.</p>
      <div className="online-actions">
        <KitButton variant="primary" disabled={!models?.length || controls.busy}
          onClick={async () => { if (await controls.send({ type: 'send-models', id: world.id, models: chosen })) close() }}>Send the ticked models</KitButton>
        <KitChip disabled={controls.busy} onClick={close}>Close</KitChip>
      </div>
    </div>
  )
}

function OwnerTools({ world, controls, close }: { world: OnlineWorld; controls: OnlineControls; close: () => void }) {
  const [confirm, select] = useState<number | 'rotate' | null>(null)
  const [show, setShow] = useState(false)
  const [choosing, choose] = useState(false)
  const revisions = world.revisions?.slice(0, 5)
  const selected = revisions?.find(r => r.rev === confirm)
  if (!world.owned) return null
  const canRotate = world.visibility !== 'private' && world.code && /^[A-HJ-NP-Z2-9]{6}$/.test(world.code)
  return (
    <div className="online-section space-y-2" data-owner-tools="">
      <div className="online-actions">
        {canRotate && <>
          <span className="kit-label mb-0">Invite code</span>
          <strong className="online-code online-code-small select-all" dir="ltr">{world.code}</strong>
          <KitChip className="online-link" disabled={controls.busy} onClick={() => select('rotate')}>Replace code</KitChip>
        </>}
        <KitChip disabled={controls.busy} pressed={show} onClick={async () => {
          select(null)
          if (show) setShow(false)
          else if (await controls.send({ type: 'list-revisions', id: world.id })) setShow(true)
        }}>History</KitChip>
        {/* It only opens the list; the button under the list is the one that sends. */}
        {world.canSendModels && <KitChip disabled={controls.busy} pressed={choosing} title="Shows the models of the local world this one came from"
          onClick={() => choose(!choosing)}>Send models</KitChip>}
      </div>
      {world.canSendModels && choosing && <ChooseModels world={world} controls={controls} close={() => choose(false)} />}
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
