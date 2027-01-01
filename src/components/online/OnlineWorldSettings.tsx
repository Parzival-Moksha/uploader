'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { KitButton, KitCard, KitChip, KitTextField, KitToggle } from '@/components/ui-kit'
import type { OnlineControls, OnlineWorld, Visibility, WorldOptions } from './online-ui'
import { ONLINE_SPEAK, ONLINE_VOICE, type OnlineSpeak, type OnlineVoice } from '@/lib/collab/collab-online-types'
import {
  cleanText,
  deleteConfirmInputLabel,
  deleteConfirmationSpec,
  passwordHint,
  roomPassword,
  worldCommand,
  type DeleteConfirmationSpec,
} from './online-forms'
import { ModelChoice, useModelChoice } from './ModelChoice'
import { useCollabSession } from '@/lib/collab/collab-session'
import { withoutModel } from '@/lib/collab/online-world-upload'
import { useOasisStore } from '@/store/oasisStore'

const visibilityLabel: Record<Visibility, string> = {
  private: 'Private',
  unlisted: 'With link',
  public: 'Public',
}

const visibilityHint: Record<Visibility, string> = {
  private: 'Only you and guests you invite can enter.',
  unlisted: 'Anyone with the code or link can find this world.',
  public: 'Everyone can find this world in Public.',
}

const speakLabel: Record<OnlineSpeak, string> = { everyone: 'Everyone', owner: 'Only me', nobody: 'Nobody' }
const speakHint: Record<OnlineSpeak, string> = {
  everyone: 'Everyone in this world can write in text chat.',
  owner: 'Only you and your agents can write in text chat.',
  nobody: 'Nobody can write in text chat here, including you.',
}

/** A server without a voice rule of its own: this one rule decides who writes and who speaks. */
const speakForBothHint: Record<OnlineSpeak, string> = {
  everyone: 'Everyone can write. The visitor setting below controls who can speak.',
  owner: 'Only you and your agents can write. Only you can speak.',
  nobody: 'Nobody can write or speak here, including you.',
}

const voiceLabel: Record<OnlineVoice, string> = {
  everyone: 'Everyone',
  installed: 'People with the Oasis installed',
  owner: 'Only me',
  nobody: 'Nobody',
}
const voiceHint: Record<OnlineVoice, string> = {
  everyone: 'Everyone in this world can talk by voice. Everybody who can come in can always listen.',
  installed: 'People with the Oasis installed can talk by voice. Everybody who can come in can always listen.',
  owner: 'Only you can talk by voice. Everybody who can come in can always listen.',
  nobody: 'Nobody can talk by voice here, including you. Everybody who can come in can always listen.',
}

export interface OnlineWorldSettingsFieldsProps {
  name: string
  onNameChange: (next: string) => void
  visibility: Visibility
  onVisibilityChange: (next: Visibility) => void
  anyoneCanEdit: boolean
  onAnyoneCanEditChange: (next: boolean) => void
  pvpEnabled: boolean
  onPvpEnabledChange: (next: boolean) => void
  speak?: OnlineSpeak
  onSpeakChange: (next: OnlineSpeak) => void
  /** Missing when the server has one rule for text and voice together. */
  voice?: OnlineVoice
  onVoiceChange: (next: OnlineVoice) => void
  visitorVoice: boolean
  onVisitorVoiceChange: (next: boolean) => void
  /** Existing online world being edited; omit when creating or putting a local world online. */
  editingWorld?: Pick<OnlineWorld, 'hasPassword'>
  removePassword?: boolean
  onRemovePasswordChange?: (next: boolean) => void
  passwordInvalid: boolean
  passwordHintText: string
  onPasswordChange: (raw: string) => void
}

/** Shared online world settings fields used by both OnlineWorldSettings and ImportLocalWorldMenu. */
export function OnlineWorldSettingsFields({
  name,
  onNameChange,
  visibility,
  onVisibilityChange,
  anyoneCanEdit,
  onAnyoneCanEditChange,
  pvpEnabled,
  onPvpEnabledChange,
  speak,
  onSpeakChange,
  voice,
  onVoiceChange,
  visitorVoice,
  onVisitorVoiceChange,
  editingWorld,
  removePassword = false,
  onRemovePasswordChange,
  passwordInvalid,
  passwordHintText,
  onPasswordChange,
}: OnlineWorldSettingsFieldsProps) {
  const speakTitle = voice ? 'Text chat — who can write?' : 'Who may write and speak here'
  return (
    <>
      <div className="online-pair">
        <KitTextField label="World name" maxLength={64} value={name} onChange={e => onNameChange(e.target.value)} required />
        {!removePassword && (
          <KitTextField
            label={editingWorld?.hasPassword ? 'Replace password' : 'Room password (optional)'}
            type="password"
            autoComplete="new-password"
            placeholder={editingWorld?.hasPassword ? 'Leave blank to keep it' : 'No password'}
            aria-invalid={passwordInvalid}
            onChange={e => onPasswordChange(e.target.value)}
            hint={passwordHintText || undefined}
          />
        )}
      </div>
      {passwordInvalid && <div role="alert">Use at most 128 characters for the password.</div>}
      {editingWorld && <p className="kit-hint">Changing or removing the password also makes a new code. Links with the old code stop working.</p>}
      {editingWorld?.hasPassword && onRemovePasswordChange && (
        <KitToggle
          name="Remove password"
          label="Remove password"
          checked={removePassword}
          onChange={onRemovePasswordChange}
        />
      )}
      <div className="online-section space-y-1">
        <h4 className="kit-label">Who can come in</h4>
        <div className="online-actions" role="group" aria-label="Who can come in">
          {(['private', 'unlisted', 'public'] as const).map(v => (
            <KitChip key={v} pressed={visibility === v} onClick={() => onVisibilityChange(v)}>
              {visibilityLabel[v]}
            </KitChip>
          ))}
        </div>
        <div className="kit-hint">{visibilityHint[visibility]}</div>
      </div>
      <div className="online-section space-y-2">
        <h4 className="kit-label">Player permissions</h4>
        <div className="online-pair">
          <KitToggle
            checked={anyoneCanEdit}
            onChange={onAnyoneCanEditChange}
            name="Anyone can edit"
            label="Anyone can edit"
            hint={anyoneCanEdit ? 'Visitors can change this world.' : 'Only you can build here.'}
          />
          <KitToggle
            checked={pvpEnabled}
            onChange={onPvpEnabledChange}
            name="Fighting (PvP)"
            label="Fighting (PvP)"
            hint={pvpEnabled ? 'Players can fight. Knocked down for six seconds, nothing is lost.' : 'Combat spells are off here.'}
          />
        </div>
      </div>
      {speak && (
        <div className="online-section space-y-1" data-online-speak={speak}>
          <h4 className="kit-label">{speakTitle}</h4>
          <div className="online-actions" role="group" aria-label={speakTitle}>
            {ONLINE_SPEAK.map(who => (
              <KitChip key={who} pressed={speak === who} onClick={() => onSpeakChange(who)}>
                {speakLabel[who]}
              </KitChip>
            ))}
          </div>
          <div className="kit-hint">{(voice ? speakHint : speakForBothHint)[speak]}</div>
          {!voice && (
            <KitToggle
              name="Visitors may talk"
              label="Visitors may talk"
              checked={visitorVoice}
              onChange={onVisitorVoiceChange}
              hint="When voice is on, people with the installed Oasis may speak; visitors in a browser only listen until you switch this on."
            />
          )}
        </div>
      )}
      {voice && (
        <div className="online-section space-y-1" data-online-voice={voice}>
          <h4 className="kit-label">Voice — who can talk?</h4>
          <div className="online-actions" role="group" aria-label="Voice — who can talk?">
            {ONLINE_VOICE.map(who => (
              <KitChip key={who} pressed={voice === who} onClick={() => onVoiceChange(who)}>
                {voiceLabel[who]}
              </KitChip>
            ))}
          </div>
          <div className="kit-hint">{voiceHint[voice]}</div>
        </div>
      )}
    </>
  )
}

export function OnlineWorldSettings({ world, worlds = [], controls, close, focusDelete }: {
  world?: OnlineWorld
  worlds?: readonly OnlineWorld[]
  controls: OnlineControls
  close: () => void
  focusDelete?: number
}) {
  const [name, setName] = useState(cleanText(world?.name ?? '', 64))
  const [visibility, setVisibility] = useState<Visibility>(world?.visibility ?? 'private')
  const [anyoneCanEdit, setEdit] = useState(world?.anyoneCanEdit ?? false)
  const [pvpEnabled, setPvp] = useState(world?.pvpEnabled ?? false)
  const [speak, setSpeak] = useState(world?.speak)
  const [voice, setVoice] = useState<OnlineVoice | undefined>(world?.voice)
  const [visitorVoice, setVisitorVoice] = useState(world?.visitorVoice === true)
  const [remove, setRemove] = useState(false)
  const [invalid, mark] = useState(false)
  const [hint, setHint] = useState(passwordHint(''))
  const [original] = useState(world)
  if (world && !world.owned) return null
  if (world && original && (original.name !== world.name || original.visibility !== world.visibility ||
    original.hasPassword !== world.hasPassword || original.pvpEnabled !== world.pvpEnabled ||
    original.anyoneCanEdit !== world.anyoneCanEdit || original.speak !== world.speak ||
    original.voice !== world.voice || !!original.visitorVoice !== !!world.visitorVoice)) {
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
        const options: WorldOptions = {
          name,
          visibility,
          anyoneCanEdit,
          pvpEnabled,
          speak,
          voice,
          visitorVoice: voice ? voice === 'everyone' : visitorVoice,
        }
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
          <OnlineWorldSettingsFields
            name={name}
            onNameChange={setName}
            visibility={visibility}
            onVisibilityChange={setVisibility}
            anyoneCanEdit={anyoneCanEdit}
            onAnyoneCanEditChange={setEdit}
            pvpEnabled={pvpEnabled}
            onPvpEnabledChange={setPvp}
            speak={speak}
            onSpeakChange={setSpeak}
            voice={voice}
            onVoiceChange={setVoice}
            visitorVoice={visitorVoice}
            onVisitorVoiceChange={setVisitorVoice}
            editingWorld={world}
            removePassword={remove}
            onRemovePasswordChange={next => { mark(false); setHint(passwordHint('')); setRemove(next) }}
            passwordInvalid={invalid}
            passwordHintText={hint}
            onPasswordChange={raw => { mark(false); setHint(passwordHint(raw)) }}
          />
          <div className="flex flex-wrap gap-2">
            <KitButton type="submit" variant="primary" disabled={!cleanText(name, 64).trim()}>{world ? 'Save changes' : 'Create world'}</KitButton>
            <KitButton onClick={close}>Cancel</KitButton>
          </div>
        </fieldset>
      </form>
      {world && <OwnerTools world={world} controls={controls} close={close} />}
      {world && <DeleteOnlineWorld world={world} worlds={worlds} controls={controls} close={close} focusDelete={focusDelete} />}
    </section>
  )
}

/**
 * Models of the world the owner stands in that are not online, and only then. Whether one is missing shows in the world
 * itself: its object stands there without a model. One that was removed online, or came into the local world later, is
 * not missing. The line opens the list; the button under the list is the one that sends.
 */
export function MissingModels({ world, controls }: { world: OnlineWorld; controls: OnlineControls }) {
  const inside = useCollabSession(s => s.role === 'online' && s.onlineWorldIn === true && s.onlineWorld?.id === world.id)
  const placed = useOasisStore(s => s.placedCatalogAssets)
  const bare = useMemo(() => inside ? withoutModel(placed) : [], [inside, placed])
  // Read once for as long as something is missing: every object that is moved makes a new list of them.
  return bare.length ? <MissingList world={world} controls={controls} bare={bare} /> : null
}

function MissingList({ world, controls, bare }: { world: OnlineWorld; controls: OnlineControls; bare: readonly string[] }) {
  const { models, chosen, tick } = useModelChoice(controls, 'worldId', world.id)
  const [open, show] = useState(false)
  const lost = models?.filter(m => !m.missing && m.placementIds.some(id => bare.includes(id))) ?? []
  if (!lost.length) return null
  const going = lost.map(m => m.path).filter(path => chosen.includes(path))
  return (
    <div className="space-y-2" data-online-missing-models={lost.length}>
      <div className="online-row">
        <span className="online-description">{lost.length === 1 ? 'One model of this world is not online.' : `${lost.length} models of this world are not online.`}</span>
        <KitChip disabled={controls.busy} pressed={open} onClick={() => show(!open)}>{lost.length === 1 ? 'Send it' : 'Send them'}</KitChip>
      </div>
      {open && <>
        <ModelChoice models={lost} tick={tick} disabled={controls.busy} />
        <KitButton variant="primary" disabled={!going.length || controls.busy}
          onClick={() => controls.send({ type: 'send-models', id: world.id, models: going, missing: bare })}>Send the ticked models</KitButton>
      </>}
    </div>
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
      </div>
      {world.canSendModels && <MissingModels world={world} controls={controls} />}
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

/** Delete an owned Online World. Kept outside the settings form and apart from Save and Leave (Hacker rules 1-3). */
function DeleteOnlineWorld({ world, worlds, controls, close, focusDelete }: {
  world: OnlineWorld
  worlds: readonly OnlineWorld[]
  controls: OnlineControls
  close: () => void
  focusDelete?: number
}) {
  const [pinned, setPinned] = useState<DeleteConfirmationSpec | null>(null)
  const [typed, setTyped] = useState('')
  const [pending, setPending] = useState(false)
  const [statusNote, setStatusNote] = useState('')
  const submitting = useRef(false)
  const sectionRef = useRef<HTMLDivElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  const liveSpec = deleteConfirmationSpec(world, worlds)

  // When opened from the card's "Delete…" link, scroll straight to this section and focus its button.
  useEffect(() => {
    if (!focusDelete) return
    const el = sectionRef.current
    if (!el) return
    el.scrollIntoView?.({ block: 'nearest' })
    const target = el.querySelector<HTMLButtonElement>('[data-online-delete-cancel]')
      ?? el.querySelector<HTMLButtonElement>('[data-online-delete-open]')
    target?.focus()
  }, [focusDelete])

  // Pinned to the chosen id: if ownership, id, name, or duplicate-name status changes, cancel and ask again.
  useEffect(() => {
    if (!pinned) return
    if (
      !world.owned
      || world.id !== pinned.id
      || liveSpec.name !== pinned.name
      || liveSpec.required !== pinned.required
    ) {
      setPinned(null)
      setTyped('')
      setStatusNote('This world or the world list changed. Review it and open Delete again to confirm.')
    }
  }, [pinned, world.owned, world.id, liveSpec.name, liveSpec.required])

  // Cancel is the default action when the confirmation opens.
  useEffect(() => {
    if (!pinned) return
    boxRef.current?.querySelector<HTMLButtonElement>('[data-online-delete-cancel]')?.focus()
  }, [pinned])

  if (!world.owned) return null

  function openConfirm() {
    if (controls.busy || pending) return
    setStatusNote('')
    setTyped('')
    setPinned(deleteConfirmationSpec(world, worlds))
  }

  function cancelConfirm() {
    if (pending) return
    setPinned(null)
    setTyped('')
  }

  async function confirmDelete() {
    if (!pinned || controls.busy || pending || submitting.current) return
    if (!pinned.required || typed !== pinned.required) return
    submitting.current = true
    setPending(true)
    setStatusNote('')
    try {
      const ok = await controls.send({
        type: 'delete-world',
        id: pinned.id,
        expectedName: pinned.name,
        expectedNeedsSuffix: pinned.needsSuffix,
      })
      if (ok) {
        setPinned(null)
        setTyped('')
        close()
      } else {
        setPinned(null)
        setTyped('')
      }
    } finally {
      submitting.current = false
      setPending(false)
    }
  }

  const canDelete = Boolean(pinned && pinned.required && typed === pinned.required && !controls.busy && !pending)

  return (
    <div ref={sectionRef} className="online-section space-y-2" data-online-delete={world.id}>
      <h4 className="kit-label">Delete online world</h4>
      {statusNote && <div role="status" className="kit-hint">{statusNote}</div>}
      {!pinned ? (
        <div className="space-y-2">
          <p className="kit-hint">
            Remove “{liveSpec.name}” (<span dir="ltr">#{liveSpec.suffix}</span>) from Online Oasis permanently.
          </p>
          <div className="online-actions">
            <KitButton variant="danger" data-online-delete-open="" disabled={controls.busy} onClick={openConfirm}>
              Delete online world…
            </KitButton>
          </div>
        </div>
      ) : (
        <div ref={boxRef} role="group" aria-label={'Confirm delete ' + pinned.name} className="space-y-2" data-online-delete-confirm-box="">
          <p className="online-warning">
            Delete “{pinned.name}” (<strong dir="ltr">#{pinned.suffix}</strong>)?
          </p>
          <ul className="online-description list-disc space-y-1 pl-5">
            <li>Everyone currently in this world is disconnected right away.</li>
            <li>Its invite links, codes, saved versions, and models used only by this world go away permanently. There is no Undo.</li>
            <li>The original world on this PC and your other worlds stay untouched; this online copy is gone for good.</li>
          </ul>
          <p className="online-description">
            Type <strong dir="ltr" className="select-all">{pinned.required}</strong> to confirm
            {pinned.needsSuffix ? ' (another world shares this name, so the ID suffix is required).' : '.'}
          </p>
          <KitTextField
            label={deleteConfirmInputLabel(pinned.needsSuffix)}
            value={typed}
            onChange={e => setTyped(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') e.preventDefault() }}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            disabled={controls.busy || pending}
            data-online-delete-input=""
          />
          <div className="online-actions">
            <KitButton variant="primary" data-online-delete-cancel="" disabled={pending} onClick={cancelConfirm}>
              Cancel
            </KitButton>
            <KitButton variant="danger" data-online-delete-confirm="" disabled={!canDelete} onClick={confirmDelete}>
              {pending ? 'Deleting…' : 'Delete online world'}
            </KitButton>
          </div>
        </div>
      )}
    </div>
  )
}
